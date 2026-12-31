import 'reflect-metadata';
import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import crypto from 'node:crypto';
import { NestFactory } from '@nestjs/core';
import { AppModule } from '../dist/app.module';
import { DatabaseService } from '../dist/core/database.service';

process.env.PGLITE_DATA_DIR = 'memory://';
process.env.DATABASE_URL = '';
delete process.env.RAZORPAY_KEY_ID;
delete process.env.RAZORPAY_KEY_SECRET;
delete process.env.RAZORPAY_WEBHOOK_SECRET;

const VALID_KEY_ID = 'rzp_test_RedRushKey2026';
const VALID_KEY_SECRET = 'rr_secret_key_99887766';
const VALID_WEBHOOK_SECRET = 'whsec_redrush_live_5544';

let mockForce500 = false;
let orderCounter = 1000;

function startMockRazorpayServer(): Promise<{ server: http.Server; baseUrl: string }> {
  return new Promise((resolve) => {
    const server = http.createServer((req, res) => {
      const chunks: Buffer[] = [];
      req.on('data', (c) => chunks.push(c));
      req.on('end', () => {
        res.setHeader('Content-Type', 'application/json');

        if (mockForce500) {
          res.statusCode = 500;
          res.end(JSON.stringify({ error: { description: 'Simulated Razorpay upstream outage' } }));
          return;
        }

        const expectedAuth = 'Basic ' + Buffer.from(`${VALID_KEY_ID}:${VALID_KEY_SECRET}`).toString('base64');
        const liveExpectedAuth = 'Basic ' + Buffer.from(`rzp_live_RedRushLive99:${VALID_KEY_SECRET}`).toString('base64');
        if (req.headers.authorization !== expectedAuth && req.headers.authorization !== liveExpectedAuth) {
          res.statusCode = 401;
          res.end(JSON.stringify({ error: { code: 'BAD_REQUEST_ERROR', description: 'Authentication failed' } }));
          return;
        }

        if (req.method === 'GET' && req.url?.startsWith('/v1/orders')) {
          res.statusCode = 200;
          res.end(JSON.stringify({ entity: 'collection', count: 0, items: [] }));
          return;
        }

        if (req.method === 'POST' && req.url === '/v1/orders') {
          const body = JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}');
          orderCounter += 1;
          res.statusCode = 200;
          res.end(
            JSON.stringify({
              id: `order_mock_${orderCounter}`,
              entity: 'order',
              amount: body.amount,
              amount_paid: 0,
              amount_due: body.amount,
              currency: body.currency || 'INR',
              receipt: body.receipt,
              status: 'created',
              notes: body.notes || {},
            }),
          );
          return;
        }

        res.statusCode = 404;
        res.end(JSON.stringify({ error: { description: 'Unknown mock endpoint' } }));
      });
    });

    server.listen(0, '127.0.0.1', () => {
      const addr = server.address() as any;
      resolve({ server, baseUrl: `http://127.0.0.1:${addr.port}/v1` });
    });
  });
}

