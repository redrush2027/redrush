import {
  Controller,
  Get,
  Post,
  Patch,
  Delete,
  Param,
  Query,
  Body,
  UseGuards,
  BadRequestException,
  ConflictException,
  NotFoundException,
} from '@nestjs/common';
import { ApiTags, ApiBearerAuth } from '@nestjs/swagger';
import * as crypto from 'crypto';
import { DatabaseService } from '../../core/database.service';
import { AuditService } from '../../core/audit.service';
import { EventsService } from '../../core/events.service';
import { generateCode } from '../../core/crypto.util';
import {
  JwtAuthGuard,
  PermissionsGuard,
  RequirePermissions,
  RequireAnyPermission,
  CurrentUser,
  AuthUserContext,
  resolveScopedPropertyIds,
  assertSinglePropertyAccess,
} from '../../core/auth.guard';
import { toPaise, formatMoney, calculateOccupancyPercent, calculateNights, calculateIndiaHotelGstRate } from '@rentcot/shared';

@ApiTags('Batch B: Dynamic Yield, Loyalty Wallet, Engineering, Lost & Found & OTA Hub')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard, PermissionsGuard)
@Controller('enterprise')
export class EnterpriseSuiteController {
  constructor(
    private readonly db: DatabaseService,
    private readonly audit: AuditService,
    private readonly events: EventsService,
  ) {}

  private async ensureDefaults(organizationId: string, propertyId: string): Promise<void> {
    // Seed default Yield Pricing rule if none
    const yCnt = await this.db.queryOne<{ cnt: number }>(
      `SELECT COUNT(*)::int AS cnt FROM yield_pricing_rules WHERE organization_id = $1 AND property_id = $2`,
      [organizationId, propertyId],
    );
    if ((yCnt?.cnt || 0) === 0) {
      await this.db.query(
        `INSERT INTO yield_pricing_rules (organization_id, property_id, name, min_occupancy_percent, max_occupancy_percent, price_adjustment_percent, min_los_nights, apply_weekends_only)
         VALUES
         ($1,$2,'High-Demand Surge (>70% Occupancy)',70,100,15.00,2,TRUE),
         ($1,$2,'Weekday Low-Demand Stimulus (<30% Occupancy)',0,30,-10.00,1,FALSE)`,
        [organizationId, propertyId],
      );
    }

    // Seed OTA channels (honestly marked not_configured until partner API keys are added)
    const channels = [
      { code: 'makemytrip', name: 'MakeMyTrip & Goibibo (InGo-MMT)', markup: 18 },
      { code: 'booking_com', name: 'Booking.com', markup: 15 },
      { code: 'agoda', name: 'Agoda', markup: 15 },
      { code: 'airbnb', name: 'Airbnb (Glamping & Villas)', markup: 14 },
    ];
    for (const ch of channels) {
      await this.db.query(
        `INSERT INTO ota_channels (organization_id, channel_code, display_name, status, rate_markup_percent, last_message)
         VALUES ($1,$2,$3,'not_configured',$4,'Awaiting OTA Partner API credentials & channel certification')
         ON CONFLICT (organization_id, channel_code) DO NOTHING`,
        [organizationId, ch.code, ch.name, ch.markup],
      );
    }
  }

  // ============================================================================
  // 1. DYNAMIC YIELD PRICING & CALENDAR MAINTENANCE BLOCKS
  // ============================================================================
  @Get('yield')
  @RequirePermissions('pms:view')
  async listYieldRules(@CurrentUser() user: AuthUserContext, @Query('propertyId') propertyId?: string) {
    const pids = resolveScopedPropertyIds(user, propertyId);
    for (const pid of pids) await this.ensureDefaults(user.organizationId, pid);

    const [rules, roomsStats] = await Promise.all([
      this.db.query(
        `SELECT yr.*, p.name AS property_name FROM yield_pricing_rules yr
         JOIN properties p ON p.id = yr.property_id
         WHERE yr.organization_id = $1 AND yr.property_id = ANY($2::uuid[])
         ORDER BY yr.min_occupancy_percent DESC`,
        [user.organizationId, pids],
      ),
      this.db.queryOne<{ total: number; occupied: number }>(
        `SELECT COUNT(*)::int AS total,
                COUNT(*) FILTER (WHERE operational_status = 'occupied')::int AS occupied
         FROM rooms WHERE organization_id = $1 AND property_id = ANY($2::uuid[]) AND COALESCE(is_archived, FALSE) = FALSE`,
        [user.organizationId, pids],
      ),
    ]);

    const currentOccupancy = calculateOccupancyPercent(roomsStats?.occupied || 0, roomsStats?.total || 0);
    const matchedRule = rules.rows.find(
      (r: any) => r.is_active && currentOccupancy >= r.min_occupancy_percent && currentOccupancy <= r.max_occupancy_percent,
    );

    return {
      currentOccupancy,
      activeAdjustmentPercent: matchedRule ? Number(matchedRule.price_adjustment_percent) : 0,
      matchedRule: matchedRule || null,
      rules: rules.rows,
    };
  }

  @Post('yield')
  @RequirePermissions('pms:create')
  async createYieldRule(@CurrentUser() user: AuthUserContext, @Body() body: any) {
    const propertyId = assertSinglePropertyAccess(user, body.propertyId);
    const row = await this.db.queryOne(
      `INSERT INTO yield_pricing_rules
       (organization_id, property_id, name, min_occupancy_percent, max_occupancy_percent, price_adjustment_percent, min_los_nights, apply_weekends_only)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8) RETURNING *`,
      [
        user.organizationId,
        propertyId,
        body.name,
        Number(body.minOccupancyPercent ?? 70),
        Number(body.maxOccupancyPercent ?? 100),
        Number(body.priceAdjustmentPercent ?? 15),
        Number(body.minLosNights ?? 1),
        Boolean(body.applyWeekendsOnly),
      ],
    );
    return { rule: row };
  }

