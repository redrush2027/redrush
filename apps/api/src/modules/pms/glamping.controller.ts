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
import { DatabaseService } from '../../core/database.service';
import { AuditService } from '../../core/audit.service';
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
import { toPaise, formatMoney, calculateNights, calculateIndiaHotelGstRate } from '@rentcot/shared';

@ApiTags('Tent, Glamping & B2B Allotment Engine')
@Controller()
export class GlampingController {
  constructor(
    private readonly db: DatabaseService,
    private readonly audit: AuditService,
  ) {}

  private async ensureDefaults(organizationId: string, propertyId: string): Promise<void> {
    const existing = await this.db.queryOne<{ cnt: number }>(
      `SELECT COUNT(*)::int AS cnt FROM glamping_addons WHERE organization_id = $1 AND property_id = $2`,
      [organizationId, propertyId],
    );
    if ((existing?.cnt || 0) === 0) {
      await this.db.query(
        `UPDATE room_categories
         SET zone_name = CASE
               WHEN accommodation_type = 'tent' THEN 'Forest Glamping Zone'
               WHEN code = 'LLC' THEN 'Lakeside Zone'
               WHEN code = 'SPV' THEN 'Signature Villa Enclave'
               ELSE 'Adventure Arena'
             END,
             tent_setup_type = CASE WHEN accommodation_type = 'tent' THEN 'luxury_glamping' ELSE NULL END,
             weather_sensitive = CASE WHEN accommodation_type = 'tent' THEN TRUE ELSE FALSE END
         WHERE organization_id = $1`,
        [organizationId],
      );

      const defaults = [
        { name: 'Private Lakeside Bonfire & Marshmallows', cat: 'camping', price: 1200, unit: 'per_booking', tax: 18 },
        { name: 'Live Charcoal BBQ Grill Kit (Veg/Non-Veg)', cat: 'dining', price: 850, unit: 'per_person', tax: 5 },
        { name: 'Alpine Sleeping Bag & Lantern Pack', cat: 'gear', price: 450, unit: 'per_person', tax: 12 },
        { name: 'Sunrise Sarpanpally Kayak & Zipline Combo', cat: 'adventure', price: 1499, unit: 'per_person', tax: 18 },
      ];
      for (const d of defaults) {
        await this.db.query(
          `INSERT INTO glamping_addons (organization_id, property_id, name, category, price, pricing_unit, tax_rate_percent)
           VALUES ($1,$2,$3,$4,$5,$6,$7)`,
          [organizationId, propertyId, d.name, d.cat, d.price, d.unit, d.tax],
        );
      }
    }

    // Seed sample B2B Partners if none exist for org
    const partnerCnt = await this.db.queryOne<{ cnt: number }>(
      `SELECT COUNT(*)::int AS cnt FROM b2b_partners WHERE organization_id = $1`,
      [organizationId],
    );
    if ((partnerCnt?.cnt || 0) === 0) {
      await this.db.query(
        `INSERT INTO b2b_partners (organization_id, name, code, contact_name, phone, commission_percent)
         VALUES
         ($1,'Hyderabad Weekend Escapes','HWE','Rakesh Varma','+91 98490 10101',12.00),
         ($1,'Deccan Corporate Retreats','DCR','Meena Iyer','+91 98490 20202',10.00)`,
        [organizationId],
      );
    }
  }

