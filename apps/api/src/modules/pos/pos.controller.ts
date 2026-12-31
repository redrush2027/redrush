import {
  Controller,
  Get,
  Post,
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
import {
  calculateLineItem,
  calculateInvoiceTotals,
  toPaise,
  formatMoney,
  validateRefundAmount,
} from '@rentcot/shared';

@ApiTags('POS & Billing')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard, PermissionsGuard)
@Controller('pos')
export class PosController {
  constructor(
    private readonly db: DatabaseService,
    private readonly audit: AuditService,
    private readonly events: EventsService,
  ) {}

  @Get('outlets')
  @RequirePermissions('pos:view')
  async listOutlets(@CurrentUser() user: AuthUserContext, @Query('propertyId') propertyId?: string) {
    const pids = resolveScopedPropertyIds(user, propertyId);
    const outlets = await this.db.query(
      `SELECT o.*, p.name AS property_name, p.code AS property_code
       FROM outlets o JOIN properties p ON p.id = o.property_id
       WHERE o.organization_id = $1 AND o.property_id = ANY($2::uuid[])
       ORDER BY p.code, o.name`,
      [user.organizationId, pids],
    );
    const tables = await this.db.query(
      `SELECT * FROM tables WHERE organization_id = $1 AND property_id = ANY($2::uuid[]) ORDER BY table_number`,
      [user.organizationId, pids],
    );
    return { outlets: outlets.rows, tables: tables.rows };
  }

  @Get('products')
  @RequirePermissions('pos:view')
  async listProducts(
    @CurrentUser() user: AuthUserContext,
    @Query('propertyId') propertyId?: string,
    @Query('outletId') outletId?: string,
  ) {
    const pids = resolveScopedPropertyIds(user, propertyId);
    const params: any[] = [user.organizationId, pids];
    let where = `pr.organization_id = $1 AND pr.property_id = ANY($2::uuid[])`;
    if (outletId && outletId !== 'all') {
      params.push(outletId);
      where += ` AND pr.outlet_id = $${params.length}`;
    }

    const products = await this.db.query(
      `SELECT pr.*, pc.name AS category_name, o.name AS outlet_name, o.outlet_type, p.name AS property_name
       FROM products pr
       LEFT JOIN product_categories pc ON pc.id = pr.category_id
       JOIN outlets o ON o.id = pr.outlet_id
       JOIN properties p ON p.id = pr.property_id
       WHERE ${where}
       ORDER BY pc.sort_order NULLS LAST, pr.name ASC`,
      params,
    );
    const categories = await this.db.query(
      `SELECT * FROM product_categories WHERE organization_id = $1 AND property_id = ANY($2::uuid[]) ORDER BY sort_order, name`,
      [user.organizationId, pids],
    );
    return { products: products.rows, categories: categories.rows };
  }

  @Post('products')
  @RequirePermissions('pos:create')
  async createProduct(@CurrentUser() user: AuthUserContext, @Body() body: any) {
    const propertyId = assertSinglePropertyAccess(user, body.propertyId);
    const row = await this.db.queryOne(
      `INSERT INTO products
       (organization_id, property_id, outlet_id, category_id, sku, name, description, selling_price, tax_rate_percent, requires_kot, station)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11) RETURNING *`,
      [
        user.organizationId,
        propertyId,
        body.outletId,
        body.categoryId || null,
        body.sku || generateCode('SKU'),
        body.name,
        body.description || null,
        body.sellingPrice,
        body.taxRatePercent ?? 5,
        Boolean(body.requiresKot),
        body.station || 'Main Kitchen',
      ],
    );
    return { product: row };
  }

