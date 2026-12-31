import { Injectable } from '@nestjs/common';
import { DatabaseService } from './database.service';
import { redactSensitive } from './crypto.util';

@Injectable()
export class AuditService {
  constructor(private readonly db: DatabaseService) {}

  async log(params: {
    organizationId: string;
    propertyId?: string | null;
    userId?: string | null;
    action: string;
    module: string;
    recordId?: string | null;
    previousValue?: unknown;
    newValue?: unknown;
    ipAddress?: string | null;
  }): Promise<void> {
    await this.db.query(
      `INSERT INTO audit_logs
       (organization_id, property_id, user_id, action, module, record_id, previous_value, new_value, ip_address)
       VALUES ($1, $2, $3, $4, $5, $6, $7::jsonb, $8::jsonb, $9)`,
      [
        params.organizationId,
        params.propertyId ?? null,
        params.userId ?? null,
        params.action,
        params.module,
        params.recordId ?? null,
        params.previousValue ? JSON.stringify(redactSensitive(params.previousValue)) : null,
        params.newValue ? JSON.stringify(redactSensitive(params.newValue)) : null,
        params.ipAddress ?? null,
      ],
    );
  }

  async notify(params: {
    organizationId: string;
    propertyId?: string | null;
    userId?: string | null;
    eventType: string;
    title: string;
    message: string;
    linkUrl?: string | null;
    dedupeKey?: string | null;
  }): Promise<void> {
    if (params.dedupeKey) {
      const existing = await this.db.queryOne(
        `SELECT id FROM notifications WHERE organization_id = $1 AND dedupe_key = $2 AND created_at > NOW() - INTERVAL '1 hour'`,
        [params.organizationId, params.dedupeKey],
      );
      if (existing) return;
    }

    await this.db.query(
      `INSERT INTO notifications
       (organization_id, property_id, user_id, event_type, title, message, link_url, dedupe_key)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8)`,
      [
        params.organizationId,
        params.propertyId ?? null,
        params.userId ?? null,
        params.eventType,
        params.title,
        params.message,
        params.linkUrl ?? null,
        params.dedupeKey ?? null,
      ],
    );
  }
}
