import { Injectable, BadRequestException, Logger } from '@nestjs/common';
import * as crypto from 'crypto';
import { DatabaseService, QueryExecutor } from './database.service';
import { encryptSecretJson, decryptSecretJson, maskSecret, generateCode } from './crypto.util';
import { toPaise, formatMoney } from '@rentcot/shared';

export interface RazorpaySecretPayload {
  keySecret?: string;
  webhookSecret?: string;
}

export interface RazorpayResolvedConfig {
  isConfigured: boolean;
  isEnabled: boolean;
  source: 'database' | 'env' | 'none';
  mode: 'test' | 'live' | 'unconfigured';
  keyId: string | null;
  keySecret: string | null;
  webhookSecret: string | null;
  advancePercent: number;
  hasKeySecret: boolean;
  keySecretMasked: string | null;
  hasWebhookSecret: boolean;
  webhookSecretMasked: string | null;
}

export interface RazorpayAdminUpdateInput {
  keyId?: string;
  keySecret?: string;
  webhookSecret?: string;
  advancePercent?: number;
  isEnabled?: boolean;
  clearCredentials?: boolean;
}

@Injectable()
export class RazorpayService {
  private readonly logger = new Logger(RazorpayService.name);

  constructor(private readonly db: DatabaseService) {}

  private getApiBaseUrl(): string {
    return (process.env.RAZORPAY_API_BASE_URL || 'https://api.razorpay.com/v1').replace(/\/+$/, '');
  }

  detectMode(keyId?: string | null): 'test' | 'live' | 'unconfigured' {
    if (!keyId) return 'unconfigured';
    if (keyId.startsWith('rzp_live_')) return 'live';
    if (keyId.startsWith('rzp_test_')) return 'test';
    return 'unconfigured';
  }

  async getResolvedConfig(organizationId: string, executor?: QueryExecutor): Promise<RazorpayResolvedConfig> {
    const q = executor || this.db;
    const row = await q.queryOne<{
      status: string;
      config_public: Record<string, any>;
      config_encrypted: string | null;
    }>(
      `SELECT status, config_public, config_encrypted
       FROM integration_settings
       WHERE organization_id = $1 AND provider = 'razorpay'
       LIMIT 1`,
      [organizationId],
    );

    const pub = row?.config_public || {};
    let secrets: RazorpaySecretPayload | null = null;
    try {
      secrets = decryptSecretJson<RazorpaySecretPayload>(row?.config_encrypted);
    } catch (err: any) {
      this.logger.warn(`Could not decrypt Razorpay config for org ${organizationId}: ${err.message}`);
    }

    const dbKeyId = typeof pub.keyId === 'string' && pub.keyId.trim() ? pub.keyId.trim() : null;
    const dbKeySecret = typeof secrets?.keySecret === 'string' && secrets.keySecret.trim() ? secrets.keySecret.trim() : null;
    const dbWebhookSecret =
      typeof secrets?.webhookSecret === 'string' && secrets.webhookSecret.trim() ? secrets.webhookSecret.trim() : null;

    const envKeyId = process.env.RAZORPAY_KEY_ID?.trim() || null;
    const envKeySecret = process.env.RAZORPAY_KEY_SECRET?.trim() || null;
    const envWebhookSecret = process.env.RAZORPAY_WEBHOOK_SECRET?.trim() || null;

    const useDb = Boolean(dbKeyId && dbKeySecret);
    const useEnv = !useDb && Boolean(envKeyId && envKeySecret);

    const keyId = useDb ? dbKeyId : useEnv ? envKeyId : dbKeyId;
    const keySecret = useDb ? dbKeySecret : useEnv ? envKeySecret : null;
    const webhookSecret = dbWebhookSecret || envWebhookSecret || null;

    const rawAdv = Number(pub.advancePercent);
    const advancePercent = Number.isFinite(rawAdv) && rawAdv >= 10 && rawAdv <= 100 ? Math.round(rawAdv) : 30;
    const isConfigured = Boolean(keyId && keySecret);
    const isEnabled = pub.isEnabled === undefined ? isConfigured : Boolean(pub.isEnabled) && isConfigured;

    return {
      isConfigured,
      isEnabled,
      source: useDb ? 'database' : useEnv ? 'env' : 'none',
      mode: this.detectMode(keyId),
      keyId,
      keySecret,
      webhookSecret,
      advancePercent,
      hasKeySecret: Boolean(keySecret),
      keySecretMasked: maskSecret(keySecret),
      hasWebhookSecret: Boolean(webhookSecret),
      webhookSecretMasked: maskSecret(webhookSecret),
    };
  }

