import {
  Controller,
  Get,
  Post,
  Patch,
  Param,
  Body,
  Query,
  Sse,
  UseGuards,
  UnauthorizedException,
  ForbiddenException,
  BadRequestException,
  NotFoundException,
  ConflictException,
} from '@nestjs/common';
import { ApiTags, ApiBearerAuth } from '@nestjs/swagger';
import { Observable } from 'rxjs';
import { DatabaseService } from '../../core/database.service';
import { EventsService } from '../../core/events.service';
import { AuditService } from '../../core/audit.service';
import { verifyAccessToken, hashPassword } from '../../core/crypto.util';
import { JwtAuthGuard, CurrentUser, AuthUserContext } from '../../core/auth.guard';

export const DEFAULT_FEATURE_FLAGS: Record<string, boolean> = {
  dashboard: true,
  visual_board: true,
  reservations: true,
  calendar: true,
  front_desk: true,
  rooms: true,
  tents: true,
  activities: true,
  operations: true,
  pos: true,
  cashier: true,
  kitchen: true,
  inventory: true,
  accounting: true,
  crm: true,
  hr: true,
  reports: true,
  settings: true,
  public_booking: true,
  ticketing: false,
  qr_entry: false,
};

@ApiTags('Real-Time SSE & Super Master Multi-Tenant SaaS Controls')
@Controller()
export class SuperMasterController {
  constructor(
    private readonly db: DatabaseService,
    private readonly events: EventsService,
    private readonly audit: AuditService,
  ) {}

  private assertSuperAdmin(user: AuthUserContext) {
    if (!user.isSuperAdmin) {
      throw new ForbiddenException('Restricted strictly to Platform Super Admin');
    }
  }

  // G4: Real-time Server-Sent Events push stream (authenticates via ?token=<jwt> for EventSource)
  @Sse('events/stream')
  streamEvents(@Query('token') token?: string): Observable<MessageEvent> {
    if (!token) throw new UnauthorizedException('token query parameter is required');
    let payload;
    try {
      payload = verifyAccessToken(token);
    } catch {
      throw new UnauthorizedException('Invalid or expired token');
    }
    return this.events.streamForOrganization(payload.organizationId);
  }

  // Super Master: Get feature flags + properties for active org
  @Get('super-master/config')
  @UseGuards(JwtAuthGuard)
  @ApiBearerAuth()
  async getConfig(@CurrentUser() user: AuthUserContext) {
    const row = await this.db.queryOne<{ setting_value: Record<string, boolean> }>(
      `SELECT setting_value FROM system_settings
       WHERE organization_id = $1 AND property_id IS NULL AND setting_key = 'feature_flags' LIMIT 1`,
      [user.organizationId],
    );
    const featureFlags = { ...DEFAULT_FEATURE_FLAGS, ...(row?.setting_value || {}) };
    const properties = await this.db.query(
      `SELECT id, name, code, property_type, status, city, state
       FROM properties WHERE organization_id = $1 ORDER BY created_at ASC`,
      [user.organizationId],
    );
    return {
      isSuperMaster: user.isSuperAdmin,
      featureFlags,
      properties: properties.rows,
    };
  }

