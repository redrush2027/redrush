import {
  Controller,
  Get,
  Post,
  Patch,
  Param,
  Query,
  Body,
  UseGuards,
  BadRequestException,
  NotFoundException,
} from '@nestjs/common';
import { ApiTags, ApiBearerAuth } from '@nestjs/swagger';
import * as crypto from 'crypto';
import { DatabaseService } from '../../core/database.service';
import { AuditService } from '../../core/audit.service';
import { generateCode } from '../../core/crypto.util';
import {
  JwtAuthGuard,
  PermissionsGuard,
  RequirePermissions,
  CurrentUser,
  AuthUserContext,
  resolveScopedPropertyIds,
  assertSinglePropertyAccess,
} from '../../core/auth.guard';

const STOCK_IN_TYPES = new Set(['purchase', 'opening_stock', 'transfer_received', 'adjustment_in']);
const STOCK_OUT_TYPES = new Set(['consumption', 'damage', 'wastage', 'transfer_out', 'adjustment_out']);

@ApiTags('Inventory & QR Management')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard, PermissionsGuard)
@Controller('inventory')
export class InventoryController {
  constructor(
    private readonly db: DatabaseService,
    private readonly audit: AuditService,
  ) {}

  @Get('items')
  @RequirePermissions('inventory:view')
  async listItems(@CurrentUser() user: AuthUserContext, @Query('propertyId') propertyId?: string) {
    const pids = resolveScopedPropertyIds(user, propertyId);
    const items = await this.db.query(
      `SELECT ii.*, ic.name AS category_name, s.name AS supplier_name, il.name AS location_name,
              p.name AS property_name, p.code AS property_code
       FROM inventory_items ii
       LEFT JOIN inventory_categories ic ON ic.id = ii.category_id
       LEFT JOIN suppliers s ON s.id = ii.supplier_id
       LEFT JOIN inventory_locations il ON il.id = ii.location_id
       JOIN properties p ON p.id = ii.property_id
       WHERE ii.organization_id = $1 AND ii.property_id = ANY($2::uuid[])
       ORDER BY ii.name ASC`,
      [user.organizationId, pids],
    );
    const alerts = items.rows.filter((i: any) => Number(i.current_stock) <= Number(i.min_stock));
    return { items: items.rows, lowStockCount: alerts.length, alerts };
  }

  @Post('items')
  @RequirePermissions('inventory:create')
  async createItem(@CurrentUser() user: AuthUserContext, @Body() body: any) {
    const propertyId = assertSinglePropertyAccess(user, body.propertyId);
    if (!body.name || !body.sku) throw new BadRequestException('name and sku are required');
    const qrToken = `RR-QR-${crypto.randomBytes(6).toString('hex').toUpperCase()}`;

    const item = await this.db.transaction(async (tx) => {
      const openingStock = Number(body.openingStock || 0);
      const created = await tx.queryOne<any>(
        `INSERT INTO inventory_items
         (organization_id, property_id, sku, name, description, unit, purchase_price, current_stock, min_stock, reorder_level, qr_token)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11) RETURNING *`,
        [
          user.organizationId,
          propertyId,
          body.sku.trim().toUpperCase(),
          body.name.trim(),
          body.description || null,
          body.unit || 'pcs',
          body.purchasePrice ?? 0,
          openingStock,
          body.minStock ?? 5,
          body.reorderLevel ?? 10,
          qrToken,
        ],
      );
      if (openingStock > 0) {
        await tx.query(
          `INSERT INTO inventory_transactions
           (organization_id, property_id, item_id, transaction_type, quantity_delta, balance_after, unit_cost, notes, created_by)
           VALUES ($1,$2,$3,'opening_stock',$4,$4,$5,'Initial opening stock',$6)`,
          [user.organizationId, propertyId, created.id, openingStock, body.purchasePrice ?? 0, user.userId],
        );
      }
      return created;
    });

    await this.audit.log({
      organizationId: user.organizationId,
      propertyId,
      userId: user.userId,
      action: 'create',
      module: 'inventory',
      recordId: item.id,
      newValue: { sku: item.sku, name: item.name, qrToken: item.qr_token },
    });
    return { item };
  }

