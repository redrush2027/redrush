import {
  Controller,
  Post,
  Get,
  Patch,
  Delete,
  Param,
  Body,
  UseGuards,
  UnauthorizedException,
  BadRequestException,
  ConflictException,
  ForbiddenException,
  NotFoundException,
  Req,
} from '@nestjs/common';
import { ApiTags, ApiBearerAuth } from '@nestjs/swagger';
import { DatabaseService } from '../../core/database.service';
import { AuditService } from '../../core/audit.service';
import {
  verifyPassword,
  hashPassword,
  hashToken,
  signAccessToken,
  signRefreshToken,
  verifyRefreshToken,
} from '../../core/crypto.util';
import {
  JwtAuthGuard,
  PermissionsGuard,
  RequirePermissions,
  CurrentUser,
  AuthUserContext,
} from '../../core/auth.guard';

@ApiTags('Auth & Users')
@Controller()
export class AuthController {
  constructor(
    private readonly db: DatabaseService,
    private readonly audit: AuditService,
  ) {}

  @Get('health')
  async health() {
    return this.db.healthCheck();
  }

  @Post('auth/login')
  async login(@Body() body: { email?: string; password?: string }, @Req() req: any) {
    const email = body.email?.trim().toLowerCase();
    const password = body.password || '';
    if (!email || !password) {
      throw new BadRequestException('Email and password are required');
    }

    const user = await this.db.queryOne<{
      id: string;
      organization_id: string;
      email: string;
      password_hash: string;
      is_super_admin: boolean;
      status: string;
      full_name: string;
      last_property_id: string | null;
      theme_preference: string;
    }>(
      `SELECT u.id, u.organization_id, u.email, u.password_hash, u.is_super_admin, u.status,
              COALESCE(up.full_name, u.email) AS full_name, up.last_property_id,
              COALESCE(up.theme_preference, 'light') AS theme_preference
       FROM users u
       LEFT JOIN user_profiles up ON up.user_id = u.id
       WHERE LOWER(u.email) = $1`,
      [email],
    );

    if (!user || !verifyPassword(password, user.password_hash)) {
      throw new UnauthorizedException('Invalid email or password');
    }
    if (user.status !== 'active') {
      throw new UnauthorizedException('Account is inactive');
    }

    const accessToken = signAccessToken({
      sub: user.id,
      email: user.email,
      organizationId: user.organization_id,
      isSuperAdmin: user.is_super_admin,
    });

    const sessionRow = await this.db.queryOne<{ id: string }>(
      `INSERT INTO sessions (user_id, refresh_token_hash, user_agent, ip_address, expires_at)
       VALUES ($1, 'pending', $2, $3, NOW() + INTERVAL '7 days') RETURNING id`,
      [user.id, req.headers?.['user-agent'] || null, req.ip || null],
    );

    const refreshToken = signRefreshToken({ sub: user.id, sessionId: sessionRow!.id });
    await this.db.query(`UPDATE sessions SET refresh_token_hash = $1 WHERE id = $2`, [
      hashToken(refreshToken),
      sessionRow!.id,
    ]);
    await this.db.query(`UPDATE users SET last_login_at = NOW() WHERE id = $1`, [user.id]);

    await this.audit.log({
      organizationId: user.organization_id,
      userId: user.id,
      action: 'login',
      module: 'auth',
      recordId: user.id,
      ipAddress: req.ip,
    });

    const me = await this.buildUserProfile(user.id);
    return { accessToken, refreshToken, user: me };
  }

  @Post('auth/refresh')
  async refresh(@Body() body: { refreshToken?: string }) {
    if (!body.refreshToken) throw new BadRequestException('refreshToken required');
    let decoded;
    try {
      decoded = verifyRefreshToken(body.refreshToken);
    } catch {
      throw new UnauthorizedException('Invalid refresh token');
    }

    const session = await this.db.queryOne<{ id: string; user_id: string; revoked_at: string | null }>(
      `SELECT id, user_id, revoked_at FROM sessions
       WHERE id = $1 AND refresh_token_hash = $2 AND expires_at > NOW()`,
      [decoded.sessionId, hashToken(body.refreshToken)],
    );
    if (!session || session.revoked_at) {
      throw new UnauthorizedException('Session revoked or expired');
    }

    const user = await this.db.queryOne<{
      id: string;
      email: string;
      organization_id: string;
      is_super_admin: boolean;
    }>(`SELECT id, email, organization_id, is_super_admin FROM users WHERE id = $1`, [session.user_id]);
    if (!user) throw new UnauthorizedException();

    const accessToken = signAccessToken({
      sub: user.id,
      email: user.email,
      organizationId: user.organization_id,
      isSuperAdmin: user.is_super_admin,
    });
    return { accessToken };
  }

