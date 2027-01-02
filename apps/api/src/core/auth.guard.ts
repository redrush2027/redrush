import {
  Injectable,
  CanActivate,
  ExecutionContext,
  UnauthorizedException,
  ForbiddenException,
  SetMetadata,
  createParamDecorator,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { DatabaseService } from './database.service';
import { verifyAccessToken } from './crypto.util';

export interface AuthUserContext {
  userId: string;
  email: string;
  fullName: string;
  organizationId: string;
  isSuperAdmin: boolean;
  roles: string[];
  permissions: string[];
  accessAllProperties: boolean;
  allowedPropertyIds: string[];
}

export const PERMISSIONS_KEY = 'rentcot_permissions';
export const ANY_PERMISSIONS_KEY = 'rentcot_any_permissions';
export const RequirePermissions = (...permissions: string[]) =>
  SetMetadata(PERMISSIONS_KEY, permissions);
export const RequireAnyPermission = (...permissions: string[]) =>
  SetMetadata(ANY_PERMISSIONS_KEY, permissions);

export const CurrentUser = createParamDecorator(
  (_data: unknown, ctx: ExecutionContext): AuthUserContext => {
    const req = ctx.switchToHttp().getRequest();
    return req.user;
  },
);

@Injectable()
export class JwtAuthGuard implements CanActivate {
  constructor(private readonly db: DatabaseService) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const req = context.switchToHttp().getRequest();
    const header = req.headers?.authorization as string | undefined;
    if (!header || !header.startsWith('Bearer ')) {
      throw new UnauthorizedException('Missing or invalid Authorization header');
    }
    const token = header.slice(7).trim();
    let payload;
    try {
      payload = verifyAccessToken(token);
    } catch {
      throw new UnauthorizedException('Invalid or expired access token');
    }

    const userRow = await this.db.queryOne<{
      id: string;
      email: string;
      organization_id: string;
      is_super_admin: boolean;
      status: string;
      full_name: string;
      billing_status: string;
      billing_due_amount: string;
      billing_lock_message: string | null;
    }>(
      `SELECT u.id, u.email, u.organization_id, u.is_super_admin, u.status,
              COALESCE(up.full_name, u.email) AS full_name,
              COALESCE(o.billing_status, 'active') AS billing_status,
              COALESCE(o.billing_due_amount, 0) AS billing_due_amount,
              o.billing_lock_message
       FROM users u
       JOIN organizations o ON o.id = u.organization_id
       LEFT JOIN user_profiles up ON up.user_id = u.id
       WHERE u.id = $1`,
      [payload.sub],
    );

    if (!userRow || userRow.status !== 'active') {
      throw new UnauthorizedException('User account inactive or not found');
    }

    if (!userRow.is_super_admin && ['suspended', 'payment_due'].includes(userRow.billing_status)) {
      const dueStr = Number(userRow.billing_due_amount || 0) > 0 ? ` (Due: INR ${userRow.billing_due_amount})` : '';
      throw new ForbiddenException(
        userRow.billing_lock_message ||
          `Account access paused due to pending subscription payment${dueStr}. Please contact platform Super Admin to release access.`,
      );
    }

    const rolesRes = await this.db.query<{ slug: string }>(
      `SELECT r.slug FROM roles r
       JOIN user_roles ur ON ur.role_id = r.id
       WHERE ur.user_id = $1`,
      [userRow.id],
    );
    const roles = rolesRes.rows.map((r) => r.slug);

    const permsRes = await this.db.query<{ code: string }>(
      `SELECT DISTINCT p.code FROM permissions p
       JOIN role_permissions rp ON rp.permission_id = p.id
       JOIN user_roles ur ON ur.role_id = rp.role_id
       WHERE ur.user_id = $1`,
      [userRow.id],
    );
    const permissions = permsRes.rows.map((p) => p.code);

    const accessRes = await this.db.query<{ property_id: string | null; access_all_properties: boolean }>(
      `SELECT property_id, access_all_properties FROM user_property_access WHERE user_id = $1`,
      [userRow.id],
    );

    const hasExplicitAccessRows = accessRes.rows.length > 0;
    const accessAll =
      userRow.is_super_admin ||
      (hasExplicitAccessRows
        ? accessRes.rows.some((a) => a.access_all_properties)
        : roles.includes('org_owner'));

    let allowedPropertyIds: string[] = [];
    if (accessAll) {
      // F2: Non-Super-Master users can ONLY access active properties at the API layer
      const statusFilter = userRow.is_super_admin ? '' : `AND status = 'active'`;
      const allProps = await this.db.query<{ id: string }>(
        `SELECT id FROM properties WHERE organization_id = $1 ${statusFilter}`,
        [userRow.organization_id],
      );
      allowedPropertyIds = allProps.rows.map((p) => p.id);
    } else {
      const assignedIds = accessRes.rows
        .map((a) => a.property_id)
        .filter((id): id is string => Boolean(id));
      if (assignedIds.length > 0) {
        const activeAssigned = await this.db.query<{ id: string }>(
          `SELECT id FROM properties WHERE organization_id = $1 AND status = 'active' AND id = ANY($2::uuid[])`,
          [userRow.organization_id, assignedIds],
        );
        allowedPropertyIds = activeAssigned.rows.map((p) => p.id);
      }
    }

    req.user = {
      userId: userRow.id,
      email: userRow.email,
      fullName: userRow.full_name,
      organizationId: userRow.organization_id,
      isSuperAdmin: userRow.is_super_admin,
      roles,
      permissions,
      accessAllProperties: accessAll,
      allowedPropertyIds,
    } satisfies AuthUserContext;

    return true;
  }
}

