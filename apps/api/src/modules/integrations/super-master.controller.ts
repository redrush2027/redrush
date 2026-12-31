import {
  Controller,
  Get,
  Patch,
  Param,
  Body,
  Query,
  Sse,
  UseGuards,
  UnauthorizedException,
  ForbiddenException,
} from '@nestjs/common';
import { ApiTags, ApiBearerAuth } from '@nestjs/swagger';
import { Observable } from 'rxjs';
import { DatabaseService } from '../../core/database.service';
import { EventsService } from '../../core/events.service';
import { AuditService } from '../../core/audit.service';
import { verifyAccessToken } from '../../core/crypto.util';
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
  pos: true,
  kitchen: true,
  inventory: true,
  crm: true,
  hr: true,
  reports: true,
  public_booking: true,
};

@ApiTags('Real-Time SSE & Super Master Feature Controls')
@Controller()
export class SuperMasterController {
  constructor(
    private readonly db: DatabaseService,
    private readonly events: EventsService,
    private readonly audit: AuditService,
  ) {}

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

  // Super Master: Get feature flags + all properties (including disabled ones)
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

  // Super Master ONLY: Toggle any module/feature ON or OFF
  @Patch('super-master/features')
  @UseGuards(JwtAuthGuard)
  @ApiBearerAuth()
  async updateFeatureFlags(
    @CurrentUser() user: AuthUserContext,
    @Body() body: { featureFlags: Record<string, boolean> },
  ) {
    if (!user.isSuperAdmin) {
      throw new ForbiddenException('Only the Super Master account can enable or disable platform features');
    }

    const existing = await this.db.queryOne<{ id: string; setting_value: Record<string, boolean> }>(
      `SELECT id, setting_value FROM system_settings
       WHERE organization_id = $1 AND property_id IS NULL AND setting_key = 'feature_flags' LIMIT 1`,
      [user.organizationId],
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
        [user.organizationId, JSON.stringify(merged)],
      );
    }

    await this.audit.log({
      organizationId: user.organizationId,
      userId: user.userId,
      action: 'update_feature_flags',
      module: 'super_master',
      newValue: merged,
    });
    this.events.emit({
      organizationId: user.organizationId,
      type: 'feature_flags',
      action: 'updated',
      payload: merged,
    });
    return { featureFlags: merged };
  }

  // Super Master ONLY: Enable or Disable any Property across the entire app
  @Patch('super-master/properties/:id/status')
  @UseGuards(JwtAuthGuard)
  @ApiBearerAuth()
  async togglePropertyStatus(
    @CurrentUser() user: AuthUserContext,
    @Param('id') id: string,
    @Body() body: { status: 'active' | 'disabled' },
  ) {
    if (!user.isSuperAdmin) {
      throw new ForbiddenException('Only the Super Master account can enable or disable properties');
    }
    const status = body.status === 'disabled' ? 'disabled' : 'active';
    const updated = await this.db.queryOne(
      `UPDATE properties SET status = $1, updated_at = NOW()
       WHERE id = $2 AND organization_id = $3 RETURNING *`,
      [status, id, user.organizationId],
    );
    await this.audit.log({
      organizationId: user.organizationId,
      propertyId: id,
      userId: user.userId,
      action: 'toggle_property_status',
      module: 'super_master',
      recordId: id,
      newValue: { status },
    });
    this.events.emit({
      organizationId: user.organizationId,
      propertyId: id,
      type: 'feature_flags',
      action: 'property_toggled',
      payload: { propertyId: id, status },
    });
    return { property: updated };
  }
}
