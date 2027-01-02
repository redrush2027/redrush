import { Injectable, OnModuleInit, OnModuleDestroy, Logger, ServiceUnavailableException } from '@nestjs/common';
import { Pool, PoolClient, types } from 'pg';
import type { PGlite } from '@electric-sql/pglite';
import * as fs from 'fs';
import * as path from 'path';

// Preserve PostgreSQL DATE (OID 1082) as exact 'YYYY-MM-DD' strings to prevent UTC/IST timezone day-shifts
types.setTypeParser(1082, (val: string) => val);

function normalizeDatabaseUrl(raw: string): string {
  const trimmed = raw.trim().replace(/^['"]|['"]$/g, '');
  const match = trimmed.match(/^(postgres(?:ql)?:\/\/)([^:/?#]+):(.+)@([^/@?#]+(?::\d+)?)(\/.*)?$/i);
  if (!match) return trimmed;
  const [, protocol, user, rawPass, host, rest = ''] = match;
  let safePass = rawPass;
  try {
    // Only re-encode if password contains raw URL-breaking characters
    if (/[@#$:/?&\s]/.test(rawPass)) {
      safePass = encodeURIComponent(decodeURIComponent(rawPass));
    }
  } catch {
    safePass = encodeURIComponent(rawPass);
  }
  return `${protocol}${user}:${safePass}@${host}${rest}`;
}

export interface QueryExecutor {
  query<T = Record<string, any>>(sql: string, params?: any[]): Promise<{ rows: T[]; rowCount: number }>;
  queryOne<T = Record<string, any>>(sql: string, params?: any[]): Promise<T | null>;
}

@Injectable()
export class DatabaseService implements OnModuleInit, OnModuleDestroy, QueryExecutor {
  private readonly logger = new Logger(DatabaseService.name);
  private pool: Pool | null = null;
  private pglite: PGlite | null = null;
  private isReady = false;
  private initPromise: Promise<void> | null = null;
  private initError: string | null = null;

  async onModuleInit(): Promise<void> {
    try {
      await this.ensureInitialized();
    } catch (err: any) {
      const msg = err?.message || String(err);
      this.initError = msg;
      this.logger.error(`Database initialization failed: ${msg}`);
      // On Vercel serverless, do not abort NestJS bootstrap with FUNCTION_INVOCATION_FAILED
      // so routes can return a diagnostic JSON error and retry on the next request.
      if (!process.env.VERCEL) {
        throw err;
      }
    }
  }

  private async ensureInitialized(): Promise<void> {
    if (this.isReady) return;
    if (!this.initPromise) {
      this.initPromise = (async () => {
        try {
          await this.connect();
          await this.runMigrations();
          this.isReady = true;
          this.initError = null;
        } catch (err) {
          this.isReady = false;
          this.initPromise = null;
          throw err;
        }
      })();
    }
    return this.initPromise;
  }

  private async requireReady(): Promise<void> {
    if (this.isReady) return;
    try {
      await this.ensureInitialized();
    } catch (err: any) {
      const msg = err?.message || this.initError || 'Database unavailable';
      this.initError = msg;
      throw new ServiceUnavailableException(`Database connection failed: ${msg}`);
    }
  }

  async onModuleDestroy(): Promise<void> {
    this.isReady = false;
    this.initPromise = null;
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
    const rawDbUrl = process.env.DATABASE_URL?.trim();
    if (rawDbUrl) {
      const dbUrl = normalizeDatabaseUrl(rawDbUrl);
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
        max: Number(process.env.PG_POOL_MAX || (process.env.VERCEL ? 3 : 15)),
        idleTimeoutMillis: 30_000,
        connectionTimeoutMillis: 10_000,
        ssl: useSsl ? { rejectUnauthorized: false } : undefined,
      });

      // Prevent idle client disconnects (e.g. Supabase Supavisor / PgBouncer) from crashing Node
      this.pool.on('error', (err) => {
        this.logger.error(`Unexpected idle PostgreSQL client error: ${err.message}`);
      });

      try {
        await this.pool.query('SELECT 1');
      } catch (err) {
        await this.pool.end().catch(() => {});
        this.pool = null;
        throw err;
      }
      this.logger.log(`Connected to PostgreSQL via DATABASE_URL (SSL: ${useSsl ? 'enabled' : 'disabled'})`);
    } else {
      if (process.env.VERCEL) {
        throw new Error(
          'DATABASE_URL environment variable is not set on Vercel. Add your Supabase IPv4 Session/Transaction Pooler URI in Vercel Settings -> Environment Variables.',
        );
      }
      // Lazy-load PGlite only for local embedded dev/testing so serverless cold starts never load WASM
      // eslint-disable-next-line @typescript-eslint/no-var-requires
      const { PGlite } = require('@electric-sql/pglite');
      const dataDir = process.env.PGLITE_DATA_DIR || path.resolve(process.cwd(), '../../.data/rentcot-pg');
      if (dataDir === 'memory://') {
        this.pglite = new PGlite();
        this.logger.log('Initialized in-memory PostgreSQL 17 (PGlite) for testing');
      } else {
        fs.mkdirSync(dataDir, { recursive: true });
        this.pglite = new PGlite(dataDir);
        this.logger.log(`Initialized persistent embedded PostgreSQL 17 (PGlite) at ${dataDir}`);
      }
      await this.pglite!.waitReady;
    }
  }

  private async rawExec(sql: string): Promise<void> {
    if (this.pool) {
      await this.pool.query(sql);
    } else if (this.pglite) {
      await this.pglite.exec(sql);
    } else {
      throw new Error('Database not connected');
    }
  }

  private async rawQuery<T = Record<string, any>>(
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
    throw new Error('Database not connected');
  }

  private async runMigrations(): Promise<void> {
    const migrationsDir = path.resolve(__dirname, '../../../../database/migrations');
    if (!fs.existsSync(migrationsDir)) {
      this.logger.warn(`Migrations directory not found at ${migrationsDir}`);
      return;
    }

    await this.rawExec(`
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
      const existing = await this.rawQuery<{ filename: string }>(
        'SELECT filename FROM _schema_migrations WHERE filename = $1',
        [file],
      );
      if (existing.rows[0]) continue;

      const sql = fs.readFileSync(path.join(migrationsDir, file), 'utf8');
      this.logger.log(`Applying PostgreSQL migration: ${file}`);
      await this.rawExec(sql);
      await this.rawQuery(
        'INSERT INTO _schema_migrations (filename) VALUES ($1) ON CONFLICT (filename) DO NOTHING',
        [file],
      );
    }
  }

  async execRaw(sql: string): Promise<void> {
    await this.requireReady();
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
    await this.requireReady();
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
    await this.requireReady();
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
