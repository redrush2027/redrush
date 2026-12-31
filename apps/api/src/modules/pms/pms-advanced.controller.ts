import {
  Controller,
  Get,
  Post,
  Patch,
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
import { toPaise, formatMoney, calculateNights, calculateIndiaHotelGstRate } from '@rentcot/shared';

@ApiTags('PMS Enterprise P0 (Night Audit, Split Folios, Pre-Check-in, India Compliance)')
@Controller()
export class PmsAdvancedController {
  constructor(
    private readonly db: DatabaseService,
    private readonly audit: AuditService,
  ) {}

  // ============================================================================
  // 1. NIGHT AUDIT & END-OF-DAY (EOD) ROLLOVER
  // ============================================================================
  @Get('pms/night-audit/preview')
  @UseGuards(JwtAuthGuard, PermissionsGuard)
  @RequirePermissions('pms:view')
  @ApiBearerAuth()
  async previewNightAudit(
    @CurrentUser() user: AuthUserContext,
    @Query('propertyId') propertyId?: string,
    @Query('date') date?: string,
  ) {
    const pids = resolveScopedPropertyIds(user, propertyId);
    const targetPropertyId = pids[0];
    const businessDate = date || new Date().toISOString().slice(0, 10);

    const [existingAudit, inHouse, pendingNoShows, collections, posSales, history] = await Promise.all([
      this.db.queryOne(
        `SELECT * FROM night_audits WHERE property_id = $1 AND business_date = $2::date`,
        [targetPropertyId, businessDate],
      ),
      this.db.query(
        `SELECT r.id, r.booking_reference, g.full_name AS guest_name, rr.nightly_rate, rm.room_number, gf.id AS folio_id
         FROM reservations r
         JOIN guests g ON g.id = r.guest_id
         JOIN reservation_rooms rr ON rr.reservation_id = r.id
         JOIN rooms rm ON rm.id = rr.room_id
         LEFT JOIN guest_folios gf ON gf.reservation_id = r.id
         WHERE r.organization_id = $1 AND r.property_id = $2 AND r.status = 'checked_in'`,
        [user.organizationId, targetPropertyId],
      ),
      this.db.query(
        `SELECT r.id, r.booking_reference, g.full_name AS guest_name, r.check_in_date, r.total_amount
         FROM reservations r JOIN guests g ON g.id = r.guest_id
         WHERE r.organization_id = $1 AND r.property_id = $2
           AND r.status IN ('confirmed', 'tentative') AND r.check_in_date <= $3::date`,
        [user.organizationId, targetPropertyId, businessDate],
      ),
      this.db.query<{ payment_method: string; total: string }>(
        `SELECT payment_method, COALESCE(SUM(amount), 0) AS total
         FROM payments WHERE organization_id = $1 AND property_id = $2 AND status = 'paid' AND paid_at::date = $3::date
         GROUP BY payment_method`,
        [user.organizationId, targetPropertyId, businessDate],
      ),
      this.db.queryOne<{ total: string }>(
        `SELECT COALESCE(SUM(total_amount), 0) AS total FROM pos_orders
         WHERE organization_id = $1 AND property_id = $2 AND status <> 'cancelled' AND created_at::date = $3::date`,
        [user.organizationId, targetPropertyId, businessDate],
      ),
      this.db.query(
        `SELECT na.*, p.name AS property_name, COALESCE(up.full_name, u.email) AS run_by_name
         FROM night_audits na
         JOIN properties p ON p.id = na.property_id
         LEFT JOIN users u ON u.id = na.run_by
         LEFT JOIN user_profiles up ON up.user_id = u.id
         WHERE na.organization_id = $1 AND na.property_id = ANY($2::uuid[])
         ORDER BY na.business_date DESC LIMIT 14`,
        [user.organizationId, pids],
      ),
    ]);

    const byMethod = new Map(collections.rows.map((c) => [c.payment_method, Number(c.total)]));
    return {
      propertyId: targetPropertyId,
      businessDate,
      alreadyClosed: Boolean(existingAudit),
      existingAudit,
      inHouseRooms: inHouse.rows,
      pendingNoShows: pendingNoShows.rows,
      cashierReconciliation: {
        cash: byMethod.get('cash') || 0,
        upi: byMethod.get('upi') || 0,
        card: byMethod.get('card') || 0,
        bank_transfer: byMethod.get('bank_transfer') || 0,
        posSalesTotal: Number(posSales?.total || 0),
      },
      history: history.rows,
    };
  }

  @Post('pms/night-audit/run')
  @UseGuards(JwtAuthGuard, PermissionsGuard)
  @RequirePermissions('pms:approve')
  @ApiBearerAuth()
  async runNightAudit(
    @CurrentUser() user: AuthUserContext,
    @Body() body: { propertyId: string; businessDate?: string; markNoShows?: boolean; notes?: string },
  ) {
    const propertyId = assertSinglePropertyAccess(user, body.propertyId);
    const businessDate = body.businessDate || new Date().toISOString().slice(0, 10);

    const auditRecord = await this.db.transaction(async (tx) => {
      const existing = await tx.queryOne(
        `SELECT id FROM night_audits WHERE property_id = $1 AND business_date = $2::date`,
        [propertyId, businessDate],
      );
      if (existing) {
        throw new BadRequestException(`Night Audit for ${businessDate} is already closed for this property`);
      }

      const inHouse = await tx.query<any>(
        `SELECT r.id, r.booking_reference, rr.nightly_rate, gf.id AS folio_id
         FROM reservations r
         JOIN reservation_rooms rr ON rr.reservation_id = r.id
         LEFT JOIN guest_folios gf ON gf.reservation_id = r.id
         WHERE r.organization_id = $1 AND r.property_id = $2 AND r.status = 'checked_in'`,
        [user.organizationId, propertyId],
      );

      let roomRevenuePaise = 0;
      for (const row of inHouse.rows) {
        roomRevenuePaise += toPaise(row.nightly_rate);
      }

      let noShowsMarked = 0;
      if (body.markNoShows) {
        const ns = await tx.query(
          `UPDATE reservations SET status = 'no_show', updated_at = NOW()
           WHERE organization_id = $1 AND property_id = $2
             AND status IN ('confirmed', 'tentative') AND check_in_date < $3::date
           RETURNING id`,
          [user.organizationId, propertyId, businessDate],
        );
        noShowsMarked = ns.rows.length;
      }

      const collections = await tx.query<{ payment_method: string; total: string }>(
        `SELECT payment_method, COALESCE(SUM(amount), 0) AS total
         FROM payments WHERE organization_id = $1 AND property_id = $2 AND status = 'paid' AND paid_at::date = $3::date
         GROUP BY payment_method`,
        [user.organizationId, propertyId, businessDate],
      );
      const byMethod = new Map(collections.rows.map((c) => [c.payment_method, c.total]));

      const posSales = await tx.queryOne<{ total: string }>(
        `SELECT COALESCE(SUM(total_amount), 0) AS total FROM pos_orders
         WHERE organization_id = $1 AND property_id = $2 AND status <> 'cancelled' AND created_at::date = $3::date`,
        [user.organizationId, propertyId, businessDate],
      );

      return tx.queryOne<any>(
        `INSERT INTO night_audits
         (organization_id, property_id, business_date, rooms_occupied, room_charges_posted, no_shows_marked,
          room_revenue_posted, pos_revenue_total, cash_collected, upi_collected, card_collected, bank_collected,
          status, notes, run_by)
         VALUES ($1,$2,$3::date,$4,$4,$5,$6,$7,$8,$9,$10,$11,'closed',$12,$13)
         RETURNING *`,
        [
          user.organizationId,
          propertyId,
          businessDate,
          inHouse.rows.length,
          noShowsMarked,
          formatMoney(roomRevenuePaise),
          posSales?.total || '0.00',
          byMethod.get('cash') || '0.00',
          byMethod.get('upi') || '0.00',
          byMethod.get('card') || '0.00',
          byMethod.get('bank_transfer') || '0.00',
          body.notes || 'Standard EOD Night Audit Rollover',
          user.userId,
        ],
      );
    });

    await this.audit.log({
      organizationId: user.organizationId,
      propertyId,
      userId: user.userId,
      action: 'night_audit_close',
      module: 'pms',
      recordId: auditRecord.id,
      newValue: { businessDate, roomsOccupied: auditRecord.rooms_occupied, noShowsMarked: auditRecord.no_shows_marked },
    });

    return { nightAudit: auditRecord };
  }

  // ============================================================================
  // 2. SPLIT FOLIOS (PRIMARY / COMPANY GST / PERSONAL / ACTIVITIES)
  // ============================================================================
  @Patch('pms/folio/charges/:chargeId/bucket')
  @UseGuards(JwtAuthGuard, PermissionsGuard)
  @RequirePermissions('pms:edit')
  @ApiBearerAuth()
  async moveChargeBucket(
    @CurrentUser() user: AuthUserContext,
    @Param('chargeId') chargeId: string,
    @Body() body: { bucket: 'primary' | 'company' | 'personal' | 'activities' },
  ) {
    const valid = ['primary', 'company', 'personal', 'activities'];
    if (!valid.includes(body.bucket)) {
      throw new BadRequestException(`Invalid folio bucket. Allowed: ${valid.join(', ')}`);
    }
    const existing = await this.db.queryOne<any>(
      `SELECT * FROM folio_charges WHERE id = $1 AND organization_id = $2`,
      [chargeId, user.organizationId],
    );
    if (!existing) throw new NotFoundException('Folio charge not found');
    assertSinglePropertyAccess(user, existing.property_id);

    const updated = await this.db.queryOne(
      `UPDATE folio_charges SET folio_bucket = $1 WHERE id = $2 RETURNING *`,
      [body.bucket, chargeId],
    );
    return { charge: updated };
  }

  // ============================================================================
  // 3. GROUP RESERVATIONS (MULTI-ROOM CORPORATE / WEDDING BLOCKS)
  // ============================================================================
  @Post('pms/group-reservations')
  @UseGuards(JwtAuthGuard, PermissionsGuard)
  @RequirePermissions('pms:create')
  @ApiBearerAuth()
  async createGroupReservation(
    @CurrentUser() user: AuthUserContext,
    @Body()
    body: {
      propertyId: string;
      roomIds: string[];
      checkInDate: string;
      checkOutDate: string;
      guestName: string;
      guestMobile: string;
      guestEmail?: string;
      companyName?: string;
      companyGstin?: string;
      specialRequests?: string;
    },
  ) {
    const propertyId = assertSinglePropertyAccess(user, body.propertyId);
    if (!body.roomIds || body.roomIds.length === 0) {
      throw new BadRequestException('Select at least one room for a group reservation');
    }
    const nights = calculateNights(body.checkInDate, body.checkOutDate);
    const groupCode = generateCode('GRP');

    const created = await this.db.transaction(async (tx) => {
      let guest = await tx.queryOne<{ id: string }>(
        `SELECT id FROM guests WHERE organization_id = $1 AND mobile = $2 LIMIT 1`,
        [user.organizationId, body.guestMobile.trim()],
      );
      if (!guest) {
        guest = await tx.queryOne<{ id: string }>(
          `INSERT INTO guests (organization_id, guest_code, full_name, mobile, email, category)
           VALUES ($1,$2,$3,$4,$5,'vip') RETURNING id`,
          [user.organizationId, generateCode('RRG'), body.guestName.trim(), body.guestMobile.trim(), body.guestEmail || null],
        );
      }

      const reservations = [];
      for (const roomId of body.roomIds) {
        const room = await tx.queryOne<any>(
          `SELECT r.*, rc.base_price, rc.id AS cat_id, p.code AS property_code
           FROM rooms r JOIN room_categories rc ON rc.id = r.category_id JOIN properties p ON p.id = r.property_id
           WHERE r.id = $1 AND r.property_id = $2 FOR UPDATE`,
          [roomId, propertyId],
        );
        if (!room) throw new NotFoundException(`Room ${roomId} not found`);

        const conflict = await tx.queryOne<{ booking_reference: string }>(
          `SELECT res.booking_reference FROM reservation_rooms rr
           JOIN reservations res ON res.id = rr.reservation_id
           WHERE rr.room_id = $1 AND res.status IN ('tentative','confirmed','checked_in')
             AND res.check_in_date < $3::date AND res.check_out_date > $2::date LIMIT 1`,
          [roomId, body.checkInDate, body.checkOutDate],
        );
        if (conflict) {
          throw new BadRequestException(`Room ${room.room_number} conflicts with ${conflict.booking_reference}`);
        }

        const nightlyInr = Number(room.base_price);
        const gstPercent = calculateIndiaHotelGstRate(nightlyInr);
        const nightlyPaise = toPaise(nightlyInr);
        const subtotalPaise = nightlyPaise * nights;
        const taxPaise = Math.round((subtotalPaise * gstPercent) / 100);
        const totalPaise = subtotalPaise + taxPaise;

        const resRow = await tx.queryOne<any>(
          `INSERT INTO reservations
           (organization_id, property_id, booking_reference, guest_id, check_in_date, check_out_date,
            adults, children, status, source, subtotal_amount, tax_amount, total_amount, advance_paid, balance_due,
            special_requests, group_code, company_name, company_gstin, created_by)
           VALUES ($1,$2,$3,$4,$5,$6,2,0,'confirmed','direct',$7,$8,$9,0.00,$9,$10,$11,$12,$13,$14) RETURNING *`,
          [
            user.organizationId,
            propertyId,
            generateCode(room.property_code),
            guest!.id,
            body.checkInDate,
            body.checkOutDate,
            formatMoney(subtotalPaise),
            formatMoney(taxPaise),
            formatMoney(totalPaise),
            body.specialRequests || null,
            groupCode,
            body.companyName || null,
            body.companyGstin || null,
            user.userId,
          ],
        );
        await tx.query(
          `INSERT INTO reservation_rooms (organization_id, property_id, reservation_id, room_id, category_id, nightly_rate, nights, line_total)
           VALUES ($1,$2,$3,$4,$5,$6,$7,$8)`,
          [user.organizationId, propertyId, resRow.id, room.id, room.cat_id, formatMoney(nightlyPaise), nights, formatMoney(subtotalPaise)],
        );
        reservations.push(resRow);
      }
      return reservations;
    });

    return { groupCode, count: created.length, reservations: created };
  }

  // ============================================================================
  // 4. CONTACTLESS PRE-CHECK-IN + DIGITAL ADVENTURE WAIVER (PUBLIC ENDPOINTS)
  // ============================================================================
  @Get('public/pre-checkin/:bookingRef')
  async getPublicPreCheckin(@Param('bookingRef') bookingRef: string) {
    const res = await this.db.queryOne<any>(
      `SELECT r.id, r.booking_reference, r.check_in_date, r.check_out_date, r.adults, r.children, r.status,
              g.full_name AS guest_name, g.mobile AS guest_mobile, g.email AS guest_email,
              p.name AS property_name, p.address AS property_address, p.phone AS property_phone, p.logo_url
       FROM reservations r
       JOIN guests g ON g.id = r.guest_id
       JOIN properties p ON p.id = r.property_id
       WHERE UPPER(r.booking_reference) = UPPER($1)`,
      [bookingRef.trim()],
    );
    if (!res) throw new NotFoundException('Reservation not found for this booking reference');

    const submission = await this.db.queryOne(
      `SELECT * FROM pre_checkin_submissions WHERE reservation_id = $1`,
      [res.id],
    );
    return { reservation: res, submission };
  }

  @Post('public/pre-checkin/:bookingRef')
  async submitPublicPreCheckin(
    @Param('bookingRef') bookingRef: string,
    @Body()
    body: {
      guestName: string;
      mobile?: string;
      email?: string;
      idDocumentType: string;
      idNumber: string;
      nationality: string;
      passportNumber?: string;
      visaNumber?: string;
      visaValidUntil?: string;
      arrivingFrom?: string;
      nextDestination?: string;
      emergencyContactName?: string;
      emergencyContactPhone?: string;
      adventureWaiverAccepted: boolean;
      waiverSignatureName: string;
    },
  ) {
    if (!body.guestName || !body.idNumber || !body.adventureWaiverAccepted || !body.waiverSignatureName) {
      throw new BadRequestException('Guest name, ID number, and signed adventure liability waiver are required');
    }

    const res = await this.db.queryOne<any>(
      `SELECT id, organization_id, property_id, booking_reference FROM reservations WHERE UPPER(booking_reference) = UPPER($1)`,
      [bookingRef.trim()],
    );
    if (!res) throw new NotFoundException('Reservation not found');

    const isForeign = body.nationality.trim().toLowerCase() !== 'indian' && body.nationality.trim().toLowerCase() !== 'india';
    const rawId = body.idNumber.trim();
    const masked = rawId.length > 4 ? `XXXX-${rawId.slice(-4)}` : 'XXXX';

    const sub = await this.db.queryOne(
      `INSERT INTO pre_checkin_submissions
       (organization_id, property_id, reservation_id, guest_name, mobile, email, id_document_type, id_number_masked,
        nationality, is_foreign_national, passport_number, visa_number, visa_valid_until, arriving_from, next_destination,
        emergency_contact_name, emergency_contact_phone, adventure_waiver_accepted, waiver_signature_name, waiver_signed_at, c_form_status)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,TRUE,$18,NOW(),$19)
       ON CONFLICT (reservation_id) DO UPDATE SET
         guest_name = EXCLUDED.guest_name,
         id_document_type = EXCLUDED.id_document_type,
         id_number_masked = EXCLUDED.id_number_masked,
         nationality = EXCLUDED.nationality,
         is_foreign_national = EXCLUDED.is_foreign_national,
         passport_number = EXCLUDED.passport_number,
         visa_number = EXCLUDED.visa_number,
         adventure_waiver_accepted = TRUE,
         waiver_signature_name = EXCLUDED.waiver_signature_name,
         waiver_signed_at = NOW(),
         c_form_status = EXCLUDED.c_form_status,
         submitted_at = NOW()
       RETURNING *`,
      [
        res.organization_id,
        res.property_id,
        res.id,
        body.guestName.trim(),
        body.mobile || null,
        body.email || null,
        body.idDocumentType || 'Aadhaar',
        masked,
        body.nationality || 'Indian',
        isForeign,
        body.passportNumber || null,
        body.visaNumber || null,
        body.visaValidUntil || null,
        body.arrivingFrom || null,
        body.nextDestination || null,
        body.emergencyContactName || null,
        body.emergencyContactPhone || null,
        body.waiverSignatureName.trim(),
        isForeign ? 'pending_submission' : 'not_required',
      ],
    );

    await this.audit.notify({
      organizationId: res.organization_id,
      propertyId: res.property_id,
      eventType: 'pre_checkin_completed',
      title: `Pre-Check-in & Waiver Signed (${res.booking_reference})`,
      message: `${body.guestName} completed contactless pre-check-in${isForeign ? ' (Foreign National — FRRO C-Form pending)' : ''}.`,
      linkUrl: '/front-desk',
    });

    return { submission: sub };
  }

  // ============================================================================
  // 5. INDIA COMPLIANCE: FRRO C-FORM REGISTER & TALLY PRIME EXPORT
  // ============================================================================
  @Get('pms/compliance/c-form')
  @UseGuards(JwtAuthGuard, PermissionsGuard)
  @RequirePermissions('pms:view')
  @ApiBearerAuth()
  async listCForms(@CurrentUser() user: AuthUserContext, @Query('propertyId') propertyId?: string) {
    const pids = resolveScopedPropertyIds(user, propertyId);
    const rows = await this.db.query(
      `SELECT pcs.*, r.booking_reference, r.check_in_date, r.check_out_date, p.name AS property_name
       FROM pre_checkin_submissions pcs
       JOIN reservations r ON r.id = pcs.reservation_id
       JOIN properties p ON p.id = pcs.property_id
       WHERE pcs.organization_id = $1 AND pcs.property_id = ANY($2::uuid[])
       ORDER BY pcs.submitted_at DESC`,
      [user.organizationId, pids],
    );
    return { submissions: rows.rows };
  }

  @Patch('pms/compliance/c-form/:id')
  @UseGuards(JwtAuthGuard, PermissionsGuard)
  @RequirePermissions('pms:edit')
  @ApiBearerAuth()
  async updateCFormStatus(
    @CurrentUser() user: AuthUserContext,
    @Param('id') id: string,
    @Body() body: { cFormStatus: 'pending_submission' | 'submitted' },
  ) {
    const row = await this.db.queryOne(
      `UPDATE pre_checkin_submissions SET c_form_status = $1 WHERE id = $2 AND organization_id = $3 RETURNING *`,
      [body.cFormStatus, id, user.organizationId],
    );
    return { submission: row };
  }

  @Get('pms/compliance/tally-export')
  @UseGuards(JwtAuthGuard, PermissionsGuard)
  @RequirePermissions('reports:view')
  @ApiBearerAuth()
  async exportTallyVouchers(
    @CurrentUser() user: AuthUserContext,
    @Query('propertyId') propertyId?: string,
    @Query('from') from?: string,
    @Query('to') to?: string,
    @Res({ passthrough: true }) res?: Response,
  ) {
    const pids = resolveScopedPropertyIds(user, propertyId);
    const startDate = from || new Date(Date.now() - 30 * 86_400_000).toISOString().slice(0, 10);
    const endDate = to || new Date(Date.now() + 86_400_000).toISOString().slice(0, 10);

    const invoices = await this.db.query<any>(
      `SELECT inv.invoice_number, inv.issued_at::date AS voucher_date, inv.invoice_type,
              inv.customer_name, COALESCE(inv.customer_gstin, '') AS customer_gstin,
              p.name AS property_name, p.gstin AS supplier_gstin,
              inv.subtotal_amount, inv.cgst_amount, inv.sgst_amount, inv.total_amount, inv.status
       FROM invoices inv
       JOIN properties p ON p.id = inv.property_id
       WHERE inv.organization_id = $1 AND inv.property_id = ANY($2::uuid[])
         AND inv.issued_at::date BETWEEN $3::date AND $4::date
       ORDER BY inv.issued_at ASC`,
      [user.organizationId, pids, startDate, endDate],
    );

    const headers = [
      'VoucherType',
      'VoucherNumber',
      'VoucherDate',
      'PartyLedgerName',
      'PartyGSTIN',
      'CostCentre_Property',
      'SupplierGSTIN',
      'TaxableValue_INR',
      'CGST_INR',
      'SGST_INR',
      'GrandTotal_INR',
      'Status',
    ];
    const lines = [
      headers.join(','),
      ...invoices.rows.map((r) =>
        [
          'Sales',
          r.invoice_number,
          String(r.voucher_date).slice(0, 10),
          `"${String(r.customer_name).replace(/"/g, '""')}"`,
          r.customer_gstin,
          `"${String(r.property_name).replace(/"/g, '""')}"`,
          r.supplier_gstin || '',
          r.subtotal_amount,
          r.cgst_amount,
          r.sgst_amount,
          r.total_amount,
          r.status,
        ].join(','),
      ),
    ];

    if (res) {
      res.setHeader('Content-Type', 'text/csv; charset=utf-8');
      res.setHeader('Content-Disposition', `attachment; filename="redrush-tally-prime-vouchers-${startDate}-to-${endDate}.csv"`);
    }
    return lines.join('\n');
  }
}