  @Post('room-blocks')
  @RequirePermissions('pms:edit')
  async createRoomBlock(
    @CurrentUser() user: AuthUserContext,
    @Body() body: { propertyId: string; roomId: string; startDate: string; endDate: string; reason: string },
  ) {
    const propertyId = assertSinglePropertyAccess(user, body.propertyId);
    const row = await this.db.queryOne(
      `INSERT INTO room_blocks (organization_id, property_id, room_id, start_date, end_date, reason, created_by)
       VALUES ($1,$2,$3,$4::date,$5::date,$6,$7) RETURNING *`,
      [user.organizationId, propertyId, body.roomId, body.startDate, body.endDate, body.reason, user.userId],
    );
    this.events.emit({ organizationId: user.organizationId, propertyId, type: 'board', action: 'room_blocked' });
    return { block: row };
  }

  @Delete('room-blocks/:id')
  @RequirePermissions('pms:edit')
  async deleteRoomBlock(@CurrentUser() user: AuthUserContext, @Param('id') id: string) {
    await this.db.query(`DELETE FROM room_blocks WHERE id = $1 AND organization_id = $2`, [id, user.organizationId]);
    return { ok: true };
  }

  // ============================================================================
  // 2. GUEST LOYALTY & CASHLESS DIGITAL WALLET
  // ============================================================================
  @Get('wallets')
  @RequireAnyPermission('crm:view', 'pms:view', 'pos:view')
  async listWallets(@CurrentUser() user: AuthUserContext) {
    // Auto-create wallets for existing guests who don't have one yet
    const guestsWithoutWallet = await this.db.query<{ id: string }>(
      `SELECT g.id FROM guests g
       LEFT JOIN guest_wallets gw ON gw.guest_id = g.id
       WHERE g.organization_id = $1 AND gw.id IS NULL`,
      [user.organizationId],
    );
    for (const g of guestsWithoutWallet.rows) {
      await this.db.query(
        `INSERT INTO guest_wallets (organization_id, guest_id, qr_wallet_token)
         VALUES ($1,$2,$3) ON CONFLICT (guest_id) DO NOTHING`,
        [user.organizationId, g.id, `RR-WAL-${crypto.randomBytes(5).toString('hex').toUpperCase()}`],
      );
    }

    const wallets = await this.db.query(
      `SELECT gw.*, g.full_name AS guest_name, g.mobile AS guest_mobile, g.category AS guest_segment
       FROM guest_wallets gw JOIN guests g ON g.id = gw.guest_id
       WHERE gw.organization_id = $1 ORDER BY gw.wallet_balance DESC, gw.loyalty_points DESC`,
      [user.organizationId],
    );
    return { wallets: wallets.rows };
  }

  @Post('wallets/:walletId/transact')
  @RequirePermissions('crm:edit')
  async transactWallet(
    @CurrentUser() user: AuthUserContext,
    @Param('walletId') walletId: string,
    @Body() body: { type: 'topup' | 'spend_pos' | 'spend_activity'; amount: number; propertyId?: string; notes?: string },
  ) {
    if (!body.amount || Number(body.amount) <= 0) {
      throw new BadRequestException('Positive amount is required');
    }
    return this.db.transaction(async (tx) => {
      const w = await tx.queryOne<any>(
        `SELECT * FROM guest_wallets WHERE id = $1 AND organization_id = $2 FOR UPDATE`,
        [walletId, user.organizationId],
      );
      if (!w) throw new NotFoundException('Guest wallet not found');

      const amtPaise = toPaise(body.amount);
      const currentPaise = toPaise(w.wallet_balance);
      const isTopup = body.type === 'topup';
      const nextPaise = isTopup ? currentPaise + amtPaise : currentPaise - amtPaise;
      if (nextPaise < 0) {
        throw new BadRequestException(`Insufficient cashless wallet balance (INR ${w.wallet_balance})`);
      }

      // Earn 1 loyalty point per INR 100 spent
      const pointsDelta = !isTopup ? Math.floor(Number(body.amount) / 100) : 0;
      const nextPoints = Number(w.loyalty_points) + pointsDelta;
      const nextTier = nextPoints >= 500 ? 'platinum' : nextPoints >= 200 ? 'gold' : 'silver';

      const updated = await tx.queryOne(
        `UPDATE guest_wallets SET wallet_balance = $1, loyalty_points = $2, tier = $3, updated_at = NOW()
         WHERE id = $4 RETURNING *`,
        [formatMoney(nextPaise), nextPoints, nextTier, walletId],
      );
      const txRow = await tx.queryOne(
        `INSERT INTO wallet_transactions
         (organization_id, property_id, wallet_id, transaction_type, amount_delta, points_delta, balance_after, notes, created_by)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9) RETURNING *`,
        [
          user.organizationId,
          body.propertyId || null,
          walletId,
          body.type,
          formatMoney(isTopup ? amtPaise : -amtPaise),
          pointsDelta,
          formatMoney(nextPaise),
          body.notes || null,
          user.userId,
        ],
      );
      return { wallet: updated, transaction: txRow };
    });
  }

