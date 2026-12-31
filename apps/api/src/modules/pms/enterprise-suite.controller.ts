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
  NotFoundException,
} from '@nestjs/common';
import { ApiTags, ApiBearerAuth } from '@nestjs/swagger';
import * as crypto from 'crypto';
import { DatabaseService } from '../../core/database.service';
import { AuditService } from '../../core/audit.service';
import { EventsService } from '../../core/events.service';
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
import { toPaise, formatMoney, calculateOccupancyPercent } from '@rentcot/shared';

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

  @Post('ota/:channelId/sync')
  @RequirePermissions('settings:edit')
  async triggerOtaSync(@CurrentUser() user: AuthUserContext, @Param('channelId') channelId: string) {
    const ch = await this.db.queryOne<any>(
      `SELECT * FROM ota_channels WHERE id = $1 AND organization_id = $2`,
      [channelId, user.organizationId],
    );
    if (!ch) throw new NotFoundException('OTA channel not found');

    // Honest status: never fake live OTA sync until real partner credentials are configured
    const message = `ARI payload prepared for ${ch.display_name}, but live push is paused (Status: Awaiting Partner API Credentials).`;
    await this.db.query(
      `UPDATE ota_channels SET status = 'awaiting_credentials', last_sync_at = NOW(), last_message = $1, updated_at = NOW() WHERE id = $2`,
      [message, channelId],
    );
    const log = await this.db.queryOne(
      `INSERT INTO ota_sync_logs (organization_id, channel_id, direction, status, summary)
       VALUES ($1,$2,'outbound_ari','awaiting_credentials',$3) RETURNING *`,
      [user.organizationId, channelId, message],
    );
    return { ok: false, status: 'awaiting_credentials', message, log };
  }
}