  // ============================================================================
  // SUPER ADMIN GLOBAL MULTI-TENANT SAAS OVERVIEW (ALL VENTURES, PROPERTIES, ADMINS & SALES)
  // ============================================================================
  @Get('super-master/overview')
  @UseGuards(JwtAuthGuard)
  @ApiBearerAuth()
  async getSaasOverview(@CurrentUser() user: AuthUserContext) {
    this.assertSuperAdmin(user);

    const [orgsRes, propsRes, usersRes, flagsRes] = await Promise.all([
      this.db.query<any>(
        `SELECT o.*,
                (SELECT COUNT(*)::int FROM properties p WHERE p.organization_id = o.id) AS total_properties,
                (SELECT COUNT(*)::int FROM properties p WHERE p.organization_id = o.id AND p.status = 'active') AS active_properties,
                (SELECT COUNT(*)::int FROM guests g WHERE g.organization_id = o.id) AS total_guests,
                (SELECT COUNT(*)::int FROM reservations r WHERE r.organization_id = o.id AND r.status NOT IN ('cancelled','no_show')) AS total_bookings,
                (SELECT COALESCE(SUM(pay.amount), 0) FROM payments pay WHERE pay.organization_id = o.id AND pay.status = 'paid') AS total_sales
         FROM organizations o
         ORDER BY o.created_at ASC`,
      ),
      this.db.query<any>(
        `SELECT p.*, o.name AS organization_name,
                (SELECT COUNT(*)::int FROM rooms r WHERE r.property_id = p.id AND COALESCE(r.is_archived, FALSE) = FALSE) AS room_count,
                (SELECT COALESCE(SUM(pay.amount), 0) FROM payments pay WHERE pay.property_id = p.id AND pay.status = 'paid') AS property_sales
         FROM properties p
         JOIN organizations o ON o.id = p.organization_id
         ORDER BY o.created_at ASC, p.created_at ASC`,
      ),
      this.db.query<any>(
        `SELECT u.id, u.organization_id, u.email, u.status, u.is_super_admin, u.created_at,
                COALESCE(up.full_name, u.email) AS full_name,
                o.name AS organization_name,
                COALESCE(ARRAY_AGG(DISTINCT r.name) FILTER (WHERE r.id IS NOT NULL), '{}') AS roles,
                COALESCE(ARRAY_AGG(DISTINCT r.slug) FILTER (WHERE r.id IS NOT NULL), '{}') AS role_slugs,
                COALESCE(BOOL_OR(upa.access_all_properties), FALSE) AS access_all_properties,
                COALESCE(ARRAY_AGG(DISTINCT upa.property_id) FILTER (WHERE upa.property_id IS NOT NULL), '{}') AS assigned_property_ids
         FROM users u
         JOIN organizations o ON o.id = u.organization_id
         LEFT JOIN user_profiles up ON up.user_id = u.id
         LEFT JOIN user_roles ur ON ur.user_id = u.id
         LEFT JOIN roles r ON r.id = ur.role_id
         LEFT JOIN user_property_access upa ON upa.user_id = u.id
         WHERE u.is_super_admin = FALSE
         GROUP BY u.id, up.full_name, o.name
         ORDER BY o.name ASC, u.created_at ASC`,
      ),
      this.db.query<{ organization_id: string; setting_value: Record<string, boolean> }>(
        `SELECT organization_id, setting_value FROM system_settings
         WHERE property_id IS NULL AND setting_key = 'feature_flags'`,
      ),
    ]);

    const orgFlagsMap = new Map<string, Record<string, boolean>>();
    for (const row of flagsRes.rows) {
      orgFlagsMap.set(row.organization_id, row.setting_value || {});
    }

    const organizations = orgsRes.rows.map((o) => ({
      ...o,
      properties: propsRes.rows.filter((p) => p.organization_id === o.id),
      users: usersRes.rows.filter((u) => u.organization_id === o.id),
      featureFlags: { ...DEFAULT_FEATURE_FLAGS, ...(orgFlagsMap.get(o.id) || {}) },
    }));

    return {
      summary: {
        totalVentures: orgsRes.rows.length,
        totalProperties: propsRes.rows.length,
        activeProperties: propsRes.rows.filter((p) => p.status === 'active').length,
        totalGuests: orgsRes.rows.reduce((s, o) => s + Number(o.total_guests || 0), 0),
        totalBookings: orgsRes.rows.reduce((s, o) => s + Number(o.total_bookings || 0), 0),
        totalSales: orgsRes.rows.reduce((s, o) => s + Number(o.total_sales || 0), 0),
      },
      organizations,
      featureFlags: { ...DEFAULT_FEATURE_FLAGS, ...(orgFlagsMap.get(user.organizationId) || {}) },
    };
  }

