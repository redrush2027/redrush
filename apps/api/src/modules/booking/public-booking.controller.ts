import {
  Controller,
  Get,
  Post,
  Param,
  Query,
  Body,
  Headers,
  Req,
  BadRequestException,
  ConflictException,
  NotFoundException,
} from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { DatabaseService } from '../../core/database.service';
import { AuditService } from '../../core/audit.service';
import { EventsService } from '../../core/events.service';
import { RazorpayService } from '../../core/razorpay.service';
import { generateCode } from '../../core/crypto.util';
import { calculateNights, toPaise, formatMoney, calculateIndiaHotelGstRate } from '@rentcot/shared';

@ApiTags('Public Direct Booking Engine')
@Controller('public/booking')
export class PublicBookingController {
  constructor(
    private readonly db: DatabaseService,
    private readonly audit: AuditService,
    private readonly events: EventsService,
    private readonly razorpay: RazorpayService,
  ) {}

  @Get('properties')
  async listPublicProperties() {
    const props = await this.db.query<any>(
      `SELECT p.id, p.organization_id, p.name, p.code, p.property_type, p.description, p.logo_url, p.address, p.city, p.state,
              p.phone, p.email, p.checkin_time, p.checkout_time, p.currency, p.theme_config,
              o.name AS organization_name, o.gstin
       FROM properties p JOIN organizations o ON o.id = p.organization_id
       WHERE p.status = 'active'
       ORDER BY p.created_at ASC`,
    );

    const primaryOrgId = props.rows[0]?.organization_id;
    const rzp = primaryOrgId ? await this.razorpay.getResolvedConfig(primaryOrgId) : null;

    return {
      properties: props.rows,
      paymentGateway: {
        provider: 'razorpay',
        status: rzp?.isConfigured ? (rzp.isEnabled ? 'configured' : 'disabled') : 'awaiting_credentials',
        mode: rzp?.mode || 'unconfigured',
        advancePercent: rzp?.advancePercent ?? 30,
      },
    };
  }

