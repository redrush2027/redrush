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
import { toPaise, formatMoney, calculateNights, calculateIndiaHotelGstRate } from '@rentcot/shared';

@ApiTags('PMS (Property Management System)')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard, PermissionsGuard)
@Controller('pms')
export class PmsController {
  constructor(
    private readonly db: DatabaseService,
    private readonly audit: AuditService,
    private readonly events: EventsService,
  ) {}

  @Get('categories')
  @RequireAnyPermission('pms:view', 'housekeeping:view')
  async listCategories(
    @CurrentUser() user: AuthUserContext,
    @Query('propertyId') propertyId?: string,
    @Query('includeInactive') includeInactive?: string,
  ) {
    const pids = resolveScopedPropertyIds(user, propertyId);
    const statusFilter = includeInactive === 'true' ? '' : `AND rc.status = 'active'`;
    const rows = await this.db.query<any>(
      `SELECT rc.*,
              COALESCE(rc.internal_name, rc.name) AS internal_name,
              p.name AS property_name,
              p.code AS property_code,
              (SELECT COUNT(*)::int FROM rooms r WHERE r.category_id = rc.id AND COALESCE(r.is_archived, FALSE) = FALSE) AS room_count,
              (SELECT COUNT(*)::int FROM rooms r WHERE r.category_id = rc.id AND COALESCE(r.is_archived, FALSE) = FALSE AND COALESCE(r.is_active, TRUE) = TRUE) AS active_unit_count,
              (SELECT COUNT(*)::int FROM rooms r WHERE r.category_id = rc.id AND COALESCE(r.is_archived, FALSE) = FALSE AND COALESCE(r.is_active, TRUE) = TRUE AND r.operational_status = 'available') AS available_count,
              (SELECT COUNT(*)::int FROM rooms r WHERE r.category_id = rc.id AND COALESCE(r.is_archived, FALSE) = FALSE AND COALESCE(r.is_active, TRUE) = TRUE AND r.operational_status = 'occupied') AS occupied_count,
              (SELECT COUNT(*)::int FROM rooms r WHERE r.category_id = rc.id AND COALESCE(r.is_archived, FALSE) = FALSE AND COALESCE(r.is_active, TRUE) = TRUE AND r.operational_status IN ('maintenance', 'out_of_service')) AS maintenance_count,
              (SELECT COUNT(*)::int FROM rooms r WHERE r.category_id = rc.id AND COALESCE(r.is_archived, FALSE) = FALSE AND COALESCE(r.is_active, TRUE) = FALSE) AS inactive_count,
              COALESCE(
                (SELECT ARRAY_AGG(r.name ORDER BY r.name ASC) FROM rooms r
                 WHERE r.category_id = rc.id AND COALESCE(r.is_archived, FALSE) = FALSE AND COALESCE(r.is_active, TRUE) = TRUE),
                '{}'::text[]
              ) AS unit_names
       FROM room_categories rc
       JOIN properties p ON p.id = rc.property_id
       WHERE rc.organization_id = $1 AND rc.property_id = ANY($2::uuid[]) ${statusFilter}
       ORDER BY p.code ASC, rc.is_standalone ASC, rc.is_pending_inventory ASC, rc.name ASC`,
      [user.organizationId, pids],
    );
    const hasPmsView = user.isSuperAdmin || user.roles.includes('org_owner') || user.permissions.includes('pms:view');
    const categories = hasPmsView
      ? rows.rows
      : rows.rows.map(({ base_price, seasonal_price, ...safe }) => safe);
    return { categories };
  }

  @Post('categories')
  @RequirePermissions('pms:create')
  async createCategory(@CurrentUser() user: AuthUserContext, @Body() body: any) {
    const propertyId = assertSinglePropertyAccess(user, body.propertyId);
    if (!body.name || !body.code) throw new BadRequestException('name and code required');
    const row = await this.db.queryOne(
      `INSERT INTO room_categories
       (organization_id, property_id, name, internal_name, code, accommodation_type, base_price, seasonal_price,
        max_adults, max_children, tax_rate_percent, amenities, description, zone_name, location,
        is_standalone, is_pending_inventory, weather_sensitive, pricing_mode)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12::jsonb,$13,$14,$15,$16,$17,$18,$19) RETURNING *`,
      [
        user.organizationId,
        propertyId,
        body.name.trim(),
        (body.internalName || body.name).trim(),
        body.code.trim().toUpperCase(),
        body.accommodationType || 'room',
        body.basePrice ?? 5000,
        body.seasonalPrice ?? null,
        body.maxAdults ?? 2,
        body.maxChildren ?? 2,
        body.taxRatePercent ?? 12,
        JSON.stringify(body.amenities || []),
        body.description || null,
        body.zoneName || 'Main Resort',
        body.location || null,
        Boolean(body.isStandalone),
        Boolean(body.isPendingInventory),
        Boolean(body.weatherSensitive),
        body.pricingMode || 'per_unit',
      ],
    );
    return { category: row };
  }

  @Patch('categories/:id')
  @RequirePermissions('pms:edit')
  async updateCategory(@CurrentUser() user: AuthUserContext, @Param('id') id: string, @Body() body: any) {
    const existing = await this.db.queryOne<any>(
      `SELECT * FROM room_categories WHERE id = $1 AND organization_id = $2`,
      [id, user.organizationId],
    );
    if (!existing) throw new NotFoundException('Accommodation category not found');
    assertSinglePropertyAccess(user, existing.property_id);

    const updated = await this.db.queryOne(
      `UPDATE room_categories
       SET name = COALESCE($1, name),
           internal_name = COALESCE($2, internal_name),
           accommodation_type = COALESCE($3, accommodation_type),
           base_price = COALESCE($4, base_price),
           max_adults = COALESCE($5, max_adults),
           max_children = COALESCE($6, max_children),
           tax_rate_percent = COALESCE($7, tax_rate_percent),
           description = COALESCE($8, description),
           location = COALESCE($9, location),
           zone_name = COALESCE($10, zone_name),
           status = COALESCE($11, status),
           is_standalone = COALESCE($12, is_standalone),
           is_pending_inventory = COALESCE($13, is_pending_inventory),
           updated_at = NOW()
       WHERE id = $14 RETURNING *`,
      [
        body.name !== undefined ? body.name.trim() : null,
        body.internalName !== undefined ? body.internalName.trim() : null,
        body.accommodationType ?? null,
        body.basePrice !== undefined ? Number(body.basePrice) : null,
        body.maxAdults !== undefined ? Number(body.maxAdults) : null,
        body.maxChildren !== undefined ? Number(body.maxChildren) : null,
        body.taxRatePercent !== undefined ? Number(body.taxRatePercent) : null,
        body.description ?? null,
        body.location ?? null,
        body.zoneName ?? null,
        body.status ?? null,
        body.isStandalone !== undefined ? Boolean(body.isStandalone) : null,
        body.isPendingInventory !== undefined ? Boolean(body.isPendingInventory) : null,
        id,
      ],
    );
    this.events.emit({ organizationId: user.organizationId, propertyId: existing.property_id, type: 'board', action: 'category_updated' });
    return { category: updated };
  }

