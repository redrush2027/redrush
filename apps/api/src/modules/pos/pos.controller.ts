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
      `SELECT t.*,
              po.order_number AS active_order_number,
              po.total_amount AS active_order_total,
              po.payment_status AS active_order_payment_status,
              po.guest_id AS active_order_guest_id,
              po.reservation_id AS active_order_reservation_id,
              g.full_name AS active_order_guest_name
       FROM tables t
       LEFT JOIN pos_orders po ON po.id = t.active_order_id AND po.status = 'open'
       LEFT JOIN guests g ON g.id = po.guest_id
       WHERE t.organization_id = $1 AND t.property_id = ANY($2::uuid[])
       ORDER BY t.table_number`,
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

      // Auto-resolve reservationId, guestId, and roomId for seamless POS <-> KDS <-> PMS linkage
      let resolvedReservationId = body.reservationId || null;
      let resolvedGuestId = body.guestId || null;
      let resolvedRoomId = body.roomId || null;

      if (resolvedReservationId) {
        const resInfo = await tx.queryOne<{ guest_id: string; room_id: string | null }>(
          `SELECT r.guest_id,
                  (SELECT rr.room_id FROM reservation_rooms rr WHERE rr.reservation_id = r.id LIMIT 1) AS room_id
           FROM reservations r
           WHERE r.id = $1 AND r.organization_id = $2`,
          [resolvedReservationId, user.organizationId],
        );
        if (resInfo) {
          if (!resolvedGuestId) resolvedGuestId = resInfo.guest_id;
          if (!resolvedRoomId && resInfo.room_id) resolvedRoomId = resInfo.room_id;
        }
      } else if (resolvedRoomId) {
        const activeByRoom = await tx.queryOne<{ id: string; guest_id: string }>(
          `SELECT r.id, r.guest_id
           FROM reservations r
           JOIN reservation_rooms rr ON rr.reservation_id = r.id
           WHERE rr.room_id = $1 AND r.property_id = $2 AND r.status = 'checked_in'
           LIMIT 1`,
          [resolvedRoomId, propertyId],
        );
        if (activeByRoom) {
          resolvedReservationId = activeByRoom.id;
          if (!resolvedGuestId) resolvedGuestId = activeByRoom.guest_id;
        }
      }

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
          resolvedGuestId,
          resolvedReservationId,
          resolvedRoomId,
          formatMoney(totals.subtotalPaise),
          formatMoney(totals.discountPaise),
          formatMoney(totals.taxPaise),
          formatMoney(totals.serviceChargePaise),
          formatMoney(totals.grandTotalPaise),
          body.notes || null,
          user.userId,
        ],
      );

      const kotByStation = new Map<string, Array<{ name: string; quantity: number; notes?: string }>>();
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
          const station = (ri.product.station || 'Main Kitchen').trim();
          if (!kotByStation.has(station)) kotByStation.set(station, []);
          kotByStation.get(station)!.push({ name: ri.product.name, quantity: ri.quantity, notes: ri.notes });
        }

        // Atomic inventory consumption if linked directly to an inventory item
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

        // Atomic Recipe / BOM ingredient consumption from Store Inventory
        const recipeRows = await tx.query<any>(
          `SELECT inventory_item_id, quantity_required FROM product_recipes
           WHERE organization_id = $1 AND product_id = $2`,
          [user.organizationId, ri.product.id],
        );
        for (const rec of recipeRows.rows) {
          const deductQty = Number(rec.quantity_required) * ri.quantity;
          if (deductQty <= 0) continue;
          const inv = await tx.queryOne<any>(
            `SELECT * FROM inventory_items WHERE id = $1 FOR UPDATE`,
            [rec.inventory_item_id],
          );
          if (inv) {
            const newStock = Math.max(0, Number((Number(inv.current_stock) - deductQty).toFixed(3)));
            await tx.query(`UPDATE inventory_items SET current_stock = $1, updated_at = NOW() WHERE id = $2`, [
              newStock,
              inv.id,
            ]);
            await tx.query(
              `INSERT INTO inventory_transactions
               (organization_id, property_id, item_id, location_id, transaction_type, quantity_delta, balance_after, unit_cost, reference_type, reference_id, notes, created_by)
               VALUES ($1,$2,$3,$4,'consumption',$5,$6,$7,'pos_recipe',$8,$9,$10)`,
              [
                user.organizationId,
                inv.property_id,
                inv.id,
                inv.location_id,
                -deductQty,
                newStock,
                inv.purchase_price,
                orderRow.id,
                `Recipe BOM: ${ri.quantity}x ${ri.product.name} (${orderNumber})`,
                user.userId,
              ],
            );
          }
        }
      }

      // Auto-create station-routed KOT tickets if any kitchen/bar items exist
      const kotOrders: any[] = [];
      if (kotByStation.size > 0) {
        let tableLabel: string | null = null;
        let roomLabel: string | null = null;
        let guestName: string | null = body.customerName?.trim() || null;
        if (body.tableId) {
          const t = await tx.queryOne<{ table_number: string }>(`SELECT table_number FROM tables WHERE id = $1`, [body.tableId]);
          tableLabel = t?.table_number || null;
        }
        if (resolvedRoomId) {
          const r = await tx.queryOne<{ room_number: string }>(`SELECT room_number FROM rooms WHERE id = $1`, [resolvedRoomId]);
          roomLabel = r?.room_number || null;
        }
        if (resolvedGuestId) {
          const g = await tx.queryOne<{ full_name: string }>(`SELECT full_name FROM guests WHERE id = $1`, [resolvedGuestId]);
          if (g) guestName = g.full_name;
        }
        for (const [station, stationItems] of kotByStation.entries()) {
          const kotRow = await tx.queryOne<any>(
            `INSERT INTO kot_orders
             (organization_id, property_id, pos_order_id, outlet_id, kot_number, station, table_label, room_label, guest_name, status, notes)
             VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,'new',$10) RETURNING *`,
            [
              user.organizationId,
              propertyId,
              orderRow.id,
              outlet.id,
              generateCode('KOT'),
              station,
              tableLabel,
              roomLabel,
              guestName,
              body.notes || null,
            ],
          );
          for (const ki of stationItems) {
            await tx.query(
              `INSERT INTO kot_order_items (kot_order_id, product_name, quantity, special_instructions)
               VALUES ($1,$2,$3,$4)`,
              [kotRow.id, ki.name, ki.quantity, ki.notes || null],
            );
          }
          kotOrders.push(kotRow);
        }
      }
      const kotOrder = kotOrders[0] || null;

      // Generate POS Invoice
      const propRow = await tx.queryOne<{ invoice_counter: number }>(
        `UPDATE properties SET invoice_counter = invoice_counter + 1 WHERE id = $1 RETURNING invoice_counter`,
        [propertyId],
      );
      const invoiceNumber = `${outlet.invoice_prefix}-POS-${propRow!.invoice_counter}`;
      let customerName = body.customerName?.trim() || 'Walk-in Guest';
      if (resolvedGuestId) {
        const g = await tx.queryOne<{ full_name: string }>(`SELECT full_name FROM guests WHERE id = $1`, [resolvedGuestId]);
        if (g) customerName = g.full_name;
      } else if (resolvedReservationId && !body.customerName?.trim()) {
        const rg = await tx.queryOne<{ full_name: string }>(
          `SELECT g.full_name FROM reservations r JOIN guests g ON g.id = r.guest_id WHERE r.id = $1`,
          [resolvedReservationId],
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
          resolvedReservationId,
          resolvedGuestId,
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

      // Room-charge integration: post to active guest folio & sync reservation balance
      let folioPosted = false;
      const hasRoomChargePayment = body.postToRoomFolio || body.payments?.some((p) => p.method === 'room_charge');
      if (hasRoomChargePayment) {
        if (!resolvedReservationId) {
          throw new BadRequestException('An active reservationId is required to post a Room Charge');
        }
        const activeStay = await tx.queryOne<any>(
          `SELECT r.*, gf.id AS folio_id, gf.total_charges, gf.total_payments
           FROM reservations r
           JOIN guest_folios gf ON gf.reservation_id = r.id
           WHERE r.id = $1 AND r.property_id = $2 AND r.status = 'checked_in' AND gf.status = 'open'
           FOR UPDATE`,
          [resolvedReservationId, propertyId],
        );
        if (!activeStay) {
          throw new BadRequestException('No active checked-in stay/folio found at this property for room charge');
        }
        const chargeType = outlet.outlet_type === 'activity_counter' ? 'pos_activity' : 'pos_restaurant';
        const folioBucket = outlet.outlet_type === 'activity_counter' ? 'activities' : 'primary';
        await tx.query(
          `INSERT INTO folio_charges
           (organization_id, property_id, folio_id, charge_type, folio_bucket, reference_id, description, quantity, unit_price, tax_amount, total_amount, posted_by)
           VALUES ($1,$2,$3,$4,$5,$6,$7,1,$8,$9,$10,$11)`,
          [
            user.organizationId,
            propertyId,
            activeStay.folio_id,
            chargeType,
            folioBucket,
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
          `UPDATE reservations SET balance_due = $1, updated_at = NOW() WHERE id = $2`,
          [formatMoney(newFolioBalance), activeStay.id],
        );
        await tx.query(
          `UPDATE pos_orders SET payment_status = 'paid', paid_amount = $1, status = 'completed', folio_id = $2, updated_at = NOW() WHERE id = $3`,
          [formatMoney(totals.grandTotalPaise), activeStay.folio_id, orderRow.id],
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

          // Cashless Guest Wallet debit + loyalty points accrual
          if (p.method === 'wallet') {
            if (!resolvedGuestId) {
              throw new BadRequestException('A linked guest or in-house stay is required for Wallet payment');
            }
            const w = await tx.queryOne<any>(
              `SELECT * FROM guest_wallets WHERE guest_id = $1 AND organization_id = $2 FOR UPDATE`,
              [resolvedGuestId, user.organizationId],
            );
            if (!w || toPaise(w.wallet_balance) < amtPaise) {
              throw new BadRequestException(`Insufficient guest wallet balance (available: INR ${w?.wallet_balance ?? '0.00'})`);
            }
            const nextBalancePaise = toPaise(w.wallet_balance) - amtPaise;
            const pointsEarned = Math.floor(amtPaise / 10000);
            const nextPoints = Number(w.loyalty_points) + pointsEarned;
            const nextTier = nextPoints >= 500 ? 'platinum' : nextPoints >= 200 ? 'gold' : 'silver';
            await tx.query(
              `UPDATE guest_wallets SET wallet_balance = $1, loyalty_points = $2, tier = $3, updated_at = NOW() WHERE id = $4`,
              [formatMoney(nextBalancePaise), nextPoints, nextTier, w.id],
            );
            await tx.query(
              `INSERT INTO wallet_transactions
               (organization_id, property_id, wallet_id, transaction_type, amount_delta, points_delta, balance_after, notes, created_by)
               VALUES ($1,$2,$3,'spend_pos',$4,$5,$6,$7,$8)`,
              [
                user.organizationId,
                propertyId,
                w.id,
                formatMoney(-amtPaise),
                pointsEarned,
                formatMoney(nextBalancePaise),
                `POS Order ${orderNumber}`,
                user.userId,
              ],
            );
          }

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
              resolvedGuestId,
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

      const finalOrder = await tx.queryOne<any>(`SELECT * FROM pos_orders WHERE id = $1`, [orderRow.id]);
      // Restaurant Table Live State Sync: occupy table if tab remains open, release if completed
      if (body.tableId) {
        if (finalOrder.status === 'open') {
          await tx.query(
            `UPDATE tables SET status = 'occupied', active_order_id = $1 WHERE id = $2 AND organization_id = $3`,
            [finalOrder.id, body.tableId, user.organizationId],
          );
        } else {
          await tx.query(
            `UPDATE tables SET status = 'available', active_order_id = NULL WHERE id = $1 AND organization_id = $2`,
            [body.tableId, user.organizationId],
          );
        }
      }

      const finalInvoice = await tx.queryOne(`SELECT * FROM invoices WHERE id = $1`, [invoice.id]);
      return { order: finalOrder, invoice: finalInvoice, kot: kotOrder, kots: kotOrders, folioPosted };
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
    if (result.folioPosted) {
      this.events.emit({
        organizationId: user.organizationId,
        propertyId,
        type: 'booking',
        action: 'folio_charged',
      });
    }
    return result;
  }

  // Restaurant POS Running Tab: Add items to an open order & fire incremental KOT
  @Post('orders/:id/items')
  @RequirePermissions('pos:create')
  async addItemsToOpenOrder(
    @CurrentUser() user: AuthUserContext,
    @Param('id') id: string,
    @Body() body: { items: Array<{ productId: string; quantity: number; notes?: string }> },
  ) {
    if (!body.items || body.items.length === 0) {
      throw new BadRequestException('At least one item is required');
    }

    const result = await this.db.transaction(async (tx) => {
      const order = await tx.queryOne<any>(
        `SELECT po.*, o.name AS outlet_name, o.service_charge_percent
         FROM pos_orders po JOIN outlets o ON o.id = po.outlet_id
         WHERE po.id = $1 AND po.organization_id = $2 FOR UPDATE`,
        [id, user.organizationId],
      );
      if (!order) throw new NotFoundException('POS order not found');
      assertSinglePropertyAccess(user, order.property_id);
      if (order.status !== 'open') {
        throw new BadRequestException(`Cannot add items to order in status: ${order.status}`);
      }

      const invoice = await tx.queryOne<any>(`SELECT * FROM invoices WHERE pos_order_id = $1 FOR UPDATE`, [order.id]);
      const kotByStation = new Map<string, Array<{ name: string; quantity: number; notes?: string }>>();

      for (const item of body.items) {
        const prod = await tx.queryOne<any>(
          `SELECT * FROM products WHERE id = $1 AND property_id = $2 AND organization_id = $3`,
          [item.productId, order.property_id, user.organizationId],
        );
        if (!prod) throw new NotFoundException(`Product ${item.productId} not found`);
        const calc = calculateLineItem({
          quantity: item.quantity,
          unitPrice: prod.selling_price,
          taxRatePercent: Number(prod.tax_rate_percent || 5),
        });

        await tx.query(
          `INSERT INTO pos_order_items
           (pos_order_id, product_id, product_name, quantity, unit_price, tax_rate_percent, tax_amount, total_amount, notes)
           VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9)`,
          [
            order.id,
            prod.id,
            prod.name,
            item.quantity,
            prod.selling_price,
            prod.tax_rate_percent,
            formatMoney(calc.taxPaise),
            formatMoney(calc.totalPaise),
            item.notes || null,
          ],
        );

        if (invoice) {
          await tx.query(
            `INSERT INTO invoice_items (invoice_id, description, quantity, unit_price, tax_rate_percent, tax_amount, total_amount)
             VALUES ($1,$2,$3,$4,$5,$6,$7)`,
            [invoice.id, prod.name, item.quantity, prod.selling_price, prod.tax_rate_percent, formatMoney(calc.taxPaise), formatMoney(calc.totalPaise)],
          );
        }

        if (prod.requires_kot) {
          const station = (prod.station || 'Main Kitchen').trim();
          if (!kotByStation.has(station)) kotByStation.set(station, []);
          kotByStation.get(station)!.push({ name: prod.name, quantity: item.quantity, notes: item.notes });
        }

        if (prod.inventory_item_id) {
          const inv = await tx.queryOne<any>(`SELECT * FROM inventory_items WHERE id = $1 FOR UPDATE`, [prod.inventory_item_id]);
          if (inv) {
            const newStock = Math.max(0, Number(inv.current_stock) - item.quantity);
            await tx.query(`UPDATE inventory_items SET current_stock = $1, updated_at = NOW() WHERE id = $2`, [newStock, inv.id]);
            await tx.query(
              `INSERT INTO inventory_transactions
               (organization_id, property_id, item_id, location_id, transaction_type, quantity_delta, balance_after, unit_cost, reference_type, reference_id, notes, created_by)
               VALUES ($1,$2,$3,$4,'consumption',$5,$6,$7,'pos_order',$8,$9,$10)`,
              [user.organizationId, order.property_id, inv.id, inv.location_id, -item.quantity, newStock, inv.purchase_price, order.id, `POS Add-on ${order.order_number}`, user.userId],
            );
          }
        }
      }

      // Recalculate totals across all items on the open tab
      const allItems = await tx.query<any>(`SELECT * FROM pos_order_items WHERE pos_order_id = $1`, [order.id]);
      const totals = calculateInvoiceTotals(
        allItems.rows.map((it) => ({
          quantity: Number(it.quantity),
          unitPrice: it.unit_price,
          taxRatePercent: Number(it.tax_rate_percent || 5),
        })),
        Number(order.discount_amount || 0),
        Number(order.service_charge_percent || 0),
      );

      const paidPaise = toPaise(order.paid_amount);
      const balancePaise = Math.max(0, totals.grandTotalPaise - paidPaise);
      const updatedOrder = await tx.queryOne<any>(
        `UPDATE pos_orders
         SET subtotal_amount = $1, tax_amount = $2, service_charge_amount = $3, total_amount = $4, updated_at = NOW()
         WHERE id = $5 RETURNING *`,
        [
          formatMoney(totals.subtotalPaise),
          formatMoney(totals.taxPaise),
          formatMoney(totals.serviceChargePaise),
          formatMoney(totals.grandTotalPaise),
          order.id,
        ],
      );

      if (invoice) {
        await tx.query(
          `UPDATE invoices
           SET subtotal_amount = $1, cgst_amount = $2, sgst_amount = $3, tax_amount = $4,
               service_charge_amount = $5, total_amount = $6, balance_due = $7
           WHERE id = $8`,
          [
            formatMoney(totals.subtotalPaise),
            formatMoney(totals.cgstPaise),
            formatMoney(totals.sgstPaise),
            formatMoney(totals.taxPaise),
            formatMoney(totals.serviceChargePaise),
            formatMoney(totals.grandTotalPaise),
            formatMoney(balancePaise),
            invoice.id,
          ],
        );
      }

      // Fire incremental KOT for newly added kitchen items
      const kots: any[] = [];
      if (kotByStation.size > 0) {
        let tableLabel: string | null = null;
        let roomLabel: string | null = null;
        let guestName: string | null = null;
        if (order.table_id) {
          const t = await tx.queryOne<{ table_number: string }>(`SELECT table_number FROM tables WHERE id = $1`, [order.table_id]);
          tableLabel = t?.table_number || null;
        }
        if (order.room_id) {
          const r = await tx.queryOne<{ room_number: string }>(`SELECT room_number FROM rooms WHERE id = $1`, [order.room_id]);
          roomLabel = r?.room_number || null;
        }
        if (order.guest_id) {
          const g = await tx.queryOne<{ full_name: string }>(`SELECT full_name FROM guests WHERE id = $1`, [order.guest_id]);
          guestName = g?.full_name || null;
        }
        for (const [station, stationItems] of kotByStation.entries()) {
          const kotRow = await tx.queryOne<any>(
            `INSERT INTO kot_orders
             (organization_id, property_id, pos_order_id, outlet_id, kot_number, station, table_label, room_label, guest_name, status, notes)
             VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,'new','Add-on items to open tab') RETURNING *`,
            [user.organizationId, order.property_id, order.id, order.outlet_id, generateCode('KOT'), station, tableLabel, roomLabel, guestName],
          );
          for (const ki of stationItems) {
            await tx.query(
              `INSERT INTO kot_order_items (kot_order_id, product_name, quantity, special_instructions) VALUES ($1,$2,$3,$4)`,
              [kotRow.id, ki.name, ki.quantity, ki.notes || null],
            );
          }
          kots.push(kotRow);
        }
      }

      return { order: updatedOrder, kot: kots[0] || null, kots, propertyId: order.property_id };
    });

    this.events.emit({ organizationId: user.organizationId, propertyId: result.propertyId, type: result.kot ? 'kot' : 'pos', action: 'items_added' });
    return { order: result.order, kot: result.kot, kots: result.kots };
  }

  // Restaurant POS Running Tab: Settle open order (Direct / Split Payment / Wallet / Post to PMS Room Folio) & free table
  @Post('orders/:id/settle')
  @RequirePermissions('pos:create')
  async settleOpenOrder(
    @CurrentUser() user: AuthUserContext,
    @Param('id') id: string,
    @Body()
    body: {
      payments?: Array<{ amount: number; method: string; notes?: string }>;
      postToRoomFolio?: boolean;
      reservationId?: string;
    },
  ) {
    const result = await this.db.transaction(async (tx) => {
      const order = await tx.queryOne<any>(
        `SELECT po.*, o.name AS outlet_name, o.outlet_type
         FROM pos_orders po JOIN outlets o ON o.id = po.outlet_id
         WHERE po.id = $1 AND po.organization_id = $2 FOR UPDATE`,
        [id, user.organizationId],
      );
      if (!order) throw new NotFoundException('POS order not found');
      assertSinglePropertyAccess(user, order.property_id);
      if (order.status === 'completed') {
        throw new BadRequestException('Order is already settled');
      }

      const invoice = await tx.queryOne<any>(`SELECT * FROM invoices WHERE pos_order_id = $1 FOR UPDATE`, [order.id]);
      const totalPaise = toPaise(order.total_amount);
      const alreadyPaidPaise = toPaise(order.paid_amount);
      const remainingToSettlePaise = Math.max(0, totalPaise - alreadyPaidPaise);
      const resolvedReservationId = body.reservationId || order.reservation_id || null;
      const isRoomCharge = body.postToRoomFolio || body.payments?.some((p) => p.method === 'room_charge');

      let folioPosted = false;
      if (isRoomCharge) {
        if (!resolvedReservationId) {
          throw new BadRequestException('An active reservationId is required to post this table bill to a Room Folio');
        }
        const activeStay = await tx.queryOne<any>(
          `SELECT r.*, gf.id AS folio_id, gf.total_charges, gf.total_payments
           FROM reservations r
           JOIN guest_folios gf ON gf.reservation_id = r.id
           WHERE r.id = $1 AND r.property_id = $2 AND r.status = 'checked_in' AND gf.status = 'open'
           FOR UPDATE`,
          [resolvedReservationId, order.property_id],
        );
        if (!activeStay) {
          throw new BadRequestException('No active checked-in stay/folio found at this property');
        }
        const chargeType = order.outlet_type === 'activity_counter' ? 'pos_activity' : 'pos_restaurant';
        const folioBucket = order.outlet_type === 'activity_counter' ? 'activities' : 'primary';
        const taxPaise = toPaise(order.tax_amount);
        await tx.query(
          `INSERT INTO folio_charges
           (organization_id, property_id, folio_id, charge_type, folio_bucket, reference_id, description, quantity, unit_price, tax_amount, total_amount, posted_by)
           VALUES ($1,$2,$3,$4,$5,$6,$7,1,$8,$9,$10,$11)`,
          [
            user.organizationId,
            order.property_id,
            activeStay.folio_id,
            chargeType,
            folioBucket,
            order.id,
            `${order.outlet_name} — Tab ${order.order_number}`,
            formatMoney(Math.max(0, remainingToSettlePaise - taxPaise)),
            formatMoney(taxPaise),
            formatMoney(remainingToSettlePaise),
            user.userId,
          ],
        );
        const newFolioCharges = toPaise(activeStay.total_charges) + remainingToSettlePaise;
        const newFolioBalance = Math.max(0, newFolioCharges - toPaise(activeStay.total_payments));
        await tx.query(
          `UPDATE guest_folios SET total_charges = $1, balance_due = $2, updated_at = NOW() WHERE id = $3`,
          [formatMoney(newFolioCharges), formatMoney(newFolioBalance), activeStay.folio_id],
        );
        await tx.query(
          `UPDATE reservations SET balance_due = $1, updated_at = NOW() WHERE id = $2`,
          [formatMoney(newFolioBalance), activeStay.id],
        );
        await tx.query(
          `UPDATE pos_orders SET reservation_id = $1, guest_id = COALESCE(guest_id, $2), folio_id = $3,
           paid_amount = total_amount, payment_status = 'paid', status = 'completed', updated_at = NOW() WHERE id = $4`,
          [activeStay.id, activeStay.guest_id, activeStay.folio_id, order.id],
        );
        if (invoice) {
          await tx.query(
            `UPDATE invoices SET reservation_id = $1, guest_id = COALESCE(guest_id, $2),
             paid_amount = total_amount, balance_due = 0.00, status = 'paid' WHERE id = $3`,
            [activeStay.id, activeStay.guest_id, invoice.id],
          );
        }
        folioPosted = true;
      } else {
        const paymentsList = body.payments && body.payments.length > 0
          ? body.payments
          : [{ amount: Number(formatMoney(remainingToSettlePaise)), method: 'upi' }];
        let addedPaidPaise = 0;
        for (const p of paymentsList) {
          const amtPaise = toPaise(p.amount);
          if (amtPaise <= 0) continue;
          addedPaidPaise += amtPaise;
          const pay = await tx.queryOne<{ id: string }>(
            `INSERT INTO payments
             (organization_id, property_id, payment_reference, invoice_id, pos_order_id, guest_id, amount, payment_method, status, notes, recorded_by)
             VALUES ($1,$2,$3,$4,$5,$6,$7,$8,'paid',$9,$10) RETURNING id`,
            [
              user.organizationId,
              order.property_id,
              generateCode('PAY'),
              invoice?.id || null,
              order.id,
              order.guest_id,
              formatMoney(amtPaise),
              p.method,
              p.notes || `Tab Settlement ${order.order_number}`,
              user.userId,
            ],
          );
          if (invoice) {
            await tx.query(
              `INSERT INTO payment_allocations (payment_id, invoice_id, allocated_amount) VALUES ($1,$2,$3)`,
              [pay!.id, invoice.id, formatMoney(amtPaise)],
            );
          }
        }
        const totalPaidNow = alreadyPaidPaise + addedPaidPaise;
        const balNow = Math.max(0, totalPaise - totalPaidNow);
        const payStatus = balNow === 0 ? 'paid' : 'partially_paid';
        await tx.query(
          `UPDATE pos_orders SET paid_amount = $1, payment_status = $2, status = $3, updated_at = NOW() WHERE id = $4`,
          [formatMoney(totalPaidNow), payStatus, balNow === 0 ? 'completed' : 'open', order.id],
        );
        if (invoice) {
          await tx.query(
            `UPDATE invoices SET paid_amount = $1, balance_due = $2, status = $3 WHERE id = $4`,
            [formatMoney(totalPaidNow), formatMoney(balNow), balNow === 0 ? 'paid' : 'partially_paid', invoice.id],
          );
        }
      }

      const finalOrder = await tx.queryOne<any>(`SELECT * FROM pos_orders WHERE id = $1`, [order.id]);
      if (order.table_id && finalOrder.status === 'completed') {
        await tx.query(
          `UPDATE tables SET status = 'available', active_order_id = NULL WHERE id = $1 AND organization_id = $2`,
          [order.table_id, user.organizationId],
        );
      }
      const finalInvoice = invoice ? await tx.queryOne(`SELECT * FROM invoices WHERE id = $1`, [invoice.id]) : null;
      return { order: finalOrder, invoice: finalInvoice, folioPosted, propertyId: order.property_id };
    });

    this.events.emit({ organizationId: user.organizationId, propertyId: result.propertyId, type: 'pos', action: 'order_settled' });
    if (result.folioPosted) {
      this.events.emit({ organizationId: user.organizationId, propertyId: result.propertyId, type: 'booking', action: 'folio_charged' });
    }
    return { order: result.order, invoice: result.invoice, folioPosted: result.folioPosted };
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

      // If this POS invoice was posted to an open PMS guest folio, post an offsetting credit adjustment
      if (inv.pos_order_id && inv.reservation_id) {
        const linkedOrder = await tx.queryOne<any>(`SELECT folio_id FROM pos_orders WHERE id = $1`, [inv.pos_order_id]);
        if (linkedOrder?.folio_id) {
          const openFolio = await tx.queryOne<any>(
            `SELECT * FROM guest_folios WHERE id = $1 AND status = 'open' FOR UPDATE`,
            [linkedOrder.folio_id],
          );
          if (openFolio) {
            await tx.query(
              `INSERT INTO folio_charges
               (organization_id, property_id, folio_id, charge_type, reference_id, description, quantity, unit_price, tax_amount, total_amount, posted_by)
               VALUES ($1,$2,$3,'adjustment',$4,$5,1,$6,0.00,$6,$7)`,
              [
                user.organizationId,
                inv.property_id,
                openFolio.id,
                refund.id,
                `POS Refund Credit (${inv.invoice_number}): ${body.reason}`,
                formatMoney(-reqPaise),
                user.userId,
              ],
            );
            const nextCharges = Math.max(0, toPaise(openFolio.total_charges) - reqPaise);
            const nextBal = Math.max(0, nextCharges - toPaise(openFolio.total_payments));
            await tx.query(
              `UPDATE guest_folios SET total_charges = $1, balance_due = $2, updated_at = NOW() WHERE id = $3`,
              [formatMoney(nextCharges), formatMoney(nextBal), openFolio.id],
            );
            await tx.query(
              `UPDATE reservations SET balance_due = $1, updated_at = NOW() WHERE id = $2`,
              [formatMoney(nextBal), inv.reservation_id],
            );
          }
        }
      }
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

  // ============================================================================
  // CASHIER SHIFTS & CASH DRAWER MANAGEMENT
  // ============================================================================
  private async computeShiftLiveTotals(shift: any) {
    const endBound = shift.closed_at || new Date().toISOString();
    const [payRows, movRows] = await Promise.all([
      this.db.query<{ payment_method: string; total: string }>(
        `SELECT payment_method, COALESCE(SUM(amount), 0) AS total
         FROM payments
         WHERE organization_id = $1 AND property_id = $2 AND status = 'paid'
           AND paid_at >= $3::timestamptz AND paid_at <= $4::timestamptz
           AND recorded_by = $5
         GROUP BY payment_method`,
        [shift.organization_id, shift.property_id, shift.opened_at, endBound, shift.cashier_id],
      ),
      this.db.query<any>(
        `SELECT * FROM cash_drawer_movements WHERE shift_id = $1 ORDER BY created_at DESC`,
        [shift.id],
      ),
    ]);

    const byMethod = new Map(payRows.rows.map((r) => [r.payment_method, toPaise(r.total)]));
    const cashSalesPaise = byMethod.get('cash') || 0;
    const upiSalesPaise = byMethod.get('upi') || 0;
    const cardSalesPaise = byMethod.get('card') || 0;
    const bankSalesPaise = byMethod.get('bank_transfer') || 0;

    let cashInPaise = 0;
    let cashOutPaise = 0;
    for (const m of movRows.rows) {
      if (m.movement_type === 'cash_in') cashInPaise += toPaise(m.amount);
      else cashOutPaise += toPaise(m.amount);
    }

    const expectedCashPaise = Math.max(0, toPaise(shift.opening_float) + cashSalesPaise + cashInPaise - cashOutPaise);

    return {
      cashSalesPaise,
      upiSalesPaise,
      cardSalesPaise,
      bankSalesPaise,
      cashInPaise,
      cashOutPaise,
      expectedCashPaise,
      movements: movRows.rows,
    };
  }

  @Get('shifts')
  @RequirePermissions('pos:view')
  async listCashierShifts(@CurrentUser() user: AuthUserContext, @Query('propertyId') propertyId?: string) {
    const pids = resolveScopedPropertyIds(user, propertyId);
    const rows = await this.db.query<any>(
      `SELECT cs.*, p.name AS property_name, o.name AS outlet_name,
              COALESCE(up.full_name, u.email) AS cashier_name
       FROM cashier_shifts cs
       JOIN properties p ON p.id = cs.property_id
       LEFT JOIN outlets o ON o.id = cs.outlet_id
       JOIN users u ON u.id = cs.cashier_id
       LEFT JOIN user_profiles up ON up.user_id = u.id
       WHERE cs.organization_id = $1 AND cs.property_id = ANY($2::uuid[])
       ORDER BY cs.opened_at DESC LIMIT 30`,
      [user.organizationId, pids],
    );

    const openShift = rows.rows.find((s) => s.status === 'open' && s.cashier_id === user.userId)
      || rows.rows.find((s) => s.status === 'open')
      || null;

    let activeShiftDetail: any = null;
    if (openShift) {
      const live = await this.computeShiftLiveTotals(openShift);
      activeShiftDetail = {
        ...openShift,
        live: {
          cashSales: formatMoney(live.cashSalesPaise),
          upiSales: formatMoney(live.upiSalesPaise),
          cardSales: formatMoney(live.cardSalesPaise),
          bankSales: formatMoney(live.bankSalesPaise),
          cashIn: formatMoney(live.cashInPaise),
          cashOut: formatMoney(live.cashOutPaise),
          expectedCash: formatMoney(live.expectedCashPaise),
        },
        movements: live.movements,
      };
    }

    return { activeShift: activeShiftDetail, shifts: rows.rows };
  }

  @Post('shifts/open')
  @RequirePermissions('pos:create')
  async openCashierShift(
    @CurrentUser() user: AuthUserContext,
    @Body() body: { propertyId: string; outletId?: string; openingFloat?: number; openingNotes?: string },
  ) {
    const propertyId = assertSinglePropertyAccess(user, body.propertyId);
    const existing = await this.db.queryOne(
      `SELECT id, shift_code FROM cashier_shifts
       WHERE organization_id = $1 AND property_id = $2 AND cashier_id = $3 AND status = 'open'`,
      [user.organizationId, propertyId, user.userId],
    );
    if (existing) {
      throw new BadRequestException(`You already have an open shift (${existing.shift_code}) at this property. Close it first.`);
    }

    const floatPaise = toPaise(body.openingFloat || 0);
    const shift = await this.db.queryOne<any>(
      `INSERT INTO cashier_shifts
       (organization_id, property_id, outlet_id, cashier_id, shift_code, status, opening_float, expected_cash, opening_notes)
       VALUES ($1,$2,$3,$4,$5,'open',$6,$6,$7) RETURNING *`,
      [
        user.organizationId,
        propertyId,
        body.outletId || null,
        user.userId,
        generateCode('SHF'),
        formatMoney(floatPaise),
        body.openingNotes || null,
      ],
    );

    await this.audit.log({
      organizationId: user.organizationId,
      propertyId,
      userId: user.userId,
      action: 'shift_open',
      module: 'pos',
      recordId: shift.id,
      newValue: { shiftCode: shift.shift_code, openingFloat: shift.opening_float },
    });
    return { shift };
  }

  @Post('shifts/:id/movement')
  @RequirePermissions('pos:create')
  async recordDrawerMovement(
    @CurrentUser() user: AuthUserContext,
    @Param('id') id: string,
    @Body() body: { movementType: 'cash_in' | 'cash_out' | 'petty_cash' | 'safe_drop'; amount: number; reason: string },
  ) {
    const allowed = ['cash_in', 'cash_out', 'petty_cash', 'safe_drop'];
    if (!allowed.includes(body.movementType) || !body.amount || Number(body.amount) <= 0 || !body.reason?.trim()) {
      throw new BadRequestException('Valid movementType, positive amount, and reason are required');
    }

    const shift = await this.db.queryOne<any>(
      `SELECT * FROM cashier_shifts WHERE id = $1 AND organization_id = $2`,
      [id, user.organizationId],
    );
    if (!shift) throw new NotFoundException('Cashier shift not found');
    assertSinglePropertyAccess(user, shift.property_id);
    if (shift.status !== 'open') throw new BadRequestException('Cannot record drawer movement on a closed shift');

    const amtPaise = toPaise(body.amount);
    const movement = await this.db.queryOne(
      `INSERT INTO cash_drawer_movements (organization_id, property_id, shift_id, movement_type, amount, reason, recorded_by)
       VALUES ($1,$2,$3,$4,$5,$6,$7) RETURNING *`,
      [user.organizationId, shift.property_id, id, body.movementType, formatMoney(amtPaise), body.reason.trim(), user.userId],
    );

    const live = await this.computeShiftLiveTotals(shift);
    await this.db.query(
      `UPDATE cashier_shifts SET cash_in_total = $1, cash_out_total = $2, expected_cash = $3 WHERE id = $4`,
      [formatMoney(live.cashInPaise), formatMoney(live.cashOutPaise), formatMoney(live.expectedCashPaise), id],
    );
    return { movement, expectedCash: formatMoney(live.expectedCashPaise) };
  }

  @Post('shifts/:id/close')
  @RequirePermissions('pos:create')
  async closeCashierShift(
    @CurrentUser() user: AuthUserContext,
    @Param('id') id: string,
    @Body() body: { actualCash: number; closingNotes?: string },
  ) {
    if (body.actualCash === undefined || Number(body.actualCash) < 0) {
      throw new BadRequestException('actualCash (physical cash drawer count) is required');
    }

    const shift = await this.db.queryOne<any>(
      `SELECT * FROM cashier_shifts WHERE id = $1 AND organization_id = $2`,
      [id, user.organizationId],
    );
    if (!shift) throw new NotFoundException('Cashier shift not found');
    assertSinglePropertyAccess(user, shift.property_id);
    if (shift.status !== 'open') throw new BadRequestException('Shift is already closed');

    const live = await this.computeShiftLiveTotals(shift);
    const actualPaise = toPaise(body.actualCash);
    const variancePaise = actualPaise - live.expectedCashPaise;

    const closed = await this.db.queryOne<any>(
      `UPDATE cashier_shifts
       SET status = 'closed',
           cash_sales_total = $1,
           upi_sales_total = $2,
           card_sales_total = $3,
           bank_sales_total = $4,
           cash_in_total = $5,
           cash_out_total = $6,
           expected_cash = $7,
           actual_cash = $8,
           variance = $9,
           closing_notes = $10,
           closed_at = NOW()
       WHERE id = $11 RETURNING *`,
      [
        formatMoney(live.cashSalesPaise),
        formatMoney(live.upiSalesPaise),
        formatMoney(live.cardSalesPaise),
        formatMoney(live.bankSalesPaise),
        formatMoney(live.cashInPaise),
        formatMoney(live.cashOutPaise),
        formatMoney(live.expectedCashPaise),
        formatMoney(actualPaise),
        formatMoney(variancePaise),
        body.closingNotes || null,
        id,
      ],
    );

    await this.audit.log({
      organizationId: user.organizationId,
      propertyId: shift.property_id,
      userId: user.userId,
      action: 'shift_close',
      module: 'pos',
      recordId: id,
      newValue: {
        shiftCode: closed.shift_code,
        expectedCash: closed.expected_cash,
        actualCash: closed.actual_cash,
        variance: closed.variance,
      },
    });
    return { shift: closed };
  }
}