  @Get('pms/glamping/overview')
  @UseGuards(JwtAuthGuard, PermissionsGuard)
  @RequirePermissions('pms:view')
  @ApiBearerAuth()
  async getOverview(@CurrentUser() user: AuthUserContext, @Query('propertyId') propertyId?: string) {
    const pids = resolveScopedPropertyIds(user, propertyId);
    for (const pid of pids) {
      await this.ensureDefaults(user.organizationId, pid);
    }

    const [units, categories, addons, weatherHolds, partners, allotments] = await Promise.all([
      this.db.query(
        `SELECT r.*, rc.name AS category_name, rc.accommodation_type, rc.base_price, rc.pricing_mode,
                rc.tent_setup_type, COALESCE(rc.zone_name, 'Main Resort') AS zone_name, rc.weather_sensitive,
                p.name AS property_name, p.code AS property_code
         FROM rooms r
         JOIN room_categories rc ON rc.id = r.category_id
         JOIN properties p ON p.id = r.property_id
         WHERE r.organization_id = $1 AND r.property_id = ANY($2::uuid[]) AND COALESCE(r.is_archived, FALSE) = FALSE
         ORDER BY rc.zone_name, r.is_temporary_event_tent DESC, r.room_number`,
        [user.organizationId, pids],
      ),
      this.db.query(
        `SELECT rc.*, p.name AS property_name FROM room_categories rc
         JOIN properties p ON p.id = rc.property_id
         WHERE rc.organization_id = $1 AND rc.property_id = ANY($2::uuid[])
         ORDER BY rc.accommodation_type, rc.name`,
        [user.organizationId, pids],
      ),
      this.db.query(
        `SELECT ga.*, p.name AS property_name FROM glamping_addons ga
         JOIN properties p ON p.id = ga.property_id
         WHERE ga.organization_id = $1 AND ga.property_id = ANY($2::uuid[]) AND ga.is_active = TRUE
         ORDER BY ga.category, ga.name`,
        [user.organizationId, pids],
      ),
      this.db.query(
        `SELECT wh.*, p.name AS property_name FROM weather_holds wh
         JOIN properties p ON p.id = wh.property_id
         WHERE wh.organization_id = $1 AND wh.property_id = ANY($2::uuid[]) AND wh.is_active = TRUE
         ORDER BY wh.start_date ASC`,
        [user.organizationId, pids],
      ),
      this.db.query(
        `SELECT bp.*,
                (SELECT COUNT(*)::int FROM reservations r WHERE r.b2b_partner_id = bp.id AND r.status NOT IN ('cancelled','no_show')) AS bookings_count,
                (SELECT COALESCE(SUM(r.total_amount), 0) FROM reservations r WHERE r.b2b_partner_id = bp.id AND r.status NOT IN ('cancelled','no_show')) AS gross_revenue,
                (SELECT COALESCE(SUM(r.commission_amount), 0) FROM reservations r WHERE r.b2b_partner_id = bp.id AND r.status NOT IN ('cancelled','no_show')) AS commission_total,
                (SELECT COALESCE(SUM(ba.allotted_count), 0)::int FROM b2b_allotments ba WHERE ba.partner_id = bp.id AND ba.status = 'active') AS active_allotted,
                (SELECT COALESCE(SUM(ba.sold_count), 0)::int FROM b2b_allotments ba WHERE ba.partner_id = bp.id AND ba.status = 'active') AS active_sold
         FROM b2b_partners bp
         WHERE bp.organization_id = $1
         ORDER BY bp.status ASC, bp.name ASC`,
        [user.organizationId],
      ),
      this.db.query(
        `SELECT ba.*, bp.name AS partner_name, bp.code AS partner_code, rc.name AS category_name, p.name AS property_name
         FROM b2b_allotments ba
         JOIN b2b_partners bp ON bp.id = ba.partner_id
         JOIN room_categories rc ON rc.id = ba.category_id
         JOIN properties p ON p.id = ba.property_id
         WHERE ba.organization_id = $1 AND ba.property_id = ANY($2::uuid[])
         ORDER BY ba.created_at DESC`,
        [user.organizationId, pids],
      ),
    ]);

    const allUnits = units.rows;
    const tentUnits = allUnits.filter((u: any) => u.accommodation_type === 'tent');
    const summary = {
      totalUnits: allUnits.length,
      vacantUnits: allUnits.filter((u: any) => u.operational_status === 'available').length,
      occupiedUnits: allUnits.filter((u: any) => u.operational_status === 'occupied').length,
      totalTents: tentUnits.length,
      vacantTents: tentUnits.filter((u: any) => u.operational_status === 'available').length,
      occupiedTents: tentUnits.filter((u: any) => u.operational_status === 'occupied').length,
      temporaryEventTents: allUnits.filter((u: any) => u.is_temporary_event_tent).length,
      b2bAllottedTotal: allotments.rows
        .filter((a: any) => a.status === 'active')
        .reduce((s: number, a: any) => s + Number(a.allotted_count), 0),
      b2bSoldTotal: allotments.rows
        .filter((a: any) => a.status === 'active')
        .reduce((s: number, a: any) => s + Number(a.sold_count), 0),
    };

    return {
      summary,
      units: allUnits,
      categories: categories.rows,
      addons: addons.rows,
      weatherHolds: weatherHolds.rows,
      partners: partners.rows,
      allotments: allotments.rows,
    };
  }

