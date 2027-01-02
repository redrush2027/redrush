import 'reflect-metadata';
import test from 'node:test';
import assert from 'node:assert/strict';
import { NestFactory } from '@nestjs/core';
import { AppModule } from '../dist/app.module';

process.env.PGLITE_DATA_DIR = 'memory://';
process.env.DATABASE_URL = '';

let baseUrl = '';
let app: any;
let ownerToken = '';
let resortId = '';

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

test('Channel Partners, OTA, POS, Restaurant POS & PMS Connectivity E2E Suite', async (t) => {
  app = await NestFactory.create(AppModule, { logger: ['error'] });
  app.setGlobalPrefix('api/v1');
  await app.listen(0);
  const addr = app.getHttpServer().address();
  baseUrl = `http://127.0.0.1:${addr.port}/api/v1`;

  t.after(async () => {
    await app.close();
  });

  await t.test('0. Authenticate as org owner', async () => {
    const login = await api('/auth/login', {
      method: 'POST',
      body: { email: 'owner@redrushadventureresort.com', password: 'RedRush@2026!' },
    });
    assert.equal(login.status, 201);
    ownerToken = login.data.accessToken;
    const resort = login.data.user.properties.find((p: any) => p.code === 'RRAR');
    assert.ok(resort);
    resortId = resort.id;
  });

  await t.test('1. B2B Channel Partner allotment capacity, net-rate booking, ledger & cancel release', async () => {
    const overview = await api(`/pms/glamping/overview?propertyId=${resortId}`, { token: ownerToken });
    assert.equal(overview.status, 200);
    const roomsRes = await api(`/pms/rooms?propertyId=${resortId}`, { token: ownerToken });
    const room = roomsRes.data.rooms.find((r: any) => r.accommodation_type !== 'tent') || roomsRes.data.rooms[0];
    assert.ok(room);

    // Create B2B partner
    const pRes = await api('/pms/b2b/partners', {
      method: 'POST',
      token: ownerToken,
      body: { name: 'Telangana Adventure Agencies', contactName: 'Arjun', phone: '+91 90009 11111', commissionPercent: 12 },
    });
    assert.equal(pRes.status, 201);
    const partnerId = pRes.data.partner.id;

    // Update B2B partner commission
    const updP = await api(`/pms/b2b/partners/${partnerId}`, {
      method: 'PATCH',
      token: ownerToken,
      body: { commissionPercent: 14 },
    });
    assert.equal(updP.status, 200);
    assert.equal(Number(updP.data.partner.commission_percent), 14);

    // Over-allotment must be rejected
    const badAllot = await api('/pms/b2b/allotments', {
      method: 'POST',
      token: ownerToken,
      body: {
        propertyId: resortId,
        partnerId,
        categoryId: room.category_id,
        startDate: '2027-06-01',
        endDate: '2027-06-05',
        allottedCount: 99,
        netRate: 4200,
      },
    });
    assert.equal(badAllot.status, 400);

    // Valid allotment
    const allotRes = await api('/pms/b2b/allotments', {
      method: 'POST',
      token: ownerToken,
      body: {
        propertyId: resortId,
        partnerId,
        categoryId: room.category_id,
        startDate: '2027-06-01',
        endDate: '2027-06-05',
        allottedCount: 1,
        netRate: 4200,
      },
    });
    assert.equal(allotRes.status, 201);
    const allotmentId = allotRes.data.allotment.id;

    // Book reservation linked to B2B allotment
    const b2bRes = await api('/pms/reservations', {
      method: 'POST',
      token: ownerToken,
      body: {
        propertyId: resortId,
        roomId: room.id,
        checkInDate: '2027-06-01',
        checkOutDate: '2027-06-03',
        guestName: 'B2B Partner Guest',
        guestMobile: '+91 90009 22222',
        b2bAllotmentId: allotmentId,
        isB2bBooking: true,
      },
    });
    assert.equal(b2bRes.status, 201);
    assert.equal(b2bRes.data.reservation.source, 'b2b_partner');
    assert.equal(b2bRes.data.reservation.b2b_partner_id, partnerId);
    assert.equal(b2bRes.data.reservation.b2b_allotment_id, allotmentId);
    // 2 nights * 4200 netRate = 8400 subtotal
    assert.equal(Number(b2bRes.data.reservation.subtotal_amount), 8400);

    // Partner ledger shows the active booking
    const ledger = await api(`/pms/b2b/partners/${partnerId}/ledger`, { token: ownerToken });
    assert.equal(ledger.status, 200);
    assert.equal(ledger.data.summary.activeBookings, 1);

    // Cancel B2B reservation -> allotment sold_count must auto-decrement back to 0
    const cancelRes = await api(`/pms/reservations/${b2bRes.data.reservation.id}/status`, {
      method: 'PATCH',
      token: ownerToken,
      body: { status: 'cancelled', reason: 'Partner rescheduled' },
    });
    assert.equal(cancelRes.status, 200);

    const ledgerAfter = await api(`/pms/b2b/partners/${partnerId}/ledger`, { token: ownerToken });
    const alAfter = ledgerAfter.data.allotments.find((a: any) => a.id === allotmentId);
    assert.equal(Number(alAfter.sold_count), 0);
  });

  await t.test('2. Bidirectional OTA Channel Manager: Config, ARI Preview, Sync, Inbound Booking & Cancel', async () => {
    const otaHub = await api(`/enterprise/ota?propertyId=${resortId}`, { token: ownerToken });
    assert.equal(otaHub.status, 200);
    const mmt = otaHub.data.channels.find((c: any) => c.channel_code === 'makemytrip');
    assert.ok(mmt);

    // Configure channel Hotel ID & markup
    const cfg = await api(`/enterprise/ota/${mmt.id}`, {
      method: 'PATCH',
      token: ownerToken,
      body: { rateMarkupPercent: 20, commissionPercent: 15, autoSyncInventory: true, configPublic: { hotelCode: 'MMT-RRAR-001' } },
    });
    assert.equal(cfg.status, 200);
    assert.equal(cfg.data.channel.status, 'connected');

    const cats = await api(`/pms/categories?propertyId=${resortId}`, { token: ownerToken });
    const cat = cats.data.categories.find((c: any) => c.room_count > 0);
    assert.ok(cat);

    // Map PMS category to external OTA room ID
    const mapRes = await api('/enterprise/ota/mappings', {
      method: 'POST',
      token: ownerToken,
      body: {
        propertyId: resortId,
        channelId: mmt.id,
        categoryId: cat.id,
        otaPropertyId: 'MMT-RRAR-001',
        externalRoomId: 'MMT-RM-101',
      },
    });
    assert.equal(mapRes.status, 201);

    // Preview live ARI for a future date
    const ariBefore = await api(`/enterprise/ota/${mmt.id}/ari-preview?propertyId=${resortId}&date=2027-07-10`, {
      token: ownerToken,
    });
    assert.equal(ariBefore.status, 200);
    assert.equal(ariBefore.data.items.length, 1);
    const initialAvail = ariBefore.data.items[0].netAvailable;
    assert.ok(initialAvail >= 1);

    // Sync ARI -> status should be 'synced'
    const syncRes = await api(`/enterprise/ota/${mmt.id}/sync`, {
      method: 'POST',
      token: ownerToken,
      body: { propertyId: resortId, date: '2027-07-10' },
    });
    assert.equal(syncRes.status, 201);
    assert.equal(syncRes.data.ok, true);
    assert.equal(syncRes.data.status, 'synced');

    // Ingest inbound OTA booking
    const ingest1 = await api(`/enterprise/ota/${mmt.id}/ingest-booking`, {
      method: 'POST',
      token: ownerToken,
      body: {
        externalBookingId: 'MMT-BK-998877',
        externalRoomId: 'MMT-RM-101',
        checkInDate: '2027-07-10',
        checkOutDate: '2027-07-12',
        guestName: 'Meera Krishnan',
        guestMobile: '+91 98888 77665',
      },
    });
    assert.equal(ingest1.status, 201);
    assert.equal(ingest1.data.idempotentHit, false);
    assert.equal(ingest1.data.reservation.source, 'ota_makemytrip');
    assert.equal(ingest1.data.reservation.external_booking_id, 'MMT-BK-998877');
    assert.ok(Number(ingest1.data.reservation.commission_amount) > 0);

    // Idempotent retry
    const ingest2 = await api(`/enterprise/ota/${mmt.id}/ingest-booking`, {
      method: 'POST',
      token: ownerToken,
      body: {
        externalBookingId: 'MMT-BK-998877',
        externalRoomId: 'MMT-RM-101',
        checkInDate: '2027-07-10',
        checkOutDate: '2027-07-12',
        guestName: 'Meera Krishnan',
        guestMobile: '+91 98888 77665',
      },
    });
    assert.equal(ingest2.status, 201);
    assert.equal(ingest2.data.idempotentHit, true);
    assert.equal(ingest2.data.reservation.id, ingest1.data.reservation.id);

    // ARI availability decreased by 1
    const ariDuring = await api(`/enterprise/ota/${mmt.id}/ari-preview?propertyId=${resortId}&date=2027-07-10`, {
      token: ownerToken,
    });
    assert.equal(ariDuring.data.items[0].netAvailable, initialAvail - 1);

    // Inbound OTA cancellation restores availability
    const otaCancel = await api(`/enterprise/ota/${mmt.id}/cancel-booking`, {
      method: 'POST',
      token: ownerToken,
      body: { externalBookingId: 'MMT-BK-998877', reason: 'Guest cancelled on MMT' },
    });
    assert.equal(otaCancel.status, 201);
    assert.equal(otaCancel.data.reservation.status, 'cancelled');

    const ariAfter = await api(`/enterprise/ota/${mmt.id}/ari-preview?propertyId=${resortId}&date=2027-07-10`, {
      token: ownerToken,
    });
    assert.equal(ariAfter.data.items[0].netAvailable, initialAvail);
  });

  await t.test('3. Restaurant POS Table Tabs, KDS Room Resolution, Cashless Wallet, Activity Folio & PMS Checkout', async () => {
    // Create & check in a guest stay
    const roomsRes = await api(`/pms/rooms?propertyId=${resortId}`, { token: ownerToken });
    const room = roomsRes.data.rooms.find((r: any) => r.operational_status === 'available');
    assert.ok(room);

    const resCreate = await api('/pms/reservations', {
      method: 'POST',
      token: ownerToken,
      body: {
        propertyId: resortId,
        roomId: room.id,
        checkInDate: '2027-08-01',
        checkOutDate: '2027-08-03',
        guestName: 'Rohan Malhotra',
        guestMobile: '+91 97777 66554',
      },
    });
    assert.equal(resCreate.status, 201);
    const resId = resCreate.data.reservation.id;
    const guestId = resCreate.data.reservation.guest_id;

    const ci = await api(`/pms/reservations/${resId}/checkin`, { method: 'POST', token: ownerToken, body: {} });
    assert.equal(ci.status, 201);

    // Fetch outlets, tables, and kitchen product
    const outletsRes = await api(`/pos/outlets?propertyId=${resortId}`, { token: ownerToken });
    const bistro = outletsRes.data.outlets[0];
    const table = outletsRes.data.tables[0];
    assert.ok(bistro && table);

    const prodsRes = await api(`/pos/products?propertyId=${resortId}&outletId=${bistro.id}`, { token: ownerToken });
    const dish = prodsRes.data.products.find((p: any) => p.requires_kot);
    assert.ok(dish);

    // 3a. Open Restaurant Dine-in Table Tab (unpaid -> table becomes occupied)
    const openTab = await api('/pos/orders', {
      method: 'POST',
      token: ownerToken,
      body: {
        propertyId: resortId,
        outletId: bistro.id,
        orderType: 'dine_in',
        tableId: table.id,
        items: [{ productId: dish.id, quantity: 1 }],
        payments: [],
      },
    });
    assert.equal(openTab.status, 201);
    assert.equal(openTab.data.order.status, 'open');
    assert.ok(openTab.data.kot);

    const outletsOccupied = await api(`/pos/outlets?propertyId=${resortId}`, { token: ownerToken });
    const tableNow = outletsOccupied.data.tables.find((tb: any) => tb.id === table.id);
    assert.equal(tableNow.status, 'occupied');
    assert.equal(tableNow.active_order_id, openTab.data.order.id);

    // 3b. Add another item to the open Table Tab -> incremental KOT + updated total
    const addMore = await api(`/pos/orders/${openTab.data.order.id}/items`, {
      method: 'POST',
      token: ownerToken,
      body: { items: [{ productId: dish.id, quantity: 1 }] },
    });
    assert.equal(addMore.status, 201);
    assert.ok(Number(addMore.data.order.total_amount) > Number(openTab.data.order.total_amount));
    assert.ok(addMore.data.kot);

    // 3c. Settle open Table Tab directly to Guest PMS Room Folio -> table becomes available & reservation balance updates!
    const settleTab = await api(`/pos/orders/${openTab.data.order.id}/settle`, {
      method: 'POST',
      token: ownerToken,
      body: { postToRoomFolio: true, reservationId: resId },
    });
    assert.equal(settleTab.status, 201);
    assert.equal(settleTab.data.folioPosted, true);

    const outletsFree = await api(`/pos/outlets?propertyId=${resortId}`, { token: ownerToken });
    const tableFree = outletsFree.data.tables.find((tb: any) => tb.id === table.id);
    assert.equal(tableFree.status, 'available');
    assert.equal(tableFree.active_order_id, null);

    // 3d. Room Service POS order without explicit roomId/guestId -> auto-resolves room_label on KOT!
    const roomSvc = await api('/pos/orders', {
      method: 'POST',
      token: ownerToken,
      body: {
        propertyId: resortId,
        outletId: bistro.id,
        orderType: 'room_service',
        reservationId: resId,
        postToRoomFolio: true,
        items: [{ productId: dish.id, quantity: 1 }],
      },
    });
    assert.equal(roomSvc.status, 201);
    assert.equal(roomSvc.data.kot.room_label, room.room_number);
    assert.equal(roomSvc.data.kot.guest_name, 'Rohan Malhotra');

    // 3e. Refund part of room-service invoice while folio is open -> credits open folio!
    const folioBeforeRefund = await api(`/pms/reservations/${resId}/folio`, { token: ownerToken });
    const balBeforeRefund = Number(folioBeforeRefund.data.folio.balance_due);
    const refundRes = await api(`/pos/invoices/${roomSvc.data.invoice.id}/refund`, {
      method: 'POST',
      token: ownerToken,
      body: { amount: 100, method: 'upi', reason: 'Dish delayed credit' },
    });
    assert.equal(refundRes.status, 201);

    const folioAfterRefund = await api(`/pms/reservations/${resId}/folio`, { token: ownerToken });
    assert.equal(Number(folioAfterRefund.data.folio.balance_due), Number((balBeforeRefund - 100).toFixed(2)));

    // 3f. Cashless Guest Wallet payment at POS
    const walletsRes = await api('/enterprise/wallets', { token: ownerToken });
    const guestWallet = walletsRes.data.wallets.find((w: any) => w.guest_id === guestId);
    assert.ok(guestWallet);
    const topup = await api(`/enterprise/wallets/${guestWallet.id}/transact`, {
      method: 'POST',
      token: ownerToken,
      body: { type: 'topup', amount: 3000, propertyId: resortId },
    });
    assert.equal(topup.status, 201);

    const walletOrder = await api('/pos/orders', {
      method: 'POST',
      token: ownerToken,
      body: {
        propertyId: resortId,
        outletId: bistro.id,
        orderType: 'takeaway',
        reservationId: resId,
        items: [{ productId: dish.id, quantity: 1 }],
        payments: [{ amount: Number(dish.selling_price) * 1.15, method: 'wallet' }],
      },
    });
    assert.equal(walletOrder.status, 201);
    assert.equal(walletOrder.data.order.payment_status, 'paid');

    // 3g. Activity Slot booking posted to Guest PMS Folio (activities bucket)
    const slotsRes = await api(`/pms/activities/slots?propertyId=${resortId}&date=2027-08-02`, { token: ownerToken });
    const slot = slotsRes.data.slots[0];
    assert.ok(slot);

    const actBook = await api('/pms/activities/bookings', {
      method: 'POST',
      token: ownerToken,
      body: {
        slotId: slot.id,
        bookingDate: '2027-08-02',
        guestName: 'Rohan Malhotra',
        quantity: 2,
        paymentMethod: 'room_charge',
        reservationId: resId,
        postToRoomFolio: true,
      },
    });
    assert.equal(actBook.status, 201);
    assert.equal(actBook.data.folioPosted, true);

    // Final folio check + Split Checkout (primary + activities)
    const finalFolio = await api(`/pms/reservations/${resId}/folio`, { token: ownerToken });
    const hasActivityBucket = finalFolio.data.charges.some((c: any) => c.folio_bucket === 'activities');
    assert.equal(hasActivityBucket, true);

    const checkout = await api(`/pms/reservations/${resId}/checkout`, {
      method: 'POST',
      token: ownerToken,
      body: { paymentAmount: Number(finalFolio.data.folio.balance_due), paymentMethod: 'upi' },
    });
    assert.equal(checkout.status, 201);
    assert.equal(checkout.data.balanceDue, '0.00');
    assert.ok(checkout.data.invoices.length >= 2);
  });
});
