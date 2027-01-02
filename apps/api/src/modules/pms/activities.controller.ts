import {
  Controller,
  Get,
  Post,
  Query,
  Body,
  UseGuards,
  BadRequestException,
  ConflictException,
  NotFoundException,
} from '@nestjs/common';
import { ApiTags, ApiBearerAuth } from '@nestjs/swagger';
import { DatabaseService } from '../../core/database.service';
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
import { toPaise, formatMoney } from '@rentcot/shared';

@ApiTags('Step 3: Day-Use, Hourly & Activity Slot Inventory')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard, PermissionsGuard)
@Controller('pms/activities')
export class ActivitiesController {
  constructor(
    private readonly db: DatabaseService,
    private readonly events: EventsService,
  ) {}

  private async ensureDefaultSlots(organizationId: string, propertyId: string): Promise<void> {
    const existing = await this.db.queryOne<{ cnt: number }>(
      `SELECT COUNT(*)::int AS cnt FROM activity_slots WHERE organization_id = $1 AND property_id = $2`,
      [organizationId, propertyId],
    );
    if ((existing?.cnt || 0) > 0) return;

    const defaults = [
      { name: 'Sarpanpally Lake Zipline — Morning Batch', type: 'activity_slot', start: '09:30', end: '11:00', cap: 15, price: 950, inst: 'Karthik Nair' },
      { name: 'ATV Quad Off-Road Trail — Midday Slot', type: 'activity_slot', start: '11:30', end: '13:00', cap: 8, price: 1450, inst: 'Suresh Verma' },
      { name: 'Sunset Kayaking & Archery Session', type: 'activity_slot', start: '16:30', end: '18:00', cap: 12, price: 850, inst: 'Karthik Nair' },
      { name: 'Day-Use Lakeside Cabana (4-Hour Pass)', type: 'day_use_cabana', start: '10:00', end: '14:00', cap: 4, price: 2500, inst: 'Front Desk' },
    ];
    for (const s of defaults) {
      await this.db.query(
        `INSERT INTO activity_slots (organization_id, property_id, name, slot_type, start_time, end_time, max_capacity, price, instructor_name)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9)`,
        [organizationId, propertyId, s.name, s.type, s.start, s.end, s.cap, s.price, s.inst],
      );
    }
  }

  @Get('slots')
  @RequirePermissions('pms:view')
  async listSlots(
    @CurrentUser() user: AuthUserContext,
    @Query('propertyId') propertyId?: string,
    @Query('date') date?: string,
  ) {
    const pids = resolveScopedPropertyIds(user, propertyId);
    const targetDate = date || new Date().toISOString().slice(0, 10);
    for (const pid of pids) {
      await this.ensureDefaultSlots(user.organizationId, pid);
    }

    const slots = await this.db.query(
      `SELECT s.*, p.name AS property_name, p.code AS property_code,
              COALESCE((
                SELECT SUM(b.quantity)::int FROM activity_slot_bookings b
                WHERE b.slot_id = s.id AND b.booking_date = $3::date AND b.status <> 'cancelled'
              ), 0) AS booked_count
       FROM activity_slots s
       JOIN properties p ON p.id = s.property_id
       WHERE s.organization_id = $1 AND s.property_id = ANY($2::uuid[]) AND s.is_active = TRUE
       ORDER BY s.start_time ASC, s.name ASC`,
      [user.organizationId, pids, targetDate],
    );

    const bookings = await this.db.query(
      `SELECT b.*, s.name AS slot_name, s.start_time, s.end_time, p.name AS property_name
       FROM activity_slot_bookings b
       JOIN activity_slots s ON s.id = b.slot_id
       JOIN properties p ON p.id = b.property_id
       WHERE b.organization_id = $1 AND b.property_id = ANY($2::uuid[]) AND b.booking_date = $3::date
       ORDER BY b.created_at DESC`,
      [user.organizationId, pids, targetDate],
    );

    return {
      date: targetDate,
      slots: slots.rows.map((s: any) => ({
        ...s,
        remaining_capacity: Math.max(0, Number(s.max_capacity) - Number(s.booked_count || 0)),
      })),
      bookings: bookings.rows,
    };
  }

  @Post('slots')
  @RequirePermissions('pms:create')
  async createSlot(@CurrentUser() user: AuthUserContext, @Body() body: any) {
    const propertyId = assertSinglePropertyAccess(user, body.propertyId);
    if (!body.name || !body.startTime || !body.endTime) {
      throw new BadRequestException('name, startTime, and endTime are required');
    }
    const row = await this.db.queryOne(
      `INSERT INTO activity_slots (organization_id, property_id, name, slot_type, start_time, end_time, max_capacity, price, instructor_name)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9) RETURNING *`,
      [
        user.organizationId,
        propertyId,
        body.name.trim(),
        body.slotType || 'activity_slot',
        body.startTime,
        body.endTime,
        Number(body.maxCapacity || 10),
        Number(body.price || 0),
        body.instructorName || null,
      ],
    );
    return { slot: row };
  }