  @Get('orders')
  @RequirePermissions('pos:view')
  async listOrders(@CurrentUser() user: AuthUserContext, @Query('propertyId') propertyId?: string) {
    const pids = resolveScopedPropertyIds(user, propertyId);
    const rows = await this.db.query(
      `SELECT po.*, o.name AS outlet_name, o.outlet_type, p.name AS property_name,
              g.full_name AS guest_name, t.table_number, rm.room_number,
              COALESCE(
                JSON_AGG(JSON_BUILD_OBJECT('id', poi.id, 'productName', poi.product_name, 'quantity', poi.quantity, 'unitPrice', poi.unit_price, 'totalAmount', poi.total_amount))
                FILTER (WHERE poi.id IS NOT NULL), '[]'::json
              ) AS items
       FROM pos_orders po
       JOIN outlets o ON o.id = po.outlet_id
       JOIN properties p ON p.id = po.property_id
       LEFT JOIN guests g ON g.id = po.guest_id
       LEFT JOIN tables t ON t.id = po.table_id
       LEFT JOIN rooms rm ON rm.id = po.room_id
       LEFT JOIN pos_order_items poi ON poi.pos_order_id = po.id
       WHERE po.organization_id = $1 AND po.property_id = ANY($2::uuid[])
       GROUP BY po.id, o.name, o.outlet_type, p.name, g.full_name, t.table_number, rm.room_number
       ORDER BY po.created_at DESC
       LIMIT 100`,
      [user.organizationId, pids],
    );
    return { orders: rows.rows };
  }