test('Razorpay Admin Configuration & Full Payment Lifecycle — All Scenarios', async (t) => {
  const mockRzp = await startMockRazorpayServer();
  process.env.RAZORPAY_API_BASE_URL = mockRzp.baseUrl;

  const app = await NestFactory.create(AppModule, { logger: ['error'], rawBody: true });
  app.setGlobalPrefix('api/v1');
  await app.listen(0);
  const addr = app.getHttpServer().address();
  const baseUrl = `http://127.0.0.1:${addr.port}/api/v1`;
  const db = app.get(DatabaseService);

  t.after(async () => {
    await app.close();
    await new Promise<void>((resolve) => mockRzp.server.close(() => resolve()));
  });

  async function api(
    path: string,
    opts: { method?: string; token?: string; body?: any; headers?: Record<string, string> } = {},
  ) {
    const headers: Record<string, string> = { 'Content-Type': 'application/json', ...(opts.headers || {}) };
    if (opts.token) headers.Authorization = `Bearer ${opts.token}`;
    const raw = opts.body !== undefined ? JSON.stringify(opts.body) : undefined;
    const res = await fetch(`${baseUrl}${path}`, {
      method: opts.method || 'GET',
      headers,
      body: raw,
    });
    const text = await res.text();
    let data: any;
    try {
      data = JSON.parse(text);
    } catch {
      data = text;
    }
    return { status: res.status, data };
  }

  let adminToken = '';
  let frontDeskToken = '';
  let resortId = '';
  let categoryId = '';

  await t.test('1. RBAC: Resort Admin allowed while non-admin Front Desk is blocked (403)', async () => {
    const ownerLogin = await api('/auth/login', {
      method: 'POST',
      body: { email: 'owner@redrushadventureresort.com', password: 'RedRush@2026!' },
    });
    assert.equal(ownerLogin.status, 201);
    assert.equal(ownerLogin.data.user.isSuperAdmin, false, 'Owner is Resort Admin, not Super Admin');
    adminToken = ownerLogin.data.accessToken;
    resortId = ownerLogin.data.user.properties.find((p: any) => p.code === 'RRAR').id;

    const cats = await api(`/pms/categories?propertyId=${resortId}`, { token: adminToken });
    categoryId = cats.data.categories[0].id;

    const fdLogin = await api('/auth/login', {
      method: 'POST',
      body: { email: 'frontdesk@redrushadventureresort.com', password: 'FrontDesk@2026!' },
    });
    frontDeskToken = fdLogin.data.accessToken;

    const fdGet = await api('/integrations', { token: frontDeskToken });
    assert.equal(fdGet.status, 403);

    const fdPatch = await api('/integrations/razorpay', {
      method: 'PATCH',
      token: frontDeskToken,
      body: { keyId: VALID_KEY_ID, keySecret: VALID_KEY_SECRET },
    });
    assert.equal(fdPatch.status, 403);
  });

  await t.test('2. Unconfigured fallback: bookings gracefully hold as Tentative when keys are absent', async () => {
    const pubProps = await api('/public/booking/properties');
    assert.equal(pubProps.data.paymentGateway.status, 'awaiting_credentials');

    const testUnconf = await api('/integrations/razorpay/test', { method: 'POST', token: adminToken });
    assert.equal(testUnconf.data.ok, false);
    assert.equal(testUnconf.data.status, 'not_configured');

    const resv = await api('/public/booking/reserve', {
      method: 'POST',
      body: {
        propertyId: resortId,
        categoryId,
        checkInDate: '2027-04-01',
        checkOutDate: '2027-04-02',
        guestName: 'Unconfigured Guest',
        guestMobile: '+91 91111 00001',
      },
    });
    assert.equal(resv.status, 201);
    assert.equal(resv.data.reservation.status, 'tentative');
    assert.equal(resv.data.paymentOrder.status, 'awaiting_credentials');
  });

  await t.test('3. Input validation rejects malformed Key IDs, missing secrets, and invalid advance %', async () => {
    const badPrefix = await api('/integrations/razorpay', {
      method: 'PATCH',
      token: adminToken,
      body: { keyId: 'pk_test_stripe_wrong', keySecret: VALID_KEY_SECRET },
    });
    assert.equal(badPrefix.status, 400);

    const missingSecret = await api('/integrations/razorpay', {
      method: 'PATCH',
      token: adminToken,
      body: { keyId: VALID_KEY_ID },
    });
    assert.equal(missingSecret.status, 400);

    const badAdvance = await api('/integrations/razorpay', {
      method: 'PATCH',
      token: adminToken,
      body: { keyId: VALID_KEY_ID, keySecret: VALID_KEY_SECRET, advancePercent: 5 },
    });
    assert.equal(badAdvance.status, 400);
  });

  await t.test('4. Failed live handshake (401) marks status as error honestly', async () => {
    const wrongCreds = await api('/integrations/razorpay', {
      method: 'PATCH',
      token: adminToken,
      body: {
        keyId: 'rzp_test_WrongKey12345',
        keySecret: 'wrong_secret_12345',
        verifyNow: true,
      },
    });
    assert.equal(wrongCreds.status, 200);
    assert.equal(wrongCreds.data.verification.ok, false);
    assert.equal(wrongCreds.data.verification.status, 'error');
    assert.match(wrongCreds.data.verification.message, /HTTP 401/);
  });

  await t.test('5. AES-256-GCM encryption at rest, zero-leak API masking, live 200 verification & partial updates', async () => {
    const saved = await api('/integrations/razorpay', {
      method: 'PATCH',
      token: adminToken,
      body: {
        keyId: VALID_KEY_ID,
        keySecret: VALID_KEY_SECRET,
        webhookSecret: VALID_WEBHOOK_SECRET,
        advancePercent: 100,
        isEnabled: true,
        verifyNow: true,
      },
    });
    assert.equal(saved.status, 200);
    assert.equal(saved.data.verification.ok, true);
    assert.equal(saved.data.integration.status, 'connected');

    // Inspect raw DB row to verify secret is encrypted with AES-256-GCM and never stored in plaintext
    const rawDb = await db.queryOne<any>(`SELECT config_public, config_encrypted FROM integration_settings WHERE provider = 'razorpay'`);
    assert.ok(rawDb.config_encrypted.startsWith('v1:'), 'Secret must be stored as v1 AES-256-GCM ciphertext');
    assert.equal(rawDb.config_encrypted.includes(VALID_KEY_SECRET), false, 'Plaintext secret must not appear in ciphertext');
    assert.equal(JSON.stringify(rawDb.config_public).includes(VALID_KEY_SECRET), false, 'Plaintext secret must not appear in config_public');

    // Inspect GET /integrations response for zero-leak masking
    const listRes = await api('/integrations', { token: adminToken });
    assert.equal(JSON.stringify(listRes.data).includes(VALID_KEY_SECRET), false);
    assert.equal(JSON.stringify(listRes.data).includes(VALID_WEBHOOK_SECRET), false);
    assert.equal(listRes.data.razorpay.keySecretMasked, '••••••••7766');
    assert.equal(listRes.data.razorpay.webhookSecretMasked, '••••••••5544');
    assert.equal(listRes.data.razorpay.mode, 'test');

    // Partial update (changing advancePercent to 50% without re-sending secrets) preserves saved secrets
    const partial = await api('/integrations/razorpay', {
      method: 'PATCH',
      token: adminToken,
      body: { advancePercent: 50, verifyNow: true },
    });
    assert.equal(partial.data.verification.ok, true);
    assert.equal(partial.data.integration.config_public.advancePercent, 50);
    assert.equal(partial.data.integration.config_public.hasKeySecret, true);
    assert.equal(partial.data.integration.config_public.hasWebhookSecret, true);
  });

  await t.test('6. Paused gateway & upstream 500 outage both degrade safely without losing bookings', async () => {
    await api('/integrations/razorpay', {
      method: 'PATCH',
      token: adminToken,
      body: { isEnabled: false },
    });
    const pausedRes = await api('/public/booking/reserve', {
      method: 'POST',
      body: {
        propertyId: resortId,
        categoryId,
        checkInDate: '2027-04-05',
        checkOutDate: '2027-04-06',
        guestName: 'Paused Gateway Guest',
        guestMobile: '+91 91111 00002',
      },
    });
    assert.equal(pausedRes.status, 201);
    assert.equal(pausedRes.data.paymentOrder.status, 'disabled');

    // Re-enable and simulate Razorpay 500 outage
    await api('/integrations/razorpay', {
      method: 'PATCH',
      token: adminToken,
      body: { isEnabled: true, advancePercent: 50 },
    });
    mockForce500 = true;
    const outageRes = await api('/public/booking/reserve', {
      method: 'POST',
      body: {
        propertyId: resortId,
        categoryId,
        checkInDate: '2027-04-08',
        checkOutDate: '2027-04-09',
        guestName: 'Outage Fallback Guest',
        guestMobile: '+91 91111 00003',
      },
    });
    mockForce500 = false;
    assert.equal(outageRes.status, 201);
    assert.equal(outageRes.data.reservation.status, 'tentative');
    assert.equal(outageRes.data.paymentOrder.status, 'gateway_error');
  });

  let checkoutResId = '';
  let checkoutOrderId = '';
  let checkoutTotal = 0;

  await t.test('7. Server-side Order creation (50% advance), tampered signature rejection & valid HMAC capture + idempotency', async () => {
    const reserve = await api('/public/booking/reserve', {
      method: 'POST',
      body: {
        propertyId: resortId,
        categoryId,
        checkInDate: '2027-04-12',
        checkOutDate: '2027-04-14',
        guestName: 'Rohan Kulkarni',
        guestMobile: '+91 91111 00004',
        guestEmail: 'rohan@example.com',
      },
    });
    assert.equal(reserve.status, 201);
    assert.equal(reserve.data.paymentOrder.status, 'ready_for_checkout');
    assert.equal(reserve.data.paymentOrder.advancePercent, 50);
    assert.ok(reserve.data.paymentOrder.orderId?.startsWith('order_mock_'));

    checkoutResId = reserve.data.reservation.id;
    checkoutOrderId = reserve.data.paymentOrder.orderId;
    checkoutTotal = Number(reserve.data.reservation.total_amount);
    const expectedPaise = Math.round(checkoutTotal * 100 * 0.5);
    assert.equal(reserve.data.paymentOrder.amountPaise, expectedPaise);

    // 7a. Cross-order substitution rejected
    const wrongOrder = await api('/public/booking/verify-payment', {
      method: 'POST',
      body: {
        reservationId: checkoutResId,
        razorpayOrderId: 'order_mock_hijacked_999',
        razorpayPaymentId: 'pay_test_001',
        razorpaySignature: 'deadbeef',
      },
    });
    assert.equal(wrongOrder.status, 400);

    // 7b. Tampered HMAC signature rejected
    const badSig = await api('/public/booking/verify-payment', {
      method: 'POST',
      body: {
        reservationId: checkoutResId,
        razorpayOrderId: checkoutOrderId,
        razorpayPaymentId: 'pay_test_001',
        razorpaySignature: '0'.repeat(64),
      },
    });
    assert.equal(badSig.status, 400);

    // 7c. Valid HMAC signature confirms booking & records 50% advance payment
    const validSig = crypto
      .createHmac('sha256', VALID_KEY_SECRET)
      .update(`${checkoutOrderId}|pay_test_valid_001`)
      .digest('hex');

    const verified = await api('/public/booking/verify-payment', {
      method: 'POST',
      body: {
        reservationId: checkoutResId,
        razorpayOrderId: checkoutOrderId,
        razorpayPaymentId: 'pay_test_valid_001',
        razorpaySignature: validSig,
      },
    });
    assert.equal(verified.status, 201);
    assert.equal(verified.data.ok, true);
    assert.equal(verified.data.idempotent, false);
    assert.equal(verified.data.reservation.status, 'confirmed');
    assert.equal(Number(verified.data.reservation.advance_paid), expectedPaise / 100);

    // 7d. Duplicate browser replay is idempotent (no double payment)
    const replay = await api('/public/booking/verify-payment', {
      method: 'POST',
      body: {
        reservationId: checkoutResId,
        razorpayOrderId: checkoutOrderId,
        razorpayPaymentId: 'pay_test_valid_001',
        razorpaySignature: validSig,
      },
    });
    assert.equal(replay.data.ok, true);
    assert.equal(replay.data.idempotent, true);
    assert.equal(Number(replay.data.reservation.advance_paid), expectedPaise / 100);
  });

  await t.test('8. Async Webhooks: browser-drop capture, race idempotency, payment.failed, refund.processed & bad signature', async () => {
    // Configure 100% full upfront payment for cancellation-slab alignment
    await api('/integrations/razorpay', {
      method: 'PATCH',
      token: adminToken,
      body: { advancePercent: 100 },
    });

    const reserve = await api('/public/booking/reserve', {
      method: 'POST',
      body: {
        propertyId: resortId,
        categoryId,
        checkInDate: '2027-04-20',
        checkOutDate: '2027-04-22',
        guestName: 'Ananya Sharma',
        guestMobile: '+91 91111 00005',
      },
    });
    const whResId = reserve.data.reservation.id;
    const whOrderId = reserve.data.paymentOrder.orderId;
    const fullPaise = reserve.data.paymentOrder.amountPaise;

    const signWebhook = (payload: any) =>
      crypto.createHmac('sha256', VALID_WEBHOOK_SECRET).update(JSON.stringify(payload)).digest('hex');

    // 8a. Tampered webhook signature rejected
    const badWh = await api('/public/booking/webhooks/razorpay', {
      method: 'POST',
      headers: { 'x-razorpay-signature': 'invalid_sig' },
      body: { event: 'payment.captured' },
    });
    assert.equal(badWh.status, 400);

    // 8b. payment.failed webhook logs alert without falsely confirming booking
    const failedPayload = {
      event: 'payment.failed',
      payload: {
        payment: {
          entity: {
            id: 'pay_failed_101',
            order_id: whOrderId,
            amount: fullPaise,
            error_description: 'UPI collect request expired',
            notes: { reservationId: whResId },
          },
        },
      },
    };
    const failWh = await api('/public/booking/webhooks/razorpay', {
      method: 'POST',
      headers: {
        'x-razorpay-signature': signWebhook(failedPayload),
        'x-razorpay-event-id': 'evt_fail_101',
      },
      body: failedPayload,
    });
    assert.equal(failWh.status, 201);
    const afterFail = await db.queryOne<any>(`SELECT status, advance_paid FROM reservations WHERE id = $1`, [whResId]);
    assert.equal(afterFail.status, 'tentative');
    assert.equal(Number(afterFail.advance_paid), 0);

    // 8c. Modal retry creates fresh order, then guest pays via UPI & closes browser (webhook confirms 100%)
    const retried = await api(`/public/booking/recreate-order/${whResId}`, { method: 'POST' });
    assert.equal(retried.status, 201);
    const retryOrderId = retried.data.paymentOrder.orderId;

    const capturedPayload = {
      event: 'payment.captured',
      payload: {
        payment: {
          entity: {
            id: 'pay_upi_captured_202',
            order_id: retryOrderId,
            amount: fullPaise,
            method: 'upi',
            notes: { reservationId: whResId },
          },
        },
      },
    };
    const capWh = await api('/public/booking/webhooks/razorpay', {
      method: 'POST',
      headers: {
        'x-razorpay-signature': signWebhook(capturedPayload),
        'x-razorpay-event-id': 'evt_cap_202',
      },
      body: capturedPayload,
    });
    assert.equal(capWh.status, 201);
    assert.equal(capWh.data.reconciliation.reservationStatus, 'confirmed');

    const afterCap = await db.queryOne<any>(`SELECT status, advance_paid, balance_due FROM reservations WHERE id = $1`, [whResId]);
    assert.equal(afterCap.status, 'confirmed');
    assert.equal(Number(afterCap.advance_paid), fullPaise / 100);
    assert.equal(Number(afterCap.balance_due), 0);

    // 8d. Duplicate webhook event replay is idempotent
    const dupWh = await api('/public/booking/webhooks/razorpay', {
      method: 'POST',
      headers: {
        'x-razorpay-signature': signWebhook(capturedPayload),
        'x-razorpay-event-id': 'evt_cap_202',
      },
      body: capturedPayload,
    });
    assert.equal(dupWh.data.idempotent, true);

    // 8e. refund.processed webhook marks payment as refunded
    const refundPayload = {
      event: 'refund.processed',
      payload: {
        refund: {
          entity: {
            id: 'rfnd_303',
            payment_id: 'pay_upi_captured_202',
            amount: fullPaise,
          },
        },
      },
    };
    const refWh = await api('/public/booking/webhooks/razorpay', {
      method: 'POST',
      headers: {
        'x-razorpay-signature': signWebhook(refundPayload),
        'x-razorpay-event-id': 'evt_rfnd_303',
      },
      body: refundPayload,
    });
    assert.equal(refWh.status, 201);
    assert.equal(refWh.data.reconciliation.action, 'refund_reconciled');
    const payRow = await db.queryOne<any>(`SELECT status, payment_method FROM payments WHERE gateway_payment_id = 'pay_upi_captured_202'`);
    assert.equal(payRow.payment_method, 'upi');
    assert.equal(payRow.status, 'refunded');
  });

  await t.test('9. Live mode key auto-detection & Clear Credentials reset', async () => {
    const liveMode = await api('/integrations/razorpay', {
      method: 'PATCH',
      token: adminToken,
      body: { keyId: 'rzp_live_RedRushLive99', keySecret: VALID_KEY_SECRET, verifyNow: true },
    });
    assert.equal(liveMode.data.verification.ok, true);
    assert.equal(liveMode.data.integration.config_public.mode, 'live');

    const cleared = await api('/integrations/razorpay', {
      method: 'PATCH',
      token: adminToken,
      body: { clearCredentials: true },
    });
    assert.equal(cleared.data.integration.status, 'not_configured');
    const rawAfterClear = await db.queryOne<any>(`SELECT config_encrypted FROM integration_settings WHERE provider = 'razorpay'`);
    assert.equal(rawAfterClear.config_encrypted, null);
  });
});