  sanitizeIntegrationRow(row: any, resolved?: RazorpayResolvedConfig) {
    const clean = { ...row };
    delete clean.config_encrypted;
    if (row.provider === 'razorpay' && resolved) {
      clean.config_public = {
        ...(row.config_public || {}),
        keyId: resolved.keyId || '',
        mode: resolved.mode,
        source: resolved.source,
        isEnabled: resolved.isEnabled,
        isConfigured: resolved.isConfigured,
        advancePercent: resolved.advancePercent,
        hasKeySecret: resolved.hasKeySecret,
        keySecretMasked: resolved.keySecretMasked,
        hasWebhookSecret: resolved.hasWebhookSecret,
        webhookSecretMasked: resolved.webhookSecretMasked,
      };
    }
    return clean;
  }

  async saveOrganizationConfig(organizationId: string, input: RazorpayAdminUpdateInput) {
    const existingRow = await this.db.queryOne<any>(
      `SELECT * FROM integration_settings WHERE organization_id = $1 AND provider = 'razorpay' LIMIT 1`,
      [organizationId],
    );

    if (input.clearCredentials) {
      const clearedPublic = {
        keyId: '',
        mode: 'unconfigured',
        isEnabled: false,
        advancePercent: 30,
        hasKeySecret: false,
        keySecretMasked: null,
        hasWebhookSecret: false,
        webhookSecretMasked: null,
      };
      const updated = await this.db.queryOne<any>(
        `UPDATE integration_settings
         SET config_public = $1::jsonb,
             config_encrypted = NULL,
             status = 'not_configured',
             last_error = 'Razorpay credentials cleared by Administrator.',
             updated_at = NOW()
         WHERE organization_id = $2 AND provider = 'razorpay'
         RETURNING *`,
        [JSON.stringify(clearedPublic), organizationId],
      );
      const resolved = await this.getResolvedConfig(organizationId);
      return this.sanitizeIntegrationRow(updated, resolved);
    }

    let prevSecrets: RazorpaySecretPayload = {};
    try {
      prevSecrets = decryptSecretJson<RazorpaySecretPayload>(existingRow?.config_encrypted) || {};
    } catch {
      prevSecrets = {};
    }
    const prevPub = existingRow?.config_public || {};

    const nextKeyId = input.keyId !== undefined ? input.keyId.trim() : (prevPub.keyId || '').trim();
    if (nextKeyId && !/^rzp_(test|live)_[A-Za-z0-9]{6,}$/.test(nextKeyId)) {
      throw new BadRequestException(
        'Invalid Razorpay Key ID format. Key ID must start with "rzp_test_" or "rzp_live_" followed by alphanumeric characters.',
      );
    }

    const nextKeySecret =
      input.keySecret !== undefined && input.keySecret.trim() !== ''
        ? input.keySecret.trim()
        : prevSecrets.keySecret || '';

    if (nextKeyId && !nextKeySecret) {
      throw new BadRequestException('Razorpay Key Secret is required when saving a new Key ID.');
    }
    if (nextKeySecret && nextKeySecret.length < 8) {
      throw new BadRequestException('Razorpay Key Secret appears invalid (minimum 8 characters).');
    }

    const nextWebhookSecret =
      input.webhookSecret !== undefined
        ? input.webhookSecret.trim() === ''
          ? prevSecrets.webhookSecret || ''
          : input.webhookSecret.trim()
        : prevSecrets.webhookSecret || '';

    let nextAdvance = input.advancePercent !== undefined ? Number(input.advancePercent) : Number(prevPub.advancePercent || 30);
    if (!Number.isFinite(nextAdvance) || nextAdvance < 10 || nextAdvance > 100) {
      throw new BadRequestException('Online advance percentage must be between 10% and 100%.');
    }
    nextAdvance = Math.round(nextAdvance);

    const hasBothKeys = Boolean(nextKeyId && nextKeySecret);
    const nextEnabled = input.isEnabled !== undefined ? Boolean(input.isEnabled) && hasBothKeys : hasBothKeys;
    const mode = this.detectMode(nextKeyId);

    const encrypted =
      nextKeySecret || nextWebhookSecret
        ? encryptSecretJson({
            keySecret: nextKeySecret || undefined,
            webhookSecret: nextWebhookSecret || undefined,
          })
        : null;

    const publicSummary = {
      keyId: nextKeyId,
      mode,
      isEnabled: nextEnabled,
      advancePercent: nextAdvance,
      hasKeySecret: Boolean(nextKeySecret),
      keySecretMasked: maskSecret(nextKeySecret),
      hasWebhookSecret: Boolean(nextWebhookSecret),
      webhookSecretMasked: maskSecret(nextWebhookSecret),
    };

    const nextStatus = hasBothKeys ? 'awaiting_verification' : 'not_configured';
    const nextMsg = hasBothKeys
      ? `Razorpay (${mode.toUpperCase()}) credentials saved encrypted. Click "Test Connection" to verify live API handshake.`
      : 'Razorpay credentials are not configured yet.';

    const updated = existingRow
      ? await this.db.queryOne<any>(
          `UPDATE integration_settings
           SET config_public = $1::jsonb,
               config_encrypted = $2,
               status = $3,
               last_error = $4,
               updated_at = NOW()
           WHERE organization_id = $5 AND provider = 'razorpay'
           RETURNING *`,
          [JSON.stringify(publicSummary), encrypted, nextStatus, nextMsg, organizationId],
        )
      : await this.db.queryOne<any>(
          `INSERT INTO integration_settings (organization_id, provider, display_name, status, config_public, config_encrypted, last_error)
           VALUES ($1, 'razorpay', 'Razorpay Payment Gateway', $2, $3::jsonb, $4, $5)
           RETURNING *`,
          [organizationId, nextStatus, JSON.stringify(publicSummary), encrypted, nextMsg],
        );

    const resolved = await this.getResolvedConfig(organizationId);
    return this.sanitizeIntegrationRow(updated, resolved);
  }