  // Provision a Brand-New Client Venture / Agency + White-Label Branding + First Property + Tenant Admin
  @Post('super-master/organizations')
  @UseGuards(JwtAuthGuard)
  @ApiBearerAuth()
  async createVenture(
    @CurrentUser() user: AuthUserContext,
    @Body()
    body: {
      name: string;
      gstin?: string;
      logoUrl?: string;
      customDomain?: string;
      stagingDomain?: string;
      primaryColor?: string;
      accentColor?: string;
      propertyName: string;
      propertyCode: string;
      propertyType?: string;
      city?: string;
      state?: string;
      adminName: string;
      adminEmail: string;
      adminPassword: string;
    },
  ) {
    this.assertSuperAdmin(user);
    if (!body.name?.trim() || !body.propertyName?.trim() || !body.propertyCode?.trim() || !body.adminEmail?.trim() || !body.adminPassword) {
      throw new BadRequestException('Venture name, initial property name/code, and admin email/password are required');
    }
    const cleanEmail = body.adminEmail.trim().toLowerCase();
    const existingEmail = await this.db.queryOne(`SELECT id FROM users WHERE LOWER(email) = $1`, [cleanEmail]);
    if (existingEmail) throw new ConflictException(`User email "${cleanEmail}" is already registered`);

    const slug = body.name.trim().toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') + '-' + Date.now().toString().slice(-4);
    const themeConfig = {
      primaryColor: body.primaryColor || '#050A32',
      accentColor: body.accentColor || '#F00018',
    };

    const created = await this.db.transaction(async (tx) => {
      const org = await tx.queryOne<any>(
        `INSERT INTO organizations
         (name, slug, gstin, logo_url, custom_domain, staging_domain, environment_mode, billing_status, theme_config)
         VALUES ($1,$2,$3,$4,$5,$6,'staging','active',$7::jsonb) RETURNING *`,
        [
          body.name.trim(),
          slug,
          body.gstin?.trim() || null,
          body.logoUrl?.trim() || '/brands/red-rush/red-rush-original.png',
          body.customDomain?.trim() || null,
          body.stagingDomain?.trim() || `${slug}.staging.rentcot.com`,
          JSON.stringify(themeConfig),
        ],
      );

      const prop = await tx.queryOne<any>(
        `INSERT INTO properties
         (organization_id, name, code, property_type, city, state, gstin, logo_url, invoice_prefix, status, theme_config)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$3,'active',$9::jsonb) RETURNING *`,
        [
          org.id,
          body.propertyName.trim(),
          body.propertyCode.trim().toUpperCase(),
          body.propertyType || 'resort',
          body.city?.trim() || null,
          body.state?.trim() || null,
          body.gstin?.trim() || null,
          org.logo_url,
          JSON.stringify(themeConfig),
        ],
      );

      // Seed core roles for the new venture
      const allPerms = await tx.query<{ id: string; code: string }>(`SELECT id, code FROM permissions`);
      const ownerRole = await tx.queryOne<{ id: string }>(
        `INSERT INTO roles (organization_id, name, slug, is_system) VALUES ($1,'Organization Owner','org_owner',TRUE) RETURNING id`,
        [org.id],
      );
      const cashierRole = await tx.queryOne<{ id: string }>(
        `INSERT INTO roles (organization_id, name, slug, is_system) VALUES ($1,'Cashier (Resort Cash Flow)','cashier',TRUE) RETURNING id`,
        [org.id],
      );
      const recRole = await tx.queryOne<{ id: string }>(
        `INSERT INTO roles (organization_id, name, slug, is_system) VALUES ($1,'Receptionist','receptionist',TRUE) RETURNING id`,
        [org.id],
      );

      for (const p of allPerms.rows) {
        await tx.query(`INSERT INTO role_permissions (role_id, permission_id) VALUES ($1,$2) ON CONFLICT DO NOTHING`, [ownerRole!.id, p.id]);
        if (['dashboard:view','dashboard:financial_visibility','pms:view','pms:edit','pos:view','pos:create','pos:edit','pos:refund','kot:view','reports:view','reports:export','reports:financial_visibility'].includes(p.code)) {
          await tx.query(`INSERT INTO role_permissions (role_id, permission_id) VALUES ($1,$2) ON CONFLICT DO NOTHING`, [cashierRole!.id, p.id]);
        }
        if (['dashboard:view','pms:view','pms:create','pms:edit','crm:view','crm:create','pos:view','pos:create'].includes(p.code)) {
          await tx.query(`INSERT INTO role_permissions (role_id, permission_id) VALUES ($1,$2) ON CONFLICT DO NOTHING`, [recRole!.id, p.id]);
        }
      }

      const adminUser = await tx.queryOne<any>(
        `INSERT INTO users (organization_id, email, password_hash, is_super_admin) VALUES ($1,$2,$3,FALSE) RETURNING id, email`,
        [org.id, cleanEmail, hashPassword(body.adminPassword)],
      );
      await tx.query(`INSERT INTO user_profiles (user_id, full_name, last_property_id) VALUES ($1,$2,$3)`, [
        adminUser.id,
        body.adminName?.trim() || `${org.name} Admin`,
        prop.id,
      ]);
      await tx.query(`INSERT INTO user_roles (user_id, role_id) VALUES ($1,$2)`, [adminUser.id, ownerRole!.id]);
      // Grant explicit access to the initial property (Super Admin decides if they can shuffle multi-properties!)
      await tx.query(
        `INSERT INTO user_property_access (user_id, property_id, access_all_properties) VALUES ($1,$2,FALSE)`,
        [adminUser.id, prop.id],
      );

      return { organization: org, property: prop, admin: adminUser };
    });

    await this.audit.log({
      organizationId: user.organizationId,
      userId: user.userId,
      action: 'venture_provisioned',
      module: 'super_master',
      recordId: created.organization.id,
      newValue: { venture: created.organization.name, property: created.property.code, adminEmail: cleanEmail },
    });
    return created;
  }

