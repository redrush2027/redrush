import {
  Controller,
  Get,
  Post,
  Patch,
  Delete,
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
import { toPaise, formatMoney } from '@rentcot/shared';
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

        // Credit destination property stock (match by SKU or auto-create item at destination property)
        let dstItem = await tx.queryOne<any>(
          `SELECT * FROM inventory_items WHERE organization_id = $1 AND property_id = $2 AND sku = $3 FOR UPDATE`,
          [user.organizationId, tr.to_property_id, srcItem.sku],
        );
        if (!dstItem) {
          dstItem = await tx.queryOne<any>(
            `INSERT INTO inventory_items
             (organization_id, property_id, sku, name, description, unit, purchase_price, current_stock, min_stock, reorder_level, qr_token)
             VALUES ($1,$2,$3,$4,$5,$6,$7,0,$8,$9,$10) RETURNING *`,
            [
              user.organizationId,
              tr.to_property_id,
              srcItem.sku,
              srcItem.name,
              srcItem.description,
              srcItem.unit,
              srcItem.purchase_price,
              srcItem.min_stock,
              srcItem.reorder_level,
              `RR-QR-${crypto.randomBytes(6).toString('hex').toUpperCase()}`,
            ],
          );
        }
        const newDstBalance = Number(dstItem.current_stock) + Number(line.quantity);
        await tx.query(`UPDATE inventory_items SET current_stock = $1, updated_at = NOW() WHERE id = $2`, [
          newDstBalance,
          dstItem.id,
        ]);
        await tx.query(
          `INSERT INTO inventory_transactions
           (organization_id, property_id, item_id, transaction_type, quantity_delta, balance_after, unit_cost, reference_type, reference_id, notes, created_by)
           VALUES ($1,$2,$3,'transfer_received',$4,$5,$6,'stock_transfer',$7,$8,$9)`,
          [
            user.organizationId,
            tr.to_property_id,
            dstItem.id,
            Number(line.quantity),
            newDstBalance,
            srcItem.purchase_price,
            tr.id,
            `Transfer ${tr.transfer_number} received`,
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

  // ============================================================================
  // SUPPLIERS, PURCHASE ORDERS (PO) & GOODS RECEIPT NOTE (GRN)
  // ============================================================================
  @Get('suppliers')
  @RequirePermissions('inventory:view')
  async listSuppliers(@CurrentUser() user: AuthUserContext) {
    const rows = await this.db.query(
      `SELECT s.*,
              (SELECT COUNT(*)::int FROM purchase_orders po WHERE po.supplier_id = s.id) AS po_count,
              (SELECT COALESCE(SUM(po.total_amount), 0) FROM purchase_orders po WHERE po.supplier_id = s.id AND po.status = 'received') AS total_purchased
       FROM suppliers s
       WHERE s.organization_id = $1
       ORDER BY s.name ASC`,
      [user.organizationId],
    );
    return { suppliers: rows.rows };
  }

  @Post('suppliers')
  @RequirePermissions('inventory:create')
  async createSupplier(
    @CurrentUser() user: AuthUserContext,
    @Body() body: { name: string; contactPerson?: string; phone?: string; email?: string; gstin?: string; address?: string },
  ) {
    if (!body.name?.trim()) throw new BadRequestException('Supplier name is required');
    const row = await this.db.queryOne(
      `INSERT INTO suppliers (organization_id, name, contact_person, phone, email, gstin, address)
       VALUES ($1,$2,$3,$4,$5,$6,$7) RETURNING *`,
      [
        user.organizationId,
        body.name.trim(),
        body.contactPerson?.trim() || null,
        body.phone?.trim() || null,
        body.email?.trim() || null,
        body.gstin?.trim() || null,
        body.address?.trim() || null,
      ],
    );
    return { supplier: row };
  }

  @Get('purchase-orders')
  @RequirePermissions('inventory:view')
  async listPurchaseOrders(@CurrentUser() user: AuthUserContext, @Query('propertyId') propertyId?: string) {
    const pids = resolveScopedPropertyIds(user, propertyId);
    const rows = await this.db.query(
      `SELECT po.*, s.name AS supplier_name, s.gstin AS supplier_gstin, p.name AS property_name,
              COALESCE(
                JSON_AGG(JSON_BUILD_OBJECT('id', poi.id, 'itemId', poi.item_id, 'itemName', poi.item_name,
                  'quantityOrdered', poi.quantity_ordered, 'quantityReceived', poi.quantity_received,
                  'unitCost', poi.unit_cost, 'taxRatePercent', poi.tax_rate_percent, 'lineTotal', poi.line_total))
                FILTER (WHERE poi.id IS NOT NULL), '[]'::json
              ) AS items
       FROM purchase_orders po
       JOIN suppliers s ON s.id = po.supplier_id
       JOIN properties p ON p.id = po.property_id
       LEFT JOIN purchase_order_items poi ON poi.purchase_order_id = po.id
       WHERE po.organization_id = $1 AND po.property_id = ANY($2::uuid[])
       GROUP BY po.id, s.name, s.gstin, p.name
       ORDER BY po.created_at DESC LIMIT 100`,
      [user.organizationId, pids],
    );
    return { purchaseOrders: rows.rows };
  }

  @Post('purchase-orders')
  @RequirePermissions('inventory:create')
  async createPurchaseOrder(
    @CurrentUser() user: AuthUserContext,
    @Body()
    body: {
      propertyId: string;
      supplierId: string;
      expectedDate?: string;
      notes?: string;
      items: Array<{ itemId: string; quantity: number; unitCost?: number; taxRatePercent?: number }>;
    },
  ) {
    const propertyId = assertSinglePropertyAccess(user, body.propertyId);
    if (!body.supplierId || !body.items || body.items.length === 0) {
      throw new BadRequestException('supplierId and at least one line item are required');
    }

    const po = await this.db.transaction(async (tx) => {
      let subtotalPaise = 0;
      let taxPaise = 0;
      const lines: Array<{ item: any; qty: number; unitCostPaise: number; taxRate: number; lineTotalPaise: number }> = [];

      for (const l of body.items) {
        const invItem = await tx.queryOne<any>(
          `SELECT * FROM inventory_items WHERE id = $1 AND property_id = $2 AND organization_id = $3`,
          [l.itemId, propertyId, user.organizationId],
        );
        if (!invItem) throw new NotFoundException(`Inventory item ${l.itemId} not found`);
        const qty = Number(l.quantity);
        if (qty <= 0) throw new BadRequestException('Item quantity must be positive');
        const unitCostPaise = toPaise(l.unitCost !== undefined ? l.unitCost : invItem.purchase_price);
        const lineSubPaise = Math.round(unitCostPaise * qty);
        const taxRate = Number(l.taxRatePercent ?? 5);
        const lineTaxPaise = Math.round((lineSubPaise * taxRate) / 100);
        subtotalPaise += lineSubPaise;
        taxPaise += lineTaxPaise;
        lines.push({ item: invItem, qty, unitCostPaise, taxRate, lineTotalPaise: lineSubPaise + lineTaxPaise });
      }

      const totalPaise = subtotalPaise + taxPaise;
      const created = await tx.queryOne<any>(
        `INSERT INTO purchase_orders
         (organization_id, property_id, supplier_id, po_number, status, expected_date, subtotal_amount, tax_amount, total_amount, notes, created_by)
         VALUES ($1,$2,$3,$4,'ordered',$5,$6,$7,$8,$9,$10) RETURNING *`,
        [
          user.organizationId,
          propertyId,
          body.supplierId,
          generateCode('PO'),
          body.expectedDate || null,
          formatMoney(subtotalPaise),
          formatMoney(taxPaise),
          formatMoney(totalPaise),
          body.notes || null,
          user.userId,
        ],
      );

      for (const l of lines) {
        await tx.query(
          `INSERT INTO purchase_order_items
           (purchase_order_id, item_id, item_name, quantity_ordered, unit_cost, tax_rate_percent, line_total)
           VALUES ($1,$2,$3,$4,$5,$6,$7)`,
          [created.id, l.item.id, l.item.name, l.qty, formatMoney(l.unitCostPaise), l.taxRate, formatMoney(l.lineTotalPaise)],
        );
      }
      return created;
    });

    await this.audit.log({
      organizationId: user.organizationId,
      propertyId,
      userId: user.userId,
      action: 'po_created',
      module: 'inventory',
      recordId: po.id,
      newValue: { poNumber: po.po_number, total: po.total_amount },
    });
    return { purchaseOrder: po };
  }

  @Post('purchase-orders/:id/receive')
  @RequirePermissions('inventory:edit')
  async receivePurchaseOrder(
    @CurrentUser() user: AuthUserContext,
    @Param('id') id: string,
    @Body() body?: { notes?: string },
  ) {
    const result = await this.db.transaction(async (tx) => {
      const po = await tx.queryOne<any>(
        `SELECT po.*, s.name AS supplier_name, s.gstin AS supplier_gstin
         FROM purchase_orders po JOIN suppliers s ON s.id = po.supplier_id
         WHERE po.id = $1 AND po.organization_id = $2 FOR UPDATE`,
        [id, user.organizationId],
      );
      if (!po) throw new NotFoundException('Purchase order not found');
      assertSinglePropertyAccess(user, po.property_id);
      if (po.status === 'received') throw new BadRequestException('Purchase order is already received');
      if (po.status === 'cancelled') throw new BadRequestException('Cannot receive a cancelled purchase order');

      const items = await tx.query<any>(`SELECT * FROM purchase_order_items WHERE purchase_order_id = $1`, [id]);
      for (const line of items.rows) {
        const inv = await tx.queryOne<any>(`SELECT * FROM inventory_items WHERE id = $1 FOR UPDATE`, [line.item_id]);
        if (!inv) continue;
        const qty = Number(line.quantity_ordered);
        const newBal = Number((Number(inv.current_stock) + qty).toFixed(3));
        await tx.query(
          `UPDATE inventory_items SET current_stock = $1, purchase_price = $2, updated_at = NOW() WHERE id = $3`,
          [newBal, line.unit_cost, inv.id],
        );
        await tx.query(
          `UPDATE purchase_order_items SET quantity_received = $1 WHERE id = $2`,
          [qty, line.id],
        );
        await tx.query(
          `INSERT INTO inventory_transactions
           (organization_id, property_id, item_id, location_id, transaction_type, quantity_delta, balance_after, unit_cost, reference_type, reference_id, notes, created_by)
           VALUES ($1,$2,$3,$4,'purchase',$5,$6,$7,'purchase_order',$8,$9,$10)`,
          [
            user.organizationId,
            po.property_id,
            inv.id,
            inv.location_id,
            qty,
            newBal,
            line.unit_cost,
            po.id,
            `GRN for ${po.po_number} (${po.supplier_name})`,
            user.userId,
          ],
        );
      }

      const updatedPo = await tx.queryOne<any>(
        `UPDATE purchase_orders
         SET status = 'received', received_by = $1, received_at = NOW(),
             notes = COALESCE($2, notes), updated_at = NOW()
         WHERE id = $3 RETURNING *`,
        [user.userId, body?.notes || null, id],
      );

      // Automatically post an unpaid Vendor Bill (Accounts Payable) into Accounting
      const expense = await tx.queryOne<any>(
        `INSERT INTO expenses
         (organization_id, property_id, supplier_id, purchase_order_id, expense_number, expense_date, category,
          vendor_name, vendor_gstin, description, subtotal_amount, gst_amount, total_amount, payment_method, payment_status, created_by)
         VALUES ($1,$2,$3,$4,$5,CURRENT_DATE,'food_cogs',$6,$7,$8,$9,$10,$11,'credit','unpaid',$12)
         RETURNING *`,
        [
          user.organizationId,
          po.property_id,
          po.supplier_id,
          po.id,
          generateCode('BILL'),
          po.supplier_name,
          po.supplier_gstin || null,
          `Store GRN Procurement — ${po.po_number}`,
          po.subtotal_amount,
          po.tax_amount,
          po.total_amount,
          user.userId,
        ],
      );

      return { purchaseOrder: updatedPo, vendorBill: expense };
    });

    await this.audit.log({
      organizationId: user.organizationId,
      propertyId: result.purchaseOrder.property_id,
      userId: user.userId,
      action: 'po_received_grn',
      module: 'inventory',
      recordId: id,
      newValue: { poNumber: result.purchaseOrder.po_number, vendorBill: result.vendorBill.expense_number },
    });
    return result;
  }

  // ============================================================================
  // RECIPE / BOM MAPPING (POS DISH -> STORE INVENTORY INGREDIENTS)
  // ============================================================================
  @Get('recipes')
  @RequirePermissions('inventory:view')
  async listRecipes(@CurrentUser() user: AuthUserContext, @Query('propertyId') propertyId?: string) {
    const pids = resolveScopedPropertyIds(user, propertyId);
    const rows = await this.db.query(
      `SELECT pr.*, p.name AS product_name, p.sku AS product_sku,
              ii.name AS ingredient_name, ii.sku AS ingredient_sku, ii.current_stock, ii.unit AS inventory_unit
       FROM product_recipes pr
       JOIN products p ON p.id = pr.product_id
       JOIN inventory_items ii ON ii.id = pr.inventory_item_id
       WHERE pr.organization_id = $1 AND ii.property_id = ANY($2::uuid[])
       ORDER BY p.name ASC, ii.name ASC`,
      [user.organizationId, pids],
    );
    return { recipes: rows.rows };
  }

  @Post('recipes')
  @RequirePermissions('inventory:create')
  async upsertRecipe(
    @CurrentUser() user: AuthUserContext,
    @Body() body: { productId: string; inventoryItemId: string; quantityRequired: number; unit?: string },
  ) {
    if (!body.productId || !body.inventoryItemId || !body.quantityRequired || Number(body.quantityRequired) <= 0) {
      throw new BadRequestException('productId, inventoryItemId, and positive quantityRequired are required');
    }
    const row = await this.db.queryOne(
      `INSERT INTO product_recipes (organization_id, product_id, inventory_item_id, quantity_required, unit)
       VALUES ($1,$2,$3,$4,$5)
       ON CONFLICT (product_id, inventory_item_id) DO UPDATE SET
         quantity_required = EXCLUDED.quantity_required,
         unit = EXCLUDED.unit
       RETURNING *`,
      [user.organizationId, body.productId, body.inventoryItemId, Number(body.quantityRequired), body.unit || 'pcs'],
    );
    return { recipe: row };
  }

  @Delete('recipes/:id')
  @RequirePermissions('inventory:edit')
  async deleteRecipe(@CurrentUser() user: AuthUserContext, @Param('id') id: string) {
    await this.db.query(`DELETE FROM product_recipes WHERE id = $1 AND organization_id = $2`, [id, user.organizationId]);
    return { ok: true };
  }
}
