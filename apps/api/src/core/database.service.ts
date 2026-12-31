import { Injectable, OnModuleInit, OnModuleDestroy, Logger } from '@nestjs/common';
import { Pool, PoolClient, types } from 'pg';
import { PGlite } from '@electric-sql/pglite';
import * as fs from 'fs';
import * as path from 'path';

// Preserve PostgreSQL DATE (OID 1082) as exact 'YYYY-MM-DD' strings to prevent UTC/IST timezone day-shifts
types.setTypeParser(1082, (val: string) => val);

export interface QueryExecutor {
  query<T = Record<string, any>>(sql: string, params?: any[]): Promise<{ rows: T[]; rowCount: number }>;
  queryOne<T = Record<string, any>>(sql: string, params?: any[]): Promise<T | null>;
}

@Injectable()
export class DatabaseService implements OnModuleInit, OnModuleDestroy, QueryExecutor {
  private readonly logger = new Logger(DatabaseService.name);
  private pool: Pool | null = null;
  private pglite: PGlite | null = null;
  private initPromise: Promise<void> | null = null;

  async onModuleInit(): Promise<void> {
    if (!this.initPromise) {
      this.initPromise = (async () => {
        await this.connect();
        await this.runMigrations();
      })();
    }
    return this.initPromise;
  }

  async onModuleDestroy(): Promise<void> {
    if (this.pool) {
      await this.pool.end();
      this.pool = null;
    }
    if (this.pglite) {
      await this.pglite.close();
      this.pglite = null;
    }
  }

  private async connect(): Promise<void> {
    const dbUrl = process.env.DATABASE_URL?.trim();
    if (dbUrl) {
      const isLocal =
        dbUrl.includes('localhost') ||
        dbUrl.includes('127.0.0.1') ||
        dbUrl.includes('sslmode=disable');
      const useSsl =
        !isLocal ||
        dbUrl.includes('sslmode=require') ||
        dbUrl.includes('supabase.co') ||
        dbUrl.includes('supabase.com') ||
        process.env.PGSSLMODE === 'require';

      this.pool = new Pool({
        connectionString: dbUrl,
        max: Number(process.env.PG_POOL_MAX || 15),
        idleTimeoutMillis: 30_000,
        connectionTimeoutMillis: 10_000,
        ssl: useSsl ? { rejectUnauthorized: false } : undefined,
      });

      // Prevent idle client disconnects (e.g. Supabase Supavisor / PgBouncer) from crashing Node
      this.pool.on('error', (err) => {
        this.logger.error(`Unexpected idle PostgreSQL client error: ${err.message}`);
      });

      await this.pool.query('SELECT 1');
      this.logger.log(`Connected to PostgreSQL via DATABASE_URL (SSL: ${useSsl ? 'enabled' : 'disabled'})`);
    } else {
      const dataDir = process.env.PGLITE_DATA_DIR || path.resolve(process.cwd(), '../../.data/rentcot-pg');
      if (dataDir === 'memory://') {
        this.pglite = new PGlite();
        this.logger.log('Initialized in-memory PostgreSQL 17 (PGlite) for testing');
      } else {
        fs.mkdirSync(dataDir, { recursive: true });
        this.pglite = new PGlite(dataDir);
        this.logger.log(`Initialized persistent embedded PostgreSQL 17 (PGlite) at ${dataDir}`);
      }
      await this.pglite.waitReady;
    }
  }

  private async runMigrations(): Promise<void> {
    const migrationsDir = path.resolve(__dirname, '../../../../database/migrations');
    if (!fs.existsSync(migrationsDir)) {
      this.logger.warn(`Migrations directory not found at ${migrationsDir}`);
      return;
    }

    await this.execRaw(`
      CREATE TABLE IF NOT EXISTS _schema_migrations (
        filename VARCHAR(255) PRIMARY KEY,
        applied_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      );
    `);

    const files = fs
      .readdirSync(migrationsDir)
      .filter((f) => f.endsWith('.sql'))
      .sort();

    for (const file of files) {
      const existing = await this.queryOne<{ filename: string }>(
        'SELECT filename FROM _schema_migrations WHERE filename = $1',
        [file],
      );
      if (existing) continue;

      const sql = fs.readFileSync(path.join(migrationsDir, file), 'utf8');
      this.logger.log(`Applying PostgreSQL migration: ${file}`);
      await this.execRaw(sql);
      await this.query(
        'INSERT INTO _schema_migrations (filename) VALUES ($1) ON CONFLICT (filename) DO NOTHING',
        [file],
      );
    }
  }

  async execRaw(sql: string): Promise<void> {
    if (this.pool) {
      await this.pool.query(sql);
    } else if (this.pglite) {
      await this.pglite.exec(sql);
    }
  }

  async query<T = Record<string, any>>(
    sql: string,
    params: any[] = [],
  ): Promise<{ rows: T[]; rowCount: number }> {
    if (this.pool) {
      const res = await this.pool.query(sql, params);
      return { rows: res.rows as T[], rowCount: res.rowCount ?? res.rows.length };
    }
    if (this.pglite) {
      const res = await this.pglite.query<T>(sql, params);
      return { rows: res.rows, rowCount: res.affectedRows ?? res.rows.length };
    }
    throw new Error('Database not initialized');
  }

  async queryOne<T = Record<string, any>>(sql: string, params: any[] = []): Promise<T | null> {
    const res = await this.query<T>(sql, params);
    return res.rows[0] ?? null;
  }

  async transaction<T>(fn: (tx: QueryExecutor) => Promise<T>): Promise<T> {
    if (this.pool) {
      const client: PoolClient = await this.pool.connect();
      try {
        await client.query('BEGIN');
        const tx: QueryExecutor = {
          query: async <R = Record<string, any>>(sql: string, params: any[] = []) => {
            const res = await client.query(sql, params);
            return { rows: res.rows as R[], rowCount: res.rowCount ?? res.rows.length };
          },
          queryOne: async <R = Record<string, any>>(sql: string, params: any[] = []) => {
            const res = await client.query(sql, params);
            return (res.rows[0] as R) ?? null;
          },
        };
        const result = await fn(tx);
        await client.query('COMMIT');
        return result;
      } catch (err) {
        await client.query('ROLLBACK');
        throw err;
      } finally {
        client.release();
      }
    }
    if (this.pglite) {
      return this.pglite.transaction(async (pgTx) => {
        const tx: QueryExecutor = {
          query: async <R = Record<string, any>>(sql: string, params: any[] = []) => {
            const res = await pgTx.query<R>(sql, params);
            return { rows: res.rows, rowCount: res.affectedRows ?? res.rows.length };
          },
          queryOne: async <R = Record<string, any>>(sql: string, params: any[] = []) => {
            const res = await pgTx.query<R>(sql, params);
            return res.rows[0] ?? null;
          },
        };
        return fn(tx);
      });
    }
    throw new Error('Database not initialized');
  }

  async healthCheck(): Promise<{ ok: boolean; engine: string }> {
    await this.query('SELECT 1');
    return { ok: true, engine: this.pool ? 'postgresql' : 'pglite-postgresql-17' };
  }
}