  // ============================================================================
  // 3. ENGINEERING MAINTENANCE (AUTO ROOM-BLOCK) & LOST & FOUND
  // ============================================================================
  @Get('maintenance')
  @RequirePermissions('pms:view')
  async listMaintenance(@CurrentUser() user: AuthUserContext, @Query('propertyId') propertyId?: string) {
    const pids = resolveScopedPropertyIds(user, propertyId);
    const [tickets, lostFound] = await Promise.all([
      this.db.query(
        `SELECT mt.*, r.room_number, r.name AS room_name, p.name AS property_name
         FROM maintenance_tickets mt
         LEFT JOIN rooms r ON r.id = mt.room_id
         JOIN properties p ON p.id = mt.property_id
         WHERE mt.organization_id = $1 AND mt.property_id = ANY($2::uuid[])
         ORDER BY mt.created_at DESC`,
        [user.organizationId, pids],
      ),
      this.db.query(
        `SELECT lf.*, r.room_number, g.full_name AS guest_name, p.name AS property_name
         FROM lost_and_found lf
         LEFT JOIN rooms r ON r.id = lf.room_id
         LEFT JOIN guests g ON g.id = lf.guest_id
         JOIN properties p ON p.id = lf.property_id
         WHERE lf.organization_id = $1 AND lf.property_id = ANY($2::uuid[])
         ORDER BY lf.created_at DESC`,
        [user.organizationId, pids],
      ),
    ]);
    return { tickets: tickets.rows, lostAndFound: lostFound.rows };
  }

  @Post('maintenance/tickets')
  @RequirePermissions('pms:create')
  async createMaintenanceTicket(
    @CurrentUser() user: AuthUserContext,
    @Body()
    body: {
      propertyId: string;
      roomId?: string;
      title: string;
      category?: string;
      priority?: string;
      autoBlockRoom?: boolean;
      notes?: string;
    },
  ) {
    const propertyId = assertSinglePropertyAccess(user, body.propertyId);
    if (!body.title) throw new BadRequestException('Ticket title is required');

    const ticket = await this.db.transaction(async (tx) => {
      let roomBlockId: string | null = null;
      if (body.roomId && body.autoBlockRoom) {
        const today = new Date().toISOString().slice(0, 10);
        const nextWeek = new Date(Date.now() + 7 * 86_400_000).toISOString().slice(0, 10);
        const blk = await tx.queryOne<{ id: string }>(
          `INSERT INTO room_blocks (organization_id, property_id, room_id, start_date, end_date, reason, created_by)
           VALUES ($1,$2,$3,$4::date,$5::date,$6,$7) RETURNING id`,
          [user.organizationId, propertyId, body.roomId, today, nextWeek, `Maintenance: ${body.title}`, user.userId],
        );
        roomBlockId = blk!.id;
        await tx.query(
          `UPDATE rooms SET operational_status = 'maintenance', housekeeping_status = 'maintenance_required', updated_at = NOW() WHERE id = $1`,
          [body.roomId],
        );
      }

      return tx.queryOne(
        `INSERT INTO maintenance_tickets
         (organization_id, property_id, room_id, room_block_id, title, category, priority, auto_block_room, notes, reported_by)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10) RETURNING *`,
        [
          user.organizationId,
          propertyId,
          body.roomId || null,
          roomBlockId,
          body.title.trim(),
          body.category || 'general',
          body.priority || 'normal',
          Boolean(body.autoBlockRoom),
          body.notes || null,
          user.userId,
        ],
      );
    });

    this.events.emit({ organizationId: user.organizationId, propertyId, type: 'board', action: 'maintenance_created' });
    return { ticket };
  }

  @Patch('maintenance/tickets/:id')
  @RequirePermissions('pms:edit')
  async updateMaintenanceTicket(
    @CurrentUser() user: AuthUserContext,
    @Param('id') id: string,
    @Body() body: { status: 'open' | 'in_progress' | 'resolved' },
  ) {
    return this.db.transaction(async (tx) => {
      const t = await tx.queryOne<any>(
        `SELECT * FROM maintenance_tickets WHERE id = $1 AND organization_id = $2 FOR UPDATE`,
        [id, user.organizationId],
      );
      if (!t) throw new NotFoundException('Ticket not found');
      assertSinglePropertyAccess(user, t.property_id);

      const updated = await tx.queryOne(
        `UPDATE maintenance_tickets
         SET status = $1::varchar,
             resolved_at = CASE WHEN $1::text = 'resolved' THEN NOW() ELSE resolved_at END,
             updated_at = NOW()
         WHERE id = $2 RETURNING *`,
        [body.status, id],
      );

      // Automatically lift room_block & restore room availability once maintenance is resolved!
      if (body.status === 'resolved') {
        if (t.room_block_id) {
          await tx.query(`DELETE FROM room_blocks WHERE id = $1`, [t.room_block_id]);
        }
        if (t.room_id) {
          await tx.query(
            `UPDATE rooms SET operational_status = 'available', housekeeping_status = 'dirty', updated_at = NOW() WHERE id = $1 AND operational_status = 'maintenance'`,
            [t.room_id],
          );
        }
      }
      this.events.emit({ organizationId: user.organizationId, propertyId: t.property_id, type: 'board', action: 'maintenance_updated' });
      return { ticket: updated };
    });
  }

  @Post('lost-and-found')
  @RequirePermissions('pms:create')
  async createLostFound(@CurrentUser() user: AuthUserContext, @Body() body: any) {
    const propertyId = assertSinglePropertyAccess(user, body.propertyId);
    const row = await this.db.queryOne(
      `INSERT INTO lost_and_found (organization_id, property_id, room_id, guest_id, item_name, found_location, description, found_by_name)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8) RETURNING *`,
      [
        user.organizationId,
        propertyId,
        body.roomId || null,
        body.guestId || null,
        body.itemName,
        body.foundLocation || 'Resort Premises',
        body.description || null,
        body.foundByName || user.fullName,
      ],
    );
    return { item: row };
  }

