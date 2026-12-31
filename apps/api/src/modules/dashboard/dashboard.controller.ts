import { Controller, Get, Patch, Param, Query, UseGuards } from '@nestjs/common';
import { ApiTags, ApiBearerAuth } from '@nestjs/swagger';
import { DatabaseService } from '../../core/database.service';
import {
  JwtAuthGuard,
  PermissionsGuard,
  RequirePermissions,
  CurrentUser,
  AuthUserContext,
  resolveScopedPropertyIds,
} from '../../core/auth.guard';
import { calculateOccupancyPercent, toPaise, formatMoney } from '@rentcot/shared';

@ApiTags('Dashboard, Search & Notifications')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard, PermissionsGuard)
@Controller()
export class DashboardController {
  constructor(private readonly db: DatabaseService) {}

  @Get('health')
  async health() {
    return this.db.healthCheck();
  }

  @Get('dashboard/summary')
  @RequirePermissions('dashboard:view')
  async getSummary(
    @CurrentUser() user: AuthUserContext,
    @Query('propertyId') propertyId?: string,
    @Query('range') range?: string,
    @Query('from') from?: string,
    @Query('to') to?: string,
  ) {
    const pids = resolveScopedPropertyIds(user, propertyId);
    const today = new Date().toISOString().slice(0, 10);

    // Date range calculation
    let startDate = today;
    let endDate = today;
    if (from && to) {
      startDate = from;
      endDate = to;
    } else if (range === 'yesterday') {
      const y = new Date(Date.now() - 86_400_000).toISOString().slice(0, 10);
      startDate = y;
      endDate = y;
    } else if (range === 'last_7_days') {
      startDate = new Date(Date.now() - 7 * 86_400_000).toISOString().slice(0, 10);
    } else if (range === 'last_30_days' || !range) {
      startDate = new Date(Date.now() - 30 * 86_400_000).toISOString().slice(0, 10);
    } else if (range === 'this_month') {
      startDate = `${today.slice(0, 7)}-01`;
    }

    const [
      bookedRes,
      collectedRes,
      todayCollectedRes,
      monthCollectedRes,
      refundsRes,
      outstandingRes,
      bookingsCountRes,
      arrivalsRes,
      departuresRes,
      roomsRes,
      posSplitRes,
      lowStockRes,
      attendanceRes,
      hkPendingRes,
      kotPendingRes,
      unpaidInvRes,
      followUpsRes,
      propertyRevRes,
      paymentMethodsRes,
      bookingSourcesRes,
      revenueTrendRes,
      currentGuestsRes,
    ] = await Promise.all([
      this.db.queryOne<{ total: string }>(
        `SELECT COALESCE(SUM(total_amount), 0) AS total FROM reservations
         WHERE organization_id = $1 AND property_id = ANY($2::uuid[]) AND status NOT IN ('cancelled','no_show')
           AND created_at::date BETWEEN $3::date AND $4::date`,
        [user.organizationId, pids, startDate, endDate],
      ),
      this.db.queryOne<{ total: string }>(
        `SELECT COALESCE(SUM(amount), 0) AS total FROM payments
         WHERE organization_id = $1 AND property_id = ANY($2::uuid[]) AND status = 'paid'
           AND paid_at::date BETWEEN $3::date AND $4::date`,
        [user.organizationId, pids, startDate, endDate],
      ),
      this.db.queryOne<{ total: string }>(
        `SELECT COALESCE(SUM(amount), 0) AS total FROM payments
         WHERE organization_id = $1 AND property_id = ANY($2::uuid[]) AND status = 'paid' AND paid_at::date = $3::date`,
        [user.organizationId, pids, today],
      ),
      this.db.queryOne<{ total: string }>(
        `SELECT COALESCE(SUM(amount), 0) AS total FROM payments
         WHERE organization_id = $1 AND property_id = ANY($2::uuid[]) AND status = 'paid'
           AND paid_at::date >= $3::date`,
        [user.organizationId, pids, `${today.slice(0, 7)}-01`],
      ),
      this.db.queryOne<{ total: string }>(
        `SELECT COALESCE(SUM(amount), 0) AS total FROM refunds
         WHERE organization_id = $1 AND property_id = ANY($2::uuid[])
           AND created_at::date BETWEEN $3::date AND $4::date`,
        [user.organizationId, pids, startDate, endDate],
      ),
      this.db.queryOne<{ total: string }>(
        `SELECT COALESCE(SUM(balance_due), 0) AS total FROM reservations
         WHERE organization_id = $1 AND property_id = ANY($2::uuid[]) AND status IN ('confirmed','checked_in','checked_out') AND balance_due > 0`,
        [user.organizationId, pids],
      ),
      this.db.queryOne<{ cnt: number }>(
        `SELECT COUNT(*)::int AS cnt FROM reservations
         WHERE organization_id = $1 AND property_id = ANY($2::uuid[]) AND status NOT IN ('cancelled','no_show')`,
        [user.organizationId, pids],
      ),
      this.db.queryOne<{ cnt: number }>(
        `SELECT COUNT(*)::int AS cnt FROM reservations
         WHERE organization_id = $1 AND property_id = ANY($2::uuid[]) AND check_in_date = $3::date AND status IN ('confirmed','tentative')`,
        [user.organizationId, pids, today],
      ),
      this.db.queryOne<{ cnt: number }>(
        `SELECT COUNT(*)::int AS cnt FROM reservations
         WHERE organization_id = $1 AND property_id = ANY($2::uuid[]) AND check_out_date = $3::date AND status = 'checked_in'`,
        [user.organizationId, pids, today],
      ),
      this.db.queryOne<{ total: number; occupied: number; available: number }>(
        `SELECT COUNT(*)::int AS total,
                COUNT(*) FILTER (WHERE operational_status = 'occupied')::int AS occupied,
                COUNT(*) FILTER (WHERE operational_status = 'available')::int AS available
         FROM rooms WHERE organization_id = $1 AND property_id = ANY($2::uuid[])`,
        [user.organizationId, pids],
      ),
      this.db.query<{ outlet_type: string; total: string }>(
        `SELECT o.outlet_type, COALESCE(SUM(po.total_amount), 0) AS total
         FROM pos_orders po JOIN outlets o ON o.id = po.outlet_id
         WHERE po.organization_id = $1 AND po.property_id = ANY($2::uuid[]) AND po.status <> 'cancelled'
         GROUP BY o.outlet_type`,
        [user.organizationId, pids],
      ),
      this.db.queryOne<{ cnt: number }>(
        `SELECT COUNT(*)::int AS cnt FROM inventory_items
         WHERE organization_id = $1 AND property_id = ANY($2::uuid[]) AND current_stock <= min_stock`,
        [user.organizationId, pids],
      ),
      this.db.queryOne<{ present: number; total_emp: number }>(
        `SELECT
           (SELECT COUNT(*)::int FROM attendance WHERE organization_id = $1 AND property_id = ANY($2::uuid[]) AND attendance_date = $3::date AND status IN ('present','late')) AS present,
           (SELECT COUNT(*)::int FROM employees WHERE organization_id = $1 AND property_id = ANY($2::uuid[]) AND employment_status = 'active') AS total_emp`,
        [user.organizationId, pids, today],
      ),
      this.db.queryOne<{ cnt: number }>(
        `SELECT COUNT(*)::int AS cnt FROM housekeeping_tasks
         WHERE organization_id = $1 AND property_id = ANY($2::uuid[]) AND status IN ('dirty','cleaning_assigned','cleaning_in_progress')`,
        [user.organizationId, pids],
      ),
      this.db.queryOne<{ cnt: number }>(
        `SELECT COUNT(*)::int AS cnt FROM kot_orders
         WHERE organization_id = $1 AND property_id = ANY($2::uuid[]) AND status IN ('new','accepted','preparing')`,
        [user.organizationId, pids],
      ),
      this.db.queryOne<{ cnt: number }>(
        `SELECT COUNT(*)::int AS cnt FROM invoices
         WHERE organization_id = $1 AND property_id = ANY($2::uuid[]) AND balance_due > 0 AND status <> 'void'`,
        [user.organizationId, pids],
      ),
      this.db.queryOne<{ cnt: number }>(
        `SELECT COUNT(*)::int AS cnt FROM leads
         WHERE organization_id = $1 AND (property_id IS NULL OR property_id = ANY($2::uuid[]))
           AND status NOT IN ('converted','lost') AND follow_up_date <= $3::date`,
        [user.organizationId, pids, today],
      ),
      this.db.query<{ property_name: string; collected: string; booked: string }>(
        `SELECT p.name AS property_name,
                COALESCE((SELECT SUM(pay.amount) FROM payments pay WHERE pay.property_id = p.id AND pay.status = 'paid'), 0) AS collected,
                COALESCE((SELECT SUM(res.total_amount) FROM reservations res WHERE res.property_id = p.id AND res.status NOT IN ('cancelled','no_show')), 0) AS booked
         FROM properties p WHERE p.organization_id = $1 AND p.id = ANY($2::uuid[])`,
        [user.organizationId, pids],
      ),
      this.db.query<{ method: string; total: string }>(
        `SELECT payment_method AS method, COALESCE(SUM(amount), 0) AS total
         FROM payments WHERE organization_id = $1 AND property_id = ANY($2::uuid[]) AND status = 'paid'
         GROUP BY payment_method`,
        [user.organizationId, pids],
      ),
      this.db.query<{ source: string; count: number; total: string }>(
        `SELECT source, COUNT(*)::int AS count, COALESCE(SUM(total_amount), 0) AS total
         FROM reservations WHERE organization_id = $1 AND property_id = ANY($2::uuid[]) AND status NOT IN ('cancelled','no_show')
         GROUP BY source`,
        [user.organizationId, pids],
      ),
      this.db.query<{ day: string; collected: string }>(
        `SELECT TO_CHAR(paid_at::date, 'YYYY-MM-DD') AS day, COALESCE(SUM(amount), 0) AS collected
         FROM payments WHERE organization_id = $1 AND property_id = ANY($2::uuid[]) AND status = 'paid'
           AND paid_at::date >= CURRENT_DATE - INTERVAL '14 days'
         GROUP BY paid_at::date ORDER BY paid_at::date ASC`,
        [user.organizationId, pids],
      ),
      this.db.query(
        `SELECT r.id, r.booking_reference, r.check_in_date, r.check_out_date, r.status, r.balance_due,
                g.full_name AS guest_name, p.name AS property_name,
                (SELECT rm.room_number FROM reservation_rooms rr JOIN rooms rm ON rm.id = rr.room_id WHERE rr.reservation_id = r.id LIMIT 1) AS room_number
         FROM reservations r JOIN guests g ON g.id = r.guest_id JOIN properties p ON p.id = r.property_id
         WHERE r.organization_id = $1 AND r.property_id = ANY($2::uuid[]) AND r.status IN ('checked_in','confirmed')
         ORDER BY r.check_in_date ASC LIMIT 8`,
        [user.organizationId, pids],
      ),
    ]);

    const collectedPaise = toPaise(collectedRes?.total || '0');
    const refundsPaise = toPaise(refundsRes?.total || '0');
    const netRevenuePaise = Math.max(0, collectedPaise - refundsPaise);

    const restaurantSales = posSplitRes.rows
      .filter((r) => ['restaurant', 'cafe', 'bar'].includes(r.outlet_type))
      .reduce((acc, r) => acc + Number(r.total), 0);
    const activitySales = posSplitRes.rows
      .filter((r) => r.outlet_type === 'activity_counter')
      .reduce((acc, r) => acc + Number(r.total), 0);

    // Dynamic operational alerts with deep links
    const alerts: Array<{ severity: string; message: string; href: string; count: number }> = [];
    if ((arrivalsRes?.cnt || 0) > 0) {
      alerts.push({
        severity: 'info',
        message: `${arrivalsRes!.cnt} arrival(s) expected today`,
        href: '/front-desk',
        count: arrivalsRes!.cnt,
      });
    }
    if ((hkPendingRes?.cnt || 0) > 0) {
      alerts.push({
        severity: 'warning',
        message: `${hkPendingRes!.cnt} room(s) awaiting housekeeping`,
        href: '/rooms',
        count: hkPendingRes!.cnt,
      });
    }
    if ((lowStockRes?.cnt || 0) > 0) {
      alerts.push({
        severity: 'danger',
        message: `${lowStockRes!.cnt} inventory item(s) at or below minimum stock`,
        href: '/inventory',
        count: lowStockRes!.cnt,
      });
    }
    if ((unpaidInvRes?.cnt || 0) > 0) {
      alerts.push({
        severity: 'warning',
        message: `${unpaidInvRes!.cnt} invoice(s) have outstanding balances`,
        href: '/pos',
        count: unpaidInvRes!.cnt,
      });
    }
    if ((kotPendingRes?.cnt || 0) > 0) {
      alerts.push({
        severity: 'info',
        message: `${kotPendingRes!.cnt} active kitchen order(s) in queue`,
        href: '/kitchen',
        count: kotPendingRes!.cnt,
      });
    }
    if ((followUpsRes?.cnt || 0) > 0) {
      alerts.push({
        severity: 'warning',
        message: `${followUpsRes!.cnt} CRM lead follow-up(s) due`,
        href: '/crm',
        count: followUpsRes!.cnt,
      });
    }

    return {
      range: { startDate, endDate },
      kpis: {
        bookedRevenue: Number(bookedRes?.total || 0),
        collectedRevenue: Number(collectedRes?.total || 0),
        refunds: Number(refundsRes?.total || 0),
        netRevenue: Number(formatMoney(netRevenuePaise)),
        todayRevenue: Number(todayCollectedRes?.total || 0),
        monthlyRevenue: Number(monthCollectedRes?.total || 0),
        outstandingBalance: Number(outstandingRes?.total || 0),
        totalBookings: bookingsCountRes?.cnt || 0,
        todayArrivals: arrivalsRes?.cnt || 0,
        todayDepartures: departuresRes?.cnt || 0,
        occupancyPercent: calculateOccupancyPercent(roomsRes?.occupied || 0, roomsRes?.total || 0),
        occupiedRooms: roomsRes?.occupied || 0,
        availableRooms: roomsRes?.available || 0,
        totalRooms: roomsRes?.total || 0,
        restaurantSales,
        activitySales,
        inventoryAlerts: lowStockRes?.cnt || 0,
        housekeepingPending: hkPendingRes?.cnt || 0,
        kitchenOrdersPending: kotPendingRes?.cnt || 0,
        employeeAttendancePresent: attendanceRes?.present || 0,
        employeeTotal: attendanceRes?.total_emp || 0,
      },
      alerts,
      operationalOverview: {
        activeAndUpcomingStays: currentGuestsRes.rows,
      },
      charts: {
        revenueByDay: revenueTrendRes.rows.map((r) => ({ day: r.day, collected: Number(r.collected) })),
        propertyRevenue: propertyRevRes.rows.map((r) => ({
          property: r.property_name,
          collected: Number(r.collected),
          booked: Number(r.booked),
        })),
        paymentMethods: paymentMethodsRes.rows.map((r) => ({ method: r.method, total: Number(r.total) })),
        bookingSources: bookingSourcesRes.rows.map((r) => ({
          source: r.source,
          count: r.count,
          total: Number(r.total),
        })),
      },
    };
  }