  // Bus-ticket / seat-map style live Visual Status Board for all Rooms, Cottages, Villas & Tents
  @Get('pms/visual-board')
  @UseGuards(JwtAuthGuard, PermissionsGuard)
  @RequireAnyPermission('pms:view', 'housekeeping:view')
  @ApiBearerAuth()
  async getVisualBoard(@CurrentUser() user: AuthUserContext, @Query('propertyId') propertyId?: string) {
    const pids = resolveScopedPropertyIds(user, propertyId);
    for (const pid of pids) {
      await this.ensureDefaults(user.organizationId, pid);
    }
    const today = new Date().toISOString().slice(0, 10);

    const [unitsRes, bookingsRes, holdsRes] = await Promise.all([
      this.db.query<any>(
        `SELECT r.*, rc.name AS category_name, COALESCE(rc.internal_name, rc.name) AS internal_category_name,
                rc.is_standalone, COALESCE(r.unit_code, r.room_number) AS unit_code,
                rc.accommodation_type, rc.base_price, rc.pricing_mode,
                rc.tent_setup_type, COALESCE(rc.zone_name, 'Main Resort') AS zone_name,
                p.name AS property_name, p.code AS property_code
         FROM rooms r
         JOIN room_categories rc ON rc.id = r.category_id
         JOIN properties p ON p.id = r.property_id
         WHERE r.organization_id = $1 AND r.property_id = ANY($2::uuid[])
           AND COALESCE(r.is_archived, FALSE) = FALSE AND COALESCE(r.is_active, TRUE) = TRUE AND rc.status = 'active'
         ORDER BY p.code, rc.zone_name, r.room_number`,
        [user.organizationId, pids],
      ),
      this.db.query<any>(
        `SELECT res.id, res.booking_reference, res.check_in_date, res.check_out_date, res.status,
                res.source, res.total_amount, res.balance_due, g.full_name AS guest_name, g.mobile AS guest_mobile,
                rr.room_id
         FROM reservations res
         JOIN reservation_rooms rr ON rr.reservation_id = res.id
         JOIN guests g ON g.id = res.guest_id
         WHERE res.organization_id = $1 AND res.property_id = ANY($2::uuid[])
           AND res.status IN ('tentative', 'confirmed', 'checked_in')
           AND res.check_out_date >= $3::date
         ORDER BY res.check_in_date ASC`,
        [user.organizationId, pids, today],
      ),
      this.db.query<any>(
        `SELECT zone_name, reason FROM weather_holds
         WHERE organization_id = $1 AND property_id = ANY($2::uuid[]) AND is_active = TRUE`,
        [user.organizationId, pids],
      ),
    ]);

    const activeHoldZones = new Map(holdsRes.rows.map((h: any) => [h.zone_name, h.reason]));

    const tiles = unitsRes.rows.map((u: any) => {
      const unitBookings = bookingsRes.rows.filter((b: any) => b.room_id === u.id);
      const checkedIn = unitBookings.find((b: any) => b.status === 'checked_in');
      const upcoming = unitBookings.find((b: any) => ['confirmed', 'tentative'].includes(b.status));
      const activeBooking = checkedIn || upcoming || null;

      let visualStatus: 'available' | 'occupied' | 'checking_out' | 'advance_booked' | 'on_hold' | 'blocked' =
        'available';

      if (u.operational_status === 'out_of_service') {
        visualStatus = 'blocked';
      } else if (checkedIn) {
        const outDate = String(checkedIn.check_out_date).slice(0, 10);
        visualStatus = outDate <= today ? 'checking_out' : 'occupied';
      } else if (u.operational_status === 'occupied') {
        visualStatus = 'occupied';
      } else if (activeHoldZones.has(u.zone_name) || u.housekeeping_status === 'dirty' || u.operational_status === 'maintenance') {
        visualStatus = 'on_hold';
      } else if (upcoming) {
        visualStatus = 'advance_booked';
      }

      const totalCap = Number(u.adult_capacity || 2) + Number(u.child_capacity || 0);
      const derivedStyle =
        u.tent_style || (totalCap <= 1 ? 'single' : totalCap <= 2 ? 'couple' : totalCap >= 4 ? 'family' : 'standard');

      return {
        id: u.id,
        roomNumber: u.room_number,
        name: u.name,
        propertyId: u.property_id,
        propertyName: u.property_name,
        propertyCode: u.property_code,
        categoryName: u.category_name,
        internalCategoryName: u.internal_category_name,
        isStandalone: Boolean(u.is_standalone),
        unitCode: u.unit_code,
        accommodationType: u.accommodation_type,
        zoneName: u.zone_name,
        basePrice: Number(u.base_price),
        pricingMode: u.pricing_mode || 'per_unit',
        adultCapacity: Number(u.adult_capacity || 2),
        childCapacity: Number(u.child_capacity || 0),
        tentStyle: derivedStyle,
        isTemporaryEventTent: Boolean(u.is_temporary_event_tent),
        eventLabel: u.event_label,
        housekeepingStatus: u.housekeeping_status,
        operationalStatus: u.operational_status,
        visualStatus,
        weatherHoldReason: activeHoldZones.get(u.zone_name) || null,
        activeBooking: activeBooking
          ? {
              id: activeBooking.id,
              bookingReference: activeBooking.booking_reference,
              guestName: activeBooking.guest_name,
              guestMobile: activeBooking.guest_mobile,
              checkInDate: String(activeBooking.check_in_date).slice(0, 10),
              checkOutDate: String(activeBooking.check_out_date).slice(0, 10),
              status: activeBooking.status,
              source: activeBooking.source,
              balanceDue: Number(activeBooking.balance_due),
            }
          : null,
      };
    });

    const counts = {
      total: tiles.length,
      available: tiles.filter((t) => t.visualStatus === 'available').length,
      occupied: tiles.filter((t) => t.visualStatus === 'occupied').length,
      checking_out: tiles.filter((t) => t.visualStatus === 'checking_out').length,
      advance_booked: tiles.filter((t) => t.visualStatus === 'advance_booked').length,
      on_hold: tiles.filter((t) => t.visualStatus === 'on_hold').length,
      blocked: tiles.filter((t) => t.visualStatus === 'blocked').length,
    };

    return { today, counts, tiles };
  }

