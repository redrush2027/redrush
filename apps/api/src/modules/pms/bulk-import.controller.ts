import {
  Controller,
  Get,
  Post,
  Param,
  Query,
  Body,
  Res,
  UseGuards,
  BadRequestException,
  NotFoundException,
} from '@nestjs/common';
import { ApiTags, ApiBearerAuth } from '@nestjs/swagger';
import type { Response } from 'express';
import { DatabaseService } from '../../core/database.service';
import { AuditService } from '../../core/audit.service';
import { EventsService } from '../../core/events.service';
import { generateCode } from '../../core/crypto.util';
import {
  JwtAuthGuard,
  PermissionsGuard,
  RequirePermissions,
  CurrentUser,
  AuthUserContext,
  resolveScopedPropertyIds,
  assertSinglePropertyAccess,
} from '../../core/auth.guard';

interface ImportRow {
  unit_id?: string;
  room_number: string;
  unit_name: string;
  category_name?: string;
  accommodation_type?: string;
  zone_name?: string;
  tent_style?: string;
  adult_capacity?: number;
  child_capacity?: number;
  base_price?: number;
  pricing_mode?: string;
  is_temporary_event_tent?: boolean;
  event_label?: string;
}

function parseCsvText(csvText: string): ImportRow[] {
  const lines = csvText
    .replace(/\r\n/g, '\n')
    .replace(/\r/g, '\n')
    .split('\n')
    .map((l) => l.trim())
    .filter(Boolean);
  if (lines.length < 2) return [];

  const splitLine = (line: string): string[] => {
    const out: string[] = [];
    let cur = '';
    let inQuotes = false;
    for (let i = 0; i < line.length; i++) {
      const ch = line[i];
      if (ch === '"') {
        if (inQuotes && line[i + 1] === '"') {
          cur += '"';
          i++;
        } else {
          inQuotes = !inQuotes;
        }
      } else if (ch === ',' && !inQuotes) {
        out.push(cur.trim());
        cur = '';
      } else {
        cur += ch;
      }
    }
    out.push(cur.trim());
    return out;
  };

  const headers = splitLine(lines[0]).map((h) => h.toLowerCase().replace(/\s+/g, '_'));
  const rows: ImportRow[] = [];

  for (let i = 1; i < lines.length; i++) {
    const cols = splitLine(lines[i]);
    const rec: Record<string, string> = {};
    headers.forEach((h, idx) => {
      rec[h] = cols[idx] ?? '';
    });
    if (!rec.room_number && !rec.unit_name) continue;
    rows.push({
      unit_id: rec.unit_id || undefined,
      room_number: rec.room_number || `UNIT-${i}`,
      unit_name: rec.unit_name || rec.room_number || `Unit ${i}`,
      category_name: rec.category_name || 'Forest Glamping Tent',
      accommodation_type: rec.accommodation_type || 'tent',
      zone_name: rec.zone_name || 'Forest Glamping Zone',
      tent_style: rec.tent_style || 'family',
      adult_capacity: rec.adult_capacity ? Number(rec.adult_capacity) : 2,
      child_capacity: rec.child_capacity ? Number(rec.child_capacity) : 1,
      base_price: rec.base_price ? Number(rec.base_price) : 4500,
      pricing_mode: rec.pricing_mode === 'per_person' ? 'per_person' : 'per_unit',
      is_temporary_event_tent: ['true', 'yes', '1'].includes((rec.is_temporary_event_tent || '').toLowerCase()),
      event_label: rec.event_label || undefined,
    });
  }
  return rows;
}

@ApiTags('G9: Bulk Excel/CSV Inventory Import & One-Click Rollback')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard, PermissionsGuard)
@Controller('pms/bulk-import')
export class BulkImportController {
  constructor(
    private readonly db: DatabaseService,
    private readonly audit: AuditService,
    private readonly events: EventsService,
  ) {}