  async verifyLiveCredentials(organizationId: string) {
    const cfg = await this.getResolvedConfig(organizationId);
    if (!cfg.isConfigured || !cfg.keyId || !cfg.keySecret) {
      const msg = 'Missing Razorpay Key ID or Key Secret. Open "Configure Razorpay" to add your credentials.';
      const updated = await this.db.queryOne<any>(
        `UPDATE integration_settings
         SET status = 'not_configured', last_tested_at = NOW(), last_error = $1, updated_at = NOW()
         WHERE organization_id = $2 AND provider = 'razorpay' RETURNING *`,
        [msg, organizationId],
      );
      return { ok: false, status: 'not_configured', message: msg, integration: this.sanitizeIntegrationRow(updated, cfg) };
    }

    const authHeader = 'Basic ' + Buffer.from(`${cfg.keyId}:${cfg.keySecret}`).toString('base64');
    let ok = false;
    let status = 'error';
    let message = '';

    try {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 10_000);
      const res = await fetch(`${this.getApiBaseUrl()}/orders?count=1`, {
        method: 'GET',
        headers: { Authorization: authHeader, Accept: 'application/json' },
        signal: controller.signal,
      });
      clearTimeout(timer);

      if (res.ok) {
        ok = true;
        status = 'connected';
        message = `Razorpay (${cfg.mode.toUpperCase()} mode) verified successfully with Razorpay Orders API.`;
      } else {
        const errBody: any = await res.json().catch(() => ({}));
        const desc = errBody?.error?.description || res.statusText || 'Authentication failed';
        status = 'error';
        message = `Razorpay rejected credentials (HTTP ${res.status}): ${desc}`;
      }
    } catch (err: any) {
      status = 'error';
      message = `Could not reach Razorpay API: ${err.message || 'Network timeout'}`;
    }