  @Post('auth/logout')
  @UseGuards(JwtAuthGuard)
  @ApiBearerAuth()
  async logout(@CurrentUser() user: AuthUserContext, @Body() body: { refreshToken?: string }) {
    if (body.refreshToken) {
      await this.db.query(`UPDATE sessions SET revoked_at = NOW() WHERE user_id = $1 AND refresh_token_hash = $2`, [
        user.userId,
        hashToken(body.refreshToken),
      ]);
    } else {
      await this.db.query(`UPDATE sessions SET revoked_at = NOW() WHERE user_id = $1 AND revoked_at IS NULL`, [
        user.userId,
      ]);
    }
    return { ok: true };
  }

  @Get('auth/me')
  @UseGuards(JwtAuthGuard)
  @ApiBearerAuth()
  async me(@CurrentUser() user: AuthUserContext) {
    return this.buildUserProfile(user.userId);
  }

  @Patch('auth/preferences')
  @UseGuards(JwtAuthGuard)
  @ApiBearerAuth()
  async updatePreferences(
    @CurrentUser() user: AuthUserContext,
    @Body() body: { lastPropertyId?: string | null; themePreference?: string },
  ) {
    if (body.lastPropertyId && body.lastPropertyId !== 'all') {
      if (!user.allowedPropertyIds.includes(body.lastPropertyId)) {
        throw new BadRequestException('Selected property is not permitted for this user');
      }
      await this.db.query(`UPDATE user_profiles SET last_property_id = $1, updated_at = NOW() WHERE user_id = $2`, [
        body.lastPropertyId,
        user.userId,
      ]);
    }
    if (body.themePreference) {
      await this.db.query(`UPDATE user_profiles SET theme_preference = $1, updated_at = NOW() WHERE user_id = $2`, [
        body.themePreference,
        user.userId,
      ]);
    }
    return { ok: true };
  }

  @Get('users')
  @UseGuards(JwtAuthGuard, PermissionsGuard)
  @RequirePermissions('users:view')
  @ApiBearerAuth()
  async listUsers(@CurrentUser() user: AuthUserContext) {
    const rows = await this.db.query(
      `SELECT u.id, u.email, u.status, u.is_super_admin, u.last_login_at, u.created_at,
              up.full_name, up.phone,
              COALESCE(ARRAY_AGG(DISTINCT r.name) FILTER (WHERE r.id IS NOT NULL), '{}') AS roles,
              COALESCE(BOOL_OR(upa.access_all_properties), FALSE) AS access_all_properties
       FROM users u
       LEFT JOIN user_profiles up ON up.user_id = u.id
       LEFT JOIN user_roles ur ON ur.user_id = u.id
       LEFT JOIN roles r ON r.id = ur.role_id
       LEFT JOIN user_property_access upa ON upa.user_id = u.id
       WHERE u.organization_id = $1
       GROUP BY u.id, up.full_name, up.phone
       ORDER BY u.created_at DESC`,
      [user.organizationId],
    );
    return { users: rows.rows };
  }