  // Update Venture Branding, Custom/Staging Domain, Go-Live Mode (auto-disables test accounts), or Billing Lock
  @Patch('super-master/organizations/:id')
  @UseGuards(JwtAuthGuard)
  @ApiBearerAuth()
  async updateVenture(
    @CurrentUser() user: AuthUserContext,
    @Param('id') orgId: string,
    @Body()
    body: {
      name?: string;
      logoUrl?: string;
      customDomain?: string;
      stagingDomain?: string;
      environmentMode?: 'staging' | 'live';
      billingStatus?: 'active' | 'payment_due' | 'suspended';
      billingDueAmount?: number;
      billingLockMessage?: string;
      disableTestAccounts?: boolean;
    },
  ) {
    this.assertSuperAdmin(user);
    const org = await this.db.queryOne<any>(`SELECT * FROM organizations WHERE id = $1`, [orgId]);
    if (!org) throw new NotFoundException('Venture organization not found');

    let disabledTestCount = 0;
    const updated = await this.db.transaction(async (tx) => {
      const row = await tx.queryOne<any>(
        `UPDATE organizations
         SET name = COALESCE($1, name),
             logo_url = COALESCE($2, logo_url),
             custom_domain = COALESCE($3, custom_domain),
             staging_domain = COALESCE($4, staging_domain),
             environment_mode = COALESCE($5, environment_mode),
             billing_status = COALESCE($6, billing_status),
             billing_due_amount = COALESCE($7, billing_due_amount),
             billing_lock_message = COALESCE($8, billing_lock_message),
             updated_at = NOW()
         WHERE id = $9 RETURNING *`,
        [
          body.name?.trim() ?? null,
          body.logoUrl?.trim() ?? null,
          body.customDomain !== undefined ? body.customDomain.trim() || null : null,
          body.stagingDomain !== undefined ? body.stagingDomain.trim() || null : null,
          body.environmentMode ?? null,
          body.billingStatus ?? null,
          body.billingDueAmount !== undefined ? Number(body.billingDueAmount) : null,
          body.billingLockMessage !== undefined ? body.billingLockMessage.trim() || null : null,
          orgId,
        ],
      );

      if (body.environmentMode === 'live' && body.disableTestAccounts !== false) {
        const res = await tx.query(
          `UPDATE users SET status = 'disabled', updated_at = NOW()
           WHERE organization_id = $1 AND is_super_admin = FALSE
             AND (email ILIKE '%test%' OR email ILIKE '%demo%')
           RETURNING id`,
          [orgId],
        );
        disabledTestCount = res.rows.length;
      }
      return row;
    });

    await this.audit.log({
      organizationId: user.organizationId,
      userId: user.userId,
      action: 'venture_updated',
      module: 'super_master',
      recordId: orgId,
      newValue: { ...body, disabledTestCount },
    });
    return { organization: updated, disabledTestCount };
  }

  // Super Admin ONLY: Add a new property under ANY venture/organization
  @Post('super-master/properties')
  @UseGuards(JwtAuthGuard)
  @ApiBearerAuth()
  async createPropertyForVenture(
    @CurrentUser() user: AuthUserContext,
    @Body()
    body: {
      organizationId: string;
      name: string;
      code: string;
      propertyType?: string;
      city?: string;
      state?: string;
      status?: 'active' | 'disabled';
    },
  ) {
    this.assertSuperAdmin(user);
    if (!body.organizationId || !body.name?.trim() || !body.code?.trim()) {
      throw new BadRequestException('organizationId, name, and code are required');
    }
    const prop = await this.db.queryOne<any>(
      `INSERT INTO properties
       (organization_id, name, code, property_type, city, state, invoice_prefix, status)
       VALUES ($1,$2,$3,$4,$5,$6,$3,$7) RETURNING *`,
      [
        body.organizationId,
        body.name.trim(),
        body.code.trim().toUpperCase(),
        body.propertyType || 'resort',
        body.city?.trim() || null,
        body.state?.trim() || null,
        body.status === 'disabled' ? 'disabled' : 'active',
      ],
    );
    return { property: prop };
  }

