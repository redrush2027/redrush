import {
  Controller,
  Get,
  Patch,
  Param,
  Query,
  Body,
  UseGuards,
  BadRequestException,
  NotFoundException,
} from '@nestjs/common';
import { ApiTags, ApiBearerAuth } from '@nestjs/swagger';
import { DatabaseService } from '../../core/database.service';
import { AuditService } from '../../core/audit.service';
import { EventsService } from '../../core/events.service';
import {
  JwtAuthGuard,
  PermissionsGuard,
  RequirePermissions,
  CurrentUser,
  AuthUserContext,
  resolveScopedPropertyIds,
  assertSinglePropertyAccess,
} from '../../core/auth.guard';

const ALLOWED_STATUSES = ['new', 'accepted', 'preparing', 'ready', 'served', 'cancelled'];

@ApiTags('Kitchen Display System (KDS / KOT)')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard, PermissionsGuard)
@Controller('kot')
export class KotController {
  constructor(
    private readonly db: DatabaseService,
    private readonly audit: AuditService,
    private readonly events: EventsService,
  ) {}

  @Get()
  @RequirePermissions('kot:view')
  async listKot(
    @CurrentUser() user: AuthUserContext,
    @Query('propertyId') propertyId?: string,
    @Query('includeServed') includeServed?: string,
  ) {
    const pids = resolveScopedPropertyIds(user, propertyId);
    const statusFilter =
      includeServed === 'true' ? '' : `AND k.status IN ('new', 'accepted', 'preparing', 'ready')`;

    const rows = await this.db.query(
      `SELECT k.*, po.order_number, po.order_type, o.name AS outlet_name, p.name AS property_name,
              COALESCE(
                JSON_AGG(JSON_BUILD_OBJECT('id', ki.id, 'productName', ki.product_name, 'quantity', ki.quantity, 'specialInstructions', ki.special_instructions))
                FILTER (WHERE ki.id IS NOT NULL), '[]'::json
              ) AS items
       FROM kot_orders k
       JOIN pos_orders po ON po.id = k.pos_order_id
       JOIN outlets o ON o.id = k.outlet_id
       JOIN properties p ON p.id = k.property_id
       LEFT JOIN kot_order_items ki ON ki.kot_order_id = k.id
       WHERE k.organization_id = $1 AND k.property_id = ANY($2::uuid[]) ${statusFilter}
       GROUP BY k.id, po.order_number, po.order_type, o.name, p.name
       ORDER BY k.created_at ASC`,
      [user.organizationId, pids],
    );
    return { orders: rows.rows };
  }

  @Patch(':id/status')
  @RequirePermissions('kot:edit')
  async updateStatus(
    @CurrentUser() user: AuthUserContext,
    @Param('id') id: string,
    @Body() body: { status: string; cancellationReason?: string },
  ) {
    if (!ALLOWED_STATUSES.includes(body.status)) {
      throw new BadRequestException(`Invalid KOT status: ${body.status}`);
    }
    if (body.status === 'cancelled' && !body.cancellationReason?.trim()) {
      throw new BadRequestException('cancellationReason is required when cancelling a KOT');
    }

    const existing = await this.db.queryOne<any>(
      `SELECT * FROM kot_orders WHERE id = $1 AND organization_id = $2`,
      [id, user.organizationId],
    );
    if (!existing) throw new NotFoundException('KOT order not found');
    assertSinglePropertyAccess(user, existing.property_id);

    const updated = await this.db.queryOne<any>(
      `UPDATE kot_orders
       SET status = $1::varchar,
           cancellation_reason = COALESCE($2, cancellation_reason),
           accepted_at = CASE WHEN $1::text = 'accepted' AND accepted_at IS NULL THEN NOW() ELSE accepted_at END,
           preparing_at = CASE WHEN $1::text = 'preparing' AND preparing_at IS NULL THEN NOW() ELSE preparing_at END,
           ready_at = CASE WHEN $1::text = 'ready' AND ready_at IS NULL THEN NOW() ELSE ready_at END,
           served_at = CASE WHEN $1::text = 'served' AND served_at IS NULL THEN NOW() ELSE served_at END,
           updated_at = NOW()
       WHERE id = $3 RETURNING *`,
      [body.status, body.cancellationReason || null, id],
    );

    if (body.status === 'ready') {
      await this.audit.notify({
        organizationId: user.organizationId,
        propertyId: existing.property_id,
        eventType: 'kot_ready',
        title: `Kitchen Order Ready: ${existing.kot_number}`,
        message: `Order for ${existing.table_label || existing.room_label || existing.guest_name || 'Guest'} is ready to serve.`,
        linkUrl: '/kitchen',
      });
    }

    await this.audit.log({
      organizationId: user.organizationId,
      propertyId: existing.property_id,
      userId: user.userId,
      action: 'status_change',
      module: 'kot',
      recordId: id,
      previousValue: { status: existing.status },
      newValue: { status: body.status, cancellationReason: body.cancellationReason },
    });

    this.events.emit({
      organizationId: user.organizationId,
      propertyId: existing.property_id,
      type: 'kot',
      action: body.status,
    });
    return { kot: updated };
  }
}