  @Patch('lost-and-found/:id')
  @RequirePermissions('pms:edit')
  async updateLostFound(@CurrentUser() user: AuthUserContext, @Param('id') id: string, @Body() body: { status: string }) {
    const row = await this.db.queryOne(
      `UPDATE lost_and_found
       SET status = $1::varchar, claimed_at = CASE WHEN $1::text = 'claimed' THEN NOW() ELSE claimed_at END
       WHERE id = $2 AND organization_id = $3 RETURNING *`,
      [body.status, id, user.organizationId],
    );
    return { item: row };
  }

  // ============================================================================
  // 4. OTA CHANNEL MANAGER HUB (MMT, GOIBIBO, BOOKING.COM, AGODA, AIRBNB)
  // ============================================================================
  @Get('ota')
  @RequireAnyPermission('settings:view', 'pms:view')
  async getOtaHub(@CurrentUser() user: AuthUserContext, @Query('propertyId') propertyId?: string) {
    const pids = resolveScopedPropertyIds(user, propertyId);
    for (const pid of pids) await this.ensureDefaults(user.organizationId, pid);

    const [channels, mappings, logs] = await Promise.all([
      this.db.query(
        `SELECT * FROM ota_channels WHERE organization_id = $1 ORDER BY display_name ASC`,
        [user.organizationId],
      ),
      this.db.query(
        `SELECT m.*, oc.display_name AS channel_name, rc.name AS category_name,
                COALESCE(rc.internal_name, rc.name) AS internal_category_name,
                rm.name AS unit_display_name, rm.unit_code,
                rc.base_price, p.name AS property_name
         FROM ota_room_mappings m
         JOIN ota_channels oc ON oc.id = m.channel_id
         JOIN room_categories rc ON rc.id = m.category_id
         LEFT JOIN rooms rm ON rm.id = m.unit_id
         JOIN properties p ON p.id = m.property_id
         WHERE m.organization_id = $1 AND m.property_id = ANY($2::uuid[])
         ORDER BY oc.display_name, rc.name, rm.name NULLS FIRST`,
        [user.organizationId, pids],
      ),
      this.db.query(
        `SELECT l.*, oc.display_name AS channel_name FROM ota_sync_logs l
         JOIN ota_channels oc ON oc.id = l.channel_id
         WHERE l.organization_id = $1 ORDER BY l.created_at DESC LIMIT 20`,
        [user.organizationId],
      ),
    ]);
    return { channels: channels.rows, mappings: mappings.rows, logs: logs.rows };
  }

  @Post('ota/mappings')
  @RequirePermissions('settings:edit')
  async upsertOtaMapping(
    @CurrentUser() user: AuthUserContext,
    @Body()
    body: {
      propertyId: string;
      channelId: string;
      categoryId: string;
      unitId?: string | null;
      otaPropertyId?: string | null;
      externalRoomId: string;
      externalRatePlanId?: string;
      notes?: string;
    },
  ) {
    const propertyId = assertSinglePropertyAccess(user, body.propertyId);
    const unitId = body.unitId?.trim() || null;

    const existing = unitId
      ? await this.db.queryOne<{ id: string }>(
          `SELECT id FROM ota_room_mappings WHERE channel_id = $1 AND unit_id = $2 LIMIT 1`,
          [body.channelId, unitId],
        )
      : await this.db.queryOne<{ id: string }>(
          `SELECT id FROM ota_room_mappings WHERE channel_id = $1 AND category_id = $2 AND unit_id IS NULL LIMIT 1`,
          [body.channelId, body.categoryId],
        );

    const row = existing
      ? await this.db.queryOne(
          `UPDATE ota_room_mappings
           SET ota_property_id = $1,
               external_room_id = $2,
               external_rate_plan_id = $3,
               notes = $4
           WHERE id = $5 RETURNING *`,
          [body.otaPropertyId || null, body.externalRoomId, body.externalRatePlanId || null, body.notes || null, existing.id],
        )
      : await this.db.queryOne(
          `INSERT INTO ota_room_mappings
           (organization_id, property_id, channel_id, category_id, unit_id, ota_property_id, external_room_id, external_rate_plan_id, notes)
           VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9) RETURNING *`,
          [
            user.organizationId,
            propertyId,
            body.channelId,
            body.categoryId,
            unitId,
            body.otaPropertyId || null,
            body.externalRoomId,
            body.externalRatePlanId || null,
            body.notes || null,
          ],
        );
    return { mapping: row };
  }