  @Get('availability')
  async checkAvailability(
    @Query('propertyId') propertyId: string,
    @Query('checkIn') checkIn: string,
    @Query('checkOut') checkOut: string,
    @Query('adults') adults?: string,
    @Query('children') children?: string,
  ) {
    if (!propertyId || !checkIn || !checkOut) {
      throw new BadRequestException('propertyId, checkIn, and checkOut are required');
    }
    const nights = calculateNights(checkIn, checkOut);
    const adultCount = Number(adults || 2);
    const childCount = Number(children || 0);

    const prop = await this.db.queryOne<{ id: string; organization_id: string }>(
      `SELECT id, organization_id FROM properties WHERE id = $1 AND status = 'active'`,
      [propertyId],
    );
    if (!prop) throw new BadRequestException('Property not found');
    const rzp = await this.razorpay.getResolvedConfig(prop.organization_id);

    const categories = await this.db.query<any>(
      `SELECT rc.* FROM room_categories rc
       WHERE rc.property_id = $1 AND rc.status = 'active'
       ORDER BY rc.base_price ASC`,
      [propertyId],
    );

    const availableCategories = [];
    for (const cat of categories.rows) {
      const zoneName = cat.zone_name || 'Main Resort';
      const hold = await this.db.queryOne(
        `SELECT id FROM weather_holds
         WHERE property_id = $1 AND zone_name = $2 AND is_active = TRUE AND block_new_bookings = TRUE
           AND start_date < $4::date AND end_date > $3::date LIMIT 1`,
        [propertyId, zoneName, checkIn, checkOut],
      );
      if (hold) continue;

      const availRooms = await this.db.query<any>(
        `SELECT r.id, r.room_number, r.name FROM rooms r
         WHERE r.category_id = $1
           AND COALESCE(r.is_archived, FALSE) = FALSE
           AND COALESCE(r.is_active, TRUE) = TRUE
           AND r.operational_status NOT IN ('out_of_service', 'inactive', 'maintenance')
           AND NOT EXISTS (
             SELECT 1 FROM reservation_rooms rr
             JOIN reservations res ON res.id = rr.reservation_id
             WHERE rr.room_id = r.id
               AND res.status IN ('tentative', 'confirmed', 'checked_in')
               AND res.check_in_date < $3::date AND res.check_out_date > $2::date
           )
           AND NOT EXISTS (
             SELECT 1 FROM room_blocks rb
             WHERE rb.room_id = r.id AND rb.start_date < $3::date AND rb.end_date > $2::date
           )`,
        [cat.id, checkIn, checkOut],
      );

      const b2bRes = await this.db.queryOne<{ reserved: number }>(
        `SELECT COALESCE(SUM(GREATEST(0, allotted_count - sold_count)), 0)::int AS reserved
         FROM b2b_allotments
         WHERE category_id = $1 AND property_id = $2 AND status = 'active'
           AND start_date < $4::date AND end_date > $3::date`,
        [cat.id, propertyId, checkIn, checkOut],
      );
      const netAvailableUnits = Math.max(0, availRooms.rows.length - Number(b2bRes?.reserved || 0));
      if (netAvailableUnits === 0) continue;

      const rateRule = await this.db.queryOne<{ weekday_price: string; weekend_price: string }>(
        `SELECT weekday_price, weekend_price FROM room_rates
         WHERE category_id = $1 AND is_active = TRUE
           AND start_date <= $2::date AND end_date >= $2::date
         ORDER BY priority DESC LIMIT 1`,
        [cat.id, checkIn],
      );

      const dayOfWeek = new Date(`${checkIn}T00:00:00Z`).getUTCDay();
      const isWeekend = dayOfWeek === 5 || dayOfWeek === 6;
      const nightlyPaise = toPaise(
        rateRule ? (isWeekend ? rateRule.weekend_price : rateRule.weekday_price) : cat.base_price,
      );
      const pricingMode = cat.pricing_mode || 'per_unit';
      const totalGuests = Math.max(1, adultCount + childCount);
      const subtotalPaise =
        pricingMode === 'per_person' ? nightlyPaise * totalGuests * nights : nightlyPaise * nights;
      const effectiveNightlyInr = subtotalPaise / nights / 100;
      const gstPercent = calculateIndiaHotelGstRate(effectiveNightlyInr);
      const taxPaise = Math.round((subtotalPaise * gstPercent) / 100);
      const totalPaise = subtotalPaise + taxPaise;
      const advancePaise = Math.round((totalPaise * rzp.advancePercent) / 100);

      availableCategories.push({
        categoryId: cat.id,
        name: cat.name,
        isStandalone: Boolean(cat.is_standalone),
        accommodationType: cat.accommodation_type,
        pricingMode,
        zoneName: cat.zone_name || 'Main Resort',
        description: cat.description,
        amenities: cat.amenities,
        maxAdults: cat.max_adults,
        maxChildren: cat.max_children,
        availableUnits: netAvailableUnits,
        sampleRoomId: availRooms.rows[0].id,
        nights,
        adults: adultCount,
        children: childCount,
        nightlyRate: Number(formatMoney(nightlyPaise)),
        subtotal: Number(formatMoney(subtotalPaise)),
        taxRatePercent: gstPercent,
        taxAmount: Number(formatMoney(taxPaise)),
        totalAmount: Number(formatMoney(totalPaise)),
        advancePercent: rzp.advancePercent,
        advanceRequired: Number(formatMoney(advancePaise)),
      });
    }

    return { propertyId, checkIn, checkOut, nights, advancePercent: rzp.advancePercent, availableCategories };
  }