  @Post('orders')
  @RequirePermissions('pos:create')
  async createOrder(
    @CurrentUser() user: AuthUserContext,
    @Body()
    body: {
      propertyId: string;
      outletId: string;
      orderType?: string;
      tableId?: string;
      guestId?: string;
      customerName?: string;
      reservationId?: string;
      roomId?: string;
      discountAmount?: number;
      notes?: string;
      items: Array<{ productId: string; quantity: number; notes?: string }>;
      payments?: Array<{ amount: number; method: string; notes?: string }>;
      postToRoomFolio?: boolean;
    },
  ) {
    const propertyId = assertSinglePropertyAccess(user, body.propertyId);
    if (!body.outletId || !body.items || body.items.length === 0) {
      throw new BadRequestException('outletId and at least one order item are required');
    }

    const result = await this.db.transaction(async (tx) => {
      const outlet = await tx.queryOne<any>(
        `SELECT o.*, p.invoice_prefix FROM outlets o JOIN properties p ON p.id = o.property_id
         WHERE o.id = $1 AND o.property_id = $2 AND o.organization_id = $3`,
        [body.outletId, propertyId, user.organizationId],
      );
      if (!outlet) throw new NotFoundException('Outlet not found for property');

      const resolvedItems: Array<{ product: any; quantity: number; notes?: string; calc: ReturnType<typeof calculateLineItem> }> = [];
      for (const item of body.items) {
        const prod = await tx.queryOne<any>(
          `SELECT * FROM products WHERE id = $1 AND property_id = $2 AND organization_id = $3`,
          [item.productId, propertyId, user.organizationId],
        );
        if (!prod) throw new NotFoundException(`Product ${item.productId} not found`);
        const calc = calculateLineItem({
          quantity: item.quantity,
          unitPrice: prod.selling_price,
          taxRatePercent: Number(prod.tax_rate_percent || 5),
        });
        resolvedItems.push({ product: prod, quantity: item.quantity, notes: item.notes, calc });
      }

      const totals = calculateInvoiceTotals(
        resolvedItems.map((ri) => ({
          quantity: ri.quantity,
          unitPrice: ri.product.selling_price,
          taxRatePercent: Number(ri.product.tax_rate_percent || 5),
        })),
        body.discountAmount || 0,
        Number(outlet.service_charge_percent || 0),
      );

      const orderNumber = generateCode('ORD');
      const orderRow = await tx.queryOne<any>(
        `INSERT INTO pos_orders
         (organization_id, property_id, outlet_id, order_number, order_type, table_id, guest_id, reservation_id, room_id,
          subtotal_amount, discount_amount, tax_amount, service_charge_amount, total_amount, paid_amount, payment_status, status, notes, cashier_id)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,0.00,'pending','open',$15,$16)
         RETURNING *`,
        [
          user.organizationId,
          propertyId,
          outlet.id,
          orderNumber,
          body.orderType || 'dine_in',
          body.tableId || null,
          body.guestId || null,
          body.reservationId || null,
          body.roomId || null,
          formatMoney(totals.subtotalPaise),
          formatMoney(totals.discountPaise),
          formatMoney(totals.taxPaise),
          formatMoney(totals.serviceChargePaise),
          formatMoney(totals.grandTotalPaise),
          body.notes || null,
          user.userId,
        ],
      );

      const kotItems: Array<{ name: string; quantity: number; notes?: string }> = [];
      for (const ri of resolvedItems) {
        await tx.query(
          `INSERT INTO pos_order_items
           (pos_order_id, product_id, product_name, quantity, unit_price, tax_rate_percent, tax_amount, total_amount, notes)
           VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9)`,
          [
            orderRow.id,
            ri.product.id,
            ri.product.name,
            ri.quantity,
            ri.product.selling_price,
            ri.product.tax_rate_percent,
            formatMoney(ri.calc.taxPaise),
            formatMoney(ri.calc.totalPaise),
            ri.notes || null,
          ],
        );

        if (ri.product.requires_kot) {
          kotItems.push({ name: ri.product.name, quantity: ri.quantity, notes: ri.notes });
        }

        // Atomic inventory consumption if linked to inventory item
        if (ri.product.inventory_item_id) {
          const inv = await tx.queryOne<any>(
            `SELECT * FROM inventory_items WHERE id = $1 FOR UPDATE`,
            [ri.product.inventory_item_id],
          );
          if (inv) {
            const newStock = Math.max(0, Number(inv.current_stock) - ri.quantity);
            await tx.query(`UPDATE inventory_items SET current_stock = $1, updated_at = NOW() WHERE id = $2`, [
              newStock,
              inv.id,
            ]);
            await tx.query(
              `INSERT INTO inventory_transactions
               (organization_id, property_id, item_id, location_id, transaction_type, quantity_delta, balance_after, unit_cost, reference_type, reference_id, notes, created_by)
               VALUES ($1,$2,$3,$4,'consumption',$5,$6,$7,'pos_order',$8,$9,$10)`,
              [
                user.organizationId,
                propertyId,
                inv.id,
                inv.location_id,
                -ri.quantity,
                newStock,
                inv.purchase_price,
                orderRow.id,
                `POS Sale ${orderNumber}`,
                user.userId,
              ],
            );
          }
        }
      }

      // Auto-create KOT ticket if any kitchen items exist
      let kotOrder: any = null;
      if (kotItems.length > 0) {
        let tableLabel: string | null = null;
        let roomLabel: string | null = null;
        let guestName: string | null = null;
        if (body.tableId) {
          const t = await tx.queryOne<{ table_number: string }>(`SELECT table_number FROM tables WHERE id = $1`, [body.tableId]);
          tableLabel = t?.table_number || null;
        }
        if (body.roomId) {
          const r = await tx.queryOne<{ room_number: string }>(`SELECT room_number FROM rooms WHERE id = $1`, [body.roomId]);
          roomLabel = r?.room_number || null;
        }
        if (body.guestId) {
          const g = await tx.queryOne<{ full_name: string }>(`SELECT full_name FROM guests WHERE id = $1`, [body.guestId]);
          guestName = g?.full_name || null;
        }
        kotOrder = await tx.queryOne<any>(
          `INSERT INTO kot_orders
           (organization_id, property_id, pos_order_id, outlet_id, kot_number, station, table_label, room_label, guest_name, status, notes)
           VALUES ($1,$2,$3,$4,$5,'Main Kitchen',$6,$7,$8,'new',$9) RETURNING *`,
          [
            user.organizationId,
            propertyId,
            orderRow.id,
            outlet.id,
            generateCode('KOT'),
            tableLabel,
            roomLabel,
            guestName,
            body.notes || null,
          ],
        );
        for (const ki of kotItems) {
          await tx.query(
            `INSERT INTO kot_order_items (kot_order_id, product_name, quantity, special_instructions)
             VALUES ($1,$2,$3,$4)`,
            [kotOrder.id, ki.name, ki.quantity, ki.notes || null],
          );
        }
      }

      // Generate POS Invoice
      const propRow = await tx.queryOne<{ invoice_counter: number }>(
        `UPDATE properties SET invoice_counter = invoice_counter + 1 WHERE id = $1 RETURNING invoice_counter`,
        [propertyId],
      );
      const invoiceNumber = `${outlet.invoice_prefix}-POS-${propRow!.invoice_counter}`;
      let customerName = body.customerName?.trim() || 'Walk-in Guest';
      if (body.guestId) {
        const g = await tx.queryOne<{ full_name: string }>(`SELECT full_name FROM guests WHERE id = $1`, [body.guestId]);
        if (g) customerName = g.full_name;
      } else if (body.reservationId && !body.customerName?.trim()) {
        const rg = await tx.queryOne<{ full_name: string }>(
          `SELECT g.full_name FROM reservations r JOIN guests g ON g.id = r.guest_id WHERE r.id = $1`,
          [body.reservationId],
        );
        if (rg) customerName = rg.full_name;
      }

      const invoice = await tx.queryOne<any>(
        `INSERT INTO invoices
         (organization_id, property_id, invoice_number, invoice_type, pos_order_id, reservation_id, guest_id, customer_name,
          subtotal_amount, discount_amount, cgst_amount, sgst_amount, tax_amount, service_charge_amount, total_amount, paid_amount, balance_due, status, created_by)
         VALUES ($1,$2,$3,'pos',$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,0.00,$14,'issued',$15) RETURNING *`,
        [
          user.organizationId,
          propertyId,
          invoiceNumber,
          orderRow.id,
          body.reservationId || null,
          body.guestId || null,
          customerName,
          formatMoney(totals.subtotalPaise),
          formatMoney(totals.discountPaise),
          formatMoney(totals.cgstPaise),
          formatMoney(totals.sgstPaise),
          formatMoney(totals.taxPaise),
          formatMoney(totals.serviceChargePaise),
          formatMoney(totals.grandTotalPaise),
          user.userId,
        ],
      );

      for (const ri of resolvedItems) {
        await tx.query(
          `INSERT INTO invoice_items (invoice_id, description, quantity, unit_price, tax_rate_percent, tax_amount, total_amount)
           VALUES ($1,$2,$3,$4,$5,$6,$7)`,
          [
            invoice.id,
            ri.product.name,
            ri.quantity,
            ri.product.selling_price,
            ri.product.tax_rate_percent,
            formatMoney(ri.calc.taxPaise),
            formatMoney(ri.calc.totalPaise),
          ],
        );
      }

      // Room-charge integration: post to active guest folio
      let folioPosted = false;
      const hasRoomChargePayment = body.postToRoomFolio || body.payments?.some((p) => p.method === 'room_charge');
      if (hasRoomChargePayment) {
        if (!body.reservationId) {
          throw new BadRequestException('An active reservationId is required to post a Room Charge');
        }
        const activeStay = await tx.queryOne<any>(
          `SELECT r.*, gf.id AS folio_id, gf.total_charges, gf.total_payments
           FROM reservations r
           JOIN guest_folios gf ON gf.reservation_id = r.id
           WHERE r.id = $1 AND r.property_id = $2 AND r.status = 'checked_in' AND gf.status = 'open'
           FOR UPDATE`,
          [body.reservationId, propertyId],
        );
        if (!activeStay) {
          throw new BadRequestException('No active checked-in stay/folio found at this property for room charge');
        }
        const chargeType = outlet.outlet_type === 'activity_counter' ? 'pos_activity' : 'pos_restaurant';
        await tx.query(
          `INSERT INTO folio_charges
           (organization_id, property_id, folio_id, charge_type, reference_id, description, quantity, unit_price, tax_amount, total_amount, posted_by)
           VALUES ($1,$2,$3,$4,$5,$6,1,$7,$8,$9,$10)`,
          [
            user.organizationId,
            propertyId,
            activeStay.folio_id,
            chargeType,
            orderRow.id,
            `${outlet.name} — Order ${orderNumber}`,
            formatMoney(totals.taxablePaise + totals.serviceChargePaise),
            formatMoney(totals.taxPaise),
            formatMoney(totals.grandTotalPaise),
            user.userId,
          ],
        );

        const newFolioCharges = toPaise(activeStay.total_charges) + totals.grandTotalPaise;
        const newFolioBalance = Math.max(0, newFolioCharges - toPaise(activeStay.total_payments));
        await tx.query(
          `UPDATE guest_folios SET total_charges = $1, balance_due = $2, updated_at = NOW() WHERE id = $3`,
          [formatMoney(newFolioCharges), formatMoney(newFolioBalance), activeStay.folio_id],
        );
        await tx.query(
          `UPDATE pos_orders SET payment_status = 'paid', paid_amount = $1, status = 'completed', updated_at = NOW() WHERE id = $2`,
          [formatMoney(totals.grandTotalPaise), orderRow.id],
        );
        await tx.query(
          `UPDATE invoices SET paid_amount = $1, balance_due = 0.00, status = 'paid' WHERE id = $2`,
          [formatMoney(totals.grandTotalPaise), invoice.id],
        );
        folioPosted = true;
      } else if (body.payments && body.payments.length > 0) {
        let totalPaidPaise = 0;
        for (const p of body.payments) {
          const amtPaise = toPaise(p.amount);
          if (amtPaise <= 0) continue;
          totalPaidPaise += amtPaise;
          const pay = await tx.queryOne<{ id: string }>(
            `INSERT INTO payments
             (organization_id, property_id, payment_reference, invoice_id, pos_order_id, guest_id, amount, payment_method, status, notes, recorded_by)
             VALUES ($1,$2,$3,$4,$5,$6,$7,$8,'paid',$9,$10) RETURNING id`,
            [
              user.organizationId,
              propertyId,
              generateCode('PAY'),
              invoice.id,
              orderRow.id,
              body.guestId || null,
              formatMoney(amtPaise),
              p.method,
              p.notes || `POS Order ${orderNumber}`,
              user.userId,
            ],
          );
          await tx.query(
            `INSERT INTO payment_allocations (payment_id, invoice_id, allocated_amount) VALUES ($1,$2,$3)`,
            [pay!.id, invoice.id, formatMoney(amtPaise)],
          );
        }
        const remainingPaise = Math.max(0, totals.grandTotalPaise - totalPaidPaise);
        const payStatus = remainingPaise === 0 ? 'paid' : totalPaidPaise > 0 ? 'partially_paid' : 'pending';
        await tx.query(
          `UPDATE pos_orders SET paid_amount = $1, payment_status = $2, status = $3, updated_at = NOW() WHERE id = $4`,
          [formatMoney(totalPaidPaise), payStatus, payStatus === 'paid' ? 'completed' : 'open', orderRow.id],
        );
        await tx.query(
          `UPDATE invoices SET paid_amount = $1, balance_due = $2, status = $3 WHERE id = $4`,
          [formatMoney(totalPaidPaise), formatMoney(remainingPaise), payStatus === 'paid' ? 'paid' : 'partially_paid', invoice.id],
        );
      }

      const finalOrder = await tx.queryOne(`SELECT * FROM pos_orders WHERE id = $1`, [orderRow.id]);
      const finalInvoice = await tx.queryOne(`SELECT * FROM invoices WHERE id = $1`, [invoice.id]);
      return { order: finalOrder, invoice: finalInvoice, kot: kotOrder, folioPosted };
    });

    await this.audit.log({
      organizationId: user.organizationId,
      propertyId,
      userId: user.userId,
      action: 'create',
      module: 'pos',
      recordId: result.order?.id ?? null,
      newValue: { orderNumber: result.order?.order_number, total: result.order?.total_amount, folioPosted: result.folioPosted },
    });

    this.events.emit({
      organizationId: user.organizationId,
      propertyId,
      type: result.kot ? 'kot' : 'pos',
      action: 'order_created',
    });
    return result;
  }