  @Get('rooms')
  @RequireAnyPermission('pms:view', 'housekeeping:view')
  async listRooms(
    @CurrentUser() user: AuthUserContext,
    @Query('propertyId') propertyId?: string,
    @Query('categoryId') categoryId?: string,
    @Query('includeInactive') includeInactive?: string,
  ) {
    const pids = resolveScopedPropertyIds(user, propertyId);
    const params: any[] = [user.organizationId, pids];
    let extraWhere = `AND COALESCE(r.is_archived, FALSE) = FALSE`;
    if (includeInactive !== 'true') {
      extraWhere += ` AND COALESCE(r.is_active, TRUE) = TRUE AND rc.status = 'active'`;
    }
    if (categoryId) {
      params.push(categoryId);
      extraWhere += ` AND r.category_id = $${params.length}`;
    }

    const rows = await this.db.query<any>(
      `SELECT r.*,
              COALESCE(r.unit_code, r.room_number) AS unit_code,
              COALESCE(r.is_active, TRUE) AS is_active,
              rc.name AS category_name,
              COALESCE(rc.internal_name, rc.name) AS internal_category_name,
              rc.is_standalone,
              rc.is_pending_inventory,
              rc.accommodation_type,
              rc.base_price,
              rc.tax_rate_percent,
              rc.zone_name,
              p.name AS property_name,
              p.code AS property_code,
              (SELECT COUNT(*)::int FROM reservation_rooms rr WHERE rr.room_id = r.id) AS booking_count
       FROM rooms r
       JOIN room_categories rc ON rc.id = r.category_id
       JOIN properties p ON p.id = r.property_id
       WHERE r.organization_id = $1 AND r.property_id = ANY($2::uuid[]) ${extraWhere}
       ORDER BY p.code, rc.name ASC, r.room_number ASC`,
      params,
    );
    const hasPmsView = user.isSuperAdmin || user.roles.includes('org_owner') || user.permissions.includes('pms:view');
    const rooms = hasPmsView
      ? rows.rows
      : rows.rows.map(({ base_price, ...safe }) => safe);
    return { rooms };
  }

  @Post('rooms')
  @RequirePermissions('pms:create')
  async createRoom(@CurrentUser() user: AuthUserContext, @Body() body: any) {
    const propertyId = assertSinglePropertyAccess(user, body.propertyId);
    if (!body.categoryId || !body.roomNumber || !body.name) {
      throw new BadRequestException('categoryId, roomNumber, and name required');
    }

    const cat = await this.db.queryOne<any>(
      `SELECT * FROM room_categories WHERE id = $1 AND property_id = $2 AND organization_id = $3`,
      [body.categoryId, propertyId, user.organizationId],
    );
    if (!cat) throw new NotFoundException('Accommodation category not found');

    if (cat.is_standalone) {
      const existingStandalone = await this.db.queryOne<{ cnt: number }>(
        `SELECT COUNT(*)::int AS cnt FROM rooms WHERE category_id = $1 AND COALESCE(is_archived, FALSE) = FALSE`,
        [cat.id],
      );
      if ((existingStandalone?.cnt || 0) >= 1) {
        throw new ConflictException(`"${cat.name}" is configured as a single standalone property and cannot have multiple units.`);
      }
      if (/\b0?[1-9]\d*$/.test(body.name.trim())) {
        throw new BadRequestException(`Standalone property "${cat.name}" must not use sequential numbering (e.g., 01, 02).`);
      }
    }

    const cleanNum = body.roomNumber.trim();
    const cleanName = body.name.trim();
    const prop = await this.db.queryOne<{ code: string }>(`SELECT code FROM properties WHERE id = $1`, [propertyId]);
    const unitCode = (body.unitCode || `${prop?.code || 'UNIT'}-${cleanNum.toUpperCase().replace(/[^A-Z0-9]+/g, '-')}`).trim();

    const dup = await this.db.queryOne(
      `SELECT id FROM rooms WHERE property_id = $1 AND (LOWER(room_number) = LOWER($2) OR LOWER(unit_code) = LOWER($3)) LIMIT 1`,
      [propertyId, cleanNum, unitCode],
    );
    if (dup) {
      throw new ConflictException(`Duplicate unit: "${cleanNum}" or unit code "${unitCode}" already exists.`);
    }

    const row = await this.db.queryOne(
      `INSERT INTO rooms
       (organization_id, property_id, category_id, room_number, unit_code, name, floor, adult_capacity, child_capacity, is_active, notes)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,TRUE,$10) RETURNING *`,
      [
        user.organizationId,
        propertyId,
        body.categoryId,
        cleanNum,
        unitCode,
        cleanName,
        body.floor || 'Ground',
        body.adultCapacity ?? cat.max_adults ?? 2,
        body.childCapacity ?? cat.max_children ?? 2,
        body.notes || null,
      ],
    );

    if (cat.is_pending_inventory) {
      await this.db.query(
        `UPDATE room_categories SET is_pending_inventory = FALSE, updated_at = NOW() WHERE id = $1`,
        [cat.id],
      );
    }
    this.events.emit({ organizationId: user.organizationId, propertyId, type: 'board', action: 'unit_created' });
    return { room: row };
  }

  @Patch('rooms/:id')
  @RequireAnyPermission('pms:edit', 'housekeeping:edit')
  async updateRoom(@CurrentUser() user: AuthUserContext, @Param('id') id: string, @Body() body: any) {
    const existing = await this.db.queryOne<any>(
      `SELECT * FROM rooms WHERE id = $1 AND organization_id = $2`,
      [id, user.organizationId],
    );
    if (!existing) throw new NotFoundException('Room not found');
    assertSinglePropertyAccess(user, existing.property_id);

    const nextActive = body.isActive !== undefined ? Boolean(body.isActive) : null;
    const nextOpStatus =
      body.operationalStatus ??
      (nextActive === false ? 'inactive' : nextActive === true && existing.operational_status === 'inactive' ? 'available' : null);

    const updated = await this.db.queryOne(
      `UPDATE rooms
       SET name = COALESCE($1, name),
           room_number = COALESCE($2, room_number),
           unit_code = COALESCE($3, unit_code),
           floor = COALESCE($4, floor),
           adult_capacity = COALESCE($5, adult_capacity),
           child_capacity = COALESCE($6, child_capacity),
           operational_status = COALESCE($7, operational_status),
           housekeeping_status = COALESCE($8, housekeeping_status),
           is_active = COALESCE($9, is_active),
           notes = COALESCE($10, notes),
           updated_at = NOW()
       WHERE id = $11 RETURNING *`,
      [
        body.name !== undefined ? body.name.trim() : null,
        body.roomNumber !== undefined ? body.roomNumber.trim() : null,
        body.unitCode !== undefined ? body.unitCode.trim() : null,
        body.floor ?? null,
        body.adultCapacity !== undefined ? Number(body.adultCapacity) : null,
        body.childCapacity !== undefined ? Number(body.childCapacity) : null,
        nextOpStatus,
        body.housekeepingStatus ?? null,
        nextActive,
        body.notes ?? null,
        id,
      ],
    );
    this.events.emit({ organizationId: user.organizationId, propertyId: existing.property_id, type: 'board', action: 'unit_updated' });
    return { room: updated };
  }

  @Get('rooms/:id/history')
  @RequirePermissions('pms:view')
  async getRoomHistory(@CurrentUser() user: AuthUserContext, @Param('id') id: string) {
    const room = await this.db.queryOne<any>(
      `SELECT r.*, rc.name AS category_name, COALESCE(rc.internal_name, rc.name) AS internal_category_name
       FROM rooms r JOIN room_categories rc ON rc.id = r.category_id
       WHERE r.id = $1 AND r.organization_id = $2`,
      [id, user.organizationId],
    );
    if (!room) throw new NotFoundException('Accommodation unit not found');
    assertSinglePropertyAccess(user, room.property_id);

    const history = await this.db.query(
      `SELECT res.id, res.booking_reference, res.check_in_date, res.check_out_date,
              res.status, res.source, res.total_amount, res.balance_due,
              g.full_name AS guest_name, g.mobile AS guest_mobile
       FROM reservation_rooms rr
       JOIN reservations res ON res.id = rr.reservation_id
       JOIN guests g ON g.id = res.guest_id
       WHERE rr.room_id = $1
       ORDER BY res.check_in_date DESC
       LIMIT 50`,
      [id],
    );
    return { room, history: history.rows };
  }