  @Post('reserve')
  async reserveDirect(
    @Body()
    body: {
      propertyId: string;
      categoryId: string;
      checkInDate: string;
      checkOutDate: string;
      adults?: number;
      children?: number;
      guestName: string;
      guestMobile: string;
      guestEmail?: string;
      specialRequests?: string;
      addonIds?: string[];
      paymentOption?: 'advance' | 'full';
      policyAccepted?: boolean;
      idempotencyKey?: string;
    },
  ) {
    if (!body.propertyId || !body.categoryId || !body.checkInDate || !body.checkOutDate || !body.guestName || !body.guestMobile) {
      throw new BadRequestException('Missing required booking fields');
    }
    const nights = calculateNights(body.checkInDate, body.checkOutDate);

    if (body.idempotencyKey) {
      const hit = await this.db.queryOne<any>(`SELECT * FROM reservations WHERE idempotency_key = $1`, [body.idempotencyKey]);
      if (hit) {
        const rzpCfg = await this.razorpay.getResolvedConfig(hit.organization_id);
        const totalPaise = toPaise(hit.total_amount);
        const advPaise = Math.round((totalPaise * rzpCfg.advancePercent) / 100);
        return {
          reservation: hit,
          idempotentHit: true,
          paymentOrder: {
            provider: 'razorpay',
            status: hit.gateway_order_id && rzpCfg.isEnabled ? 'ready_for_checkout' : rzpCfg.isConfigured ? 'disabled' : 'awaiting_credentials',
            orderId: hit.gateway_order_id || undefined,
            keyId: rzpCfg.keyId || undefined,
            mode: rzpCfg.mode,
            amountPaise: advPaise,
            advancePercent: rzpCfg.advancePercent,
            currency: 'INR',
          },
        };
      }
    }

    const txResult = await this.db.transaction(async (tx) => {
      const prop = await tx.queryOne<any>(`SELECT * FROM properties WHERE id = $1 AND status = 'active'`, [body.propertyId]);
      if (!prop) throw new BadRequestException('Property not found');

      const cat = await tx.queryOne<any>(`SELECT * FROM room_categories WHERE id = $1 AND property_id = $2`, [
        body.categoryId,
        body.propertyId,
      ]);
      if (!cat) throw new BadRequestException('Accommodation category not found');

      const zoneName = cat.zone_name || 'Main Resort';
      const weatherHold = await tx.queryOne<{ reason: string }>(
        `SELECT reason FROM weather_holds
         WHERE property_id = $1 AND zone_name = $2 AND is_active = TRUE AND block_new_bookings = TRUE
           AND start_date < $4::date AND end_date > $3::date LIMIT 1`,
        [body.propertyId, zoneName, body.checkInDate, body.checkOutDate],
      );
      if (weatherHold) {
        throw new ConflictException(`Zone "${zoneName}" is under a weather safety hold: ${weatherHold.reason}`);
      }

      const capRes = await tx.queryOne<{ total_units: number; booked_units: number; blocked_units: number; b2b_reserved: number }>(
        `SELECT
           (SELECT COUNT(*)::int FROM rooms WHERE category_id = $1 AND property_id = $2 AND COALESCE(is_archived, FALSE) = FALSE AND operational_status <> 'out_of_service') AS total_units,
           (SELECT COUNT(DISTINCT rr.room_id)::int FROM reservation_rooms rr JOIN reservations res ON res.id = rr.reservation_id
            WHERE rr.category_id = $1 AND res.status IN ('tentative','confirmed','checked_in')
              AND res.check_in_date < $4::date AND res.check_out_date > $3::date) AS booked_units,
           (SELECT COUNT(DISTINCT rb.room_id)::int FROM room_blocks rb JOIN rooms rm ON rm.id = rb.room_id
            WHERE rm.category_id = $1 AND rb.property_id = $2
              AND rb.start_date < $4::date AND rb.end_date > $3::date) AS blocked_units,
           (SELECT COALESCE(SUM(GREATEST(0, allotted_count - sold_count)), 0)::int FROM b2b_allotments
            WHERE category_id = $1 AND property_id = $2 AND status = 'active'
              AND start_date < $4::date AND end_date > $3::date) AS b2b_reserved`,
        [body.categoryId, body.propertyId, body.checkInDate, body.checkOutDate],
      );
      const netAvail =
        (capRes?.total_units || 0) -
        (capRes?.booked_units || 0) -
        (capRes?.blocked_units || 0) -
        (capRes?.b2b_reserved || 0);
      if (netAvail <= 0) {
        throw new ConflictException('Selected accommodation is sold out or held for partner allotments for these dates');
      }

      const availRoom = await tx.queryOne<any>(
        `SELECT r.* FROM rooms r
         WHERE r.category_id = $1 AND r.property_id = $2
           AND COALESCE(r.is_archived, FALSE) = FALSE
           AND COALESCE(r.is_active, TRUE) = TRUE
           AND r.operational_status NOT IN ('out_of_service', 'inactive', 'maintenance')
           AND NOT EXISTS (
             SELECT 1 FROM reservation_rooms rr JOIN reservations res ON res.id = rr.reservation_id
             WHERE rr.room_id = r.id AND res.status IN ('tentative','confirmed','checked_in')
               AND res.check_in_date < $4::date AND res.check_out_date > $3::date
           )
           AND NOT EXISTS (
             SELECT 1 FROM room_blocks rb
             WHERE rb.room_id = r.id AND rb.start_date < $4::date AND rb.end_date > $3::date
           )
         ORDER BY r.room_number ASC LIMIT 1 FOR UPDATE`,
        [body.categoryId, body.propertyId, body.checkInDate, body.checkOutDate],
      );
      if (!availRoom) {
        throw new ConflictException('Selected accommodation is no longer available for these dates');
      }

      let guest = await tx.queryOne<any>(
        `SELECT * FROM guests WHERE organization_id = $1 AND mobile = $2 LIMIT 1`,
        [prop.organization_id, body.guestMobile.trim()],
      );
      if (!guest) {
        guest = await tx.queryOne<any>(
          `INSERT INTO guests (organization_id, guest_code, full_name, mobile, email)
           VALUES ($1,$2,$3,$4,$5) RETURNING *`,
          [prop.organization_id, generateCode('RRG'), body.guestName.trim(), body.guestMobile.trim(), body.guestEmail?.trim() || null],
        );
      }

      const totalGuests = Math.max(1, Number(body.adults ?? 2) + Number(body.children ?? 0));
      const rateRule = await tx.queryOne<{ weekday_price: string; weekend_price: string }>(
        `SELECT weekday_price, weekend_price FROM room_rates
         WHERE category_id = $1 AND is_active = TRUE AND start_date <= $2::date AND end_date >= $2::date
         ORDER BY priority DESC LIMIT 1`,
        [cat.id, body.checkInDate],
      );
      const dayOfWeek = new Date(`${body.checkInDate}T00:00:00Z`).getUTCDay();
      const isWeekend = dayOfWeek === 5 || dayOfWeek === 6;
      const nightlyPaise = toPaise(
        rateRule ? (isWeekend ? rateRule.weekend_price : rateRule.weekday_price) : cat.base_price,
      );
      const pricingMode = cat.pricing_mode || 'per_unit';
      const roomSubtotalPaise =
        pricingMode === 'per_person' ? nightlyPaise * totalGuests * nights : nightlyPaise * nights;
      const gstPercent = calculateIndiaHotelGstRate(roomSubtotalPaise / nights / 100);
      const roomTaxPaise = Math.round((roomSubtotalPaise * gstPercent) / 100);

      let addonsSubtotalPaise = 0;
      let addonsTaxPaise = 0;
      const selectedAddons: Array<{ id: string; name: string; qty: number; unitPrice: string; tax: string; total: string }> = [];
      if (body.addonIds && body.addonIds.length > 0) {
        const addonsRes = await tx.query<any>(
          `SELECT * FROM glamping_addons WHERE id = ANY($1::uuid[]) AND property_id = $2 AND is_active = TRUE`,
          [body.addonIds, prop.id],
        );
        for (const a of addonsRes.rows) {
          const mult = a.pricing_unit === 'per_person' ? totalGuests : a.pricing_unit === 'per_night' ? nights : 1;
          const linePaise = toPaise(a.price) * mult;
          const taxPaise = Math.round((linePaise * Number(a.tax_rate_percent || 18)) / 100);
          addonsSubtotalPaise += linePaise;
          addonsTaxPaise += taxPaise;
          selectedAddons.push({
            id: a.id,
            name: a.name,
            qty: mult,
            unitPrice: formatMoney(toPaise(a.price)),
            tax: formatMoney(taxPaise),
            total: formatMoney(linePaise + taxPaise),
          });
        }
      }

      const subtotalPaise = roomSubtotalPaise + addonsSubtotalPaise;
      const taxPaise = roomTaxPaise + addonsTaxPaise;
      const totalPaise = subtotalPaise + taxPaise;

      const bookingRef = generateCode(prop.code);
      const resRow = await tx.queryOne<any>(
        `INSERT INTO reservations
         (organization_id, property_id, booking_reference, guest_id, check_in_date, check_out_date,
          adults, children, status, source, subtotal_amount, tax_amount, total_amount, advance_paid, balance_due, special_requests, idempotency_key)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,'tentative','booking_engine',$9,$10,$11,0.00,$11,$12,$13) RETURNING *`,
        [
          prop.organization_id,
          prop.id,
          bookingRef,
          guest.id,
          body.checkInDate,
          body.checkOutDate,
          body.adults ?? 2,
          body.children ?? 0,
          formatMoney(subtotalPaise),
          formatMoney(taxPaise),
          formatMoney(totalPaise),
          body.specialRequests || null,
          body.idempotencyKey || null,
        ],
      );

      await tx.query(
        `INSERT INTO reservation_rooms (organization_id, property_id, reservation_id, room_id, category_id, nightly_rate, nights, line_total)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8)`,
        [prop.organization_id, prop.id, resRow.id, availRoom.id, cat.id, formatMoney(nightlyPaise), nights, formatMoney(roomSubtotalPaise)],
      );

      for (const sa of selectedAddons) {
        await tx.query(
          `INSERT INTO reservation_addons (organization_id, reservation_id, addon_id, addon_name, quantity, unit_price, tax_amount, total_amount)
           VALUES ($1,$2,$3,$4,$5,$6,$7,$8)`,
          [prop.organization_id, resRow.id, sa.id, sa.name, sa.qty, sa.unitPrice, sa.tax, sa.total],
        );
      }

      const rzpCfg = await this.razorpay.getResolvedConfig(prop.organization_id, tx);
      const effectivePercent = body.paymentOption === 'full' ? 100 : rzpCfg.advancePercent;
      const advancePaise = Math.round((totalPaise * effectivePercent) / 100);

      return {
        organizationId: prop.organization_id,
        propertyId: prop.id,
        categoryName: cat.name,
        bookingRef,
        reservation: resRow,
        assignedRoom: availRoom.room_number,
        advancePaise,
      };
    });

    await this.audit.notify({
      organizationId: txResult.organizationId,
      propertyId: txResult.propertyId,
      eventType: 'booking_created',
      title: `Direct Website Booking ${txResult.bookingRef}`,
      message: `${body.guestName} reserved ${txResult.categoryName} (${body.checkInDate} to ${body.checkOutDate}) — Awaiting payment.`,
      linkUrl: '/reservations',
    });

    // Create server-side Razorpay Order outside DB lock so external HTTP latency never holds row locks
    const orderResult = await this.razorpay.createOrder(txResult.organizationId, {
      amountPaise: txResult.advancePaise,
      receipt: txResult.reservation.booking_reference,
      notes: {
        organizationId: txResult.organizationId,
        propertyId: txResult.propertyId,
        reservationId: txResult.reservation.id,
        bookingReference: txResult.reservation.booking_reference,
      },
    });

    let finalReservation = txResult.reservation;
    if (orderResult.ok && orderResult.orderId) {
      finalReservation =
        (await this.db.queryOne<any>(
          `UPDATE reservations SET gateway_order_id = $1, updated_at = NOW() WHERE id = $2 RETURNING *`,
          [orderResult.orderId, txResult.reservation.id],
        )) || txResult.reservation;
    }

    this.events.emit({
      organizationId: txResult.organizationId,
      propertyId: txResult.propertyId,
      type: 'booking',
      action: 'direct_booking_created',
    });

    return {
      reservation: finalReservation,
      assignedRoom: txResult.assignedRoom,
      paymentOrder: {
        provider: 'razorpay',
        status: orderResult.status,
        orderId: orderResult.orderId,
        keyId: orderResult.keyId,
        mode: orderResult.mode,
        amountPaise: orderResult.amountPaise,
        advancePercent: orderResult.advancePercent,
        currency: orderResult.currency,
        message: orderResult.message,
      },
    };
  }

