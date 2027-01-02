import { Controller, Get, Post, Patch, Param, Body, UseGuards, NotFoundException } from '@nestjs/common';
import { ApiTags, ApiBearerAuth } from '@nestjs/swagger';
import { DatabaseService } from '../../core/database.service';
import { AuditService } from '../../core/audit.service';
import { RazorpayService, RazorpayAdminUpdateInput } from '../../core/razorpay.service';
import {
  JwtAuthGuard,
  PermissionsGuard,
  RequirePermissions,
  CurrentUser,
  AuthUserContext,
} from '../../core/auth.guard';

@ApiTags('Integrations, Communications & Audit')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard, PermissionsGuard)
@Controller()
export class IntegrationsController {
  constructor(
    private readonly db: DatabaseService,
    private readonly audit: AuditService,
    private readonly razorpay: RazorpayService,
  ) {}

  @Get('integrations')
  @RequirePermissions('settings:view')
  async listIntegrations(@CurrentUser() user: AuthUserContext) {
    const [rows, rzpResolved] = await Promise.all([
      this.db.query(`SELECT * FROM integration_settings WHERE organization_id = $1 ORDER BY provider ASC`, [
        user.organizationId,
      ]),
      this.razorpay.getResolvedConfig(user.organizationId),
    ]);

    const integrations = rows.rows.map((row) => this.razorpay.sanitizeIntegrationRow(row, rzpResolved));
    return {
      integrations,
      razorpay: {
        keyId: rzpResolved.keyId || '',
        mode: rzpResolved.mode,
        source: rzpResolved.source,
        isConfigured: rzpResolved.isConfigured,
        isEnabled: rzpResolved.isEnabled,
        advancePercent: rzpResolved.advancePercent,
        hasKeySecret: rzpResolved.hasKeySecret,
        keySecretMasked: rzpResolved.keySecretMasked,
        hasWebhookSecret: rzpResolved.hasWebhookSecret,
        webhookSecretMasked: rzpResolved.webhookSecretMasked,
        webhookPath: `/api/v1/public/booking/webhooks/razorpay/${user.organizationId}`,
      },
    };
  }

  @Patch('integrations/:provider')
  @RequirePermissions('settings:edit')
  async updateIntegration(
    @CurrentUser() user: AuthUserContext,
    @Param('provider') provider: string,
    @Body()
    body: RazorpayAdminUpdateInput & {
      configPublic?: Record<string, unknown>;
      verifyNow?: boolean;
    },
  ) {
    if (provider === 'razorpay') {
      const saved = await this.razorpay.saveOrganizationConfig(user.organizationId, {
        keyId: body.keyId ?? (typeof body.configPublic?.keyId === 'string' ? body.configPublic.keyId : undefined),
        keySecret: body.keySecret,
        webhookSecret: body.webhookSecret,
        advancePercent:
          body.advancePercent ??
          (body.configPublic?.advancePercent !== undefined ? Number(body.configPublic.advancePercent) : undefined),
        isEnabled:
          body.isEnabled ??
          (body.configPublic?.isEnabled !== undefined ? Boolean(body.configPublic.isEnabled) : undefined),
        clearCredentials: body.clearCredentials,
      });

      await this.audit.log({
        organizationId: user.organizationId,
        userId: user.userId,
        module: 'settings',
        action: body.clearCredentials ? 'razorpay_credentials_cleared' : 'razorpay_credentials_updated',
        recordId: saved.id,
        newValue: {
          keyId: saved.config_public?.keyId || '',
          mode: saved.config_public?.mode,
          isEnabled: saved.config_public?.isEnabled,
          advancePercent: saved.config_public?.advancePercent,
          hasKeySecret: saved.config_public?.hasKeySecret,
          hasWebhookSecret: saved.config_public?.hasWebhookSecret,
        },
      });

      if (body.verifyNow && !body.clearCredentials) {
        const verification = await this.razorpay.verifyLiveCredentials(user.organizationId);
        return {
          integration: verification.integration,
          verification: {
            ok: verification.ok,
            status: verification.status,
            message: verification.message,
          },
        };
      }

      return { integration: saved };
    }

    const updated = await this.db.queryOne(
      `UPDATE integration_settings
       SET config_public = COALESCE($1::jsonb, config_public),
           status = 'awaiting_credentials',
           updated_at = NOW()
       WHERE organization_id = $2 AND provider = $3 RETURNING *`,
      [body.configPublic ? JSON.stringify(body.configPublic) : null, user.organizationId, provider],
    );
    if (!updated) throw new NotFoundException('Integration provider not found');
    return { integration: this.razorpay.sanitizeIntegrationRow(updated) };
  }