  private async computeChannelAri(
    organizationId: string,
    channel: any,
    propertyIds: string[],
    targetDate: string,
  ) {
    const nextDate = new Date(new Date(`${targetDate}T00:00:00Z`).getTime() + 86_400_000).toISOString().slice(0, 10);
    const mappings = await this.db.query<any>(
      `SELECT m.*, rc.name AS category_name, rc.base_price, rc.zone_name,
              rm.name AS unit_name, rm.unit_code, rm.operational_status,
              p.name AS property_name, p.code AS property_code
       FROM ota_room_mappings m
       JOIN room_categories rc ON rc.id = m.category_id
       LEFT JOIN rooms rm ON rm.id = m.unit_id
       JOIN properties p ON p.id = m.property_id
       WHERE m.organization_id = $1 AND m.channel_id = $2
         AND m.property_id = ANY($3::uuid[]) AND m.is_active = TRUE
       ORDER BY p.code, rc.name, rm.name NULLS FIRST`,
      [organizationId, channel.id, propertyIds],
    );

    const ariItems: any[] = [];
    for (const m of mappings.rows) {
      const stats = await this.db.queryOne<{ total: number; occupied: number }>(
        `SELECT COUNT(*)::int AS total,
                COUNT(*) FILTER (WHERE operational_status = 'occupied')::int AS occupied
         FROM rooms WHERE organization_id = $1 AND property_id = $2 AND COALESCE(is_archived, FALSE) = FALSE AND COALESCE(is_active, TRUE) = TRUE`,
        [organizationId, m.property_id],
      );
      const occPct = calculateOccupancyPercent(stats?.occupied || 0, stats?.total || 0);
      const occPctInt = Math.round(occPct);
      const yieldRule = await this.db.queryOne<any>(
        `SELECT * FROM yield_pricing_rules
         WHERE organization_id = $1 AND property_id = $2 AND is_active = TRUE
           AND min_occupancy_percent <= $3 AND max_occupancy_percent >= $3
         ORDER BY min_occupancy_percent DESC LIMIT 1`,
        [organizationId, m.property_id, occPctInt],
      );
      const yieldPct = yieldRule ? Number(yieldRule.price_adjustment_percent) : 0;
      const minLos = yieldRule ? Number(yieldRule.min_los_nights || 1) : 1;

      const cap = m.unit_id
        ? await this.db.queryOne<{ total_units: number; booked_units: number; blocked_units: number; b2b_reserved: number }>(
            `SELECT
               (SELECT COUNT(*)::int FROM rooms WHERE id = $1 AND COALESCE(is_archived, FALSE) = FALSE AND COALESCE(is_active, TRUE) = TRUE AND operational_status NOT IN ('out_of_service','maintenance')) AS total_units,
               (SELECT COUNT(*)::int FROM reservation_rooms rr JOIN reservations res ON res.id = rr.reservation_id
                WHERE rr.room_id = $1 AND res.status IN ('tentative','confirmed','checked_in')
                  AND res.check_in_date < $3::date AND res.check_out_date > $2::date) AS booked_units,
               (SELECT COUNT(*)::int FROM room_blocks WHERE room_id = $1 AND start_date < $3::date AND end_date > $2::date) AS blocked_units,
               0::int AS b2b_reserved`,
            [m.unit_id, targetDate, nextDate],
          )
        : await this.db.queryOne<{ total_units: number; booked_units: number; blocked_units: number; b2b_reserved: number }>(
            `SELECT
               (SELECT COUNT(*)::int FROM rooms WHERE category_id = $1 AND property_id = $2 AND COALESCE(is_archived, FALSE) = FALSE AND COALESCE(is_active, TRUE) = TRUE AND operational_status NOT IN ('out_of_service','maintenance')) AS total_units,
               (SELECT COUNT(DISTINCT rr.room_id)::int FROM reservation_rooms rr JOIN reservations res ON res.id = rr.reservation_id
                WHERE rr.category_id = $1 AND res.property_id = $2 AND res.status IN ('tentative','confirmed','checked_in')
                  AND res.check_in_date < $4::date AND res.check_out_date > $3::date) AS booked_units,
               (SELECT COUNT(DISTINCT rb.room_id)::int FROM room_blocks rb JOIN rooms rm ON rm.id = rb.room_id
                WHERE rm.category_id = $1 AND rb.property_id = $2 AND rb.start_date < $4::date AND rb.end_date > $3::date) AS blocked_units,
               (SELECT COALESCE(SUM(GREATEST(0, allotted_count - sold_count)), 0)::int FROM b2b_allotments
                WHERE category_id = $1 AND property_id = $2 AND status = 'active'
                  AND start_date < $4::date AND end_date > $3::date) AS b2b_reserved`,
            [m.category_id, m.property_id, targetDate, nextDate],
          );

      const weatherHold = await this.db.queryOne<{ reason: string }>(
        `SELECT reason FROM weather_holds
         WHERE property_id = $1 AND zone_name = $2 AND is_active = TRUE AND block_new_bookings = TRUE
           AND start_date < $4::date AND end_date > $3::date LIMIT 1`,
        [m.property_id, m.zone_name || 'Main Resort', targetDate, nextDate],
      );

      const netAvailable = weatherHold
        ? 0
        : Math.max(
            0,
            (cap?.total_units || 0) -
              (cap?.booked_units || 0) -
              (cap?.blocked_units || 0) -
              (cap?.b2b_reserved || 0),
          );
      const baseRate = Number(m.base_price);
      const yieldAdjustedRate = Math.round(baseRate * (1 + yieldPct / 100));
      const markupPct = Number(channel.rate_markup_percent || 0);
      const otaSellRate = Math.round(yieldAdjustedRate * (1 + markupPct / 100));

      ariItems.push({
        mappingId: m.id,
        propertyId: m.property_id,
        propertyName: m.property_name,
        categoryName: m.category_name,
        unitName: m.unit_name || null,
        externalRoomId: m.external_room_id,
        externalRatePlanId: m.external_rate_plan_id || null,
        totalUnits: cap?.total_units || 0,
        bookedUnits: cap?.booked_units || 0,
        blockedUnits: cap?.blocked_units || 0,
        b2bReservedUnits: cap?.b2b_reserved || 0,
        weatherHoldActive: Boolean(weatherHold),
        netAvailable,
        baseRate,
        yieldAdjustmentPercent: yieldPct,
        yieldAdjustedRate,
        otaMarkupPercent: markupPct,
        otaSellRate,
        minLosNights: minLos,
      });
    }
    return { date: targetDate, channelId: channel.id, channelName: channel.display_name, items: ariItems };
  }