  @Delete('rooms/:id')
  @RequirePermissions('pms:edit')
  async deleteOrProtectRoom(@CurrentUser() user: AuthUserContext, @Param('id') id: string) {
    const existing = await this.db.queryOne<any>(
      `SELECT * FROM rooms WHERE id = $1 AND organization_id = $2`,
      [id, user.organizationId],
    );
    if (!existing) throw new NotFoundException('Accommodation unit not found');
    assertSinglePropertyAccess(user, existing.property_id);

    const hist = await this.db.queryOne<{ cnt: number }>(
      `SELECT COUNT(*)::int AS cnt FROM reservation_rooms WHERE room_id = $1`,
      [id],
    );
    if ((hist?.cnt || 0) > 0) {
      throw new ConflictException(
        `Cannot delete "${existing.name}" because it has ${hist?.cnt} historical booking(s). Please deactivate/archive it instead.`,
      );
    }

    await this.db.query(`DELETE FROM rooms WHERE id = $1 AND organization_id = $2`, [id, user.organizationId]);
    this.events.emit({ organizationId: user.organizationId, propertyId: existing.property_id, type: 'board', action: 'unit_deleted' });
    return { ok: true, deletedRoomId: id, name: existing.name };
  }

  @Get('rates')
  @RequirePermissions('pms:view')
  async listRates(@CurrentUser() user: AuthUserContext, @Query('propertyId') propertyId?: string) {
    const pids = resolveScopedPropertyIds(user, propertyId);
    const rows = await this.db.query(
      `SELECT rr.*, rc.name AS category_name, rp.name AS rate_plan_name, p.name AS property_name
       FROM room_rates rr
       JOIN room_categories rc ON rc.id = rr.category_id
       LEFT JOIN rate_plans rp ON rp.id = rr.rate_plan_id
       JOIN properties p ON p.id = rr.property_id
       WHERE rr.organization_id = $1 AND rr.property_id = ANY($2::uuid[])
       ORDER BY rr.priority DESC, rr.start_date ASC`,
      [user.organizationId, pids],
    );
    return { rates: rows.rows };
  }

  @Post('rates')
  @RequirePermissions('pms:create')
  async createRate(@CurrentUser() user: AuthUserContext, @Body() body: any) {
    const propertyId = assertSinglePropertyAccess(user, body.propertyId);
    const row = await this.db.queryOne(
      `INSERT INTO room_rates
       (organization_id, property_id, category_id, name, start_date, end_date, weekday_price, weekend_price, priority)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9) RETURNING *`,
      [
        user.organizationId,
        propertyId,
        body.categoryId,
        body.name,
        body.startDate,
        body.endDate,
        body.weekdayPrice,
        body.weekendPrice ?? body.weekdayPrice,
        body.priority ?? 10,
      ],
    );
    return { rate: row };
  }

  @Get('reservations')
  @RequireAnyPermission('pms:view', 'pos:view')
  async listReservations(
    @CurrentUser() user: AuthUserContext,
    @Query('propertyId') propertyId?: string,
    @Query('status') status?: string,
    @Query('search') search?: string,
  ) {
    const hasPmsView = user.isSuperAdmin || user.roles.includes('org_owner') || user.permissions.includes('pms:view');
    const effectiveStatus = hasPmsView ? status : 'checked_in';
    const pids = resolveScopedPropertyIds(user, propertyId);
    const params: any[] = [user.organizationId, pids];
    let where = `r.organization_id = $1 AND r.property_id = ANY($2::uuid[])`;
    if (effectiveStatus && effectiveStatus !== 'all') {
      params.push(effectiveStatus);
      where += ` AND r.status = $${params.length}`;
    }
    if (search) {
      params.push(`%${search.trim()}%`);
      where += ` AND (r.booking_reference ILIKE $${params.length} OR g.full_name ILIKE $${params.length} OR g.mobile ILIKE $${params.length})`;
    }

    const rows = await this.db.query<any>(
      `SELECT r.*, g.full_name AS guest_name, g.mobile AS guest_mobile, g.email AS guest_email,
              p.name AS property_name, p.code AS property_code,
              bp.name AS b2b_partner_name, bp.code AS b2b_partner_code,
              oc.display_name AS ota_channel_name, oc.channel_code AS ota_channel_code,
              COALESCE(
                JSON_AGG(JSON_BUILD_OBJECT('roomId', rm.id, 'roomNumber', rm.room_number, 'roomName', rm.name, 'categoryName', rc.name, 'nightlyRate', rr.nightly_rate))
                FILTER (WHERE rm.id IS NOT NULL), '[]'::json
              ) AS rooms
       FROM reservations r
       JOIN guests g ON g.id = r.guest_id
       JOIN properties p ON p.id = r.property_id
       LEFT JOIN b2b_partners bp ON bp.id = r.b2b_partner_id
       LEFT JOIN ota_channels oc ON oc.id = r.ota_channel_id
       LEFT JOIN reservation_rooms rr ON rr.reservation_id = r.id
       LEFT JOIN rooms rm ON rm.id = rr.room_id
       LEFT JOIN room_categories rc ON rc.id = rr.category_id
       WHERE ${where}
       GROUP BY r.id, g.full_name, g.mobile, g.email, p.name, p.code, bp.name, bp.code, oc.display_name, oc.channel_code
       ORDER BY r.created_at DESC`,
      params,
    );
    const reservations = hasPmsView
      ? rows.rows
      : rows.rows.map((r) => ({
          id: r.id,
          property_id: r.property_id,
          booking_reference: r.booking_reference,
          status: r.status,
          guest_id: r.guest_id,
          guest_name: r.guest_name,
          rooms: (r.rooms || []).map((rm: any) => ({ roomId: rm.roomId, roomNumber: rm.roomNumber, roomName: rm.roomName })),
        }));
    return { reservations };
  }