@Injectable()
export class PermissionsGuard implements CanActivate {
  constructor(private readonly reflector: Reflector) {}

  canActivate(context: ExecutionContext): boolean {
    const required = this.reflector.getAllAndOverride<string[]>(PERMISSIONS_KEY, [
      context.getHandler(),
      context.getClass(),
    ]);
    const requiredAny = this.reflector.getAllAndOverride<string[]>(ANY_PERMISSIONS_KEY, [
      context.getHandler(),
      context.getClass(),
    ]);
    if ((!required || required.length === 0) && (!requiredAny || requiredAny.length === 0)) {
      return true;
    }
    const req = context.switchToHttp().getRequest();
    const user = req.user as AuthUserContext | undefined;
    if (!user) throw new UnauthorizedException();
    if (user.isSuperAdmin || user.roles.includes('org_owner')) return true;

    if (required && required.length > 0) {
      const ok = required.every((perm) => user.permissions.includes(perm));
      if (!ok) {
        throw new ForbiddenException(`Missing required permission: ${required.join(', ')}`);
      }
    }
    if (requiredAny && requiredAny.length > 0) {
      const okAny = requiredAny.some((perm) => user.permissions.includes(perm));
      if (!okAny) {
        throw new ForbiddenException(`Missing one of required permissions: ${requiredAny.join(' or ')}`);
      }
    }
    return true;
  }
}

/**
 * Enforces server-side property access restrictions.
 * Returns the concrete list of permitted property IDs to filter SQL queries by.
 */
export function resolveScopedPropertyIds(
  user: AuthUserContext,
  requestedPropertyId?: string,
): string[] {
  if (!requestedPropertyId || requestedPropertyId === 'all') {
    if (user.allowedPropertyIds.length === 0) {
      throw new ForbiddenException('No property access assigned to this user');
    }
    return user.allowedPropertyIds;
  }
  if (!user.allowedPropertyIds.includes(requestedPropertyId)) {
    throw new ForbiddenException('You do not have permission to access this property');
  }
  return [requestedPropertyId];
}

export function assertSinglePropertyAccess(
  user: AuthUserContext,
  propertyId: string,
): string {
  if (!propertyId || !user.allowedPropertyIds.includes(propertyId)) {
    throw new ForbiddenException('Unauthorized property access');
  }
  return propertyId;
}