  // Create Custom / Family / Temporary Extra Event Tents (supports bulk count e.g. +5 for New Year)
  @Post('pms/glamping/tents/custom')
  @UseGuards(JwtAuthGuard, PermissionsGuard)
  @RequirePermissions('pms:create')
  @ApiBearerAuth()
  async createCustomTents(
    @CurrentUser() user: AuthUserContext,
    @Body()
    body: {
      propertyId: string;
      categoryId: string;
      prefix?: string;
      namePrefix: string;
      count?: number;
      adultCapacity: number;
      childCapacity: number;
      tentStyle?: 'couple' | 'family' | 'group' | 'custom';
      isTemporaryEventTent?: boolean;
      eventLabel?: string;
    },
  ) {
    const propertyId = assertSinglePropertyAccess(user, body.propertyId);
    const count = Math.min(50, Math.max(1, Number(body.count || 1)));
    if (!body.categoryId || !body.namePrefix) {
      throw new BadRequestException('categoryId and namePrefix are required');
    }

    const created = await this.db.transaction(async (tx) => {
      const results = [];
      const prefix = (body.prefix || (body.isTemporaryEventTent ? 'EVT' : 'TNT')).toUpperCase();
      const baseNum = Math.floor(100 + Math.random() * 800);

      for (let i = 0; i < count; i++) {
        const roomNumber = `${prefix}-${baseNum + i}`;
        const name = count > 1 ? `${body.namePrefix.trim()} #${i + 1}` : body.namePrefix.trim();
        const row = await tx.queryOne(
          `INSERT INTO rooms
           (organization_id, property_id, category_id, room_number, name, adult_capacity, child_capacity,
            tent_style, is_temporary_event_tent, event_label, operational_status, housekeeping_status)
           VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,'available','clean')
           RETURNING *`,
          [
            user.organizationId,
            propertyId,
            body.categoryId,
            roomNumber,
            name,
            Number(body.adultCapacity || 2),
            Number(body.childCapacity || 1),
            body.tentStyle || 'family',
            Boolean(body.isTemporaryEventTent),
            body.eventLabel || null,
          ],
        );
        results.push(row);
      }
      return results;
    });

    await this.audit.log({
      organizationId: user.organizationId,
      propertyId,
      userId: user.userId,
      action: 'create_custom_tents',
      module: 'pms',
      newValue: { count, tentStyle: body.tentStyle, eventLabel: body.eventLabel },
    });

    return { count: created.length, tents: created };
  }

  // Safely remove/archive temporary extra event tents once the event is over
  @Delete('pms/glamping/tents/:id')
  @UseGuards(JwtAuthGuard, PermissionsGuard)
  @RequirePermissions('pms:edit')
  @ApiBearerAuth()
  async removeEventTent(@CurrentUser() user: AuthUserContext, @Param('id') id: string) {
    const room = await this.db.queryOne<any>(
      `SELECT * FROM rooms WHERE id = $1 AND organization_id = $2`,
      [id, user.organizationId],
    );
    if (!room) throw new NotFoundException('Tent/Unit not found');
    assertSinglePropertyAccess(user, room.property_id);

    if (room.operational_status === 'occupied') {
      throw new BadRequestException('Cannot remove an occupied tent. Check out the guest first.');
    }

    await this.db.query(
      `UPDATE rooms SET is_archived = TRUE, operational_status = 'out_of_service', updated_at = NOW() WHERE id = $1`,
      [id],
    );
    await this.audit.log({
      organizationId: user.organizationId,
      propertyId: room.property_id,
      userId: user.userId,
      action: 'remove_event_tent',
      module: 'pms',
      recordId: id,
      previousValue: { roomNumber: room.room_number, eventLabel: room.event_label },
    });
    return { ok: true, removedId: id };
  }