  // Download pre-filled Excel/CSV template with current live units (for renaming OR appending 200+ new tents)
  @Get('template')
  @RequirePermissions('pms:view')
  async downloadTemplate(
    @CurrentUser() user: AuthUserContext,
    @Query('propertyId') propertyId?: string,
    @Res({ passthrough: true }) res?: Response,
  ) {
    const pids = resolveScopedPropertyIds(user, propertyId);
    const units = await this.db.query<any>(
      `SELECT r.id AS unit_id, r.room_number, r.name AS unit_name, rc.name AS category_name,
              rc.accommodation_type, COALESCE(rc.zone_name, 'Main Resort') AS zone_name,
              COALESCE(r.tent_style, 'standard') AS tent_style, r.adult_capacity, r.child_capacity,
              rc.base_price, COALESCE(rc.pricing_mode, 'per_unit') AS pricing_mode,
              COALESCE(r.is_temporary_event_tent, FALSE) AS is_temporary_event_tent,
              COALESCE(r.event_label, '') AS event_label
       FROM rooms r
       JOIN room_categories rc ON rc.id = r.category_id
       WHERE r.organization_id = $1 AND r.property_id = ANY($2::uuid[]) AND COALESCE(r.is_archived, FALSE) = FALSE
       ORDER BY r.room_number ASC`,
      [user.organizationId, pids],
    );

    const headers = [
      'unit_id',
      'room_number',
      'unit_name',
      'category_name',
      'accommodation_type',
      'zone_name',
      'tent_style',
      'adult_capacity',
      'child_capacity',
      'base_price',
      'pricing_mode',
      'is_temporary_event_tent',
      'event_label',
    ];
    const esc = (v: any) => `"${String(v ?? '').replace(/"/g, '""')}"`;
    const lines = [
      headers.join(','),
      ...units.rows.map((u) => headers.map((h) => esc(u[h])).join(',')),
    ];

    if (res) {
      res.setHeader('Content-Type', 'text/csv; charset=utf-8');
      res.setHeader('Content-Disposition', 'attachment; filename="rentcot-inventory-import-template.csv"');
    }
    return lines.join('\n');
  }

  @Get('batches')
  @RequirePermissions('pms:view')
  async listBatches(@CurrentUser() user: AuthUserContext, @Query('propertyId') propertyId?: string) {
    const pids = resolveScopedPropertyIds(user, propertyId);
    const rows = await this.db.query(
      `SELECT b.*, p.name AS property_name,
              COALESCE(up1.full_name, u1.email) AS imported_by_name,
              COALESCE(up2.full_name, u2.email) AS rolled_back_by_name
       FROM inventory_import_batches b
       JOIN properties p ON p.id = b.property_id
       LEFT JOIN users u1 ON u1.id = b.imported_by
       LEFT JOIN user_profiles up1 ON up1.user_id = u1.id
       LEFT JOIN users u2 ON u2.id = b.rolled_back_by
       LEFT JOIN user_profiles up2 ON up2.user_id = u2.id
       WHERE b.organization_id = $1 AND b.property_id = ANY($2::uuid[])
       ORDER BY b.imported_at DESC LIMIT 50`,
      [user.organizationId, pids],
    );
    return { batches: rows.rows };
  }