  @Post('bookings')
  @RequirePermissions('pms:create')
  async bookSlot(
    @CurrentUser() user: AuthUserContext,
    @Body()
    body: {
      slotId: string;
      bookingDate: string;
      guestName: string;
      guestMobile?: string;
      quantity: number;
      paymentMethod?: string;
      reservationId?: string;
      postToRoomFolio?: boolean;
    },
  ) {
    if (!body.slotId || !body.bookingDate || !body.guestName || !body.quantity || body.quantity <= 0) {
      throw new BadRequestException('slotId, bookingDate, guestName, and positive quantity are required');
    }

    const result = await this.db.transaction(async (tx) => {
      const slot = await tx.queryOne<any>(
        `SELECT * FROM activity_slots WHERE id = $1 AND organization_id = $2 FOR UPDATE`,
        [body.slotId, user.organizationId],
      );
      if (!slot) throw new NotFoundException('Activity slot not found');
      assertSinglePropertyAccess(user, slot.property_id);

      const usedRes = await tx.queryOne<{ used: number }>(
        `SELECT COALESCE(SUM(quantity), 0)::int AS used FROM activity_slot_bookings
         WHERE slot_id = $1 AND booking_date = $2::date AND status <> 'cancelled'`,
        [slot.id, body.bookingDate],
      );
      const remaining = Number(slot.max_capacity) - Number(usedRes?.used || 0);
      if (body.quantity > remaining) {
        throw new ConflictException(`Only ${remaining} spot(s) remaining in ${slot.name} for ${body.bookingDate}`);
      }

      const unitPaise = toPaise(slot.price);
      const subtotalPaise = unitPaise * Number(body.quantity);
      const taxPaise = Math.round((subtotalPaise * Number(slot.tax_rate_percent || 18)) / 100);
      const totalPaise = subtotalPaise + taxPaise;
      const isRoomCharge = Boolean(body.postToRoomFolio || body.paymentMethod === 'room_charge');

      let activeStay: any = null;
      if (isRoomCharge) {
        if (!body.reservationId) {
          throw new BadRequestException('An active checked-in reservationId is required to post an Activity Slot to Room Folio');
        }
        activeStay = await tx.queryOne<any>(
          `SELECT r.*, gf.id AS folio_id, gf.total_charges, gf.total_payments
           FROM reservations r
           JOIN guest_folios gf ON gf.reservation_id = r.id
           WHERE r.id = $1 AND r.organization_id = $2 AND r.status = 'checked_in' AND gf.status = 'open'
           FOR UPDATE`,
          [body.reservationId, user.organizationId],
        );
        if (!activeStay) {
          throw new BadRequestException('No active checked-in guest stay/folio found for room charge');
        }
      }

      const created = await tx.queryOne<any>(
        `INSERT INTO activity_slot_bookings
         (organization_id, property_id, slot_id, booking_reference, booking_date, guest_name, guest_mobile,
          reservation_id, quantity, unit_price, tax_amount, total_amount, payment_method, created_by)
         VALUES ($1,$2,$3,$4,$5::date,$6,$7,$8,$9,$10,$11,$12,$13,$14) RETURNING *`,
        [
          user.organizationId,
          slot.property_id,
          slot.id,
          generateCode('ACT'),
          body.bookingDate,
          body.guestName.trim(),
          body.guestMobile || null,
          activeStay?.id || body.reservationId || null,
          Number(body.quantity),
          formatMoney(unitPaise),
          formatMoney(taxPaise),
          formatMoney(totalPaise),
          isRoomCharge ? 'room_charge' : body.paymentMethod || 'upi',
          user.userId,
        ],
      );

      if (isRoomCharge && activeStay) {
        await tx.query(
          `INSERT INTO folio_charges
           (organization_id, property_id, folio_id, charge_type, folio_bucket, reference_id, description, quantity, unit_price, tax_amount, total_amount, posted_by)
           VALUES ($1,$2,$3,'pos_activity','activities',$4,$5,$6,$7,$8,$9,$10)`,
          [
            user.organizationId,
            activeStay.property_id,
            activeStay.folio_id,
            created.id,
            `Activity Slot: ${slot.name} (${body.bookingDate} ${slot.start_time})`,
            Number(body.quantity),
            formatMoney(unitPaise),
            formatMoney(taxPaise),
            formatMoney(totalPaise),
            user.userId,
          ],
        );
        const newCharges = toPaise(activeStay.total_charges) + totalPaise;
        const newBalance = Math.max(0, newCharges - toPaise(activeStay.total_payments));
        await tx.query(
          `UPDATE guest_folios SET total_charges = $1, balance_due = $2, updated_at = NOW() WHERE id = $3`,
          [formatMoney(newCharges), formatMoney(newBalance), activeStay.folio_id],
        );
        await tx.query(
          `UPDATE reservations SET balance_due = $1, updated_at = NOW() WHERE id = $2`,
          [formatMoney(newBalance), activeStay.id],
        );
      } else {
        await tx.query(
          `INSERT INTO payments (organization_id, property_id, payment_reference, reservation_id, amount, payment_method, status, notes, recorded_by)
           VALUES ($1,$2,$3,$4,$5,$6,'paid',$7,$8)`,
          [
            user.organizationId,
            slot.property_id,
            generateCode('PAY'),
            body.reservationId || null,
            formatMoney(totalPaise),
            body.paymentMethod || 'upi',
            `Activity Slot: ${slot.name} (${body.guestName})`,
            user.userId,
          ],
        );
      }

      return { booking: created, folioPosted: isRoomCharge, propertyId: activeStay?.property_id || slot.property_id };
    });

    if (result.folioPosted) {
      this.events.emit({ organizationId: user.organizationId, propertyId: result.propertyId, type: 'booking', action: 'activity_folio_charged' });
    }
    return { booking: result.booking, folioPosted: result.folioPosted };
  }
}