  @Get('qr/:token')
  @RequirePermissions('inventory:view')
  async lookupByQr(@CurrentUser() user: AuthUserContext, @Param('token') token: string) {
    const item = await this.db.queryOne<any>(
      `SELECT ii.*, ic.name AS category_name, il.name AS location_name, p.name AS property_name
       FROM inventory_items ii
       LEFT JOIN inventory_categories ic ON ic.id = ii.category_id
       LEFT JOIN inventory_locations il ON il.id = ii.location_id
       JOIN properties p ON p.id = ii.property_id
       WHERE ii.organization_id = $1 AND ii.qr_token = $2`,
      [user.organizationId, token.trim()],
    );
    if (!item) throw new NotFoundException('Inventory item not found for scanned QR code');
    assertSinglePropertyAccess(user, item.property_id);

    const history = await this.db.query(
      `SELECT it.*, COALESCE(up.full_name, u.email) AS user_name
       FROM inventory_transactions it
       LEFT JOIN users u ON u.id = it.created_by
       LEFT JOIN user_profiles up ON up.user_id = u.id
       WHERE it.item_id = $1
       ORDER BY it.created_at DESC LIMIT 20`,
      [item.id],
    );
    return { item, history: history.rows };
  }

  @Post('transactions')
  @RequirePermissions('inventory:edit')
  async recordTransaction(
    @CurrentUser() user: AuthUserContext,
    @Body() body: { itemId: string; transactionType: string; quantity: number; unitCost?: number; notes?: string },
  ) {
    if (!body.itemId || !body.transactionType || !body.quantity || body.quantity <= 0) {
      throw new BadRequestException('itemId, transactionType, and positive quantity are required');
    }
    const isIn = STOCK_IN_TYPES.has(body.transactionType);
    const isOut = STOCK_OUT_TYPES.has(body.transactionType);
    if (!isIn && !isOut) {
      throw new BadRequestException(`Unsupported transactionType: ${body.transactionType}`);
    }

    const result = await this.db.transaction(async (tx) => {
      const item = await tx.queryOne<any>(
        `SELECT * FROM inventory_items WHERE id = $1 AND organization_id = $2 FOR UPDATE`,
        [body.itemId, user.organizationId],
      );
      if (!item) throw new NotFoundException('Inventory item not found');
      assertSinglePropertyAccess(user, item.property_id);

      const delta = isIn ? Number(body.quantity) : -Number(body.quantity);
      const newBalance = Number(item.current_stock) + delta;
      if (newBalance < 0) {
        throw new BadRequestException(
          `Insufficient stock for ${item.name}. Available: ${item.current_stock} ${item.unit}`,
        );
      }

      await tx.query(`UPDATE inventory_items SET current_stock = $1, updated_at = NOW() WHERE id = $2`, [
        newBalance,
        item.id,
      ]);
      const ledger = await tx.queryOne<any>(
        `INSERT INTO inventory_transactions
         (organization_id, property_id, item_id, location_id, transaction_type, quantity_delta, balance_after, unit_cost, notes, created_by)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10) RETURNING *`,
        [
          user.organizationId,
          item.property_id,
          item.id,
          item.location_id,
          body.transactionType,
          delta,
          newBalance,
          body.unitCost ?? item.purchase_price,
          body.notes || null,
          user.userId,
        ],
      );

      if (newBalance <= Number(item.min_stock)) {
        await this.audit.notify({
          organizationId: user.organizationId,
          propertyId: item.property_id,
          eventType: 'inventory_low_stock',
          title: `Low Stock Alert: ${item.name}`,
          message: `Current stock (${newBalance} ${item.unit}) is at or below minimum threshold (${item.min_stock}).`,
          linkUrl: '/inventory',
          dedupeKey: `low-stock-${item.id}`,
        });
      }

      return { item: { ...item, current_stock: newBalance }, transaction: ledger };
    });

    return result;
  }

  @Get('ledger')
  @RequirePermissions('inventory:view')
  async getLedger(@CurrentUser() user: AuthUserContext, @Query('propertyId') propertyId?: string) {
    const pids = resolveScopedPropertyIds(user, propertyId);
    const rows = await this.db.query(
      `SELECT it.*, ii.sku, ii.name AS item_name, ii.unit, p.name AS property_name,
              COALESCE(up.full_name, u.email) AS user_name
       FROM inventory_transactions it
       JOIN inventory_items ii ON ii.id = it.item_id
       JOIN properties p ON p.id = it.property_id
       LEFT JOIN users u ON u.id = it.created_by
       LEFT JOIN user_profiles up ON up.user_id = u.id
       WHERE it.organization_id = $1 AND it.property_id = ANY($2::uuid[])
       ORDER BY it.created_at DESC LIMIT 150`,
      [user.organizationId, pids],
    );
    return { ledger: rows.rows };
  }