    const updated = await this.db.queryOne<any>(
      `UPDATE integration_settings
       SET status = $1, last_tested_at = NOW(), last_error = $2, updated_at = NOW()
       WHERE organization_id = $3 AND provider = 'razorpay' RETURNING *`,
      [status, message, organizationId],
    );
    return {
      ok,
      status,
      mode: cfg.mode,
      message,
      integration: this.sanitizeIntegrationRow(updated, cfg),
    };
  }

  async createOrder(
    organizationId: string,
    params: { amountPaise: number; receipt: string; notes?: Record<string, string> },
  ): Promise<{
    ok: boolean;
    status: 'ready_for_checkout' | 'awaiting_credentials' | 'disabled' | 'gateway_error';
    orderId?: string;
    keyId?: string;
    mode?: 'test' | 'live' | 'unconfigured';
    amountPaise: number;
    advancePercent: number;
    currency: 'INR';
    message: string;
  }> {
    const cfg = await this.getResolvedConfig(organizationId);
    if (!cfg.isConfigured || !cfg.keyId || !cfg.keySecret) {
      return {
        ok: false,
        status: 'awaiting_credentials',
        amountPaise: params.amountPaise,
        advancePercent: cfg.advancePercent,
        currency: 'INR',
        message: 'Razorpay credentials are not configured yet. Reservation is held as Tentative pending payment verification.',
      };
    }

    if (!cfg.isEnabled) {
      return {
        ok: false,
        status: 'disabled',
        amountPaise: params.amountPaise,
        advancePercent: cfg.advancePercent,
        currency: 'INR',
        message: 'Online payment gateway is currently paused by Resort Administration. Reservation saved as Tentative.',
      };
    }

    const authHeader = 'Basic ' + Buffer.from(`${cfg.keyId}:${cfg.keySecret}`).toString('base64');
    try {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 10_000);
      const res = await fetch(`${this.getApiBaseUrl()}/orders`, {
        method: 'POST',
        headers: {
          Authorization: authHeader,
          'Content-Type': 'application/json',
          Accept: 'application/json',
        },
        body: JSON.stringify({
          amount: params.amountPaise,
          currency: 'INR',
          receipt: params.receipt.slice(0, 40),
          notes: params.notes || {},
        }),
        signal: controller.signal,
      });
      clearTimeout(timer);

      const body: any = await res.json().catch(() => ({}));
      if (!res.ok || !body?.id) {
        const desc = body?.error?.description || `HTTP ${res.status}`;
        this.logger.error(`Razorpay order creation failed for ${params.receipt}: ${desc}`);
        return {
          ok: false,
          status: 'gateway_error',
          amountPaise: params.amountPaise,
          advancePercent: cfg.advancePercent,
          currency: 'INR',
          message: `Payment gateway could not initialize order (${desc}). Your reservation request ${params.receipt} is saved as Tentative and our front desk will assist you.`,
        };
      }

      return {
        ok: true,
        status: 'ready_for_checkout',
        orderId: body.id,
        keyId: cfg.keyId,
        mode: cfg.mode,
        amountPaise: Number(body.amount || params.amountPaise),
        advancePercent: cfg.advancePercent,
        currency: 'INR',
        message: 'Razorpay payment order created.',
      };
    } catch (err: any) {
      this.logger.error(`Razorpay order network failure for ${params.receipt}: ${err.message}`);
      return {
        ok: false,
        status: 'gateway_error',
        amountPaise: params.amountPaise,
        advancePercent: cfg.advancePercent,
        currency: 'INR',
        message: `Payment gateway temporarily unreachable. Your reservation ${params.receipt} is saved as Tentative.`,
      };
    }
  }

  verifyCheckoutSignature(params: {
    orderId: string;
    paymentId: string;
    signature: string;
    keySecret: string;
  }): boolean {
    if (!params.orderId || !params.paymentId || !params.signature || !params.keySecret) return false;
    const expected = crypto
      .createHmac('sha256', params.keySecret)
      .update(`${params.orderId}|${params.paymentId}`)
      .digest('hex');
    const sigBuf = Buffer.from(params.signature);
    const expBuf = Buffer.from(expected);
    if (sigBuf.length !== expBuf.length) return false;
    return crypto.timingSafeEqual(sigBuf, expBuf);
  }

  verifyWebhookSignature(params: {
    rawPayload: Buffer | string;
    signature?: string;
    webhookSecret: string;
  }): boolean {
    if (!params.signature || !params.webhookSecret) return false;
    const expected = crypto
      .createHmac('sha256', params.webhookSecret)
      .update(params.rawPayload)
      .digest('hex');
    const sigBuf = Buffer.from(params.signature);
    const expBuf = Buffer.from(expected);
    if (sigBuf.length !== expBuf.length) return false;
    return crypto.timingSafeEqual(sigBuf, expBuf);
  }

  async recordCapturedPayment(
    tx: QueryExecutor,
    params: {
      reservationId?: string;
      razorpayOrderId?: string;
      razorpayPaymentId: string;
      amountPaise?: number;
      paymentMethod?: string;
      notes?: string;
    },
  ) {
    // 1. Check if this exact gateway_payment_id was already recorded (idempotency across verify-payment & webhook)
    const existingPayment = await tx.queryOne<any>(
      `SELECT * FROM payments WHERE gateway_payment_id = $1 LIMIT 1`,
      [params.razorpayPaymentId],
    );

    let reservation = params.reservationId
      ? await tx.queryOne<any>(`SELECT * FROM reservations WHERE id = $1 FOR UPDATE`, [params.reservationId])
      : null;

    if (!reservation && params.razorpayOrderId) {
      reservation = await tx.queryOne<any>(
        `SELECT * FROM reservations WHERE gateway_order_id = $1 FOR UPDATE`,
        [params.razorpayOrderId],
      );
    }

    if (!reservation) {
      return { matchedReservation: false, idempotent: Boolean(existingPayment), reservation: null, payment: existingPayment };
    }

    if (existingPayment) {
      return { matchedReservation: true, idempotent: true, reservation, payment: existingPayment };
    }

    const totalPaise = toPaise(reservation.total_amount);
    const currentAdvPaise = toPaise(reservation.advance_paid);
    const capturedPaise =
      params.amountPaise && params.amountPaise > 0
        ? params.amountPaise
        : Math.max(0, totalPaise - currentAdvPaise);

    const newAdvPaise = Math.min(totalPaise, currentAdvPaise + capturedPaise);
    const newBalPaise = Math.max(0, totalPaise - newAdvPaise);
    const nextStatus = reservation.status === 'checked_in' || reservation.status === 'checked_out' ? reservation.status : 'confirmed';

    const updatedReservation = await tx.queryOne<any>(
      `UPDATE reservations
       SET status = $1,
           advance_paid = $2,
           balance_due = $3,
           gateway_order_id = COALESCE(gateway_order_id, $4),
           gateway_payment_id = $5,
           updated_at = NOW()
       WHERE id = $6
       RETURNING *`,
      [
        nextStatus,
        formatMoney(newAdvPaise),
        formatMoney(newBalPaise),
        params.razorpayOrderId || null,
        params.razorpayPaymentId,
        reservation.id,
      ],
    );

    const payment = await tx.queryOne<any>(
      `INSERT INTO payments
       (organization_id, property_id, payment_reference, reservation_id, guest_id, amount,
        payment_method, status, gateway_provider, gateway_order_id, gateway_payment_id, notes)
       VALUES ($1,$2,$3,$4,$5,$6,$7,'paid','razorpay',$8,$9,$10)
       ON CONFLICT (gateway_payment_id) WHERE gateway_payment_id IS NOT NULL DO NOTHING
       RETURNING *`,
      [
        reservation.organization_id,
        reservation.property_id,
        generateCode('RZP'),
        reservation.id,
        reservation.guest_id,
        formatMoney(capturedPaise),
        params.paymentMethod || 'payment_gateway',
        params.razorpayOrderId || reservation.gateway_order_id || null,
        params.razorpayPaymentId,
        params.notes || 'Online booking payment captured via Razorpay',
      ],
    );

    return {
      matchedReservation: true,
      idempotent: !payment,
      reservation: updatedReservation,
      payment,
    };
  }
}
