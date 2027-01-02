import { Controller, Get, Post, Patch, Param, Body, UseGuards, BadRequestException, ForbiddenException } from '@nestjs/common';
import { ApiTags, ApiBearerAuth } from '@nestjs/swagger';
import { DatabaseService } from '../../core/database.service';
import { AuditService } from '../../core/audit.service';
import {
  JwtAuthGuard,
  PermissionsGuard,
  RequirePermissions,
  CurrentUser,
  AuthUserContext,
  assertSinglePropertyAccess,
} from '../../core/auth.guard';

@ApiTags('Properties & Settings')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard, PermissionsGuard)
@Controller('properties')
export class PropertiesController {
  constructor(
    private readonly db: DatabaseService,
    private readonly audit: AuditService,
  ) {}

  @Get()
  async list(@CurrentUser() user: AuthUserContext) {
    const res = await this.db.query(
      `SELECT p.*,
              (SELECT COUNT(*)::int FROM rooms r WHERE r.property_id = p.id) AS total_rooms,
              (SELECT COUNT(*)::int FROM outlets o WHERE o.property_id = p.id) AS total_outlets
       FROM properties p
       WHERE p.organization_id = $1 AND p.id = ANY($2::uuid[])
       ORDER BY p.created_at ASC`,
      [user.organizationId, user.allowedPropertyIds],
    );
    return { properties: res.rows };
  }

  @Post()
  @RequirePermissions('properties:create')
  async create(
    @CurrentUser() user: AuthUserContext,
    @Body()
    body: {
      name: string;
      code: string;
      propertyType?: string;
      description?: string;
      address?: string;
      phone?: string;
      email?: string;
      gstin?: string;
      checkinTime?: string;
      checkoutTime?: string;
      currency?: string;
      logoUrl?: string;
      themeConfig?: Record<string, unknown>;
    },
  ) {
    if (!user.isSuperAdmin) {
      throw new ForbiddenException('Only Platform Super Admin can create new properties');
    }
    if (!body.name || !body.code) {
      throw new BadRequestException('Property name and code are required');
    }
    const row = await this.db.queryOne<any>(
      `INSERT INTO properties
       (organization_id, name, code, property_type, description, address, phone, email, gstin,
        checkin_time, checkout_time, currency, invoice_prefix, logo_url, theme_config)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15::jsonb)
       RETURNING *`,
      [
        user.organizationId,
        body.name.trim(),
        body.code.trim().toUpperCase(),
        body.propertyType || 'resort',
        body.description || null,
        body.address || null,
        body.phone || null,
        body.email || null,
        body.gstin || null,
        body.checkinTime || '14:00',
        body.checkoutTime || '11:00',
        body.currency || 'INR',
        body.code.trim().toUpperCase(),
        body.logoUrl || '/brands/red-rush/red-rush-original.png',
        JSON.stringify(body.themeConfig || { primaryColor: '#050A32', accentColor: '#F00018' }),
      ],
    );

    await this.audit.log({
      organizationId: user.organizationId,
      propertyId: row.id,
      userId: user.userId,
      action: 'create',
      module: 'properties',
      recordId: row.id,
      newValue: row,
    });
    return { property: row };
  }

  @Patch(':id')
  @RequirePermissions('properties:edit')
  async update(
    @CurrentUser() user: AuthUserContext,
    @Param('id') id: string,
    @Body() body: Record<string, any>,
  ) {
    assertSinglePropertyAccess(user, id);
    const row = await this.db.queryOne<any>(
      `UPDATE properties
       SET name = COALESCE($1, name),
           description = COALESCE($2, description),
           address = COALESCE($3, address),
           phone = COALESCE($4, phone),
           email = COALESCE($5, email),
           gstin = COALESCE($6, gstin),
           checkin_time = COALESCE($7, checkin_time),
           checkout_time = COALESCE($8, checkout_time),
           status = COALESCE($9, status),
           theme_config = COALESCE($10::jsonb, theme_config),
           updated_at = NOW()
       WHERE id = $11 AND organization_id = $12
       RETURNING *`,
      [
        body.name ?? null,
        body.description ?? null,
        body.address ?? null,
        body.phone ?? null,
        body.email ?? null,
        body.gstin ?? null,
        body.checkinTime ?? null,
        body.checkoutTime ?? null,
        user.isSuperAdmin ? (body.status ?? null) : null,
        body.themeConfig ? JSON.stringify(body.themeConfig) : null,
        id,
        user.organizationId,
      ],
    );
    await this.audit.log({
      organizationId: user.organizationId,
      propertyId: id,
      userId: user.userId,
      action: 'update',
      module: 'properties',
      recordId: id,
      newValue: body,
    });
    return { property: row };
  }
}