  @Patch('pms/glamping/categories/:id')
  @UseGuards(JwtAuthGuard, PermissionsGuard)
  @RequirePermissions('pms:edit')
  @ApiBearerAuth()
  async updateCategoryGlampingConfig(
    @CurrentUser() user: AuthUserContext,
    @Param('id') id: string,
    @Body() body: { pricingMode?: 'per_unit' | 'per_person'; tentSetupType?: string; zoneName?: string; weatherSensitive?: boolean; basePrice?: number; maxAdults?: number; maxChildren?: number },
  ) {
    const existing = await this.db.queryOne<any>(
      `SELECT * FROM room_categories WHERE id = $1 AND organization_id = $2`,
      [id, user.organizationId],
    );
    if (!existing) throw new NotFoundException('Category not found');
    assertSinglePropertyAccess(user, existing.property_id);

    const updated = await this.db.queryOne(
      `UPDATE room_categories
       SET pricing_mode = COALESCE($1, pricing_mode),
           tent_setup_type = COALESCE($2, tent_setup_type),
           zone_name = COALESCE($3, zone_name),
           weather_sensitive = COALESCE($4, weather_sensitive),
           base_price = COALESCE($5, base_price),
           max_adults = COALESCE($6, max_adults),
           max_children = COALESCE($7, max_children),
           updated_at = NOW()
       WHERE id = $8 RETURNING *`,
      [
        body.pricingMode ?? null,
        body.tentSetupType ?? null,
        body.zoneName ?? null,
        body.weatherSensitive ?? null,
        body.basePrice ?? null,
        body.maxAdults ?? null,
        body.maxChildren ?? null,
        id,
      ],
    );
    return { category: updated };
  }

  // ============================================================================
  // B2B PARTNER ALLOTMENTS & SALES TRACKING
  // ============================================================================
  @Post('pms/b2b/partners')
  @UseGuards(JwtAuthGuard, PermissionsGuard)
  @RequirePermissions('pms:create')
  @ApiBearerAuth()
  async createB2bPartner(
    @CurrentUser() user: AuthUserContext,
    @Body() body: { name: string; code?: string; contactName?: string; phone?: string; email?: string; commissionPercent?: number },
  ) {
    if (!body.name) throw new BadRequestException('Partner name is required');
    const code = (body.code || generateCode('B2B').slice(0, 10)).toUpperCase();
    const row = await this.db.queryOne(
      `INSERT INTO b2b_partners (organization_id, name, code, contact_name, phone, email, commission_percent)
       VALUES ($1,$2,$3,$4,$5,$6,$7) RETURNING *`,
      [user.organizationId, body.name.trim(), code, body.contactName || null, body.phone || null, body.email || null, body.commissionPercent ?? 10],
    );
    return { partner: row };
  }

  @Patch('pms/b2b/partners/:id')
  @UseGuards(JwtAuthGuard, PermissionsGuard)
  @RequirePermissions('pms:edit')
  @ApiBearerAuth()
  async updateB2bPartner(
    @CurrentUser() user: AuthUserContext,
    @Param('id') id: string,
    @Body() body: { name?: string; contactName?: string; phone?: string; email?: string; commissionPercent?: number; status?: 'active' | 'inactive' },
  ) {
    const updated = await this.db.queryOne(
      `UPDATE b2b_partners
       SET name = COALESCE($1, name),
           contact_name = COALESCE($2, contact_name),
           phone = COALESCE($3, phone),
           email = COALESCE($4, email),
           commission_percent = COALESCE($5, commission_percent),
           status = COALESCE($6, status)
       WHERE id = $7 AND organization_id = $8
       RETURNING *`,
      [
        body.name?.trim() ?? null,
        body.contactName ?? null,
        body.phone ?? null,
        body.email ?? null,
        body.commissionPercent !== undefined ? Number(body.commissionPercent) : null,
        body.status ?? null,
        id,
        user.organizationId,
      ],
    );
    if (!updated) throw new NotFoundException('B2B partner not found');
    return { partner: updated };
  }