  // Bulk Upload CSV/Excel rows (supports creating 200+ tents AND dynamically renaming existing rooms/zones!)
  @Post('upload')
  @RequirePermissions('pms:create')
  async uploadBatch(
    @CurrentUser() user: AuthUserContext,
    @Body()
    body: {
      propertyId: string;
      eventLabel?: string;
      filename?: string;
      csvText?: string;
      rows?: ImportRow[];
    },
  ) {
    const propertyId = assertSinglePropertyAccess(user, body.propertyId);
    const rows = body.rows && body.rows.length > 0 ? body.rows : parseCsvText(body.csvText || '');
    if (rows.length === 0) {
      throw new BadRequestException('No valid rows found in CSV/Excel payload');
    }

    const batchCode = generateCode('IMP');
    const result = await this.db.transaction(async (tx) => {
      const batch = await tx.queryOne<any>(
        `INSERT INTO inventory_import_batches (organization_id, property_id, batch_code, event_label, filename, imported_by)
         VALUES ($1,$2,$3,$4,$5,$6) RETURNING *`,
        [
          user.organizationId,
          propertyId,
          batchCode,
          body.eventLabel || 'Bulk Inventory Sync',
          body.filename || 'upload.csv',
          user.userId,
        ],
      );

      let createdCount = 0;
      let updatedCount = 0;
      const previousSnapshot: any[] = [];

      // Cache categories for this property
      const existingCats = await tx.query<any>(
        `SELECT * FROM room_categories WHERE organization_id = $1 AND property_id = $2`,
        [user.organizationId, propertyId],
      );
      const catByName = new Map(existingCats.rows.map((c: any) => [c.name.toLowerCase(), c]));

      for (const r of rows) {
        const catKey = (r.category_name || 'Forest Glamping Tent').trim().toLowerCase();
        let cat = catByName.get(catKey);
        if (!cat) {
          cat = await tx.queryOne<any>(
            `INSERT INTO room_categories
             (organization_id, property_id, name, code, accommodation_type, base_price, pricing_mode, zone_name, max_adults, max_children, weather_sensitive)
             VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11) RETURNING *`,
            [
              user.organizationId,
              propertyId,
              (r.category_name || 'Event Tent').trim(),
              generateCode('CAT').slice(0, 14),
              r.accommodation_type || 'tent',
              r.base_price ?? 4500,
              r.pricing_mode || 'per_unit',
              r.zone_name || 'Event Zone',
              r.adult_capacity ?? 2,
              r.child_capacity ?? 1,
              (r.accommodation_type || 'tent') === 'tent',
            ],
          );
          catByName.set(catKey, cat);
        } else if (r.zone_name && r.zone_name !== cat.zone_name) {
          // Dynamically update category zone name if renamed in Excel
          await tx.query(`UPDATE room_categories SET zone_name = $1, updated_at = NOW() WHERE id = $2`, [
            r.zone_name,
            cat.id,
          ]);
          cat.zone_name = r.zone_name;
        }

        // Match existing unit by unit_id OR (property_id + room_number) for dynamic renaming!
        let existingRoom: any = null;
        if (r.unit_id) {
          existingRoom = await tx.queryOne<any>(
            `SELECT * FROM rooms WHERE id = $1 AND property_id = $2`,
            [r.unit_id, propertyId],
          );
        }
        if (!existingRoom && r.room_number) {
          existingRoom = await tx.queryOne<any>(
            `SELECT * FROM rooms WHERE property_id = $1 AND LOWER(room_number) = LOWER($2)`,
            [propertyId, r.room_number.trim()],
          );
        }

        if (existingRoom) {
          previousSnapshot.push({
            id: existingRoom.id,
            room_number: existingRoom.room_number,
            name: existingRoom.name,
            adult_capacity: existingRoom.adult_capacity,
            child_capacity: existingRoom.child_capacity,
            tent_style: existingRoom.tent_style,
            is_archived: existingRoom.is_archived,
          });
          await tx.query(
            `UPDATE rooms
             SET room_number = $1,
                 name = $2,
                 category_id = $3,
                 adult_capacity = $4,
                 child_capacity = $5,
                 tent_style = $6,
                 is_archived = FALSE,
                 updated_at = NOW()
             WHERE id = $7`,
            [
              r.room_number.trim(),
              r.unit_name.trim(),
              cat.id,
              r.adult_capacity ?? existingRoom.adult_capacity,
              r.child_capacity ?? existingRoom.child_capacity,
              r.tent_style ?? existingRoom.tent_style,
              existingRoom.id,
            ],
          );
          updatedCount++;
        } else {
          await tx.query(
            `INSERT INTO rooms
             (organization_id, property_id, category_id, room_number, name, adult_capacity, child_capacity,
              tent_style, is_temporary_event_tent, event_label, import_batch_id, operational_status, housekeeping_status)
             VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,'available','clean')`,
            [
              user.organizationId,
              propertyId,
              cat.id,
              r.room_number.trim(),
              r.unit_name.trim(),
              r.adult_capacity ?? 2,
              r.child_capacity ?? 1,
              r.tent_style || 'family',
              r.is_temporary_event_tent !== false,
              r.event_label || body.eventLabel || 'Event Import',
              batch.id,
            ],
          );
          createdCount++;
        }
      }

      const finalBatch = await tx.queryOne<any>(
        `UPDATE inventory_import_batches
         SET created_count = $1, updated_count = $2, previous_snapshot = $3::jsonb
         WHERE id = $4 RETURNING *`,
        [createdCount, updatedCount, JSON.stringify(previousSnapshot), batch.id],
      );
      return finalBatch!;
    });

    await this.audit.log({
      organizationId: user.organizationId,
      propertyId,
      userId: user.userId,
      action: 'bulk_inventory_import',
      module: 'pms',
      recordId: result.id,
      newValue: {
        batchCode: result.batch_code,
        eventLabel: result.event_label,
        createdCount: result.created_count,
        updatedCount: result.updated_count,
      },
    });
    this.events.emit({ organizationId: user.organizationId, propertyId, type: 'board', action: 'bulk_import' });

    return { batch: result };
  }