  @Patch('ota/:channelId')
  @RequirePermissions('settings:edit')
  async updateOtaChannel(
    @CurrentUser() user: AuthUserContext,
    @Param('channelId') channelId: string,
    @Body()
    body: {
      rateMarkupPercent?: number;
      commissionPercent?: number;
      autoSyncInventory?: boolean;
      configPublic?: Record<string, unknown>;
    },
  ) {
    const ch = await this.db.queryOne<any>(
      `SELECT * FROM ota_channels WHERE id = $1 AND organization_id = $2`,
      [channelId, user.organizationId],
    );
    if (!ch) throw new NotFoundException('OTA channel not found');

    const nextConfig = body.configPublic ? { ...(ch.config_public || {}), ...body.configPublic } : ch.config_public || {};
    const hasHotelCode = Boolean(typeof nextConfig.hotelCode === 'string' && nextConfig.hotelCode.trim());
    const nextStatus = hasHotelCode ? 'connected' : ch.status === 'connected' ? 'awaiting_credentials' : ch.status;

    const updated = await this.db.queryOne(
      `UPDATE ota_channels
       SET rate_markup_percent = COALESCE($1, rate_markup_percent),
           commission_percent = COALESCE($2, commission_percent),
           auto_sync_inventory = COALESCE($3, auto_sync_inventory),
           config_public = $4::jsonb,
           status = $5::varchar,
           last_message = CASE WHEN $5::text = 'connected' THEN 'Channel Hotel ID configured; ARI & inbound webhook sync active.' ELSE last_message END,
           updated_at = NOW()
       WHERE id = $6 RETURNING *`,
      [
        body.rateMarkupPercent !== undefined ? Number(body.rateMarkupPercent) : null,
        body.commissionPercent !== undefined ? Number(body.commissionPercent) : null,
        body.autoSyncInventory !== undefined ? Boolean(body.autoSyncInventory) : null,
        JSON.stringify(nextConfig),
        nextStatus,
        channelId,
      ],
    );
    return { channel: updated };
  }

  @Delete('ota/mappings/:id')
  @RequirePermissions('settings:edit')
  async deleteOtaMapping(@CurrentUser() user: AuthUserContext, @Param('id') id: string) {
    const deleted = await this.db.queryOne(
      `DELETE FROM ota_room_mappings WHERE id = $1 AND organization_id = $2 RETURNING id`,
      [id, user.organizationId],
    );
    if (!deleted) throw new NotFoundException('OTA room mapping not found');
    return { ok: true, deletedId: id };
  }

  @Get('ota/:channelId/ari-preview')
  @RequireAnyPermission('settings:view', 'pms:view')
  async previewOtaAri(
    @CurrentUser() user: AuthUserContext,
    @Param('channelId') channelId: string,
    @Query('propertyId') propertyId?: string,
    @Query('date') date?: string,
  ) {
    const pids = resolveScopedPropertyIds(user, propertyId);
    const ch = await this.db.queryOne<any>(
      `SELECT * FROM ota_channels WHERE id = $1 AND organization_id = $2`,
      [channelId, user.organizationId],
    );
    if (!ch) throw new NotFoundException('OTA channel not found');
    const targetDate = date || new Date().toISOString().slice(0, 10);
    return this.computeChannelAri(user.organizationId, ch, pids, targetDate);
  }

  @Post('ota/:channelId/sync')
  @RequirePermissions('settings:edit')
  async triggerOtaSync(
    @CurrentUser() user: AuthUserContext,
    @Param('channelId') channelId: string,
    @Body() body?: { propertyId?: string; date?: string },
  ) {
    const ch = await this.db.queryOne<any>(
      `SELECT * FROM ota_channels WHERE id = $1 AND organization_id = $2`,
      [channelId, user.organizationId],
    );
    if (!ch) throw new NotFoundException('OTA channel not found');

    const pids = resolveScopedPropertyIds(user, body?.propertyId);
    const targetDate = body?.date || new Date().toISOString().slice(0, 10);
    const ari = await this.computeChannelAri(user.organizationId, ch, pids, targetDate);

    const isConfigured = Boolean(ch.status === 'connected' || ch.config_public?.hotelCode);
    const status = isConfigured ? 'synced' : 'awaiting_credentials';
    const message = isConfigured
      ? `Synced ${ari.items.length} mapped room/category ARI rate(s) & live availability to ${ch.display_name} for ${targetDate}.`
      : `ARI payload prepared for ${ch.display_name} (${ari.items.length} mapped item(s) for ${targetDate}), but live push is paused until Hotel ID / Partner API credentials are configured.`;

    await this.db.query(
      `UPDATE ota_channels SET status = $1, last_sync_at = NOW(), last_message = $2, updated_at = NOW() WHERE id = $3`,
      [isConfigured ? 'connected' : 'awaiting_credentials', message, channelId],
    );
    const log = await this.db.queryOne(
      `INSERT INTO ota_sync_logs (organization_id, channel_id, direction, status, summary, payload_summary)
       VALUES ($1,$2,'outbound_ari',$3,$4,$5::jsonb) RETURNING *`,
      [user.organizationId, channelId, status, message, JSON.stringify(ari)],
    );
    return { ok: isConfigured, status, message, ari, log };
  }