  @Get('pms/b2b/partners/:id/ledger')
  @UseGuards(JwtAuthGuard, PermissionsGuard)
  @RequirePermissions('pms:view')
  @ApiBearerAuth()
  async getB2bPartnerLedger(@CurrentUser() user: AuthUserContext, @Param('id') id: string) {
    const partner = await this.db.queryOne<any>(
      `SELECT * FROM b2b_partners WHERE id = $1 AND organization_id = $2`,
      [id, user.organizationId],
    );
    if (!partner) throw new NotFoundException('B2B partner not found');

    const [bookings, allotments] = await Promise.all([
      this.db.query(
        `SELECT r.id, r.booking_reference, r.check_in_date, r.check_out_date, r.status,
                r.subtotal_amount, r.tax_amount, r.total_amount, r.advance_paid, r.balance_due,
                r.commission_amount, r.b2b_allotment_id,
                g.full_name AS guest_name, g.mobile AS guest_mobile, p.name AS property_name
         FROM reservations r
         JOIN guests g ON g.id = r.guest_id
         JOIN properties p ON p.id = r.property_id
         WHERE r.organization_id = $1 AND r.b2b_partner_id = $2
         ORDER BY r.created_at DESC LIMIT 100`,
        [user.organizationId, id],
      ),
      this.db.query(
        `SELECT ba.*, rc.name AS category_name, p.name AS property_name
         FROM b2b_allotments ba
         JOIN room_categories rc ON rc.id = ba.category_id
         JOIN properties p ON p.id = ba.property_id
         WHERE ba.organization_id = $1 AND ba.partner_id = $2
         ORDER BY ba.created_at DESC`,
        [user.organizationId, id],
      ),
    ]);

    const activeBookings = bookings.rows.filter((b: any) => !['cancelled', 'no_show'].includes(b.status));
    const grossPaise = activeBookings.reduce((s: number, b: any) => s + toPaise(b.total_amount), 0);
    const commPaise = activeBookings.reduce((s: number, b: any) => s + toPaise(b.commission_amount), 0);

    return {
      partner,
      summary: {
        activeBookings: activeBookings.length,
        grossRevenue: formatMoney(grossPaise),
        commissionTotal: formatMoney(commPaise),
        netPayableToResort: formatMoney(Math.max(0, grossPaise - commPaise)),
      },
      bookings: bookings.rows,
      allotments: allotments.rows,
    };
  }

  @Post('pms/b2b/allotments')
  @UseGuards(JwtAuthGuard, PermissionsGuard)
  @RequirePermissions('pms:create')
  @ApiBearerAuth()
  async createB2bAllotment(
    @CurrentUser() user: AuthUserContext,
    @Body()
    body: {
      propertyId: string;
      partnerId: string;
      categoryId: string;
      startDate: string;
      endDate: string;
      allottedCount: number;
      netRate?: number;
      notes?: string;
    },
  ) {
    const propertyId = assertSinglePropertyAccess(user, body.propertyId);
    if (!body.partnerId || !body.categoryId || !body.allottedCount || body.allottedCount <= 0) {
      throw new BadRequestException('partnerId, categoryId, and positive allottedCount are required');
    }
    if (!body.startDate || !body.endDate || body.endDate <= body.startDate) {
      throw new BadRequestException('endDate must be strictly after startDate');
    }
    const catCap = await this.db.queryOne<{ accommodation_type: string; total_units: number; existing_allotted: number }>(
      `SELECT
         (SELECT accommodation_type FROM room_categories WHERE id = $1) AS accommodation_type,
         (SELECT COUNT(*)::int FROM rooms WHERE category_id = $1 AND property_id = $2 AND COALESCE(is_archived, FALSE) = FALSE AND COALESCE(is_active, TRUE) = TRUE AND operational_status <> 'out_of_service') AS total_units,
         (SELECT COALESCE(SUM(GREATEST(0, allotted_count - sold_count)), 0)::int FROM b2b_allotments
          WHERE category_id = $1 AND property_id = $2 AND status = 'active'
            AND start_date < $4::date AND end_date > $3::date) AS existing_allotted`,
      [body.categoryId, propertyId, body.startDate, body.endDate],
    );
    const maxAllowed = Math.max(0, (catCap?.total_units || 0) - (catCap?.existing_allotted || 0));
    if (catCap?.accommodation_type !== 'tent' && Number(body.allottedCount) > maxAllowed) {
      throw new BadRequestException(
        `Cannot allot ${body.allottedCount} unit(s): only ${maxAllowed} unallotted active unit(s) available in this category for ${body.startDate} to ${body.endDate}`,
      );
    }
    const row = await this.db.queryOne(
      `INSERT INTO b2b_allotments
       (organization_id, property_id, partner_id, category_id, start_date, end_date, allotted_count, net_rate, notes, created_by)
       VALUES ($1,$2,$3,$4,$5::date,$6::date,$7,$8,$9,$10) RETURNING *`,
      [
        user.organizationId,
        propertyId,
        body.partnerId,
        body.categoryId,
        body.startDate,
        body.endDate,
        Number(body.allottedCount),
        body.netRate ?? 0,
        body.notes || null,
        user.userId,
      ],
    );
    return { allotment: row };
  }