  // Super Admin ONLY: Grant or restrict which properties an Admin/Staff user can see & shuffle between
  @Patch('super-master/users/:id/properties')
  @UseGuards(JwtAuthGuard)
  @ApiBearerAuth()
  async setUserPropertyAccess(
    @CurrentUser() user: AuthUserContext,
    @Param('id') targetUserId: string,
    @Body() body: { accessAllProperties: boolean; propertyIds?: string[] },
  ) {
    this.assertSuperAdmin(user);
    const target = await this.db.queryOne<{ id: string; organization_id: string }>(
      `SELECT id, organization_id FROM users WHERE id = $1`,
      [targetUserId],
    );
    if (!target) throw new NotFoundException('User not found');

    await this.db.transaction(async (tx) => {
      await tx.query(`DELETE FROM user_property_access WHERE user_id = $1`, [targetUserId]);
      if (body.accessAllProperties) {
        await tx.query(
          `INSERT INTO user_property_access (user_id, property_id, access_all_properties) VALUES ($1, NULL, TRUE)`,
          [targetUserId],
        );
      } else {
        for (const pid of body.propertyIds || []) {
          await tx.query(
            `INSERT INTO user_property_access (user_id, property_id, access_all_properties) VALUES ($1, $2, FALSE)`,
            [targetUserId, pid],
          );
        }
      }
    });

    this.events.emit({ organizationId: target.organization_id, type: 'feature_flags', action: 'property_access_updated' });
    return { ok: true, userId: targetUserId, accessAllProperties: body.accessAllProperties, propertyIds: body.propertyIds || [] };
  }

  // Super Admin ONLY: Cross-tenant Customer / Guest Directory & Spend Data for any venture
  @Get('super-master/organizations/:id/guests')
  @UseGuards(JwtAuthGuard)
  @ApiBearerAuth()
  async getVentureGuests(@CurrentUser() user: AuthUserContext, @Param('id') orgId: string) {
    this.assertSuperAdmin(user);
    const rows = await this.db.query(
      `SELECT g.id, g.guest_code, g.full_name, g.mobile, g.email, g.city, g.category, g.created_at,
              (SELECT COUNT(*)::int FROM reservations r WHERE r.guest_id = g.id) AS total_stays,
              (SELECT COALESCE(SUM(p.amount), 0) FROM payments p WHERE p.guest_id = g.id AND p.status = 'paid') AS total_spent
       FROM guests g
       WHERE g.organization_id = $1
       ORDER BY g.created_at DESC LIMIT 200`,
      [orgId],
    );
    return { guests: rows.rows };
  }

  // Super Master ONLY: Toggle any module/feature ON or OFF
  @Patch('super-master/features')
  @UseGuards(JwtAuthGuard)
  @ApiBearerAuth()
  async updateFeatureFlags(
    @CurrentUser() user: AuthUserContext,
    @Body() body: { featureFlags: Record<string, boolean>; organizationId?: string },
  ) {
    this.assertSuperAdmin(user);
    const targetOrgId = body.organizationId || user.organizationId;

    const existing = await this.db.queryOne<{ id: string; setting_value: Record<string, boolean> }>(
      `SELECT id, setting_value FROM system_settings
       WHERE organization_id = $1 AND property_id IS NULL AND setting_key = 'feature_flags' LIMIT 1`,
      [targetOrgId],
    );
    const merged = { ...DEFAULT_FEATURE_FLAGS, ...(existing?.setting_value || {}), ...(body.featureFlags || {}) };

    if (existing) {
      await this.db.query(
        `UPDATE system_settings SET setting_value = $1::jsonb, updated_at = NOW() WHERE id = $2`,
        [JSON.stringify(merged), existing.id],
      );
    } else {
      await this.db.query(
        `INSERT INTO system_settings (organization_id, property_id, setting_key, setting_value)
         VALUES ($1, NULL, 'feature_flags', $2::jsonb)`,
        [targetOrgId, JSON.stringify(merged)],
      );
    }

    await this.audit.log({
      organizationId: targetOrgId,
      userId: user.userId,
      action: 'update_feature_flags',
      module: 'super_master',
      newValue: merged,
    });
    this.events.emit({
      organizationId: targetOrgId,
      type: 'feature_flags',
      action: 'updated',
      payload: merged,
    });
    return { featureFlags: merged };
  }