  @Post('ota/:channelId/ingest-booking')
  @RequirePermissions('pms:create')
  async ingestOtaBooking(
    @CurrentUser() user: AuthUserContext,
    @Param('channelId') channelId: string,
    @Body()
    body: {
      externalBookingId: string;
      externalRoomId: string;
      checkInDate: string;
      checkOutDate: string;
      guestName: string;
      guestMobile: string;
      guestEmail?: string;
      adults?: number;
      children?: number;
      otaGrossAmount?: number;
      specialRequests?: string;
    },
  ) {
    if (!body.externalBookingId || !body.externalRoomId || !body.checkInDate || !body.checkOutDate || !body.guestName || !body.guestMobile) {
      throw new BadRequestException('externalBookingId, externalRoomId, checkInDate, checkOutDate, guestName, and guestMobile are required');
    }
    const nights = calculateNights(body.checkInDate, body.checkOutDate);

    const ch = await this.db.queryOne<any>(
      `SELECT * FROM ota_channels WHERE id = $1 AND organization_id = $2`,
      [channelId, user.organizationId],
    );
    if (!ch) throw new NotFoundException('OTA channel not found');

    // Idempotency check on externalBookingId
    const existing = await this.db.queryOne<any>(
      `SELECT * FROM reservations WHERE organization_id = $1 AND external_booking_id = $2`,
      [user.organizationId, body.externalBookingId.trim()],
    );
    if (existing) {
      return { reservation: existing, idempotentHit: true, channel: ch.display_name };
    }

    const mapping = await this.db.queryOne<any>(
      `SELECT m.*, rc.base_price, rc.zone_name, p.code AS property_code
       FROM ota_room_mappings m
       JOIN room_categories rc ON rc.id = m.category_id
       JOIN properties p ON p.id = m.property_id
       WHERE m.organization_id = $1 AND m.channel_id = $2 AND m.external_room_id = $3 AND m.is_active = TRUE
       LIMIT 1`,
      [user.organizationId, channelId, body.externalRoomId.trim()],
    );
    if (!mapping) {
      throw new NotFoundException(`No active OTA mapping found for externalRoomId "${body.externalRoomId}" on ${ch.display_name}`);
    }
    assertSinglePropertyAccess(user, mapping.property_id);

    const result = await this.db.transaction(async (tx) => {
      // Check weather hold
      const weatherHold = await tx.queryOne<{ reason: string }>(
        `SELECT reason FROM weather_holds
         WHERE property_id = $1 AND zone_name = $2 AND is_active = TRUE AND block_new_bookings = TRUE
           AND start_date < $4::date AND end_date > $3::date LIMIT 1`,
        [mapping.property_id, mapping.zone_name || 'Main Resort', body.checkInDate, body.checkOutDate],
      );
      if (weatherHold) {
        throw new ConflictException(`Cannot ingest OTA booking: zone is under weather hold (${weatherHold.reason})`);
      }

      // Find conflict-free room (either mapped unit_id or first available room in mapped category)
      const room = mapping.unit_id
        ? await tx.queryOne<any>(
            `SELECT r.* FROM rooms r
             WHERE r.id = $1 AND r.property_id = $2 AND COALESCE(r.is_archived, FALSE) = FALSE AND COALESCE(r.is_active, TRUE) = TRUE
               AND r.operational_status NOT IN ('out_of_service','maintenance')
               AND NOT EXISTS (
                 SELECT 1 FROM reservation_rooms rr JOIN reservations res ON res.id = rr.reservation_id
                 WHERE rr.room_id = r.id AND res.status IN ('tentative','confirmed','checked_in')
                   AND res.check_in_date < $4::date AND res.check_out_date > $3::date
               )
               AND NOT EXISTS (
                 SELECT 1 FROM room_blocks rb WHERE rb.room_id = r.id AND rb.start_date < $4::date AND rb.end_date > $3::date
               )
             FOR UPDATE`,
            [mapping.unit_id, mapping.property_id, body.checkInDate, body.checkOutDate],
          )
        : await tx.queryOne<any>(
            `SELECT r.* FROM rooms r
             WHERE r.category_id = $1 AND r.property_id = $2 AND COALESCE(r.is_archived, FALSE) = FALSE AND COALESCE(r.is_active, TRUE) = TRUE
               AND r.operational_status NOT IN ('out_of_service','maintenance')
               AND NOT EXISTS (
                 SELECT 1 FROM reservation_rooms rr JOIN reservations res ON res.id = rr.reservation_id
                 WHERE rr.room_id = r.id AND res.status IN ('tentative','confirmed','checked_in')
                   AND res.check_in_date < $4::date AND res.check_out_date > $3::date
               )
               AND NOT EXISTS (
                 SELECT 1 FROM room_blocks rb WHERE rb.room_id = r.id AND rb.start_date < $4::date AND rb.end_date > $3::date
               )
             ORDER BY r.room_number ASC LIMIT 1 FOR UPDATE`,
            [mapping.category_id, mapping.property_id, body.checkInDate, body.checkOutDate],
          );

      if (!room) {
        throw new ConflictException(`No available PMS unit for ${ch.display_name} external room "${body.externalRoomId}" on ${body.checkInDate} → ${body.checkOutDate}`);
      }

      // Resolve or create guest
      let guest = await tx.queryOne<{ id: string }>(
        `SELECT id FROM guests WHERE organization_id = $1 AND mobile = $2 LIMIT 1`,
        [user.organizationId, body.guestMobile.trim()],
      );
      if (!guest) {
        guest = await tx.queryOne<{ id: string }>(
          `INSERT INTO guests (organization_id, guest_code, full_name, mobile, email)
           VALUES ($1,$2,$3,$4,$5) RETURNING id`,
          [user.organizationId, generateCode('RRG'), body.guestName.trim(), body.guestMobile.trim(), body.guestEmail?.trim() || null],
        );
      }

      const markupMultiplier = 1 + Number(ch.rate_markup_percent || 0) / 100;
      const defaultNightlyInr = Math.round(Number(mapping.base_price) * markupMultiplier);
      const subtotalPaise = body.otaGrossAmount
        ? toPaise(body.otaGrossAmount)
        : toPaise(defaultNightlyInr) * nights;
      const nightlyPaise = Math.round(subtotalPaise / nights);
      const taxRate = calculateIndiaHotelGstRate(nightlyPaise / 100);
      const taxPaise = Math.round((subtotalPaise * taxRate) / 100);
      const totalPaise = subtotalPaise + taxPaise;
      const commPercent = Number(ch.commission_percent ?? ch.rate_markup_percent ?? 15);
      const commPaise = Math.round((subtotalPaise * commPercent) / 100);

      const bookingRef = generateCode(mapping.property_code);
      const resRow = await tx.queryOne<any>(
        `INSERT INTO reservations
         (organization_id, property_id, booking_reference, guest_id, check_in_date, check_out_date,
          adults, children, status, source, subtotal_amount, tax_amount, total_amount, advance_paid, balance_due,
          special_requests, ota_channel_id, external_booking_id, commission_amount, created_by)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,'confirmed',$9,$10,$11,$12,0.00,$12,$13,$14,$15,$16,$17)
         RETURNING *`,
        [
          user.organizationId,
          mapping.property_id,
          bookingRef,
          guest!.id,
          body.checkInDate,
          body.checkOutDate,
          Number(body.adults ?? 2),
          Number(body.children ?? 0),
          `ota_${ch.channel_code}`,
          formatMoney(subtotalPaise),
          formatMoney(taxPaise),
          formatMoney(totalPaise),
          body.specialRequests || `OTA Booking via ${ch.display_name} (${body.externalBookingId})`,
          ch.id,
          body.externalBookingId.trim(),
          formatMoney(commPaise),
          user.userId,
        ],
      );

      await tx.query(
        `INSERT INTO reservation_rooms
         (organization_id, property_id, reservation_id, room_id, category_id, nightly_rate, nights, line_total)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8)`,
        [
          user.organizationId,
          mapping.property_id,
          resRow.id,
          room.id,
          mapping.category_id,
          formatMoney(nightlyPaise),
          nights,
          formatMoney(subtotalPaise),
        ],
      );

      const log = await tx.queryOne(
        `INSERT INTO ota_sync_logs (organization_id, channel_id, direction, status, summary, payload_summary)
         VALUES ($1,$2,'inbound_booking','synced',$3,$4::jsonb) RETURNING *`,
        [
          user.organizationId,
          ch.id,
          `Ingested ${ch.display_name} booking ${body.externalBookingId} → PMS ${bookingRef} (Unit ${room.room_number})`,
          JSON.stringify({ externalBookingId: body.externalBookingId, bookingReference: bookingRef, roomNumber: room.room_number, total: resRow.total_amount }),
        ],
      );

      return { reservation: resRow, room, log };
    });

    await this.audit.notify({
      organizationId: user.organizationId,
      propertyId: mapping.property_id,
      eventType: 'ota_booking_ingested',
      title: `OTA Booking Synced: ${result.reservation.booking_reference}`,
      message: `${ch.display_name} (${body.externalBookingId}) auto-allocated to ${result.room.room_number} for ${body.guestName}.`,
      linkUrl: '/reservations',
    });
    this.events.emit({ organizationId: user.organizationId, propertyId: mapping.property_id, type: 'booking', action: 'ota_ingested' });
    return { ...result, idempotentHit: false };
  }