  @Post('reservations')
  @RequirePermissions('pms:create')
  async createReservation(@CurrentUser() user: AuthUserContext, @Body() body: any) {
    const propertyId = assertSinglePropertyAccess(user, body.propertyId);
    if (!body.roomId || !body.checkInDate || !body.checkOutDate) {
      throw new BadRequestException('roomId, checkInDate, and checkOutDate are required');
    }
    const nights = calculateNights(body.checkInDate, body.checkOutDate);

    // Idempotency guard
    if (body.idempotencyKey) {
      const existing = await this.db.queryOne(
        `SELECT * FROM reservations WHERE idempotency_key = $1`,
        [body.idempotencyKey],
      );
      if (existing) return { reservation: existing, idempotentHit: true };
    }

    const result = await this.db.transaction(async (tx) => {
      // Lock the room row to prevent concurrent double booking
      const room = await tx.queryOne<any>(
        `SELECT r.*, rc.base_price, rc.tax_rate_percent, rc.id AS cat_id,
                COALESCE(rc.zone_name, 'Main Resort') AS zone_name, p.code AS property_code
         FROM rooms r
         JOIN room_categories rc ON rc.id = r.category_id
         JOIN properties p ON p.id = r.property_id
         WHERE r.id = $1 AND r.property_id = $2 AND r.organization_id = $3
           AND COALESCE(r.is_archived, FALSE) = FALSE AND COALESCE(r.is_active, TRUE) = TRUE
         FOR UPDATE`,
        [body.roomId, propertyId, user.organizationId],
      );
      if (!room) throw new NotFoundException('Selected accommodation unit is inactive or not found for this property');

      // G1: Enforce active weather safety holds on tent/outdoor zones
      const weatherHold = await tx.queryOne<{ reason: string; zone_name: string }>(
        `SELECT reason, zone_name FROM weather_holds
         WHERE property_id = $1 AND zone_name = $2 AND is_active = TRUE AND block_new_bookings = TRUE
           AND start_date < $4::date AND end_date > $3::date
         LIMIT 1`,
        [propertyId, room.zone_name, body.checkInDate, body.checkOutDate],
      );
      if (weatherHold) {
        throw new ConflictException(
          `Zone "${weatherHold.zone_name}" is under an active weather safety hold: ${weatherHold.reason}`,
        );
      }

      // G1: Enforce B2B partner allotment net availability (unless explicitly marked as a B2B partner booking)
      if (!body.isB2bBooking) {
        const capRes = await tx.queryOne<{ total_units: number; booked_units: number; b2b_reserved: number }>(
          `SELECT
             (SELECT COUNT(*)::int FROM rooms WHERE category_id = $1 AND property_id = $2 AND COALESCE(is_archived, FALSE) = FALSE AND operational_status <> 'out_of_service') AS total_units,
             (SELECT COUNT(DISTINCT rr.room_id)::int FROM reservation_rooms rr JOIN reservations res ON res.id = rr.reservation_id
              WHERE rr.category_id = $1 AND res.status IN ('tentative','confirmed','checked_in')
                AND res.check_in_date < $4::date AND res.check_out_date > $3::date) AS booked_units,
             (SELECT COALESCE(SUM(GREATEST(0, allotted_count - sold_count)), 0)::int FROM b2b_allotments
              WHERE category_id = $1 AND property_id = $2 AND status = 'active'
                AND start_date < $4::date AND end_date > $3::date) AS b2b_reserved`,
          [room.cat_id, propertyId, body.checkInDate, body.checkOutDate],
        );
        const netAvailable =
          (capRes?.total_units || 0) - (capRes?.booked_units || 0) - (capRes?.b2b_reserved || 0);
        if (netAvailable <= 0) {
          throw new ConflictException(
            'Remaining units in this category are reserved for active B2B partner allotments for these dates',
          );
        }
      }

      // Check overlapping active reservations
      const conflict = await tx.queryOne<{ booking_reference: string }>(
        `SELECT res.booking_reference
         FROM reservation_rooms rr
         JOIN reservations res ON res.id = rr.reservation_id
         WHERE rr.room_id = $1
           AND res.status IN ('tentative', 'confirmed', 'checked_in')
           AND res.check_in_date < $3::date
           AND res.check_out_date > $2::date
         LIMIT 1`,
        [body.roomId, body.checkInDate, body.checkOutDate],
      );
      if (conflict) {
        throw new ConflictException(
          `Room ${room.room_number} is already allocated (${conflict.booking_reference}) for overlapping dates`,
        );
      }

      // Check maintenance blocks
      const block = await tx.queryOne<{ reason: string }>(
        `SELECT reason FROM room_blocks
         WHERE room_id = $1 AND start_date < $3::date AND end_date > $2::date LIMIT 1`,
        [body.roomId, body.checkInDate, body.checkOutDate],
      );
      if (block) {
        throw new ConflictException(`Room ${room.room_number} is blocked for maintenance: ${block.reason}`);
      }

      // Resolve or create guest
      let guestId = body.guestId;
      if (!guestId) {
        if (!body.guestName || !body.guestMobile) {
          throw new BadRequestException('guestId or guestName + guestMobile are required');
        }
        const existingGuest = await tx.queryOne<{ id: string }>(
          `SELECT id FROM guests WHERE organization_id = $1 AND mobile = $2 LIMIT 1`,
          [user.organizationId, body.guestMobile.trim()],
        );
        if (existingGuest) {
          guestId = existingGuest.id;
        } else {
          const g = await tx.queryOne<{ id: string }>(
            `INSERT INTO guests (organization_id, guest_code, full_name, mobile, email)
             VALUES ($1, $2, $3, $4, $5) RETURNING id`,
            [
              user.organizationId,
              generateCode('RRG'),
              body.guestName.trim(),
              body.guestMobile.trim(),
              body.guestEmail?.trim() || null,
            ],
          );
          guestId = g!.id;
        }
      }

      // Resolve B2B partner allotment or direct B2B partner before pricing
      let resolvedPartnerId: string | null = body.b2bPartnerId || null;
      let resolvedAllotment: any = null;
      let partnerCommissionPercent = 0;

      if (body.b2bAllotmentId) {
        const al = await tx.queryOne<any>(
          `SELECT ba.*, bp.commission_percent
           FROM b2b_allotments ba
           JOIN b2b_partners bp ON bp.id = ba.partner_id
           WHERE ba.id = $1 AND ba.property_id = $2 AND ba.organization_id = $3 AND ba.status = 'active'
           FOR UPDATE`,
          [body.b2bAllotmentId, propertyId, user.organizationId],
        );
        if (!al) throw new BadRequestException('Selected B2B allotment is not active for this property');
        if (al.category_id !== room.cat_id) {
          throw new BadRequestException('Selected room does not belong to the B2B partner allotment category');
        }
        if (Number(al.sold_count) >= Number(al.allotted_count)) {
          throw new ConflictException('B2B partner allotment has no remaining units');
        }
        resolvedAllotment = al;
        resolvedPartnerId = al.partner_id;
        partnerCommissionPercent = Number(al.commission_percent || 0);
      } else if (resolvedPartnerId) {
        const partner = await tx.queryOne<any>(
          `SELECT id, commission_percent FROM b2b_partners WHERE id = $1 AND organization_id = $2 AND status = 'active'`,
          [resolvedPartnerId, user.organizationId],
        );
        if (!partner) throw new BadRequestException('Selected B2B partner is not active');
        partnerCommissionPercent = Number(partner.commission_percent || 0);
      }

      // Effective-date rate resolution
      const rateRule = await tx.queryOne<{ weekday_price: string; weekend_price: string }>(
        `SELECT weekday_price, weekend_price FROM room_rates
         WHERE category_id = $1 AND is_active = TRUE
           AND start_date <= $2::date AND end_date >= $2::date
         ORDER BY priority DESC LIMIT 1`,
        [room.cat_id, body.checkInDate],
      );
      const dayOfWeek = new Date(`${body.checkInDate}T00:00:00Z`).getUTCDay();
      const isWeekend = dayOfWeek === 5 || dayOfWeek === 6;
      const nightlyPrice =
        body.nightlyRate !== undefined
          ? toPaise(body.nightlyRate)
          : resolvedAllotment && Number(resolvedAllotment.net_rate) > 0
            ? toPaise(resolvedAllotment.net_rate)
            : toPaise(rateRule ? (isWeekend ? rateRule.weekend_price : rateRule.weekday_price) : room.base_price);

      const subtotalPaise = nightlyPrice * nights;
      const discountPaise = body.discountAmount ? toPaise(body.discountAmount) : 0;
      const taxablePaise = Math.max(0, subtotalPaise - discountPaise);
      // Dynamic Indian GST Slab based on actual post-discount nightly tariff (<= 7500 => 12%, > 7500 => 18%)
      const effectiveNightlyInr = taxablePaise / nights / 100;
      const taxRate = calculateIndiaHotelGstRate(effectiveNightlyInr);
      const taxPaise = Math.round((taxablePaise * taxRate) / 100);
      const totalPaise = taxablePaise + taxPaise;
      const advancePaise = body.advancePaid ? toPaise(body.advancePaid) : 0;
      const balancePaise = Math.max(0, totalPaise - advancePaise);
      const commissionPaise =
        resolvedPartnerId && (!resolvedAllotment || Number(resolvedAllotment.net_rate) <= 0)
          ? Math.round((taxablePaise * partnerCommissionPercent) / 100)
          : 0;
      const effectiveSource =
        resolvedPartnerId && (!body.source || body.source === 'direct')
          ? 'b2b_partner'
          : body.source || 'direct';

      const bookingRef = generateCode(room.property_code);
      const resRow = await tx.queryOne<any>(
        `INSERT INTO reservations
         (organization_id, property_id, booking_reference, guest_id, check_in_date, check_out_date,
          adults, children, status, source, subtotal_amount, discount_amount, tax_amount,
          total_amount, advance_paid, balance_due, special_requests, idempotency_key,
          b2b_partner_id, b2b_allotment_id, commission_amount, created_by)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20,$21,$22)
         RETURNING *`,
        [
          user.organizationId,
          propertyId,
          bookingRef,
          guestId,
          body.checkInDate,
          body.checkOutDate,
          body.adults ?? 2,
          body.children ?? 0,
          body.status || 'confirmed',
          effectiveSource,
          formatMoney(subtotalPaise),
          formatMoney(discountPaise),
          formatMoney(taxPaise),
          formatMoney(totalPaise),
          formatMoney(advancePaise),
          formatMoney(balancePaise),
          body.specialRequests || null,
          body.idempotencyKey || null,
          resolvedPartnerId,
          resolvedAllotment?.id || null,
          formatMoney(commissionPaise),
          user.userId,
        ],
      );

      await tx.query(
        `INSERT INTO reservation_rooms
         (organization_id, property_id, reservation_id, room_id, category_id, nightly_rate, nights, line_total)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8)`,
        [
          user.organizationId,
          propertyId,
          resRow.id,
          room.id,
          room.cat_id,
          formatMoney(nightlyPrice),
          nights,
          formatMoney(subtotalPaise),
        ],
      );

      // Record advance payment if provided
      if (advancePaise > 0) {
        await tx.query(
          `INSERT INTO payments
           (organization_id, property_id, payment_reference, reservation_id, guest_id, amount, payment_method, status, notes, recorded_by)
           VALUES ($1,$2,$3,$4,$5,$6,$7,'paid','Booking advance payment',$8)`,
          [
            user.organizationId,
            propertyId,
            generateCode('PAY'),
            resRow.id,
            guestId,
            formatMoney(advancePaise),
            body.paymentMethod || 'upi',
            user.userId,
          ],
        );
      }

      // F3: If linked to a B2B partner allotment, increment partner sold_count atomically
      if (resolvedAllotment) {
        await tx.query(
          `UPDATE b2b_allotments SET sold_count = sold_count + 1, updated_at = NOW() WHERE id = $1`,
          [resolvedAllotment.id],
        );
      }

      return resRow;
    });

    await this.audit.log({
      organizationId: user.organizationId,
      propertyId,
      userId: user.userId,
      action: 'create',
      module: 'pms',
      recordId: result.id,
      newValue: { bookingReference: result.booking_reference, totalAmount: result.total_amount },
    });

    await this.audit.notify({
      organizationId: user.organizationId,
      propertyId,
      eventType: 'booking_created',
      title: `New Reservation ${result.booking_reference}`,
      message: `Booking created for ${result.check_in_date} to ${result.check_out_date} (INR ${result.total_amount})`,
      linkUrl: '/reservations',
    });
    this.events.emit({ organizationId: user.organizationId, propertyId, type: 'booking', action: 'created' });

    return { reservation: result };
  }