  @Post('users')
  @UseGuards(JwtAuthGuard, PermissionsGuard)
  @RequirePermissions('users:create')
  @ApiBearerAuth()
  async createUser(
    @CurrentUser() user: AuthUserContext,
    @Body()
    body: {
      email: string;
      password: string;
      fullName: string;
      phone?: string;
      roleSlug: string;
      accessAllProperties?: boolean;
      propertyIds?: string[];
    },
  ) {
    if (!body.email || !body.password || !body.fullName || !body.roleSlug) {
      throw new BadRequestException('email, password, fullName, and roleSlug are required');
    }
    const normalizedEmail = body.email.trim().toLowerCase();
    const existingEmail = await this.db.queryOne(`SELECT id FROM users WHERE LOWER(email) = $1`, [normalizedEmail]);
    if (existingEmail) {
      throw new ConflictException(`A user with email "${normalizedEmail}" already exists`);
    }

    const role = await this.db.queryOne<{ id: string }>(
      `SELECT id FROM roles WHERE organization_id = $1 AND slug = $2`,
      [user.organizationId, body.roleSlug],
    );
    if (!role) throw new BadRequestException(`Unknown role: ${body.roleSlug}`);

    const created = await this.db.transaction(async (tx) => {
      const u = await tx.queryOne<{ id: string }>(
        `INSERT INTO users (organization_id, email, password_hash)
         VALUES ($1, $2, $3) RETURNING id`,
        [user.organizationId, normalizedEmail, hashPassword(body.password)],
      );
      await tx.query(
        `INSERT INTO user_profiles (user_id, full_name, phone) VALUES ($1, $2, $3)`,
        [u!.id, body.fullName.trim(), body.phone || null],
      );
      await tx.query(`INSERT INTO user_roles (user_id, role_id) VALUES ($1, $2)`, [u!.id, role.id]);

      if (body.accessAllProperties) {
        await tx.query(
          `INSERT INTO user_property_access (user_id, property_id, access_all_properties) VALUES ($1, NULL, TRUE)`,
          [u!.id],
        );
      } else if (body.propertyIds && body.propertyIds.length > 0) {
        for (const pid of body.propertyIds) {
          await tx.query(
            `INSERT INTO user_property_access (user_id, property_id, access_all_properties) VALUES ($1, $2, FALSE)`,
            [u!.id, pid],
          );
        }
      }
      return u!;
    });

    await this.audit.log({
      organizationId: user.organizationId,
      userId: user.userId,
      action: 'create',
      module: 'users',
      recordId: created.id,
      newValue: { email: body.email, fullName: body.fullName, roleSlug: body.roleSlug },
    });

    return { id: created.id, email: normalizedEmail, fullName: body.fullName };
  }

  @Delete('users/:id')
  @UseGuards(JwtAuthGuard, PermissionsGuard)
  @RequirePermissions('users:delete')
  @ApiBearerAuth()
  async deleteUser(@CurrentUser() user: AuthUserContext, @Param('id') targetId: string) {
    if (targetId === user.userId) {
      throw new BadRequestException('You cannot delete your own active login');
    }
    const target = await this.db.queryOne<{
      id: string;
      email: string;
      is_super_admin: boolean;
    }>(`SELECT id, email, is_super_admin FROM users WHERE id = $1 AND organization_id = $2`, [
      targetId,
      user.organizationId,
    ]);
    if (!target) {
      throw new NotFoundException('User not found');
    }
    if (target.is_super_admin) {
      throw new ForbiddenException('Platform Super Admin accounts cannot be deleted');
    }

    const targetRoles = await this.db.query<{ slug: string }>(
      `SELECT r.slug FROM roles r JOIN user_roles ur ON ur.role_id = r.id WHERE ur.user_id = $1`,
      [targetId],
    );
    if (targetRoles.rows.some((r) => r.slug === 'org_owner')) {
      const ownerCount = await this.db.queryOne<{ cnt: number }>(
        `SELECT COUNT(DISTINCT u.id)::int AS cnt
         FROM users u
         JOIN user_roles ur ON ur.user_id = u.id
         JOIN roles r ON r.id = ur.role_id
         WHERE u.organization_id = $1 AND r.slug = 'org_owner' AND u.status = 'active'`,
        [user.organizationId],
      );
      if ((ownerCount?.cnt || 0) <= 1) {
        throw new BadRequestException('Cannot delete the sole Organization Owner account');
      }
    }

    await this.db.query(`DELETE FROM users WHERE id = $1 AND organization_id = $2`, [targetId, user.organizationId]);
    await this.audit.log({
      organizationId: user.organizationId,
      userId: user.userId,
      action: 'delete',
      module: 'users',
      recordId: targetId,
      previousValue: { email: target.email },
    });

    return { ok: true, deletedUserId: targetId, email: target.email };
  }