  @Post('integrations/:provider/test')
  @RequirePermissions('settings:edit')
  async testIntegration(@CurrentUser() user: AuthUserContext, @Param('provider') provider: string) {
    if (provider === 'razorpay') {
      return this.razorpay.verifyLiveCredentials(user.organizationId);
    }

    const hasEnvCredentials: Record<string, boolean> = {
      whatsapp: Boolean(process.env.WHATSAPP_PHONE_NUMBER_ID && process.env.WHATSAPP_ACCESS_TOKEN),
      smtp_email: Boolean(process.env.SMTP_HOST && process.env.SMTP_USER),
      sms: Boolean(process.env.SMS_API_URL && process.env.SMS_API_KEY),
      ota_channel_manager: false,
    };

    const configured = hasEnvCredentials[provider] ?? false;
    const status = configured ? 'awaiting_credentials' : 'not_configured';
    const message = configured
      ? `Environment credentials detected for ${provider}. Live endpoint handshake required before marking Connected.`
      : `Missing required environment credentials for ${provider}. Configure secrets in apps/api/.env to enable live testing.`;

    const updated = await this.db.queryOne(
      `UPDATE integration_settings
       SET status = $1, last_tested_at = NOW(), last_error = $2, updated_at = NOW()
       WHERE organization_id = $3 AND provider = $4 RETURNING *`,
      [status, message, user.organizationId, provider],
    );
    return { ok: false, status, message, integration: updated ? this.razorpay.sanitizeIntegrationRow(updated) : null };
  }

  @Get('communications/templates')
  @RequirePermissions('communications:view')
  async listTemplates(@CurrentUser() user: AuthUserContext) {
    const templates = await this.db.query(
      `SELECT * FROM whatsapp_templates WHERE organization_id = $1 ORDER BY created_at DESC`,
      [user.organizationId],
    );
    const logs = await this.db.query(
      `SELECT cl.*, g.full_name AS guest_name FROM communication_logs cl
       LEFT JOIN guests g ON g.id = cl.guest_id
       WHERE cl.organization_id = $1 ORDER BY cl.created_at DESC LIMIT 50`,
      [user.organizationId],
    );
    return { templates: templates.rows, logs: logs.rows };
  }

  @Post('communications/send')
  @RequirePermissions('communications:create')
  async queueMessage(
    @CurrentUser() user: AuthUserContext,
    @Body()
    body: {
      guestId?: string;
      propertyId?: string;
      channel: string;
      recipient: string;
      templateName?: string;
      messageBody: string;
      isPromotional?: boolean;
    },
  ) {
    if (body.isPromotional && body.guestId) {
      const guest = await this.db.queryOne<{ marketing_consent: boolean; whatsapp_opt_in: boolean }>(
        `SELECT marketing_consent, whatsapp_opt_in FROM guests WHERE id = $1 AND organization_id = $2`,
        [body.guestId, user.organizationId],
      );
      if (!guest || !guest.marketing_consent || (body.channel === 'whatsapp' && !guest.whatsapp_opt_in)) {
        const skipped = await this.db.queryOne(
          `INSERT INTO communication_logs (organization_id, property_id, guest_id, channel, recipient, template_name, message_body, status, error_message)
           VALUES ($1,$2,$3,$4,$5,$6,$7,'skipped_no_consent','Guest has not opted in to promotional communications') RETURNING *`,
          [user.organizationId, body.propertyId || null, body.guestId, body.channel, body.recipient, body.templateName || null, body.messageBody],
        );
        return { log: skipped, sent: false };
      }
    }

    const log = await this.db.queryOne(
      `INSERT INTO communication_logs (organization_id, property_id, guest_id, channel, recipient, template_name, message_body, status, error_message)
       VALUES ($1,$2,$3,$4,$5,$6,$7,'awaiting_credentials','Provider credentials not configured; logged for audit & retry') RETURNING *`,
      [
        user.organizationId,
        body.propertyId || null,
        body.guestId || null,
        body.channel || 'whatsapp',
        body.recipient,
        body.templateName || null,
        body.messageBody,
      ],
    );
    return { log, sent: false };
  }

  @Get('audit-logs')
  @RequirePermissions('audit:view')
  async listAuditLogs(@CurrentUser() user: AuthUserContext) {
    const rows = await this.db.query(
      `SELECT al.*, COALESCE(up.full_name, u.email, 'System') AS user_name, p.name AS property_name
       FROM audit_logs al
       LEFT JOIN users u ON u.id = al.user_id
       LEFT JOIN user_profiles up ON up.user_id = u.id
       LEFT JOIN properties p ON p.id = al.property_id
       WHERE al.organization_id = $1
         AND ($2::boolean = TRUE OR (al.module <> 'super_master' AND COALESCE(u.is_super_admin, FALSE) = FALSE))
       ORDER BY al.created_at DESC LIMIT 100`,
      [user.organizationId, Boolean(user.isSuperAdmin)],
    );
    return { auditLogs: rows.rows };
  }
}