  // Super Master ONLY: Enable or Disable any Property across ANY venture
  @Patch('super-master/properties/:id/status')
  @UseGuards(JwtAuthGuard)
  @ApiBearerAuth()
  async togglePropertyStatus(
    @CurrentUser() user: AuthUserContext,
    @Param('id') id: string,
    @Body() body: { status: 'active' | 'disabled' },
  ) {
    this.assertSuperAdmin(user);
    const status = body.status === 'disabled' ? 'disabled' : 'active';
    const updated = await this.db.queryOne<any>(
      `UPDATE properties SET status = $1, updated_at = NOW()
       WHERE id = $2 RETURNING *`,
      [status, id],
    );
    if (!updated) throw new NotFoundException('Property not found');

    await this.audit.log({
      organizationId: updated.organization_id,
      propertyId: id,
      userId: user.userId,
      action: 'toggle_property_status',
      module: 'super_master',
      recordId: id,
      newValue: { status },
    });
    this.events.emit({
      organizationId: updated.organization_id,
      propertyId: id,
      type: 'feature_flags',
      action: 'property_toggled',
      payload: { propertyId: id, status },
    });
    return { property: updated };
  }

  // ============================================================================
  // SUPER ADMIN SAAS BILLING, RECURRING INVOICES, ACCOUNTING & REVENUE ANALYTICS
  // ============================================================================
  @Get('super-master/invoices')
  @UseGuards(JwtAuthGuard)
  @ApiBearerAuth()
  async listSaasInvoices(@CurrentUser() user: AuthUserContext) {
    this.assertSuperAdmin(user);

    const [invRes, orgPerfRes] = await Promise.all([
      this.db.query<any>(
        `SELECT i.*, o.name AS organization_name, o.billing_status AS org_billing_status,
                o.custom_domain, o.environment_mode
         FROM saas_invoices i
         JOIN organizations o ON o.id = i.organization_id
         ORDER BY i.created_at DESC`,
      ),
      this.db.query<any>(
        `SELECT o.id, o.name, o.plan_name, o.billing_status, o.environment_mode,
                (SELECT COUNT(*)::int FROM properties p WHERE p.organization_id = o.id AND p.status = 'active') AS active_properties,
                (SELECT COUNT(*)::int FROM properties p WHERE p.organization_id = o.id) AS total_properties,
                (SELECT COUNT(*)::int FROM guests g WHERE g.organization_id = o.id) AS total_guests,
                (SELECT COUNT(*)::int FROM reservations r WHERE r.organization_id = o.id AND r.status NOT IN ('cancelled','no_show')) AS total_bookings,
                (SELECT COALESCE(SUM(pay.amount), 0) FROM payments pay WHERE pay.organization_id = o.id AND pay.status = 'paid') AS resort_revenue,
                (SELECT COALESCE(SUM(pay.amount), 0) FROM payments pay WHERE pay.organization_id = o.id AND pay.status = 'paid' AND pay.paid_at >= DATE_TRUNC('month', CURRENT_DATE)) AS mtd_resort_revenue,
                (SELECT COALESCE(SUM(si.total_amount), 0) FROM saas_invoices si WHERE si.organization_id = o.id AND si.status = 'paid') AS saas_paid,
                (SELECT COALESCE(SUM(si.total_amount), 0) FROM saas_invoices si WHERE si.organization_id = o.id AND si.status IN ('issued','overdue')) AS saas_due
         FROM organizations o
         ORDER BY resort_revenue DESC, o.created_at ASC`,
      ),
    ]);

    const invoices = invRes.rows;
    const totalCollected = invoices
      .filter((i) => i.status === 'paid')
      .reduce((s, i) => s + Number(i.total_amount || 0), 0);
    const totalGstCollected = invoices
      .filter((i) => i.status === 'paid')
      .reduce((s, i) => s + Number(i.gst_amount || 0), 0);
    const totalOutstanding = invoices
      .filter((i) => ['issued', 'overdue'].includes(i.status))
      .reduce((s, i) => s + Number(i.total_amount || 0), 0);

    // Compute normalized MRR from active/latest recurring invoices per org
    const latestRecurringByOrg = new Map<string, number>();
    for (const inv of invoices) {
      if (inv.status === 'void' || !inv.auto_renew || inv.billing_cycle === 'one_time') continue;
      if (!latestRecurringByOrg.has(inv.organization_id)) {
        const amt = Number(inv.total_amount || 0);
        const monthlyEq =
          inv.billing_cycle === 'annual' ? amt / 12 : inv.billing_cycle === 'quarterly' ? amt / 3 : amt;
        latestRecurringByOrg.set(inv.organization_id, Math.round(monthlyEq * 100) / 100);
      }
    }
    const mrr = Array.from(latestRecurringByOrg.values()).reduce((s, v) => s + v, 0);

    return {
      invoices,
      accounting: {
        totalCollected: Math.round(totalCollected * 100) / 100,
        totalGstCollected: Math.round(totalGstCollected * 100) / 100,
        netPlatformRevenue: Math.round((totalCollected - totalGstCollected) * 100) / 100,
        totalOutstanding: Math.round(totalOutstanding * 100) / 100,
        mrr: Math.round(mrr * 100) / 100,
        arr: Math.round(mrr * 12 * 100) / 100,
        invoiceCount: invoices.length,
        paidCount: invoices.filter((i) => i.status === 'paid').length,
        overdueCount: invoices.filter((i) => i.status === 'overdue').length,
      },
      revenueByVenture: orgPerfRes.rows,
    };
  }