  @Patch('pms/b2b/allotments/:id/record-sale')
  @UseGuards(JwtAuthGuard, PermissionsGuard)
  @RequirePermissions('pms:edit')
  @ApiBearerAuth()
  async recordPartnerSale(
    @CurrentUser() user: AuthUserContext,
    @Param('id') id: string,
    @Body() body: { soldDelta?: number; release?: boolean },
  ) {
    const al = await this.db.queryOne<any>(
      `SELECT * FROM b2b_allotments WHERE id = $1 AND organization_id = $2`,
      [id, user.organizationId],
    );
    if (!al) throw new NotFoundException('B2B allotment not found');
    assertSinglePropertyAccess(user, al.property_id);

    if (body.release) {
      const updated = await this.db.queryOne(
        `UPDATE b2b_allotments SET status = 'released', updated_at = NOW() WHERE id = $1 RETURNING *`,
        [id],
      );
      return { allotment: updated };
    }

    const nextSold = Number(al.sold_count) + Number(body.soldDelta ?? 1);
    if (nextSold < 0 || nextSold > Number(al.allotted_count)) {
      throw new BadRequestException(`Sold count must stay between 0 and allotted (${al.allotted_count})`);
    }
    const updated = await this.db.queryOne(
      `UPDATE b2b_allotments SET sold_count = $1, updated_at = NOW() WHERE id = $2 RETURNING *`,
      [nextSold, id],
    );
    return { allotment: updated };
  }

  @Post('pms/glamping/addons')
  @UseGuards(JwtAuthGuard, PermissionsGuard)
  @RequirePermissions('pms:create')
  @ApiBearerAuth()
  async createAddon(@CurrentUser() user: AuthUserContext, @Body() body: any) {
    const propertyId = assertSinglePropertyAccess(user, body.propertyId);
    if (!body.name || body.price === undefined) throw new BadRequestException('name and price required');
    const row = await this.db.queryOne(
      `INSERT INTO glamping_addons (organization_id, property_id, name, category, description, price, pricing_unit, tax_rate_percent)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8) RETURNING *`,
      [
        user.organizationId,
        propertyId,
        body.name.trim(),
        body.category || 'camping',
        body.description || null,
        body.price,
        body.pricingUnit || 'per_booking',
        body.taxRatePercent ?? 18,
      ],
    );
    return { addon: row };
  }

  @Post('pms/glamping/weather-holds')
  @UseGuards(JwtAuthGuard, PermissionsGuard)
  @RequirePermissions('pms:edit')
  @ApiBearerAuth()
  async createWeatherHold(
    @CurrentUser() user: AuthUserContext,
    @Body() body: { propertyId: string; zoneName: string; startDate: string; endDate: string; severity?: string; reason: string; blockNewBookings?: boolean },
  ) {
    const propertyId = assertSinglePropertyAccess(user, body.propertyId);
    if (!body.zoneName || !body.startDate || !body.endDate || !body.reason) {
      throw new BadRequestException('zoneName, startDate, endDate, and reason are required');
    }
    const row = await this.db.queryOne<any>(
      `INSERT INTO weather_holds (organization_id, property_id, zone_name, start_date, end_date, severity, reason, block_new_bookings, created_by)
       VALUES ($1,$2,$3,$4::date,$5::date,$6,$7,$8,$9) RETURNING *`,
      [
        user.organizationId,
        propertyId,
        body.zoneName,
        body.startDate,
        body.endDate,
        body.severity || 'warning',
        body.reason,
        body.blockNewBookings !== false,
        user.userId,
      ],
    );
    await this.audit.notify({
      organizationId: user.organizationId,
      propertyId,
      eventType: 'weather_hold_issued',
      title: `Weather Safety Hold: ${body.zoneName}`,
      message: `${body.reason} (${body.startDate} to ${body.endDate})`,
      linkUrl: '/tents',
    });
    return { weatherHold: row };
  }