  // F3: Update reservation status (cancel / no_show / confirm)
  @Patch('reservations/:id/status')
  @RequirePermissions('pms:edit')
  async updateReservationStatus(
    @CurrentUser() user: AuthUserContext,
    @Param('id') id: string,
    @Body() body: { status: 'confirmed' | 'cancelled' | 'no_show'; reason?: string },
  ) {
    const allowed = ['confirmed', 'cancelled', 'no_show'];
    if (!allowed.includes(body.status)) {
      throw new BadRequestException(`Invalid status transition: ${body.status}`);
    }
    const { existing, updated } = await this.db.transaction(async (tx) => {
      const existingRow = await tx.queryOne<any>(
        `SELECT * FROM reservations WHERE id = $1 AND organization_id = $2 FOR UPDATE`,
        [id, user.organizationId],
      );
      if (!existingRow) throw new NotFoundException('Reservation not found');
      assertSinglePropertyAccess(user, existingRow.property_id);
      if (['checked_in', 'checked_out'].includes(existingRow.status) && ['cancelled', 'no_show'].includes(body.status)) {
        throw new BadRequestException(`Cannot change reservation from ${existingRow.status} to ${body.status}`);
      }

      const updatedRow = await tx.queryOne<any>(
        `UPDATE reservations
         SET status = $1::varchar,
             cancellation_reason = COALESCE($2, cancellation_reason),
             updated_at = NOW()
         WHERE id = $3 RETURNING *`,
        [body.status, body.reason || null, id],
      );

      // Restore B2B partner allotment sold_count when cancelling/no-showing an active B2B booking
      const wasActive = ['tentative', 'confirmed', 'checked_in'].includes(existingRow.status);
      const isNowInactive = ['cancelled', 'no_show'].includes(body.status);
      if (wasActive && isNowInactive && existingRow.b2b_allotment_id) {
        await tx.query(
          `UPDATE b2b_allotments SET sold_count = GREATEST(0, sold_count - 1), updated_at = NOW() WHERE id = $1`,
          [existingRow.b2b_allotment_id],
        );
      }

      return { existing: existingRow, updated: updatedRow };
    });
    await this.audit.log({
      organizationId: user.organizationId,
      propertyId: existing.property_id,
      userId: user.userId,
      action: `reservation_${body.status}`,
      module: 'pms',
      recordId: id,
      previousValue: { status: existing.status },
      newValue: { status: body.status, reason: body.reason },
    });
    this.events.emit({
      organizationId: user.organizationId,
      propertyId: existing.property_id,
      type: 'booking',
      action: body.status,
    });
    return { reservation: updated };
  }

  // F3: Record advance or partial payment on an existing reservation
  @Post('reservations/:id/payments')
  @RequirePermissions('pms:edit')
  async recordReservationPayment(
    @CurrentUser() user: AuthUserContext,
    @Param('id') id: string,
    @Body() body: { amount: number; paymentMethod?: string; notes?: string },
  ) {
    if (!body.amount || Number(body.amount) <= 0) {
      throw new BadRequestException('Positive payment amount is required');
    }
    const result = await this.db.transaction(async (tx) => {
      const res = await tx.queryOne<any>(
        `SELECT * FROM reservations WHERE id = $1 AND organization_id = $2 FOR UPDATE`,
        [id, user.organizationId],
      );
      if (!res) throw new NotFoundException('Reservation not found');
      assertSinglePropertyAccess(user, res.property_id);

      const amtPaise = toPaise(body.amount);
      const folio = await tx.queryOne<any>(`SELECT * FROM guest_folios WHERE reservation_id = $1 FOR UPDATE`, [id]);
      const newPaidPaise = toPaise(res.advance_paid) + amtPaise;
      const effectiveTotalPaise = folio ? toPaise(folio.total_charges) : toPaise(res.total_amount);
      const newBalancePaise = Math.max(0, effectiveTotalPaise - newPaidPaise);

      const payment = await tx.queryOne(
        `INSERT INTO payments
         (organization_id, property_id, payment_reference, reservation_id, guest_id, amount, payment_method, status, notes, recorded_by)
         VALUES ($1,$2,$3,$4,$5,$6,$7,'paid',$8,$9) RETURNING *`,
        [
          user.organizationId,
          res.property_id,
          generateCode('PAY'),
          id,
          res.guest_id,
          formatMoney(amtPaise),
          body.paymentMethod || 'upi',
          body.notes || `Payment for ${res.booking_reference}`,
          user.userId,
        ],
      );

      const updatedRes = await tx.queryOne<any>(
        `UPDATE reservations
         SET advance_paid = $1,
             balance_due = $2,
             status = CASE WHEN status = 'tentative' THEN 'confirmed' ELSE status END,
             updated_at = NOW()
         WHERE id = $3 RETURNING *`,
        [formatMoney(newPaidPaise), formatMoney(newBalancePaise), id],
      );

      // Sync active folio if checked-in
      if (folio) {
        const fPaid = toPaise(folio.total_payments) + amtPaise;
        const fBal = Math.max(0, toPaise(folio.total_charges) - fPaid);
        await tx.query(
          `UPDATE guest_folios SET total_payments = $1, balance_due = $2, updated_at = NOW() WHERE id = $3`,
          [formatMoney(fPaid), formatMoney(fBal), folio.id],
        );
      }
      return { reservation: updatedRes, payment };
    });

    this.events.emit({
      organizationId: user.organizationId,
      propertyId: result.reservation.property_id,
      type: 'booking',
      action: 'payment_recorded',
    });
    return result;
  }