  @Get('search')
  async globalSearch(
    @CurrentUser() user: AuthUserContext,
    @Query('q') q?: string,
    @Query('propertyId') propertyId?: string,
  ) {
    const query = q?.trim();
    if (!query || query.length < 2) {
      return { guests: [], reservations: [], rooms: [], invoices: [], inventory: [], employees: [] };
    }
    const pids = resolveScopedPropertyIds(user, propertyId);
    const like = `%${query}%`;

    const [guests, reservations, rooms, invoices, inventory, employees] = await Promise.all([
      this.db.query(
        `SELECT id, guest_code, full_name, mobile, email FROM guests
         WHERE organization_id = $1 AND (full_name ILIKE $2 OR mobile ILIKE $2 OR email ILIKE $2) LIMIT 6`,
        [user.organizationId, like],
      ),
      this.db.query(
        `SELECT r.id, r.booking_reference, r.status, r.check_in_date, g.full_name AS guest_name
         FROM reservations r JOIN guests g ON g.id = r.guest_id
         WHERE r.organization_id = $1 AND r.property_id = ANY($2::uuid[])
           AND (r.booking_reference ILIKE $3 OR g.full_name ILIKE $3 OR g.mobile ILIKE $3) LIMIT 6`,
        [user.organizationId, pids, like],
      ),
      this.db.query(
        `SELECT id, room_number, name, operational_status FROM rooms
         WHERE organization_id = $1 AND property_id = ANY($2::uuid[]) AND (room_number ILIKE $3 OR name ILIKE $3) LIMIT 6`,
        [user.organizationId, pids, like],
      ),
      this.db.query(
        `SELECT id, invoice_number, customer_name, total_amount, status FROM invoices
         WHERE organization_id = $1 AND property_id = ANY($2::uuid[]) AND (invoice_number ILIKE $3 OR customer_name ILIKE $3) LIMIT 6`,
        [user.organizationId, pids, like],
      ),
      this.db.query(
        `SELECT id, sku, name, current_stock, unit FROM inventory_items
         WHERE organization_id = $1 AND property_id = ANY($2::uuid[]) AND (sku ILIKE $3 OR name ILIKE $3 OR qr_token ILIKE $3) LIMIT 6`,
        [user.organizationId, pids, like],
      ),
      this.db.query(
        `SELECT id, employee_code, full_name, phone FROM employees
         WHERE organization_id = $1 AND property_id = ANY($2::uuid[]) AND (employee_code ILIKE $3 OR full_name ILIKE $3) LIMIT 6`,
        [user.organizationId, pids, like],
      ),
    ]);

    return {
      guests: guests.rows,
      reservations: reservations.rows,
      rooms: rooms.rows,
      invoices: invoices.rows,
      inventory: inventory.rows,
      employees: employees.rows,
    };
  }

  @Get('notifications')
  async listNotifications(@CurrentUser() user: AuthUserContext) {
    const rows = await this.db.query(
      `SELECT * FROM notifications
       WHERE organization_id = $1 AND (user_id IS NULL OR user_id = $2)
       ORDER BY created_at DESC LIMIT 30`,
      [user.organizationId, user.userId],
    );
    return { notifications: rows.rows };
  }

  @Patch('notifications/:id/read')
  async markRead(@CurrentUser() user: AuthUserContext, @Param('id') id: string) {
    await this.db.query(
      `UPDATE notifications SET is_read = TRUE WHERE id = $1 AND organization_id = $2`,
      [id, user.organizationId],
    );
    return { ok: true };
  }
}
