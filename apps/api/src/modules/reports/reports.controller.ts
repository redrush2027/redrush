import { Controller, Get, Param, Query, Res, UseGuards, BadRequestException } from '@nestjs/common';
import { ApiTags, ApiBearerAuth } from '@nestjs/swagger';
import type { Response } from 'express';
import { DatabaseService } from '../../core/database.service';
import {
  JwtAuthGuard,
  PermissionsGuard,
  RequirePermissions,
  CurrentUser,
  AuthUserContext,
  resolveScopedPropertyIds,
} from '../../core/auth.guard';

@ApiTags('Unified Management Reporting')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard, PermissionsGuard)
@Controller('reports')
export class ReportsController {
  constructor(private readonly db: DatabaseService) {}

  @Get(':type')
  @RequirePermissions('reports:view')
  async getReport(
    @CurrentUser() user: AuthUserContext,
    @Param('type') type: string,
    @Query('propertyId') propertyId?: string,
    @Query('from') from?: string,
    @Query('to') to?: string,
    @Query('format') format?: string,
    @Res({ passthrough: true }) res?: Response,
  ) {
    const pids = resolveScopedPropertyIds(user, propertyId);
    const startDate = from || new Date(Date.now() - 30 * 86_400_000).toISOString().slice(0, 10);
    const endDate = to || new Date(Date.now() + 86_400_000).toISOString().slice(0, 10);

    let rows: Record<string, any>[] = [];
    if (type === 'pms') {
      rows = (
        await this.db.query(
          `SELECT r.booking_reference, p.name AS property, g.full_name AS guest,
                  COALESCE(STRING_AGG(DISTINCT rm.name, ', '), '—') AS unit_names,
                  COALESCE(STRING_AGG(DISTINCT rc.name, ', '), '—') AS guest_facing_category,
                  COALESCE(STRING_AGG(DISTINCT COALESCE(rc.internal_name, rc.name), ', '), '—') AS internal_category,
                  r.check_in_date, r.check_out_date,
                  r.status, r.source, r.total_amount, r.advance_paid, r.balance_due
           FROM reservations r
           JOIN properties p ON p.id = r.property_id
           JOIN guests g ON g.id = r.guest_id
           LEFT JOIN reservation_rooms rr ON rr.reservation_id = r.id
           LEFT JOIN rooms rm ON rm.id = rr.room_id
           LEFT JOIN room_categories rc ON rc.id = rr.category_id
           WHERE r.organization_id = $1 AND r.property_id = ANY($2::uuid[])
             AND r.created_at::date BETWEEN $3::date AND $4::date
           GROUP BY r.id, p.name, g.full_name
           ORDER BY r.created_at DESC`,
          [user.organizationId, pids, startDate, endDate],
        )
      ).rows;
    } else if (type === 'pos') {
      rows = (
        await this.db.query(
          `SELECT po.order_number, p.name AS property, o.name AS outlet, po.order_type, po.subtotal_amount,
                  po.discount_amount, po.tax_amount, po.total_amount, po.paid_amount, po.payment_status, po.created_at
           FROM pos_orders po
           JOIN properties p ON p.id = po.property_id
           JOIN outlets o ON o.id = po.outlet_id
           WHERE po.organization_id = $1 AND po.property_id = ANY($2::uuid[])
             AND po.created_at::date BETWEEN $3::date AND $4::date
           ORDER BY po.created_at DESC`,
          [user.organizationId, pids, startDate, endDate],
        )
      ).rows;
    } else if (type === 'inventory') {
      rows = (
        await this.db.query(
          `SELECT ii.sku, ii.name, p.name AS property, ii.unit, ii.current_stock, ii.min_stock,
                  ii.purchase_price, ROUND(ii.current_stock * ii.purchase_price, 2) AS stock_valuation
           FROM inventory_items ii
           JOIN properties p ON p.id = ii.property_id
           WHERE ii.organization_id = $1 AND ii.property_id = ANY($2::uuid[])
           ORDER BY ii.name ASC`,
          [user.organizationId, pids],
        )
      ).rows;
    } else if (type === 'hr') {
      rows = (
        await this.db.query(
          `SELECT e.employee_code, e.full_name, p.name AS property, d.name AS department,
                  a.attendance_date, a.status, a.check_in_at, a.check_out_at
           FROM employees e
           JOIN properties p ON p.id = e.property_id
           LEFT JOIN departments d ON d.id = e.department_id
           LEFT JOIN attendance a ON a.employee_id = e.id AND a.attendance_date BETWEEN $3::date AND $4::date
           WHERE e.organization_id = $1 AND e.property_id = ANY($2::uuid[])
           ORDER BY a.attendance_date DESC NULLS LAST, e.full_name ASC`,
          [user.organizationId, pids, startDate, endDate],
        )
      ).rows;
    } else if (type === 'crm') {
      rows = (
        await this.db.query(
          `SELECT l.title, l.contact_name, l.phone, l.source, l.status, l.estimated_value, l.follow_up_date,
                  COALESCE(p.name, 'All Properties') AS property
           FROM leads l LEFT JOIN properties p ON p.id = l.property_id
           WHERE l.organization_id = $1 AND (l.property_id IS NULL OR l.property_id = ANY($2::uuid[]))
           ORDER BY l.updated_at DESC`,
          [user.organizationId, pids],
        )
      ).rows;
    } else {
      throw new BadRequestException('Unknown report type. Supported: pms, pos, inventory, hr, crm');
    }

    if (format === 'csv' && res) {
      const headers = rows.length > 0 ? Object.keys(rows[0]) : ['no_records'];
      const csvLines = [
        headers.join(','),
        ...rows.map((r) =>
          headers
            .map((h) => {
              const val = r[h] === null || r[h] === undefined ? '' : String(r[h]);
              return `"${val.replace(/"/g, '""')}"`;
            })
            .join(','),
        ),
      ];
      res.setHeader('Content-Type', 'text/csv; charset=utf-8');
      res.setHeader('Content-Disposition', `attachment; filename="rentcot-${type}-report.csv"`);
      return csvLines.join('\n');
    }

    return { type, from: startDate, to: endDate, count: rows.length, rows };
  }
}