  @Get('calendar')
  @RequirePermissions('pms:view')
  async getCalendar(
    @CurrentUser() user: AuthUserContext,
    @Query('propertyId') propertyId?: string,
    @Query('from') from?: string,
    @Query('to') to?: string,
  ) {
    const pids = resolveScopedPropertyIds(user, propertyId);
    const startDate = from || new Date(Date.now() - 2 * 86_400_000).toISOString().slice(0, 10);
    const endDate = to || new Date(Date.now() + 14 * 86_400_000).toISOString().slice(0, 10);

    const rooms = await this.db.query(
      `SELECT r.id, r.room_number, COALESCE(r.unit_code, r.room_number) AS unit_code, r.name,
              r.operational_status, r.housekeeping_status,
              rc.name AS category_name, COALESCE(rc.internal_name, rc.name) AS internal_category_name,
              rc.is_standalone, rc.accommodation_type, p.name AS property_name, p.code AS property_code
       FROM rooms r
       JOIN room_categories rc ON rc.id = r.category_id
       JOIN properties p ON p.id = r.property_id
       WHERE r.organization_id = $1 AND r.property_id = ANY($2::uuid[])
         AND COALESCE(r.is_archived, FALSE) = FALSE AND COALESCE(r.is_active, TRUE) = TRUE AND rc.status = 'active'
       ORDER BY p.code, rc.name, r.room_number`,
      [user.organizationId, pids],
    );

    const bookings = await this.db.query(
      `SELECT res.id, res.booking_reference, res.check_in_date, res.check_out_date, res.status,
              res.total_amount, res.balance_due, g.full_name AS guest_name, rr.room_id
       FROM reservations res
       JOIN reservation_rooms rr ON rr.reservation_id = res.id
       JOIN guests g ON g.id = res.guest_id
       WHERE res.organization_id = $1
         AND res.property_id = ANY($2::uuid[])
         AND res.status NOT IN ('cancelled', 'no_show')
         AND res.check_in_date < $4::date
         AND res.check_out_date > $3::date`,
      [user.organizationId, pids, startDate, endDate],
    );

    const blocks = await this.db.query(
      `SELECT * FROM room_blocks
       WHERE organization_id = $1 AND property_id = ANY($2::uuid[])
         AND start_date < $4::date AND end_date > $3::date`,
      [user.organizationId, pids, startDate, endDate],
    );

    return { from: startDate, to: endDate, rooms: rooms.rows, bookings: bookings.rows, blocks: blocks.rows };
  }

  @Post('room-blocks')
  @RequirePermissions('pms:edit')
  async createRoomBlock(
    @CurrentUser() user: AuthUserContext,
    @Body() body: { propertyId: string; roomId: string; startDate: string; endDate: string; reason: string; blockType?: string },
  ) {
    const propertyId = assertSinglePropertyAccess(user, body.propertyId);
    if (!body.roomId || !body.startDate || !body.endDate) {
      throw new BadRequestException('roomId, startDate, and endDate are required');
    }
    const row = await this.db.queryOne(
      `INSERT INTO room_blocks (organization_id, property_id, room_id, start_date, end_date, block_type, reason, created_by)
       VALUES ($1,$2,$3,$4::date,$5::date,$6,$7,$8) RETURNING *`,
      [
        user.organizationId,
        propertyId,
        body.roomId,
        body.startDate,
        body.endDate,
        body.blockType || 'maintenance',
        body.reason || 'Maintenance Block',
        user.userId,
      ],
    );
    this.events.emit({ organizationId: user.organizationId, propertyId, type: 'booking', action: 'room_blocked' });
    return { block: row };
  }

  @Delete('room-blocks/:id')
  @RequirePermissions('pms:edit')
  async deleteRoomBlock(@CurrentUser() user: AuthUserContext, @Param('id') id: string) {
    const existing = await this.db.queryOne<any>(
      `SELECT * FROM room_blocks WHERE id = $1 AND organization_id = $2`,
      [id, user.organizationId],
    );
    if (!existing) throw new NotFoundException('Room block not found');
    assertSinglePropertyAccess(user, existing.property_id);
    await this.db.query(`DELETE FROM room_blocks WHERE id = $1`, [id]);
    this.events.emit({
      organizationId: user.organizationId,
      propertyId: existing.property_id,
      type: 'booking',
      action: 'room_unblocked',
    });
    return { ok: true };
  }

  @Post('reservations/:id/reassign-room')
  @RequirePermissions('pms:edit')
  async reassignRoom(
    @CurrentUser() user: AuthUserContext,
    @Param('id') id: string,
    @Body() body: { newRoomId: string },
  ) {
    if (!body.newRoomId) throw new BadRequestException('newRoomId is required');
    return this.db.transaction(async (tx) => {
      const res = await tx.queryOne<any>(
        `SELECT * FROM reservations WHERE id = $1 AND organization_id = $2`,
        [id, user.organizationId],
      );
      if (!res) throw new NotFoundException('Reservation not found');
      assertSinglePropertyAccess(user, res.property_id);

      const newRoom = await tx.queryOne<any>(
        `SELECT * FROM rooms WHERE id = $1 AND property_id = $2 FOR UPDATE`,
        [body.newRoomId, res.property_id],
      );
      if (!newRoom) throw new NotFoundException('Target room not found in the same property');

      const conflict = await tx.queryOne<{ booking_reference: string }>(
        `SELECT r2.booking_reference FROM reservation_rooms rr
         JOIN reservations r2 ON r2.id = rr.reservation_id
         WHERE rr.room_id = $1 AND r2.id <> $2
           AND r2.status IN ('tentative', 'confirmed', 'checked_in')
           AND r2.check_in_date < $4::date AND r2.check_out_date > $3::date LIMIT 1`,
        [body.newRoomId, id, res.check_in_date, res.check_out_date],
      );
      if (conflict) {
        throw new ConflictException(`Target room conflicts with booking ${conflict.booking_reference}`);
      }

      await tx.query(
        `UPDATE reservation_rooms SET room_id = $1, category_id = $2 WHERE reservation_id = $3`,
        [newRoom.id, newRoom.category_id, id],
      );
      return { ok: true, reservationId: id, newRoomId: newRoom.id, roomNumber: newRoom.room_number };
    });
  }