  @Post('recreate-order/:reservationId')
  async recreateOrder(@Param('reservationId') reservationId: string) {
    const resRow = await this.db.queryOne<any>(`SELECT * FROM reservations WHERE id = $1`, [reservationId]);
    if (!resRow) throw new NotFoundException('Reservation not found');
    if (resRow.status === 'cancelled') throw new BadRequestException('Cancelled reservations cannot be paid');

    const totalPaise = toPaise(resRow.total_amount);
    const paidPaise = toPaise(resRow.advance_paid);
    if (paidPaise >= totalPaise) {
      return { reservation: resRow, alreadyPaid: true };
    }

    const rzpCfg = await this.razorpay.getResolvedConfig(resRow.organization_id);
    const targetAdvPaise = Math.round((totalPaise * rzpCfg.advancePercent) / 100);
    const dueNowPaise = Math.max(100, targetAdvPaise > paidPaise ? targetAdvPaise - paidPaise : totalPaise - paidPaise);

    const orderResult = await this.razorpay.createOrder(resRow.organization_id, {
      amountPaise: dueNowPaise,
      receipt: resRow.booking_reference,
      notes: {
        organizationId: resRow.organization_id,
        propertyId: resRow.property_id,
        reservationId: resRow.id,
        bookingReference: resRow.booking_reference,
      },
    });

    let updatedRes = resRow;
    if (orderResult.ok && orderResult.orderId) {
      updatedRes =
        (await this.db.queryOne<any>(
          `UPDATE reservations SET gateway_order_id = $1, updated_at = NOW() WHERE id = $2 RETURNING *`,
          [orderResult.orderId, resRow.id],
        )) || resRow;
    }

    return {
      reservation: updatedRes,
      paymentOrder: {
        provider: 'razorpay',
        status: orderResult.status,
        orderId: orderResult.orderId,
        keyId: orderResult.keyId,
        mode: orderResult.mode,
        amountPaise: orderResult.amountPaise,
        advancePercent: orderResult.advancePercent,
        currency: orderResult.currency,
        message: orderResult.message,
      },
    };
  }