  @Patch('pms/glamping/weather-holds/:id/release')
  @UseGuards(JwtAuthGuard, PermissionsGuard)
  @RequirePermissions('pms:edit')
  @ApiBearerAuth()
  async releaseWeatherHold(@CurrentUser() user: AuthUserContext, @Param('id') id: string) {
    const row = await this.db.queryOne(
      `UPDATE weather_holds SET is_active = FALSE WHERE id = $1 AND organization_id = $2 RETURNING *`,
      [id, user.organizationId],
    );
    return { weatherHold: row };
  }

  @Post('pms/glamping/quote')
  @UseGuards(JwtAuthGuard, PermissionsGuard)
  @RequirePermissions('pms:view')
  @ApiBearerAuth()
  async calculateGlampingQuote(
    @CurrentUser() user: AuthUserContext,
    @Body()
    body: {
      categoryId: string;
      checkInDate: string;
      checkOutDate: string;
      adults: number;
      children?: number;
      addonIds?: string[];
    },
  ) {
    const cat = await this.db.queryOne<any>(
      `SELECT * FROM room_categories WHERE id = $1 AND organization_id = $2`,
      [body.categoryId, user.organizationId],
    );
    if (!cat) throw new NotFoundException('Accommodation category not found');

    const nights = calculateNights(body.checkInDate, body.checkOutDate);
    const totalGuests = Math.max(1, Number(body.adults || 1) + Number(body.children || 0));
    const unitPaise = toPaise(cat.base_price);

    const accommodationSubtotalPaise =
      cat.pricing_mode === 'per_person' ? unitPaise * totalGuests * nights : unitPaise * nights;

    const effectiveNightlyInr = accommodationSubtotalPaise / nights / 100;
    const gstPercent = calculateIndiaHotelGstRate(effectiveNightlyInr);
    const accommodationTaxPaise = Math.round((accommodationSubtotalPaise * gstPercent) / 100);

    let addonsSubtotalPaise = 0;
    let addonsTaxPaise = 0;
    const addonBreakdown: any[] = [];

    if (body.addonIds && body.addonIds.length > 0) {
      const addons = await this.db.query<any>(
        `SELECT * FROM glamping_addons WHERE id = ANY($1::uuid[]) AND organization_id = $2`,
        [body.addonIds, user.organizationId],
      );
      for (const a of addons.rows) {
        const mult = a.pricing_unit === 'per_person' ? totalGuests : a.pricing_unit === 'per_night' ? nights : 1;
        const linePaise = toPaise(a.price) * mult;
        const taxPaise = Math.round((linePaise * Number(a.tax_rate_percent || 18)) / 100);
        addonsSubtotalPaise += linePaise;
        addonsTaxPaise += taxPaise;
        addonBreakdown.push({
          id: a.id,
          name: a.name,
          pricingUnit: a.pricing_unit,
          multiplier: mult,
          subtotal: Number(formatMoney(linePaise)),
          tax: Number(formatMoney(taxPaise)),
        });
      }
    }

    const grandTotalPaise =
      accommodationSubtotalPaise + accommodationTaxPaise + addonsSubtotalPaise + addonsTaxPaise;

    return {
      categoryName: cat.name,
      pricingMode: cat.pricing_mode,
      nights,
      totalGuests,
      gstPercent,
      accommodationSubtotal: Number(formatMoney(accommodationSubtotalPaise)),
      accommodationTax: Number(formatMoney(accommodationTaxPaise)),
      addons: addonBreakdown,
      addonsSubtotal: Number(formatMoney(addonsSubtotalPaise)),
      addonsTax: Number(formatMoney(addonsTaxPaise)),
      grandTotal: Number(formatMoney(grandTotalPaise)),
    };
  }

  @Get('public/booking/addons')
  async listPublicAddons(@Query('propertyId') propertyId: string) {
    if (!propertyId) return { addons: [] };
    const prop = await this.db.queryOne<{ organization_id: string }>(
      `SELECT organization_id FROM properties WHERE id = $1`,
      [propertyId],
    );
    if (prop) await this.ensureDefaults(prop.organization_id, propertyId);

    const rows = await this.db.query(
      `SELECT id, name, category, description, price, pricing_unit, tax_rate_percent
       FROM glamping_addons WHERE property_id = $1 AND is_active = TRUE ORDER BY category, name`,
      [propertyId],
    );
    return { addons: rows.rows };
  }
}