  @Post('reservations/:id/checkin')
  @RequirePermissions('pms:edit')
  async checkIn(
    @CurrentUser() user: AuthUserContext,
    @Param('id') id: string,
    @Body() body: { idDocumentType?: string; idReferenceMasked?: string; advancePaid?: number; paymentMethod?: string; notes?: string },
  ) {
    const result = await this.db.transaction(async (tx) => {
      const res = await tx.queryOne<any>(
        `SELECT * FROM reservations WHERE id = $1 AND organization_id = $2 FOR UPDATE`,
        [id, user.organizationId],
      );
      if (!res) throw new NotFoundException('Reservation not found');
      assertSinglePropertyAccess(user, res.property_id);
      if (!['confirmed', 'tentative'].includes(res.status)) {
        throw new BadRequestException(`Cannot check-in reservation in status: ${res.status}`);
      }

      const rr = await tx.queryOne<any>(
        `SELECT * FROM reservation_rooms WHERE reservation_id = $1 LIMIT 1`,
        [id],
      );

      let extraAdvancePaise = body.advancePaid ? toPaise(body.advancePaid) : 0;
      const newAdvancePaise = toPaise(res.advance_paid) + extraAdvancePaise;
      const newBalancePaise = Math.max(0, toPaise(res.total_amount) - newAdvancePaise);

      await tx.query(
        `UPDATE reservations SET status = 'checked_in', advance_paid = $1, balance_due = $2, updated_at = NOW() WHERE id = $3`,
        [formatMoney(newAdvancePaise), formatMoney(newBalancePaise), id],
      );

      if (rr) {
        await tx.query(`UPDATE rooms SET operational_status = 'occupied', updated_at = NOW() WHERE id = $1`, [rr.room_id]);
        await tx.query(
          `INSERT INTO checkin_records (organization_id, property_id, reservation_id, guest_id, room_id, id_document_type, id_reference_masked, verified_by, notes)
           VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9)`,
          [
            user.organizationId,
            res.property_id,
            id,
            res.guest_id,
            rr.room_id,
            body.idDocumentType || 'Aadhaar/Passport',
            body.idReferenceMasked || 'XXXX-XXXX',
            user.userId,
            body.notes || null,
          ],
        );
      }

      if (extraAdvancePaise > 0) {
        await tx.query(
          `INSERT INTO payments (organization_id, property_id, payment_reference, reservation_id, guest_id, amount, payment_method, status, notes, recorded_by)
           VALUES ($1,$2,$3,$4,$5,$6,$7,'paid','Check-in payment',$8)`,
          [
            user.organizationId,
            res.property_id,
            generateCode('PAY'),
            id,
            res.guest_id,
            formatMoney(extraAdvancePaise),
            body.paymentMethod || 'upi',
            user.userId,
          ],
        );
      }

      // Create or ensure active guest folio
      let folio = await tx.queryOne<any>(`SELECT * FROM guest_folios WHERE reservation_id = $1`, [id]);
      if (!folio) {
        folio = await tx.queryOne<any>(
          `INSERT INTO guest_folios (organization_id, property_id, reservation_id, guest_id, folio_number, status, total_charges, total_payments, balance_due)
           VALUES ($1,$2,$3,$4,$5,'open',$6,$7,$8) RETURNING *`,
          [
            user.organizationId,
            res.property_id,
            id,
            res.guest_id,
            generateCode('FOL'),
            res.total_amount,
            formatMoney(newAdvancePaise),
            formatMoney(newBalancePaise),
          ],
        );
        await tx.query(
          `INSERT INTO folio_charges (organization_id, property_id, folio_id, charge_type, description, quantity, unit_price, tax_amount, total_amount, posted_by)
           VALUES ($1,$2,$3,'accommodation',$4,1,$5,$6,$7,$8)`,
          [
            user.organizationId,
            res.property_id,
            folio.id,
            `Accommodation (${res.check_in_date} to ${res.check_out_date})`,
            res.subtotal_amount,
            res.tax_amount,
            res.total_amount,
            user.userId,
          ],
        );
      }
      return { reservationId: id, propertyId: res.property_id, folio };
    });

    await this.audit.log({
      organizationId: user.organizationId,
      propertyId: result.propertyId,
      userId: user.userId,
      action: 'checkin',
      module: 'pms',
      recordId: id,
    });
    this.events.emit({
      organizationId: user.organizationId,
      propertyId: result.propertyId,
      type: 'booking',
      action: 'checked_in',
    });
    return { reservationId: result.reservationId, folio: result.folio };
  }

  @Get('reservations/:id/folio')
  @RequirePermissions('pms:view')
  async getFolio(@CurrentUser() user: AuthUserContext, @Param('id') id: string) {
    const folio = await this.db.queryOne<any>(
      `SELECT gf.*, r.booking_reference, r.status AS reservation_status, g.full_name AS guest_name, g.mobile AS guest_mobile
       FROM guest_folios gf
       JOIN reservations r ON r.id = gf.reservation_id
       JOIN guests g ON g.id = gf.guest_id
       WHERE gf.reservation_id = $1 AND gf.organization_id = $2`,
      [id, user.organizationId],
    );
    if (!folio) throw new NotFoundException('Guest folio not found');
    assertSinglePropertyAccess(user, folio.property_id);

    const charges = await this.db.query(
      `SELECT * FROM folio_charges WHERE folio_id = $1 ORDER BY posted_at ASC`,
      [folio.id],
    );
    const payments = await this.db.query(
      `SELECT * FROM payments WHERE reservation_id = $1 ORDER BY paid_at ASC`,
      [id],
    );
    return { folio, charges: charges.rows, payments: payments.rows };
  }