  @Get('invoices')
  @RequirePermissions('pos:view')
  async listInvoices(@CurrentUser() user: AuthUserContext, @Query('propertyId') propertyId?: string) {
    const pids = resolveScopedPropertyIds(user, propertyId);
    const rows = await this.db.query(
      `SELECT inv.*, p.name AS property_name, p.gstin AS property_gstin, p.address AS property_address, p.phone AS property_phone
       FROM invoices inv
       JOIN properties p ON p.id = inv.property_id
       WHERE inv.organization_id = $1 AND inv.property_id = ANY($2::uuid[])
       ORDER BY inv.issued_at DESC LIMIT 100`,
      [user.organizationId, pids],
    );
    return { invoices: rows.rows };
  }

  // F4: Single invoice detail with line items & property branding for printable GST Tax Invoice
  @Get('invoices/:id')
  @RequirePermissions('pos:view')
  async getInvoiceDetail(@CurrentUser() user: AuthUserContext, @Param('id') id: string) {
    const inv = await this.db.queryOne<any>(
      `SELECT inv.*, p.name AS property_name, p.gstin AS property_gstin, p.address AS property_address,
              p.phone AS property_phone, p.email AS property_email, p.logo_url AS property_logo,
              o.name AS organization_name
       FROM invoices inv
       JOIN properties p ON p.id = inv.property_id
       JOIN organizations o ON o.id = inv.organization_id
       WHERE inv.id = $1 AND inv.organization_id = $2`,
      [id, user.organizationId],
    );
    if (!inv) throw new NotFoundException('Invoice not found');
    assertSinglePropertyAccess(user, inv.property_id);

    const items = await this.db.query(`SELECT * FROM invoice_items WHERE invoice_id = $1`, [id]);
    const refunds = await this.db.query(`SELECT * FROM refunds WHERE invoice_id = $1 ORDER BY created_at DESC`, [id]);
    return { invoice: inv, items: items.rows, refunds: refunds.rows };
  }