  @Post('verify-payment')
  async verifyCheckoutPayment(
    @Body()
    body: {
      reservationId: string;
      razorpayOrderId: string;
      razorpayPaymentId: string;
      razorpaySignature: string;
    },
  ) {
    if (!body.reservationId || !body.razorpayOrderId || !body.razorpayPaymentId || !body.razorpaySignature) {
      throw new BadRequestException('Missing required Razorpay verification parameters');
    }

    const resRow = await this.db.queryOne<any>(`SELECT * FROM reservations WHERE id = $1`, [body.reservationId]);
    if (!resRow) throw new NotFoundException('Reservation not found');

    if (resRow.gateway_order_id && resRow.gateway_order_id !== body.razorpayOrderId) {
      throw new BadRequestException('Order ID does not match reservation payment order');
    }

    const cfg = await this.razorpay.getResolvedConfig(resRow.organization_id);
    if (!cfg.keySecret) {
      throw new BadRequestException('Razorpay credentials are not configured for signature verification');
    }

    const valid = this.razorpay.verifyCheckoutSignature({
      orderId: body.razorpayOrderId,
      paymentId: body.razorpayPaymentId,
      signature: body.razorpaySignature,
      keySecret: cfg.keySecret,
    });
    if (!valid) {
      throw new BadRequestException('Invalid Razorpay payment signature');
    }

    const totalPaise = toPaise(resRow.total_amount);
    const expectedAdvPaise = Math.round((totalPaise * cfg.advancePercent) / 100);

    const captured = await this.db.transaction(async (tx) =>
      this.razorpay.recordCapturedPayment(tx, {
        reservationId: resRow.id,
        razorpayOrderId: body.razorpayOrderId,
        razorpayPaymentId: body.razorpayPaymentId,
        amountPaise: expectedAdvPaise,
        paymentMethod: 'payment_gateway',
        notes: `Razorpay Checkout verified (${body.razorpayPaymentId})`,
      }),
    );

    if (!captured.idempotent && captured.reservation) {
      await this.audit.notify({
        organizationId: resRow.organization_id,
        propertyId: resRow.property_id,
        eventType: 'payment_received',
        title: `Booking Confirmed & Paid — ${resRow.booking_reference}`,
        message: `Razorpay payment ${body.razorpayPaymentId} verified. Reservation is now Confirmed.`,
        linkUrl: '/reservations',
      });
      this.events.emit({
        organizationId: resRow.organization_id,
        propertyId: resRow.property_id,
        type: 'booking',
        action: 'payment_verified',
      });
    }

    return {
      ok: true,
      idempotent: captured.idempotent,
      reservation: captured.reservation,
      payment: captured.payment,
    };
  }