  // One-Click Rollback: archives all newly created units in the batch AND restores any renamed units!
  @Post('batches/:id/rollback')
  @RequirePermissions('pms:edit')
  async rollbackBatch(@CurrentUser() user: AuthUserContext, @Param('id') id: string) {
    const result = await this.db.transaction(async (tx) => {
      const batch = await tx.queryOne<any>(
        `SELECT * FROM inventory_import_batches WHERE id = $1 AND organization_id = $2 FOR UPDATE`,
        [id, user.organizationId],
      );
      if (!batch) throw new NotFoundException('Import batch not found');
      assertSinglePropertyAccess(user, batch.property_id);
      if (batch.status === 'rolled_back') {
        throw new BadRequestException('This import batch has already been rolled back');
      }

      // Safety check: prevent rolling back if any unit in this batch is currently occupied
      const occupied = await tx.queryOne<{ cnt: number }>(
        `SELECT COUNT(*)::int AS cnt FROM rooms
         WHERE import_batch_id = $1 AND operational_status = 'occupied'`,
        [id],
      );
      if ((occupied?.cnt || 0) > 0) {
        throw new BadRequestException(
          `Cannot rollback batch: ${occupied!.cnt} tent(s)/unit(s) in this batch are currently occupied.`,
        );
      }

      // Archive all newly added units from this batch
      const archived = await tx.query(
        `UPDATE rooms SET is_archived = TRUE, operational_status = 'out_of_service', updated_at = NOW()
         WHERE import_batch_id = $1 RETURNING id`,
        [id],
      );

      // Restore any renamed/updated units from previous_snapshot
      const snapshot: any[] = Array.isArray(batch.previous_snapshot) ? batch.previous_snapshot : [];
      for (const prev of snapshot) {
        await tx.query(
          `UPDATE rooms
           SET room_number = $1, name = $2, adult_capacity = $3, child_capacity = $4,
               tent_style = $5, is_archived = $6, updated_at = NOW()
           WHERE id = $7`,
          [
            prev.room_number,
            prev.name,
            prev.adult_capacity,
            prev.child_capacity,
            prev.tent_style,
            Boolean(prev.is_archived),
            prev.id,
          ],
        );
      }

      const updatedBatch = await tx.queryOne<any>(
        `UPDATE inventory_import_batches
         SET status = 'rolled_back', rolled_back_by = $1, rolled_back_at = NOW()
         WHERE id = $2 RETURNING *`,
        [user.userId, id],
      );

      return { batch: updatedBatch!, removedCount: archived.rows.length, restoredCount: snapshot.length };
    });

    await this.audit.log({
      organizationId: user.organizationId,
      propertyId: result.batch.property_id,
      userId: user.userId,
      action: 'bulk_inventory_rollback',
      module: 'pms',
      recordId: id,
      newValue: {
        batchCode: result.batch.batch_code,
        removedCount: result.removedCount,
        restoredCount: result.restoredCount,
      },
    });
    this.events.emit({
      organizationId: user.organizationId,
      propertyId: result.batch.property_id,
      type: 'board',
      action: 'bulk_rollback',
    });

    return result;
  }
}
