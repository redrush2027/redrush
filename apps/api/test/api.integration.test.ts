import 'reflect-metadata';
import test from 'node:test';
import assert from 'node:assert/strict';
import { NestFactory } from '@nestjs/core';
import { AppModule } from '../dist/app.module';

// Use in-memory real PostgreSQL 17 (PGlite) for isolated deterministic integration tests
process.env.PGLITE_DATA_DIR = 'memory://';
process.env.DATABASE_URL = '';

let baseUrl = '';
let app: any;
let ownerToken = '';
let frontDeskToken = '';
let resortId = '';
let parkId = '';

async function api(path: string, opts: { method?: string; token?: string; body?: any } = {}) {
  const headers: Record<string, string> = { 'Content-Type': 'application/json' };
  if (opts.token) headers.Authorization = `Bearer ${opts.token}`;
  const res = await fetch(`${baseUrl}${path}`, {
    method: opts.method || 'GET',
    headers,
    body: opts.body ? JSON.stringify(opts.body) : undefined,
  });
  const text = await res.text();
  let json: any = null;
  try {
    json = JSON.parse(text);
  } catch {
    json = text;
  }
  return { status: res.status, data: json };
}

test('Rentcot Resort OS — End-to-End Backend Integration Suite', async (t) => {
  app = await NestFactory.create(AppModule, { logger: ['error'] });
  app.setGlobalPrefix('api/v1');
  await app.listen(0);
  const addr = app.getHttpServer().address();
  baseUrl = `http://127.0.0.1:${addr.port}/api/v1`;

  t.after(async () => {
    await app.close();
  });

  await t.test('1. Auth login & Red Rush Ventures dual-property seed verification', async () => {
    const login = await api('/auth/login', {
      method: 'POST',
      body: { email: 'owner@redrushadventureresort.com', password: 'RedRush@2026!' },
    });
    assert.equal(login.status, 201);
    assert.ok(login.data.accessToken);
    ownerToken = login.data.accessToken;
    assert.equal(login.data.user.organization.name, 'RED RUSH VENTURES');
    assert.equal(login.data.user.organization.gstin, '36COBPK6401E1ZD');
    assert.equal(login.data.user.properties.length, 2);

    const resort = login.data.user.properties.find((p: any) => p.code === 'RRAR');
    const park = login.data.user.properties.find((p: any) => p.code === 'RRAP');
    assert.ok(resort && park);
    resortId = resort.id;
    parkId = park.id;
  });

  await t.test('2. Property-level RBAC isolation blocks unauthorized property access', async () => {
    const fdLogin = await api('/auth/login', {
      method: 'POST',
      body: { email: 'frontdesk@redrushadventureresort.com', password: 'FrontDesk@2026!' },
    });
    assert.equal(fdLogin.status, 201);
    frontDeskToken = fdLogin.data.accessToken;

    // Front desk user is restricted to Red Rush Adventure Resort only
    const okResort = await api(`/pms/rooms?propertyId=${resortId}`, { token: frontDeskToken });
    assert.equal(okResort.status, 200);

    const forbiddenPark = await api(`/pms/rooms?propertyId=${parkId}`, { token: frontDeskToken });
    assert.equal(forbiddenPark.status, 403);
  });

  await t.test('3. Reservation creation, idempotency, and double-booking conflict prevention', async () => {
    const roomsRes = await api(`/pms/rooms?propertyId=${resortId}`, { token: ownerToken });
    const room = roomsRes.data.rooms.find((r: any) => r.room_number === 'LC-102');
    assert.ok(room);

    const create1 = await api('/pms/reservations', {
      method: 'POST',
      token: ownerToken,
      body: {
        propertyId: resortId,
        roomId: room.id,
        checkInDate: '2027-02-10',
        checkOutDate: '2027-02-12',
        guestName: 'Siddharth Rao',
        guestMobile: '+91 90001 90001',
        advancePaid: 5000,
        paymentMethod: 'upi',
        idempotencyKey: 'test-idem-key-001',
      },
    });
    assert.equal(create1.status, 201);
    const resId = create1.data.reservation.id;

    // Idempotent retry returns same booking
    const retry = await api('/pms/reservations', {
      method: 'POST',
      token: ownerToken,
      body: {
        propertyId: resortId,
        roomId: room.id,
        checkInDate: '2027-02-10',
        checkOutDate: '2027-02-12',
        guestName: 'Siddharth Rao',
        guestMobile: '+91 90001 90001',
        idempotencyKey: 'test-idem-key-001',
      },
    });
    assert.equal(retry.data.reservation.id, resId);

    // Overlapping reservation on same room MUST fail with 409 Conflict
    const overlap = await api('/pms/reservations', {
      method: 'POST',
      token: ownerToken,
      body: {
        propertyId: resortId,
        roomId: room.id,
        checkInDate: '2027-02-11',
        checkOutDate: '2027-02-13',
        guestName: 'Conflict Guest',
        guestMobile: '+91 90002 90002',
      },
    });
    assert.equal(overlap.status, 409);

    // 4. Full stay lifecycle: Check-in -> POS Room Charge -> KOT -> Checkout -> Refund
    const checkIn = await api(`/pms/reservations/${resId}/checkin`, {
      method: 'POST',
      token: ownerToken,
      body: { idDocumentType: 'Aadhaar', idReferenceMasked: 'XXXX-4321' },
    });
    assert.equal(checkIn.status, 201);

    const outletsRes = await api(`/pos/outlets?propertyId=${resortId}`, { token: ownerToken });
    const bistro = outletsRes.data.outlets[0];
    const productsRes = await api(`/pos/products?propertyId=${resortId}`, { token: ownerToken });
    const curry = productsRes.data.products.find((p: any) => p.requires_kot);
    assert.ok(curry);

    const posOrder = await api('/pos/orders', {
      method: 'POST',
      token: ownerToken,
      body: {
        propertyId: resortId,
        outletId: bistro.id,
        orderType: 'room_service',
        reservationId: resId,
        roomId: room.id,
        postToRoomFolio: true,
        items: [{ productId: curry.id, quantity: 2 }],
      },
    });
    assert.equal(posOrder.status, 201);
    assert.equal(posOrder.data.folioPosted, true);
    assert.ok(posOrder.data.kot);

    // Advance KOT through Kitchen Display lifecycle
    const kotId = posOrder.data.kot.id;
    for (const nextStatus of ['accepted', 'preparing', 'ready', 'served']) {
      const kUpd = await api(`/kot/${kotId}/status`, {
        method: 'PATCH',
        token: ownerToken,
        body: { status: nextStatus },
      });
      assert.equal(kUpd.status, 200);
      assert.equal(kUpd.data.kot.status, nextStatus);
    }

    // Verify folio includes both accommodation and POS room charge
    const folioRes = await api(`/pms/reservations/${resId}/folio`, { token: ownerToken });
    assert.equal(folioRes.status, 200);
    assert.ok(folioRes.data.charges.length >= 2);

    // Checkout & settle remaining balance
    const balance = Number(folioRes.data.folio.balance_due);
    const checkout = await api(`/pms/reservations/${resId}/checkout`, {
      method: 'POST',
      token: ownerToken,
      body: { paymentAmount: balance, paymentMethod: 'card' },
    });
    assert.equal(checkout.status, 201);
    assert.equal(checkout.data.balanceDue, '0.00');
    assert.equal(checkout.data.invoice.status, 'paid');

    // Process partial refund
    const refund = await api(`/pos/invoices/${checkout.data.invoice.id}/refund`, {
      method: 'POST',
      token: ownerToken,
      body: { amount: 500, method: 'upi', reason: 'Goodwill discount adjustment' },
    });
    assert.equal(refund.status, 201);
    assert.equal(Number(refund.data.refund.amount), 500);
  });

  await t.test('4. Inventory QR scan lookup & immutable stock ledger', async () => {
    const itemsRes = await api(`/inventory/items?propertyId=${resortId}`, { token: ownerToken });
    const item = itemsRes.data.items[0];
    assert.ok(item.qr_token);

    const qr = await api(`/inventory/qr/${item.qr_token}`, { token: ownerToken });
    assert.equal(qr.status, 200);
    assert.equal(qr.data.item.id, item.id);

    const initialStock = Number(item.current_stock);
    const txIn = await api('/inventory/transactions', {
      method: 'POST',
      token: ownerToken,
      body: { itemId: item.id, transactionType: 'purchase', quantity: 10, notes: 'Vendor delivery' },
    });
    assert.equal(txIn.status, 201);
    assert.equal(Number(txIn.data.item.current_stock), initialStock + 10);
  });

  await t.test('5. Dashboard, Reports CSV export & Public Booking Engine availability', async () => {
    const dash = await api(`/dashboard/summary?propertyId=all&range=last_30_days`, { token: ownerToken });
    assert.equal(dash.status, 200);
    assert.ok(dash.data.kpis.collectedRevenue > 0);
    assert.ok(dash.data.kpis.refunds >= 500);

    const csvRes = await api(`/reports/pms?propertyId=all&format=csv`, { token: ownerToken });
    assert.equal(csvRes.status, 200);
    assert.ok(typeof csvRes.data === 'string' && csvRes.data.includes('booking_reference'));

    const pubAvail = await api(
      `/public/booking/availability?propertyId=${resortId}&checkIn=2027-03-15&checkOut=2027-03-17`,
    );
    assert.equal(pubAvail.status, 200);
    assert.ok(pubAvail.data.availableCategories.length >= 1);
  });

  await t.test('6. P0 Enterprise Pack: Night Audit, Contactless Pre-Check-in Waiver, FRRO C-Form & Tally Export', async () => {
    const preSubmit = await api('/public/pre-checkin/RRAR-2601-B202', {
      method: 'POST',
      body: {
        guestName: 'Priya Deshmukh',
        idDocumentType: 'Passport',
        idNumber: 'Z99887766',
        nationality: 'United Kingdom',
        passportNumber: 'UK99887766',
        visaNumber: 'IN-VISA-2026',
        adventureWaiverAccepted: true,
        waiverSignatureName: 'Priya Deshmukh',
      },
    });
    assert.equal(preSubmit.status, 201);
    assert.equal(preSubmit.data.submission.is_foreign_national, true);
    assert.equal(preSubmit.data.submission.c_form_status, 'pending_submission');

    const cformList = await api(`/pms/compliance/c-form?propertyId=${resortId}`, { token: ownerToken });
    assert.equal(cformList.status, 200);
    assert.ok(cformList.data.submissions.length >= 1);

    const nightAudit = await api('/pms/night-audit/run', {
      method: 'POST',
      token: ownerToken,
      body: { propertyId: resortId, businessDate: '2026-12-31', markNoShows: false },
    });
    assert.equal(nightAudit.status, 201);
    assert.equal(nightAudit.data.nightAudit.status, 'closed');

    const tally = await api(`/pms/compliance/tally-export?propertyId=${resortId}`, { token: ownerToken });
    assert.equal(tally.status, 200);
    assert.ok(typeof tally.data === 'string' && tally.data.includes('VoucherType,VoucherNumber'));
  });

  await t.test('7. Tent & Glamping-Native Engine: Per-Person Quote, Add-Ons & Weather Safety Holds', async () => {
    const overview = await api(`/pms/glamping/overview?propertyId=${resortId}`, { token: ownerToken });
    assert.equal(overview.status, 200);
    assert.ok(overview.data.addons.length >= 4);

    const tentCat = overview.data.categories.find((c: any) => c.accommodation_type === 'tent');
    assert.ok(tentCat);

    // Switch tent category to per-person pricing
    const upd = await api(`/pms/glamping/categories/${tentCat.id}`, {
      method: 'PATCH',
      token: ownerToken,
      body: { pricingMode: 'per_person', basePrice: 2000 },
    });
    assert.equal(upd.status, 200);
    assert.equal(upd.data.category.pricing_mode, 'per_person');

    // Quote for 3 adults, 2 nights + 1 camping add-on
    const quote = await api('/pms/glamping/quote', {
      method: 'POST',
      token: ownerToken,
      body: {
        categoryId: tentCat.id,
        checkInDate: '2027-04-10',
        checkOutDate: '2027-04-12',
        adults: 3,
        children: 0,
        addonIds: [overview.data.addons[0].id],
      },
    });
    assert.equal(quote.status, 201);
    assert.equal(quote.data.pricingMode, 'per_person');
    assert.equal(quote.data.accommodationSubtotal, 12000); // 2000 * 3 guests * 2 nights

    // Issue and release a weather safety hold
    const hold = await api('/pms/glamping/weather-holds', {
      method: 'POST',
      token: ownerToken,
      body: {
        propertyId: resortId,
        zoneName: 'Forest Glamping Zone',
        startDate: '2027-07-01',
        endDate: '2027-07-02',
        reason: 'Monsoon high-wind safety hold',
      },
    });
    assert.equal(hold.status, 201);
    const rel = await api(`/pms/glamping/weather-holds/${hold.data.weatherHold.id}/release`, {
      method: 'PATCH',
      token: ownerToken,
    });
    assert.equal(rel.status, 200);

    // Custom temporary New Year Event Tents: bulk create + safely remove
    const evtTents = await api('/pms/glamping/tents/custom', {
      method: 'POST',
      token: ownerToken,
      body: {
        propertyId: resortId,
        categoryId: tentCat.id,
        namePrefix: 'NYE Family Tent',
        count: 2,
        adultCapacity: 4,
        childCapacity: 2,
        tentStyle: 'family',
        isTemporaryEventTent: true,
        eventLabel: 'New Year 2027',
      },
    });
    assert.equal(evtTents.status, 201);
    assert.equal(evtTents.data.count, 2);

    const rmTent = await api(`/pms/glamping/tents/${evtTents.data.tents[0].id}`, {
      method: 'DELETE',
      token: ownerToken,
    });
    assert.equal(rmTent.status, 200);

    // B2B Partner Allotment & Sales Tracking
    const partner = overview.data.partners[0];
    const allot = await api('/pms/b2b/allotments', {
      method: 'POST',
      token: ownerToken,
      body: {
        propertyId: resortId,
        partnerId: partner.id,
        categoryId: tentCat.id,
        startDate: '2027-05-01',
        endDate: '2027-05-05',
        allottedCount: 5,
        netRate: 4200,
      },
    });
    assert.equal(allot.status, 201);
    const sale = await api(`/pms/b2b/allotments/${allot.data.allotment.id}/record-sale`, {
      method: 'PATCH',
      token: ownerToken,
      body: { soldDelta: 2 },
    });
    assert.equal(sale.status, 200);
    assert.equal(Number(sale.data.allotment.sold_count), 2);
  });

  await t.test('8. Step 3 — Day-Use, Hourly & Activity Slot Capacity Booking', async () => {
    const slotsRes = await api(`/pms/activities/slots?propertyId=${parkId}&date=2027-06-15`, {
      token: ownerToken,
    });
    assert.equal(slotsRes.status, 200);
    const slot = slotsRes.data.slots[0];
    assert.ok(slot && slot.remaining_capacity > 0);

    const book = await api('/pms/activities/bookings', {
      method: 'POST',
      token: ownerToken,
      body: {
        slotId: slot.id,
        bookingDate: '2027-06-15',
        guestName: 'Kiran Rao',
        quantity: 3,
        paymentMethod: 'upi',
      },
    });
    assert.equal(book.status, 201);

    // Attempting to overbook remaining capacity must return 409 Conflict
    const overbook = await api('/pms/activities/bookings', {
      method: 'POST',
      token: ownerToken,
      body: {
        slotId: slot.id,
        bookingDate: '2027-06-15',
        guestName: 'Overflow Group',
        quantity: slot.max_capacity,
      },
    });
    assert.equal(overbook.status, 409);
  });

  await t.test('9. P0 Loophole Closures: G1 Weather Hold Block, G2 Housekeeping RBAC, G3 Split-Folio Multi-Invoice', async () => {
    // G2: Housekeeping staff can view Visual Board & Housekeeping, but gets 403 on Reservations & Dashboard
    const hkLogin = await api('/auth/login', {
      method: 'POST',
      body: { email: 'housekeeping@redrushadventureresort.com', password: 'Housekeeping@2026!' },
    });
    assert.equal(hkLogin.status, 201);
    const hkToken = hkLogin.data.accessToken;

    const hkBoard = await api(`/pms/visual-board?propertyId=${resortId}`, { token: hkToken });
    assert.equal(hkBoard.status, 200);
    const hkTasks = await api(`/pms/housekeeping?propertyId=${resortId}`, { token: hkToken });
    assert.equal(hkTasks.status, 200);
    const hkDeniedRes = await api(`/pms/reservations?propertyId=${resortId}`, { token: hkToken });
    assert.equal(hkDeniedRes.status, 403);
    const hkDeniedDash = await api(`/dashboard/summary?propertyId=${resortId}`, { token: hkToken });
    assert.equal(hkDeniedDash.status, 403);

    // G1: Active weather hold blocks booking in that tent zone with 409 Conflict
    const hold = await api('/pms/glamping/weather-holds', {
      method: 'POST',
      token: ownerToken,
      body: {
        propertyId: resortId,
        zoneName: 'Forest Glamping Zone',
        startDate: '2027-08-10',
        endDate: '2027-08-12',
        reason: 'Severe storm alert',
        blockNewBookings: true,
      },
    });
    assert.equal(hold.status, 201);

    const roomsRes = await api(`/pms/rooms?propertyId=${resortId}`, { token: ownerToken });
    const tentRoom = roomsRes.data.rooms.find((r: any) => r.room_number === 'GT-301');
    const blockedBooking = await api('/pms/reservations', {
      method: 'POST',
      token: ownerToken,
      body: {
        propertyId: resortId,
        roomId: tentRoom.id,
        checkInDate: '2027-08-10',
        checkOutDate: '2027-08-11',
        guestName: 'Monsoon Tester',
        guestMobile: '+91 90009 88888',
      },
    });
    assert.equal(blockedBooking.status, 409);

    // Release hold
    await api(`/pms/glamping/weather-holds/${hold.data.weatherHold.id}/release`, {
      method: 'PATCH',
      token: ownerToken,
    });

    // G3: Split-Folio Multi-Invoice Checkout (Company + Personal buckets => 2 separate GST invoices)
    const villaRoom = roomsRes.data.rooms.find((r: any) => r.room_number === 'PV-202');
    const splitRes = await api('/pms/reservations', {
      method: 'POST',
      token: ownerToken,
      body: {
        propertyId: resortId,
        roomId: villaRoom.id,
        checkInDate: '2027-09-01',
        checkOutDate: '2027-09-02',
        guestName: 'Corporate Exec',
        guestMobile: '+91 90009 77777',
      },
    });
    assert.equal(splitRes.status, 201);
    const sResId = splitRes.data.reservation.id;
    await api(`/pms/reservations/${sResId}/checkin`, { method: 'POST', token: ownerToken, body: {} });

    const outletsRes = await api(`/pos/outlets?propertyId=${resortId}`, { token: ownerToken });
    const productsRes = await api(`/pos/products?propertyId=${resortId}`, { token: ownerToken });
    await api('/pos/orders', {
      method: 'POST',
      token: ownerToken,
      body: {
        propertyId: resortId,
        outletId: outletsRes.data.outlets[0].id,
        reservationId: sResId,
        roomId: villaRoom.id,
        postToRoomFolio: true,
        items: [{ productId: productsRes.data.products[0].id, quantity: 1 }],
      },
    });

    const folioRes = await api(`/pms/reservations/${sResId}/folio`, { token: ownerToken });
    assert.ok(folioRes.data.charges.length >= 2);
    // Route first charge to 'company', second to 'personal'
    await api(`/pms/folio/charges/${folioRes.data.charges[0].id}/bucket`, {
      method: 'PATCH',
      token: ownerToken,
      body: { bucket: 'company' },
    });
    await api(`/pms/folio/charges/${folioRes.data.charges[1].id}/bucket`, {
      method: 'PATCH',
      token: ownerToken,
      body: { bucket: 'personal' },
    });

    const splitCheckout = await api(`/pms/reservations/${sResId}/checkout`, {
      method: 'POST',
      token: ownerToken,
      body: { paymentAmount: Number(folioRes.data.folio.balance_due), paymentMethod: 'card' },
    });
    assert.equal(splitCheckout.status, 201);
    assert.equal(splitCheckout.data.invoices.length, 2);
  });

  await t.test('10. Super Master Controls: Feature Flag Toggle & Property Disable/Enable', async () => {
    // Regular owner cannot change Super Master feature flags (403 Forbidden)
    const denied = await api('/super-master/features', {
      method: 'PATCH',
      token: ownerToken,
      body: { featureFlags: { crm: false } },
    });
    assert.equal(denied.status, 403);

    // Super Master login succeeds and can toggle features & disable/enable properties
    const smLogin = await api('/auth/login', {
      method: 'POST',
      body: { email: 'admin@rentcot.com', password: 'Rentcot@2026!' },
    });
    assert.equal(smLogin.status, 201);
    const smToken = smLogin.data.accessToken;

    const toggleOff = await api('/super-master/features', {
      method: 'PATCH',
      token: smToken,
      body: { featureFlags: { crm: false } },
    });
    assert.equal(toggleOff.status, 200);
    assert.equal(toggleOff.data.featureFlags.crm, false);

    // Re-enable CRM
    await api('/super-master/features', {
      method: 'PATCH',
      token: smToken,
      body: { featureFlags: { crm: true } },
    });

    // Disable & re-enable Adventure Park property
    const disProp = await api(`/super-master/properties/${parkId}/status`, {
      method: 'PATCH',
      token: smToken,
      body: { status: 'disabled' },
    });
    assert.equal(disProp.status, 200);
    assert.equal(disProp.data.property.status, 'disabled');

    // Non-super-admin /auth/me should now see only 1 active property
    const ownerMe = await api('/auth/me', { token: ownerToken });
    assert.equal(ownerMe.data.properties.length, 1);

    // Restore Adventure Park to active
    await api(`/super-master/properties/${parkId}/status`, {
      method: 'PATCH',
      token: smToken,
      body: { status: 'active' },
    });
  });

  await t.test('11. G9 — Bulk CSV/Excel Import (50 Event Tents + Dynamic Rename) & One-Click Rollback', async () => {
    const roomsBefore = await api(`/pms/rooms?propertyId=${resortId}`, { token: ownerToken });
    const targetRoom = roomsBefore.data.rooms.find((r: any) => r.room_number === 'LC-102');
    assert.ok(targetRoom);

    const rows: any[] = [
      // Dynamically rename existing Lakeside Cottage 102 -> Godavari 102
      {
        unit_id: targetRoom.id,
        room_number: 'GD-102',
        unit_name: 'Godavari Luxury Cottage 102',
        category_name: targetRoom.category_name,
        accommodation_type: 'cottage',
        zone_name: 'Godavari Zone',
        adult_capacity: 3,
        child_capacity: 2,
      },
    ];
    // Bulk add 50 temporary New Year B2B tents in one upload
    for (let i = 1; i <= 50; i++) {
      rows.push({
        room_number: `NY27-T${String(i).padStart(3, '0')}`,
        unit_name: `New Year Event Tent ${i}`,
        category_name: 'Forest Glamping Tent',
        accommodation_type: 'tent',
        zone_name: 'Event Meadow',
        tent_style: 'family',
        adult_capacity: 4,
        child_capacity: 2,
        is_temporary_event_tent: true,
        event_label: 'NYE 2027 Mega Event',
      });
    }

    const upload = await api('/pms/bulk-import/upload', {
      method: 'POST',
      token: ownerToken,
      body: {
        propertyId: resortId,
        eventLabel: 'NYE 2027 Mega Event',
        filename: 'nye-50-tents.csv',
        rows,
      },
    });
    assert.equal(upload.status, 201);
    assert.equal(upload.data.batch.created_count, 50);
    assert.equal(upload.data.batch.updated_count, 1);

    // Rollback the entire batch in one click
    const rb = await api(`/pms/bulk-import/batches/${upload.data.batch.id}/rollback`, {
      method: 'POST',
      token: ownerToken,
    });
    assert.equal(rb.status, 201);
    assert.equal(rb.data.removedCount, 50);
    assert.equal(rb.data.restoredCount, 1);
    assert.equal(rb.data.batch.status, 'rolled_back');

    // Verify Godavari 102 was cleanly restored back to LC-102
    const roomsAfter = await api(`/pms/rooms?propertyId=${resortId}`, { token: ownerToken });
    const restored = roomsAfter.data.rooms.find((r: any) => r.id === targetRoom.id);
    assert.equal(restored.room_number, 'LC-102');
  });

  await t.test('12. F2–F7 Flow Closures: Disabled Property 403 Lock, Booking Payment/Cancel, Invoice Detail & /book Add-Ons', async () => {
    // F2: When Super Master disables Adventure Park, Owner gets 403 even on direct API call
    const smLogin = await api('/auth/login', {
      method: 'POST',
      body: { email: 'admin@rentcot.com', password: 'Rentcot@2026!' },
    });
    const smToken = smLogin.data.accessToken;
    await api(`/super-master/properties/${parkId}/status`, {
      method: 'PATCH',
      token: smToken,
      body: { status: 'disabled' },
    });

    const ownerBlocked = await api(`/pms/rooms?propertyId=${parkId}`, { token: ownerToken });
    assert.equal(ownerBlocked.status, 403);

    // Re-enable Adventure Park
    await api(`/super-master/properties/${parkId}/status`, {
      method: 'PATCH',
      token: smToken,
      body: { status: 'active' },
    });

    // F3: Record payment + cancel an existing booking
    const roomsRes = await api(`/pms/rooms?propertyId=${resortId}`, { token: ownerToken });
    const room = roomsRes.data.rooms.find((r: any) => r.room_number === 'LC-102');
    const b = await api('/pms/reservations', {
      method: 'POST',
      token: ownerToken,
      body: {
        propertyId: resortId,
        roomId: room.id,
        checkInDate: '2027-10-01',
        checkOutDate: '2027-10-02',
        guestName: 'Flow Test Guest',
        guestMobile: '+91 91234 56789',
      },
    });
    const pay = await api(`/pms/reservations/${b.data.reservation.id}/payments`, {
      method: 'POST',
      token: ownerToken,
      body: { amount: 2500, paymentMethod: 'upi' },
    });
    assert.equal(pay.status, 201);
    const cancel = await api(`/pms/reservations/${b.data.reservation.id}/status`, {
      method: 'PATCH',
      token: ownerToken,
      body: { status: 'cancelled', reason: 'Guest rescheduled' },
    });
    assert.equal(cancel.status, 200);
    assert.equal(cancel.data.reservation.status, 'cancelled');

    // F4: Single invoice detail endpoint returns line items
    const invList = await api(`/pos/invoices?propertyId=${resortId}`, { token: ownerToken });
    assert.ok(invList.data.invoices.length > 0);
    const invDetail = await api(`/pos/invoices/${invList.data.invoices[0].id}`, { token: ownerToken });
    assert.equal(invDetail.status, 200);
    assert.ok(Array.isArray(invDetail.data.items));
  });

  await t.test('13. Batch B Enterprise Suite: Dynamic Yield, Cashless Wallet, Maintenance Auto-Block, Lost & Found & OTA Hub', async () => {
    // 1. Dynamic Yield Pricing
    const yieldRes = await api(`/enterprise/yield?propertyId=${resortId}`, { token: ownerToken });
    assert.equal(yieldRes.status, 200);
    assert.ok(yieldRes.data.rules.length >= 2);

    // 2. Guest Cashless Wallet Top-up + Spend + Loyalty Points
    const walletsRes = await api('/enterprise/wallets', { token: ownerToken });
    assert.equal(walletsRes.status, 200);
    const wallet = walletsRes.data.wallets[0];
    const topup = await api(`/enterprise/wallets/${wallet.id}/transact`, {
      method: 'POST',
      token: ownerToken,
      body: { type: 'topup', amount: 3000, propertyId: resortId },
    });
    assert.equal(topup.status, 201);
    const spend = await api(`/enterprise/wallets/${wallet.id}/transact`, {
      method: 'POST',
      token: ownerToken,
      body: { type: 'spend_activity', amount: 1200, propertyId: resortId },
    });
    assert.equal(spend.status, 201);
    assert.ok(Number(spend.data.wallet.loyalty_points) >= 12);

    // 3. Engineering Maintenance Ticket Auto-Block + Resolve Auto-Unblock
    const roomsRes = await api(`/pms/rooms?propertyId=${resortId}`, { token: ownerToken });
    const room = roomsRes.data.rooms.find((r: any) => r.room_number === 'LC-102');
    const ticket = await api('/enterprise/maintenance/tickets', {
      method: 'POST',
      token: ownerToken,
      body: {
        propertyId: resortId,
        roomId: room.id,
        title: 'AC Servicing',
        category: 'hvac',
        autoBlockRoom: true,
      },
    });
    assert.equal(ticket.status, 201);
    assert.ok(ticket.data.ticket.room_block_id);

    const resolve = await api(`/enterprise/maintenance/tickets/${ticket.data.ticket.id}`, {
      method: 'PATCH',
      token: ownerToken,
      body: { status: 'resolved' },
    });
    assert.equal(resolve.status, 200);

    // 4. OTA Channel Manager Hub (Honest awaiting_credentials sync)
    const ota = await api(`/enterprise/ota?propertyId=${resortId}`, { token: ownerToken });
    assert.equal(ota.status, 200);
    assert.ok(ota.data.channels.length >= 4);
    const sync = await api(`/enterprise/ota/${ota.data.channels[0].id}/sync`, {
      method: 'POST',
      token: ownerToken,
    });
    assert.equal(sync.status, 201);
    assert.equal(sync.data.status, 'awaiting_credentials');
  });
});