  @Get('transfers')
  @RequirePermissions('inventory:view')
  async listTransfers(@CurrentUser() user: AuthUserContext) {
    const rows = await this.db.query(
      `SELECT st.*, fp.name AS from_property_name, tp.name AS to_property_name,
              COALESCE(
                JSON_AGG(JSON_BUILD_OBJECT('itemId', sti.item_id, 'itemName', ii.name, 'quantity', sti.quantity, 'unit', ii.unit))
                FILTER (WHERE sti.id IS NOT NULL), '[]'::json
              ) AS items
       FROM stock_transfers st
       JOIN properties fp ON fp.id = st.from_property_id
       JOIN properties tp ON tp.id = st.to_property_id
       LEFT JOIN stock_transfer_items sti ON sti.transfer_id = st.id
       LEFT JOIN inventory_items ii ON ii.id = sti.item_id
       WHERE st.organization_id = $1
       GROUP BY st.id, fp.name, tp.name
       ORDER BY st.created_at DESC`,
      [user.organizationId],
    );
    return { transfers: rows.rows };
  }

  @Post('transfers')
  @RequirePermissions('inventory:create')
  async createTransfer(
    @CurrentUser() user: AuthUserContext,
    @Body() body: { fromPropertyId: string; toPropertyId: string; itemId: string; quantity: number; notes?: string },
  ) {
    assertSinglePropertyAccess(user, body.fromPropertyId);
    if (body.fromPropertyId === body.toPropertyId) {
      throw new BadRequestException('Source and destination properties must be different');
    }
    const transfer = await this.db.transaction(async (tx) => {
      const tr = await tx.queryOne<any>(
        `INSERT INTO stock_transfers (organization_id, from_property_id, to_property_id, transfer_number, status, notes, requested_by)
         VALUES ($1,$2,$3,$4,'pending',$5,$6) RETURNING *`,
        [user.organizationId, body.fromPropertyId, body.toPropertyId, generateCode('TRF'), body.notes || null, user.userId],
      );
      await tx.query(
        `INSERT INTO stock_transfer_items (transfer_id, item_id, quantity) VALUES ($1,$2,$3)`,
        [tr.id, body.itemId, body.quantity],
      );
      return tr;
    });
    return { transfer };
  }

  @Patch('transfers/:id/approve')
  @RequirePermissions('inventory:approve')
  async approveTransfer(@CurrentUser() user: AuthUserContext, @Param('id') id: string) {
    return this.db.transaction(async (tx) => {
      const tr = await tx.queryOne<any>(
        `SELECT * FROM stock_transfers WHERE id = $1 AND organization_id = $2 FOR UPDATE`,
        [id, user.organizationId],
      );
      if (!tr) throw new NotFoundException('Transfer not found');
      if (tr.status !== 'pending') throw new BadRequestException('Transfer is already processed');

      const items = await tx.query<any>(`SELECT * FROM stock_transfer_items WHERE transfer_id = $1`, [id]);
      for (const line of items.rows) {
        const srcItem = await tx.queryOne<any>(`SELECT * FROM inventory_items WHERE id = $1 FOR UPDATE`, [line.item_id]);
        if (!srcItem || Number(srcItem.current_stock) < Number(line.quantity)) {
          throw new BadRequestException(`Insufficient stock for transfer of ${srcItem?.name || line.item_id}`);
        }
        const newSrcBalance = Number(srcItem.current_stock) - Number(line.quantity);
        await tx.query(`UPDATE inventory_items SET current_stock = $1, updated_at = NOW() WHERE id = $2`, [
          newSrcBalance,
          srcItem.id,
        ]);
        await tx.query(
          `INSERT INTO inventory_transactions
           (organization_id, property_id, item_id, transaction_type, quantity_delta, balance_after, unit_cost, reference_type, reference_id, notes, created_by)
           VALUES ($1,$2,$3,'transfer_out',$4,$5,$6,'stock_transfer',$7,$8,$9)`,
          [
            user.organizationId,
            tr.from_property_id,
            srcItem.id,
            -Number(line.quantity),
            newSrcBalance,
            srcItem.purchase_price,
            tr.id,
            `Transfer ${tr.transfer_number} out`,
            user.userId,
          ],
        );
      }

      const updated = await tx.queryOne(
        `UPDATE stock_transfers SET status = 'completed', approved_by = $1, updated_at = NOW() WHERE id = $2 RETURNING *`,
        [user.userId, id],
      );
      return { transfer: updated };
    });
  }
}