  @Get('roles')
  @UseGuards(JwtAuthGuard)
  @ApiBearerAuth()
  async listRoles(@CurrentUser() user: AuthUserContext) {
    const roles = await this.db.query(
      `SELECT r.id, r.name, r.slug, r.is_system,
              COALESCE(ARRAY_AGG(p.code) FILTER (WHERE p.id IS NOT NULL), '{}') AS permissions
       FROM roles r
       LEFT JOIN role_permissions rp ON rp.role_id = r.id
       LEFT JOIN permissions p ON p.id = rp.permission_id
       WHERE r.organization_id = $1
       GROUP BY r.id
       ORDER BY r.is_system DESC, r.name ASC`,
      [user.organizationId],
    );
    return { roles: roles.rows };
  }

  private async buildUserProfile(userId: string) {
    const u = await this.db.queryOne<any>(
      `SELECT u.id, u.email, u.organization_id, u.is_super_admin,
              up.full_name, up.phone, up.last_property_id, up.theme_preference,
              o.name AS organization_name, o.gstin AS organization_gstin, o.logo_url AS organization_logo,
              o.theme_config AS organization_theme
       FROM users u
       LEFT JOIN user_profiles up ON up.user_id = u.id
       JOIN organizations o ON o.id = u.organization_id
       WHERE u.id = $1`,
      [userId],
    );

    const rolesRes = await this.db.query<{ slug: string; name: string }>(
      `SELECT r.slug, r.name FROM roles r JOIN user_roles ur ON ur.role_id = r.id WHERE ur.user_id = $1`,
      [userId],
    );
    const permsRes = await this.db.query<{ code: string }>(
      `SELECT DISTINCT p.code FROM permissions p
       JOIN role_permissions rp ON rp.permission_id = p.id
       JOIN user_roles ur ON ur.role_id = rp.role_id
       WHERE ur.user_id = $1`,
      [userId],
    );
    const accessRes = await this.db.query<{ property_id: string | null; access_all_properties: boolean }>(
      `SELECT property_id, access_all_properties FROM user_property_access WHERE user_id = $1`,
      [userId],
    );

    const accessAll =
      u.is_super_admin ||
      rolesRes.rows.some((r) => r.slug === 'org_owner') ||
      accessRes.rows.some((a) => a.access_all_properties);

    let properties;
    if (accessAll) {
      // Non-super-admin users only see active properties; Super Master sees all
      const statusClause = u.is_super_admin ? '' : `AND status = 'active'`;
      properties = (
        await this.db.query(
          `SELECT id, name, code, property_type, logo_url, address, city, state, phone, email, gstin,
                  checkin_time, checkout_time, currency, theme_config, status
           FROM properties WHERE organization_id = $1 ${statusClause} ORDER BY created_at ASC`,
          [u.organization_id],
        )
      ).rows;
    } else {
      const pids = accessRes.rows.map((a) => a.property_id).filter(Boolean);
      properties =
        pids.length > 0
          ? (
              await this.db.query(
                `SELECT id, name, code, property_type, logo_url, address, city, state, phone, email, gstin,
                        checkin_time, checkout_time, currency, theme_config, status
                 FROM properties WHERE organization_id = $1 AND status = 'active' AND id = ANY($2::uuid[]) ORDER BY created_at ASC`,
                [u.organization_id, pids],
              )
            ).rows
          : [];
    }

    const flagsRow = await this.db.queryOne<{ setting_value: Record<string, boolean> }>(
      `SELECT setting_value FROM system_settings
       WHERE organization_id = $1 AND property_id IS NULL AND setting_key = 'feature_flags' LIMIT 1`,
      [u.organization_id],
    );

    return {
      id: u.id,
      email: u.email,
      fullName: u.full_name,
      phone: u.phone,
      isSuperAdmin: u.is_super_admin,
      lastPropertyId: u.last_property_id,
      themePreference: u.theme_preference,
      featureFlags: flagsRow?.setting_value || {},
      organization: {
        id: u.organization_id,
        name: u.organization_name,
        gstin: u.organization_gstin,
        logoUrl: u.organization_logo,
        themeConfig: u.organization_theme,
      },
      roles: rolesRes.rows,
      permissions: permsRes.rows.map((p) => p.code),
      accessAllProperties: accessAll,
      properties,
    };
  }
}