  @Post('webhooks/razorpay')
  async razorpayWebhookDefault(
    @Body() body: any,
    @Req() req: any,
    @Headers('x-razorpay-signature') signature?: string,
    @Headers('x-razorpay-event-id') headerEventId?: string,
  ) {
    return this.handleRazorpayWebhook(undefined, body, req, signature, headerEventId);
  }

  @Post('webhooks/razorpay/:organizationId')
  async razorpayWebhookScoped(
    @Param('organizationId') organizationId: string,
    @Body() body: any,
    @Req() req: any,
    @Headers('x-razorpay-signature') signature?: string,
    @Headers('x-razorpay-event-id') headerEventId?: string,
  ) {
    return this.handleRazorpayWebhook(organizationId, body, req, signature, headerEventId);
  }

  private async handleRazorpayWebhook(
    paramOrgId: string | undefined,
    body: any,
    req: any,
    signature?: string,
    headerEventId?: string,
  ) {
    const paymentEntity = body?.payload?.payment?.entity;
    const orderEntity = body?.payload?.order?.entity;
    const refundEntity = body?.payload?.refund?.entity;
    const notes = paymentEntity?.notes || orderEntity?.notes || refundEntity?.notes || {};

    let orgId = paramOrgId || notes.organizationId || null;
    const gatewayOrderId = paymentEntity?.order_id || orderEntity?.id || null;

    if (!orgId && gatewayOrderId) {
      const matchedRes = await this.db.queryOne<{ organization_id: string }>(
        `SELECT organization_id FROM reservations WHERE gateway_order_id = $1 LIMIT 1`,
        [gatewayOrderId],
      );
      if (matchedRes) orgId = matchedRes.organization_id;
    }

    if (!orgId) {
      const defaultOrg = await this.db.queryOne<{ id: string }>(
        `SELECT id FROM organizations ORDER BY created_at ASC LIMIT 1`,
      );
      orgId = defaultOrg?.id || null;
    }

    const cfg = orgId ? await this.razorpay.getResolvedConfig(orgId) : null;
    const webhookSecret = cfg?.webhookSecret || process.env.RAZORPAY_WEBHOOK_SECRET || '';
    if (!webhookSecret) {
      throw new BadRequestException('Razorpay webhook secret is not configured');
    }

    const rawPayload: Buffer | string = req?.rawBody ? req.rawBody : JSON.stringify(body);
    const sigValid = this.razorpay.verifyWebhookSignature({
      rawPayload,
      signature,
      webhookSecret,
    });
    if (!sigValid) {
      throw new BadRequestException('Invalid Razorpay webhook signature');
    }

    const eventType: string = body?.event || 'payment.captured';
    const entityId = refundEntity?.id || paymentEntity?.id || orderEntity?.id || generateCode('WH');
    const eventId = headerEventId || body?.event_id || `${eventType}:${entityId}`;

    const existing = await this.db.queryOne(`SELECT id FROM webhook_events WHERE external_event_id = $1`, [eventId]);
    if (existing) {
      return { ok: true, idempotent: true, eventId };
    }

    let reconciliation: any = { action: 'logged_only' };

    if (eventType === 'payment.captured' || eventType === 'order.paid') {
      const paymentId = paymentEntity?.id || `order_paid_${orderEntity?.id || eventId}`;
      const amountPaise = Number(paymentEntity?.amount || orderEntity?.amount_paid || 0);
      const methodMap: Record<string, string> = {
        upi: 'upi',
        card: 'card',
        netbanking: 'bank_transfer',
        wallet: 'payment_gateway',
      };
      const mappedMethod = methodMap[paymentEntity?.method] || 'payment_gateway';

      const captured = await this.db.transaction(async (tx) =>
        this.razorpay.recordCapturedPayment(tx, {
          reservationId: notes.reservationId,
          razorpayOrderId: gatewayOrderId,
          razorpayPaymentId: paymentId,
          amountPaise: amountPaise > 0 ? amountPaise : undefined,
          paymentMethod: mappedMethod,
          notes: `Razorpay webhook ${eventType} (${paymentId})`,
        }),
      );
      reconciliation = {
        action: 'payment_reconciled',
        matchedReservation: captured.matchedReservation,
        idempotentPayment: captured.idempotent,
        reservationStatus: captured.reservation?.status || null,
      };

      if (captured.matchedReservation && !captured.idempotent && captured.reservation) {
        this.events.emit({
          organizationId: captured.reservation.organization_id,
          propertyId: captured.reservation.property_id,
          type: 'booking',
          action: 'webhook_payment_captured',
        });
      }
    } else if (eventType === 'payment.failed') {
      reconciliation = { action: 'payment_failed_recorded', gatewayOrderId };
      if (orgId) {
        await this.audit.notify({
          organizationId: orgId,
          propertyId: notes.propertyId || null,
          eventType: 'payment_failed',
          title: `Online Payment Failed ${notes.bookingReference || ''}`.trim(),
          message: paymentEntity?.error_description || 'Guest online payment attempt failed on Razorpay.',
          linkUrl: '/reservations',
        });
      }
    } else if (eventType === 'refund.processed' || eventType === 'refund.created') {
      const origPaymentId = refundEntity?.payment_id;
      const refundPaise = Number(refundEntity?.amount || 0);
      if (origPaymentId) {
        const origPay = await this.db.queryOne<any>(
          `SELECT * FROM payments WHERE gateway_payment_id = $1 LIMIT 1`,
          [origPaymentId],
        );
        if (origPay) {
          const origPaise = toPaise(origPay.amount);
          if (refundPaise >= origPaise) {
            await this.db.query(`UPDATE payments SET status = 'refunded' WHERE id = $1`, [origPay.id]);
          }
          reconciliation = { action: 'refund_reconciled', paymentId: origPay.id };
        }
      }
    }

    await this.db.query(
      `INSERT INTO webhook_events (organization_id, provider, external_event_id, event_type, payload, status, processed_at)
       VALUES ($1, 'razorpay', $2, $3, $4::jsonb, 'processed', NOW())`,
      [orgId, eventId, eventType, JSON.stringify(body)],
    );

    return { ok: true, eventId, eventType, reconciliation };
  }
}