  @Post('invoices/:id/refund')
  @RequirePermissions('pos:refund')
  async refundInvoice(
    @CurrentUser() user: AuthUserContext,
    @Param('id') id: string,
    @Body() body: { amount: number; method?: string; reason: string },
  ) {
    if (!body.amount || !body.reason) {
      throw new BadRequestException('amount and reason are required for refund');
    }
    const result = await this.db.transaction(async (tx) => {
      const inv = await tx.queryOne<any>(
        `SELECT * FROM invoices WHERE id = $1 AND organization_id = $2 FOR UPDATE`,
        [id, user.organizationId],
      );
      if (!inv) throw new NotFoundException('Invoice not found');
      assertSinglePropertyAccess(user, inv.property_id);

      const reqPaise = toPaise(body.amount);
      const check = validateRefundAmount(toPaise(inv.paid_amount), toPaise(inv.refunded_amount), reqPaise);
      if (!check.valid) {
        throw new BadRequestException(
          `Refund exceeds refundable amount (max: INR ${formatMoney(check.maxRefundablePaise)})`,
        );
      }

      const refund = await tx.queryOne<any>(
        `INSERT INTO refunds (organization_id, property_id, invoice_id, reservation_id, amount, refund_method, reason, processed_by)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8) RETURNING *`,
        [
          user.organizationId,
          inv.property_id,
          inv.id,
          inv.reservation_id,
          formatMoney(reqPaise),
          body.method || 'upi',
          body.reason,
          user.userId,
        ],
      );

      const newRefunded = toPaise(inv.refunded_amount) + reqPaise;
      const newStatus = newRefunded >= toPaise(inv.paid_amount) ? 'refunded' : inv.status;
      await tx.query(`UPDATE invoices SET refunded_amount = $1, status = $2 WHERE id = $3`, [
        formatMoney(newRefunded),
        newStatus,
        inv.id,
      ]);
      return refund;
    });

    await this.audit.log({
      organizationId: user.organizationId,
      propertyId: result.property_id,
      userId: user.userId,
      action: 'refund',
      module: 'pos',
      recordId: id,
      newValue: { amount: result.amount, reason: body.reason },
    });
    return { refund: result };
  }
}