  @Post('reservations/:id/checkout')
  @RequirePermissions('pms:edit')
  async checkOut(
    @CurrentUser() user: AuthUserContext,
    @Param('id') id: string,
    @Body() body: { paymentAmount?: number; paymentMethod?: string; discountAmount?: number; notes?: string },
  ) {
    const result = await this.db.transaction(async (tx) => {
      const res = await tx.queryOne<any>(
        `SELECT r.*, g.full_name AS guest_name, p.invoice_prefix
         FROM reservations r
         JOIN guests g ON g.id = r.guest_id
         JOIN properties p ON p.id = r.property_id
         WHERE r.id = $1 AND r.organization_id = $2 FOR UPDATE`,
        [id, user.organizationId],
      );
      if (!res) throw new NotFoundException('Reservation not found');
      assertSinglePropertyAccess(user, res.property_id);
      if (res.status !== 'checked_in') {
        throw new BadRequestException(`Reservation must be checked_in to checkout (current: ${res.status})`);
      }

      const folio = await tx.queryOne<any>(
        `SELECT * FROM guest_folios WHERE reservation_id = $1 FOR UPDATE`,
        [id],
      );
      if (!folio) throw new NotFoundException('Active folio not found');

      const charges = await tx.query<any>(
        `SELECT * FROM folio_charges WHERE folio_id = $1 ORDER BY posted_at ASC`,
        [folio.id],
      );

      let totalChargesPaise = 0;
      let totalTaxPaise = 0;
      for (const c of charges.rows) {
        totalChargesPaise += toPaise(c.total_amount);
        totalTaxPaise += toPaise(c.tax_amount);
      }

      const extraDiscountPaise = body.discountAmount ? toPaise(body.discountAmount) : 0;
      const netTotalPaise = Math.max(0, totalChargesPaise - extraDiscountPaise);
      const alreadyPaidPaise = toPaise(folio.total_payments);
      const settlementPaise = body.paymentAmount ? toPaise(body.paymentAmount) : 0;
      const finalPaidPaise = alreadyPaidPaise + settlementPaise;
      const balanceDuePaise = Math.max(0, netTotalPaise - finalPaidPaise);
      const cgstPaise = Math.floor(totalTaxPaise / 2);
      const sgstPaise = totalTaxPaise - cgstPaise;

      // G3: Group charges by folio_bucket so split folios generate separate GST invoices per bucket
      const bucketMap = new Map<string, any[]>();
      for (const c of charges.rows) {
        const bucket = c.folio_bucket || 'primary';
        if (!bucketMap.has(bucket)) bucketMap.set(bucket, []);
        bucketMap.get(bucket)!.push(c);
      }
      const buckets = Array.from(bucketMap.entries());
      const generatedInvoices: any[] = [];
      let remainingPaidPoolPaise = finalPaidPaise;

      for (const [bucketName, bucketCharges] of buckets) {
        let bTotalPaise = 0;
        let bTaxPaise = 0;
        for (const c of bucketCharges) {
          bTotalPaise += toPaise(c.total_amount);
          bTaxPaise += toPaise(c.tax_amount);
        }
        const bDiscountPaise = bucketName === buckets[0][0] ? extraDiscountPaise : 0;
        const bNetPaise = Math.max(0, bTotalPaise - bDiscountPaise);
        const bPaidPaise = Math.min(bNetPaise, remainingPaidPoolPaise);
        remainingPaidPoolPaise = Math.max(0, remainingPaidPoolPaise - bPaidPaise);
        const bBalPaise = Math.max(0, bNetPaise - bPaidPaise);
        const bCgstPaise = Math.floor(bTaxPaise / 2);
        const bSgstPaise = bTaxPaise - bCgstPaise;

        const propRow = await tx.queryOne<{ invoice_counter: number }>(
          `UPDATE properties SET invoice_counter = invoice_counter + 1 WHERE id = $1 RETURNING invoice_counter`,
          [res.property_id],
        );
        const suffix = buckets.length > 1 ? `-${bucketName.toUpperCase().slice(0, 4)}` : '';
        const invoiceNumber = `${res.invoice_prefix}-${new Date().getFullYear()}-${propRow!.invoice_counter}${suffix}`;

        const billToName =
          bucketName === 'company' && res.company_name ? res.company_name : res.guest_name;
        const billToGstin =
          bucketName === 'company' && res.company_gstin ? res.company_gstin : null;

        const inv = await tx.queryOne<any>(
          `INSERT INTO invoices
           (organization_id, property_id, invoice_number, invoice_type, reservation_id, guest_id, customer_name, customer_gstin,
            subtotal_amount, discount_amount, cgst_amount, sgst_amount, tax_amount, total_amount, paid_amount, balance_due, status, created_by)
           VALUES ($1,$2,$3,'consolidated_checkout',$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17)
           RETURNING *`,
          [
            user.organizationId,
            res.property_id,
            invoiceNumber,
            id,
            res.guest_id,
            billToName,
            billToGstin,
            formatMoney(Math.max(0, bTotalPaise - bTaxPaise)),
            formatMoney(bDiscountPaise),
            formatMoney(bCgstPaise),
            formatMoney(bSgstPaise),
            formatMoney(bTaxPaise),
            formatMoney(bNetPaise),
            formatMoney(bPaidPaise),
            formatMoney(bBalPaise),
            bBalPaise === 0 ? 'paid' : bPaidPaise > 0 ? 'partially_paid' : 'issued',
            user.userId,
          ],
        );

        for (const c of bucketCharges) {
          await tx.query(
            `INSERT INTO invoice_items (invoice_id, description, quantity, unit_price, tax_amount, total_amount)
             VALUES ($1,$2,$3,$4,$5,$6)`,
            [inv.id, c.description, c.quantity, c.unit_price, c.tax_amount, c.total_amount],
          );
        }
        generatedInvoices.push({ ...inv, folio_bucket: bucketName });
      }

      const invoice = generatedInvoices[0];

      if (settlementPaise > 0) {
        const pay = await tx.queryOne<{ id: string }>(
          `INSERT INTO payments
           (organization_id, property_id, payment_reference, invoice_id, reservation_id, guest_id, amount, payment_method, status, notes, recorded_by)
           VALUES ($1,$2,$3,$4,$5,$6,$7,$8,'paid','Final checkout settlement',$9) RETURNING id`,
          [
            user.organizationId,
            res.property_id,
            generateCode('PAY'),
            invoice.id,
            id,
            res.guest_id,
            formatMoney(settlementPaise),
            body.paymentMethod || 'card',
            user.userId,
          ],
        );
        await tx.query(
          `INSERT INTO payment_allocations (payment_id, invoice_id, allocated_amount) VALUES ($1,$2,$3)`,
          [pay!.id, invoice.id, formatMoney(settlementPaise)],
        );
      }

      await tx.query(
        `UPDATE guest_folios SET status = $1, total_charges = $2, total_payments = $3, balance_due = $4, updated_at = NOW() WHERE id = $5`,
        [balanceDuePaise === 0 ? 'settled' : 'closed', formatMoney(netTotalPaise), formatMoney(finalPaidPaise), formatMoney(balanceDuePaise), folio.id],
      );
      await tx.query(
        `UPDATE reservations SET status = 'checked_out', total_amount = $1, advance_paid = $2, balance_due = $3, updated_at = NOW() WHERE id = $4`,
        [formatMoney(netTotalPaise), formatMoney(finalPaidPaise), formatMoney(balanceDuePaise), id],
      );
      await tx.query(
        `INSERT INTO checkout_records (organization_id, property_id, reservation_id, folio_id, invoice_id, final_total, final_paid, outstanding_at_checkout, processed_by, notes)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)`,
        [
          user.organizationId,
          res.property_id,
          id,
          folio.id,
          invoice.id,
          formatMoney(netTotalPaise),
          formatMoney(finalPaidPaise),
          formatMoney(balanceDuePaise),
          user.userId,
          body.notes || null,
        ],
      );

      // Mark room available + dirty and auto-create housekeeping task
      const rr = await tx.queryOne<{ room_id: string }>(
        `SELECT room_id FROM reservation_rooms WHERE reservation_id = $1 LIMIT 1`,
        [id],
      );
      if (rr) {
        await tx.query(
          `UPDATE rooms SET operational_status = 'available', housekeeping_status = 'dirty', updated_at = NOW() WHERE id = $1`,
          [rr.room_id],
        );
        await tx.query(
          `INSERT INTO housekeeping_tasks (organization_id, property_id, room_id, task_type, priority, status, notes)
           VALUES ($1,$2,$3,'checkout_clean','high','dirty',$4)`,
          [user.organizationId, res.property_id, rr.room_id, `Auto-created after checkout of ${res.booking_reference}`],
        );
      }

      return { invoice, invoices: generatedInvoices, balanceDue: formatMoney(balanceDuePaise), propertyId: res.property_id };
    });

    await this.audit.log({
      organizationId: user.organizationId,
      propertyId: result.propertyId,
      userId: user.userId,
      action: 'checkout',
      module: 'pms',
      recordId: id,
      newValue: { invoiceNumber: result.invoice.invoice_number, total: result.invoice.total_amount },
    });
    this.events.emit({
      organizationId: user.organizationId,
      propertyId: result.propertyId,
      type: 'booking',
      action: 'checked_out',
    });
    return { invoice: result.invoice, invoices: result.invoices, balanceDue: result.balanceDue };
  }

  @Get('housekeeping')
  @RequireAnyPermission('pms:view', 'housekeeping:view')
  async listHousekeeping(@CurrentUser() user: AuthUserContext, @Query('propertyId') propertyId?: string) {
    const pids = resolveScopedPropertyIds(user, propertyId);
    const rows = await this.db.query(
      `SELECT ht.*, r.room_number, r.name AS room_name, p.name AS property_name,
              e.full_name AS assigned_employee_name
       FROM housekeeping_tasks ht
       JOIN rooms r ON r.id = ht.room_id
       JOIN properties p ON p.id = ht.property_id
       LEFT JOIN employees e ON e.id = ht.assigned_employee_id
       WHERE ht.organization_id = $1 AND ht.property_id = ANY($2::uuid[])
       ORDER BY ht.created_at DESC`,
      [user.organizationId, pids],
    );
    return { tasks: rows.rows };
  }

  @Post('housekeeping')
  @RequirePermissions('pms:create')
  async createHousekeeping(@CurrentUser() user: AuthUserContext, @Body() body: any) {
    const propertyId = assertSinglePropertyAccess(user, body.propertyId);
    const row = await this.db.queryOne(
      `INSERT INTO housekeeping_tasks (organization_id, property_id, room_id, assigned_employee_id, task_type, priority, status, notes)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8) RETURNING *`,
      [
        user.organizationId,
        propertyId,
        body.roomId,
        body.assignedEmployeeId || null,
        body.taskType || 'stayover_clean',
        body.priority || 'normal',
        body.status || 'dirty',
        body.notes || null,
      ],
    );
    return { task: row };
  }

  @Patch('housekeeping/:id')
  @RequireAnyPermission('pms:edit', 'housekeeping:edit')
  async updateHousekeeping(@CurrentUser() user: AuthUserContext, @Param('id') id: string, @Body() body: any) {
    const existing = await this.db.queryOne<any>(
      `SELECT * FROM housekeeping_tasks WHERE id = $1 AND organization_id = $2`,
      [id, user.organizationId],
    );
    if (!existing) throw new NotFoundException('Housekeeping task not found');
    assertSinglePropertyAccess(user, existing.property_id);

    const status = body.status || existing.status;
    const updated = await this.db.queryOne<any>(
      `UPDATE housekeeping_tasks
       SET status = $1::varchar,
           assigned_employee_id = COALESCE($2, assigned_employee_id),
           notes = COALESCE($3, notes),
           started_at = CASE WHEN $1::text = 'cleaning_in_progress' AND started_at IS NULL THEN NOW() ELSE started_at END,
           completed_at = CASE WHEN $1::text IN ('clean', 'inspected') THEN NOW() ELSE completed_at END,
           updated_at = NOW()
       WHERE id = $4 RETURNING *`,
      [status, body.assignedEmployeeId ?? null, body.notes ?? null, id],
    );

    await this.db.query(
      `UPDATE rooms SET housekeeping_status = $1, updated_at = NOW() WHERE id = $2`,
      [status, existing.room_id],
    );
    this.events.emit({
      organizationId: user.organizationId,
      propertyId: existing.property_id,
      type: 'housekeeping',
      action: 'updated',
    });
    return { task: updated };
  }
}