  @Post('super-master/invoices')
  @UseGuards(JwtAuthGuard)
  @ApiBearerAuth()
  async createSaasInvoice(
    @CurrentUser() user: AuthUserContext,
    @Body()
    body: {
      organizationId: string;
      planName?: string;
      billingCycle?: 'monthly' | 'quarterly' | 'annual' | 'one_time';
      subtotal?: number;
      gstPercent?: number;
      dueDays?: number;
      autoRenew?: boolean;
      lineItems?: Array<{ description: string; qty: number; rate: number }>;
      notes?: string;
    },
  ) {
    this.assertSuperAdmin(user);
    if (!body.organizationId) throw new BadRequestException('organizationId is required');

    const org = await this.db.queryOne<any>(`SELECT * FROM organizations WHERE id = $1`, [body.organizationId]);
    if (!org) throw new NotFoundException('Organization not found');

    const cycle = body.billingCycle || 'monthly';
    const items =
      Array.isArray(body.lineItems) && body.lineItems.length > 0
        ? body.lineItems
        : [
            {
              description: `Rentcot Resort Platform (${(body.planName || org.plan_name || 'enterprise').toUpperCase()} · ${cycle})`,
              qty: 1,
              rate: Number(body.subtotal ?? 14999),
            },
          ];

    const computedSubtotal = items.reduce((s, it) => s + Number(it.qty || 1) * Number(it.rate || 0), 0);
    const subtotal = Math.round((body.subtotal !== undefined ? Number(body.subtotal) : computedSubtotal) * 100) / 100;
    if (subtotal <= 0) throw new BadRequestException('Invoice subtotal must be positive');

    const gstPercent = Number(body.gstPercent ?? 18);
    const gstAmount = Math.round(subtotal * (gstPercent / 100) * 100) / 100;
    const totalAmount = Math.round((subtotal + gstAmount) * 100) / 100;
    const autoRenew = body.autoRenew !== false && cycle !== 'one_time';

    const daysToAdd = cycle === 'annual' ? 365 : cycle === 'quarterly' ? 90 : 30;
    const dueDays = Number(body.dueDays ?? 7);
    const ym = new Date().toISOString().slice(0, 7).replace('-', '');
    const suffix = Math.floor(1000 + Math.random() * 9000);
    const invoiceNumber = `RC-INV-${ym}-${suffix}`;

    const created = await this.db.queryOne<any>(
      `INSERT INTO saas_invoices
         (invoice_number, organization_id, plan_name, billing_cycle, period_start, period_end, due_date,
          subtotal, gst_percent, gst_amount, total_amount, status, auto_renew, next_billing_date, line_items, notes, created_by)
       VALUES ($1, $2, $3, $4, CURRENT_DATE, (CURRENT_DATE + ($5 || ' days')::interval)::date,
               (CURRENT_DATE + ($6 || ' days')::interval)::date,
               $7, $8, $9, $10, 'issued', $11,
               CASE WHEN $11 THEN (CURRENT_DATE + ($5 || ' days')::interval)::date ELSE NULL END,
               $12::jsonb, $13, $14)
       RETURNING *`,
      [
        invoiceNumber,
        body.organizationId,
        body.planName || org.plan_name || 'enterprise',
        cycle,
        daysToAdd,
        dueDays,
        subtotal,
        gstPercent,
        gstAmount,
        totalAmount,
        autoRenew,
        JSON.stringify(items),
        body.notes || null,
        user.userId,
      ],
    );

    await this.audit.log({
      organizationId: body.organizationId,
      userId: user.userId,
      action: 'create_saas_invoice',
      module: 'super_master',
      recordId: created.id,
      newValue: { invoiceNumber, totalAmount, cycle },
    });

    return { invoice: created };
  }