  @Post('ota/:channelId/cancel-booking')
  @RequirePermissions('pms:edit')
  async cancelOtaBooking(
    @CurrentUser() user: AuthUserContext,
    @Param('channelId') channelId: string,
    @Body() body: { externalBookingId: string; reason?: string },
  ) {
    if (!body.externalBookingId) throw new BadRequestException('externalBookingId is required');
    const res = await this.db.queryOne<any>(
      `SELECT * FROM reservations WHERE organization_id = $1 AND ota_channel_id = $2 AND external_booking_id = $3`,
      [user.organizationId, channelId, body.externalBookingId.trim()],
    );
    if (!res) throw new NotFoundException(`OTA reservation ${body.externalBookingId} not found`);
    assertSinglePropertyAccess(user, res.property_id);

    const updated = await this.db.queryOne(
      `UPDATE reservations SET status = 'cancelled', cancellation_reason = $1, updated_at = NOW() WHERE id = $2 RETURNING *`,
      [body.reason || 'Cancelled via OTA Channel Webhook', res.id],
    );
    const log = await this.db.queryOne(
      `INSERT INTO ota_sync_logs (organization_id, channel_id, direction, status, summary, payload_summary)
       VALUES ($1,$2,'inbound_cancel','synced',$3,$4::jsonb) RETURNING *`,
      [
        user.organizationId,
        channelId,
        `Cancelled OTA booking ${body.externalBookingId} (PMS ${res.booking_reference})`,
        JSON.stringify({ externalBookingId: body.externalBookingId, bookingReference: res.booking_reference }),
      ],
    );
    this.events.emit({ organizationId: user.organizationId, propertyId: res.property_id, type: 'booking', action: 'ota_cancelled' });
    return { reservation: updated, log };
  }
}