  @Post('super-master/invoices/generate-recurring')
  @UseGuards(JwtAuthGuard)
  @ApiBearerAuth()
  async generateRecurringInvoices(@CurrentUser() user: AuthUserContext) {
    this.assertSuperAdmin(user);
    const orgs = await this.db.query<any>(`SELECT * FROM organizations ORDER BY created_at ASC`);
    const generated: any[] = [];

    for (const org of orgs.rows) {
      const existingThisMonth = await this.db.queryOne<any>(
        `SELECT id FROM saas_invoices
         WHERE organization_id = $1 AND billing_cycle <> 'one_time' AND status <> 'void'
           AND DATE_TRUNC('month', created_at) = DATE_TRUNC('month', CURRENT_DATE)
         LIMIT 1`,
        [org.id],
      );
      if (existingThisMonth) continue;

      const plan = (org.plan_name || 'enterprise').toLowerCase();
      const baseRate = plan === 'starter' ? 4999 : plan === 'pro' ? 7999 : 14999;
      const res = await this.createSaasInvoice(user, {
        organizationId: org.id,
        planName: plan,
        billingCycle: 'monthly',
        subtotal: baseRate,
        gstPercent: 18,
        autoRenew: true,
        notes: 'Automated monthly recurring subscription invoice',
      });
      generated.push(res.invoice);
    }

    return { generatedCount: generated.length, invoices: generated };
  }

  @Patch('super-master/invoices/:id/status')
  @UseGuards(JwtAuthGuard)
  @ApiBearerAuth()
  async updateSaasInvoiceStatus(
    @CurrentUser() user: AuthUserContext,
    @Param('id') id: string,
    @Body()
    body: {
      status: 'issued' | 'paid' | 'overdue' | 'void';
      paymentMethod?: string;
      paymentReference?: string;
      lockTenantOnOverdue?: boolean;
    },
  ) {
    this.assertSuperAdmin(user);
    const existing = await this.db.queryOne<any>(`SELECT * FROM saas_invoices WHERE id = $1`, [id]);
    if (!existing) throw new NotFoundException('Invoice not found');

    const updated = await this.db.queryOne<any>(
      `UPDATE saas_invoices
       SET status = $1::varchar,
           paid_at = CASE WHEN $1::text = 'paid' THEN NOW() ELSE paid_at END,
           payment_method = COALESCE($2::varchar, payment_method),
           payment_reference = COALESCE($3::varchar, payment_reference),
           updated_at = NOW()
       WHERE id = $4 RETURNING *`,
      [body.status, body.paymentMethod || null, body.paymentReference || null, id],
    );

    if (body.status === 'paid') {
      await this.db.query(
        `UPDATE organizations SET billing_status = 'active', billing_due_amount = 0, updated_at = NOW() WHERE id = $1`,
        [existing.organization_id],
      );
    } else if (body.status === 'overdue' && body.lockTenantOnOverdue) {
      await this.db.query(
        `UPDATE organizations SET billing_status = 'payment_due', billing_due_amount = $1, updated_at = NOW() WHERE id = $2`,
        [existing.total_amount, existing.organization_id],
      );
    }

    return { invoice: updated };
  }
}
