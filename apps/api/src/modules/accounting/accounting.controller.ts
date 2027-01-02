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
import { DatabaseService } from '../../core/database.service';
import { AuditService } from '../../core/audit.service';
import { generateCode } from '../../core/crypto.util';
import {
  JwtAuthGuard,
  PermissionsGuard,
  RequireAnyPermission,
  CurrentUser,
  AuthUserContext,
  resolveScopedPropertyIds,
  assertSinglePropertyAccess,
} from '../../core/auth.guard';
import { toPaise, formatMoney } from '@rentcot/shared';

const DEFAULT_ACCOUNTS = [
  { code: '1000', name: 'Cash in Hand', type: 'asset' },
  { code: '1010', name: 'Bank & UPI Settlement Account', type: 'asset' },
  { code: '1100', name: 'Accounts Receivable (Guest & B2B)', type: 'asset' },
  { code: '1200', name: 'Store & F&B Inventory Asset', type: 'asset' },
  { code: '2000', name: 'Accounts Payable (Vendor Bills)', type: 'liability' },
  { code: '2100', name: 'GST Output Tax Payable (CGST/SGST)', type: 'liability' },
  { code: '2110', name: 'GST Input Tax Credit (ITC)', type: 'asset' },
  { code: '3000', name: 'Owner Capital & Retained Earnings', type: 'equity' },
  { code: '4000', name: 'Room & Accommodation Revenue', type: 'revenue' },
  { code: '4100', name: 'Restaurant & POS Revenue', type: 'revenue' },
  { code: '4200', name: 'Adventure Park & Activity Revenue', type: 'revenue' },
  { code: '5000', name: 'Food, Beverage & Store COGS', type: 'expense' },
  { code: '5100', name: 'Utilities, Power & Water', type: 'expense' },
  { code: '5200', name: 'Staff Payroll & Wages', type: 'expense' },
  { code: '5300', name: 'OTA & B2B Channel Commissions', type: 'expense' },
  { code: '5400', name: 'Maintenance & General Operating Expenses', type: 'expense' },
];

@ApiTags('Accounting & Finance (P&L, Expenses, AR/AP, GST & Journals)')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard, PermissionsGuard)
@Controller('accounting')
export class AccountingController {
  constructor(
    private readonly db: DatabaseService,
    private readonly audit: AuditService,
  ) {}

  private async ensureDefaultAccounts(organizationId: string): Promise<void> {
    const cnt = await this.db.queryOne<{ cnt: number }>(
      `SELECT COUNT(*)::int AS cnt FROM chart_of_accounts WHERE organization_id = $1`,
      [organizationId],
    );
    if ((cnt?.cnt || 0) > 0) return;

    for (const acc of DEFAULT_ACCOUNTS) {
      await this.db.query(
        `INSERT INTO chart_of_accounts (organization_id, code, name, account_type, is_system)
         VALUES ($1,$2,$3,$4,TRUE) ON CONFLICT (organization_id, code) DO NOTHING`,
        [organizationId, acc.code, acc.name, acc.type],
      );
    }
  }

  @Get('overview')
  @RequireAnyPermission('reports:view', 'dashboard:financial_visibility')
  async getAccountingOverview(
    @CurrentUser() user: AuthUserContext,
    @Query('propertyId') propertyId?: string,
    @Query('from') from?: string,
    @Query('to') to?: string,
  ) {
    await this.ensureDefaultAccounts(user.organizationId);
    const pids = resolveScopedPropertyIds(user, propertyId);
    const startDate = from || new Date(Date.now() - 30 * 86_400_000).toISOString().slice(0, 10);
    const endDate = to || new Date(Date.now() + 86_400_000).toISOString().slice(0, 10);

    const [
      roomRevRow,
      posRevRow,
      actRevRow,
      refundRow,
      commRow,
      expRow,
      gstOutRow,
      gstInRow,
      cashFlowRows,
      arRows,
      apRows,
      invValRow,
    ] = await Promise.all([
      this.db.queryOne<{ subtotal: string; tax: string; total: string }>(
        `SELECT COALESCE(SUM(subtotal_amount), 0) AS subtotal, COALESCE(SUM(tax_amount), 0) AS tax, COALESCE(SUM(total_amount), 0) AS total
         FROM reservations
         WHERE organization_id = $1 AND property_id = ANY($2::uuid[]) AND status NOT IN ('cancelled','no_show')
           AND created_at::date BETWEEN $3::date AND $4::date`,
        [user.organizationId, pids, startDate, endDate],
      ),
      this.db.queryOne<{ subtotal: string; tax: string; total: string }>(
        `SELECT COALESCE(SUM(subtotal_amount), 0) AS subtotal, COALESCE(SUM(tax_amount), 0) AS tax, COALESCE(SUM(total_amount), 0) AS total
         FROM pos_orders
         WHERE organization_id = $1 AND property_id = ANY($2::uuid[]) AND status <> 'cancelled'
           AND created_at::date BETWEEN $3::date AND $4::date`,
        [user.organizationId, pids, startDate, endDate],
      ),
      this.db.queryOne<{ total: string; tax: string }>(
        `SELECT COALESCE(SUM(total_amount), 0) AS total, COALESCE(SUM(tax_amount), 0) AS tax
         FROM activity_slot_bookings
         WHERE organization_id = $1 AND property_id = ANY($2::uuid[]) AND status <> 'cancelled'
           AND booking_date BETWEEN $3::date AND $4::date`,
        [user.organizationId, pids, startDate, endDate],
      ),
      this.db.queryOne<{ total: string }>(
        `SELECT COALESCE(SUM(amount), 0) AS total FROM refunds
         WHERE organization_id = $1 AND property_id = ANY($2::uuid[])
           AND created_at::date BETWEEN $3::date AND $4::date`,
        [user.organizationId, pids, startDate, endDate],
      ),
      this.db.queryOne<{ total: string }>(
        `SELECT COALESCE(SUM(commission_amount), 0) AS total FROM reservations
         WHERE organization_id = $1 AND property_id = ANY($2::uuid[]) AND status NOT IN ('cancelled','no_show')
           AND created_at::date BETWEEN $3::date AND $4::date`,
        [user.organizationId, pids, startDate, endDate],
      ),
      this.db.query<{ category: string; subtotal: string; gst: string; total: string }>(
        `SELECT category, COALESCE(SUM(subtotal_amount), 0) AS subtotal, COALESCE(SUM(gst_amount), 0) AS gst, COALESCE(SUM(total_amount), 0) AS total
         FROM expenses
         WHERE organization_id = $1 AND property_id = ANY($2::uuid[])
           AND expense_date BETWEEN $3::date AND $4::date
         GROUP BY category`,
        [user.organizationId, pids, startDate, endDate],
      ),
      this.db.queryOne<{ cgst: string; sgst: string; total_tax: string }>(
        `SELECT COALESCE(SUM(cgst_amount), 0) AS cgst, COALESCE(SUM(sgst_amount), 0) AS sgst, COALESCE(SUM(tax_amount), 0) AS total_tax
         FROM invoices
         WHERE organization_id = $1 AND property_id = ANY($2::uuid[]) AND status <> 'void'
           AND issued_at::date BETWEEN $3::date AND $4::date`,
        [user.organizationId, pids, startDate, endDate],
      ),
      this.db.queryOne<{ input_gst: string }>(
        `SELECT COALESCE(SUM(gst_amount), 0) AS input_gst FROM expenses
         WHERE organization_id = $1 AND property_id = ANY($2::uuid[])
           AND expense_date BETWEEN $3::date AND $4::date`,
        [user.organizationId, pids, startDate, endDate],
      ),
      this.db.query<{ payment_method: string; total: string }>(
        `SELECT payment_method, COALESCE(SUM(amount), 0) AS total FROM payments
         WHERE organization_id = $1 AND property_id = ANY($2::uuid[]) AND status = 'paid'
           AND paid_at::date BETWEEN $3::date AND $4::date
         GROUP BY payment_method`,
        [user.organizationId, pids, startDate, endDate],
      ),
      this.db.query<any>(
        `SELECT r.id, r.booking_reference, r.check_in_date, r.check_out_date, r.status, r.source,
                r.total_amount, r.advance_paid, r.balance_due, g.full_name AS guest_name, g.mobile AS guest_mobile,
                p.name AS property_name
         FROM reservations r
         JOIN guests g ON g.id = r.guest_id
         JOIN properties p ON p.id = r.property_id
         WHERE r.organization_id = $1 AND r.property_id = ANY($2::uuid[])
           AND r.status NOT IN ('cancelled','no_show') AND r.balance_due > 0
         ORDER BY r.check_out_date ASC LIMIT 50`,
        [user.organizationId, pids],
      ),
      this.db.query<any>(
        `SELECT e.*, p.name AS property_name
         FROM expenses e JOIN properties p ON p.id = e.property_id
         WHERE e.organization_id = $1 AND e.property_id = ANY($2::uuid[]) AND e.payment_status = 'unpaid'
         ORDER BY e.expense_date ASC LIMIT 50`,
        [user.organizationId, pids],
      ),
      this.db.queryOne<{ valuation: string }>(
        `SELECT ROUND(COALESCE(SUM(current_stock * purchase_price), 0), 2) AS valuation
         FROM inventory_items WHERE organization_id = $1 AND property_id = ANY($2::uuid[])`,
        [user.organizationId, pids],
      ),
    ]);

    const roomPaise = toPaise(roomRevRow?.subtotal || 0);
    const posPaise = toPaise(posRevRow?.subtotal || 0);
    const actPaise = Math.max(0, toPaise(actRevRow?.total || 0) - toPaise(actRevRow?.tax || 0));
    const refundsPaise = toPaise(refundRow?.total || 0);
    const grossRevenuePaise = roomPaise + posPaise + actPaise;
    const netRevenuePaise = Math.max(0, grossRevenuePaise - refundsPaise);

    const operatingExpensesPaise = expRow.rows.reduce((s, r) => s + toPaise(r.subtotal), 0);
    const commissionsPaise = toPaise(commRow?.total || 0);
    const totalExpensesPaise = operatingExpensesPaise + commissionsPaise;
    const netProfitPaise = netRevenuePaise - totalExpensesPaise;
    const profitMarginPercent = netRevenuePaise > 0 ? Number(((netProfitPaise / netRevenuePaise) * 100).toFixed(1)) : 0;

    const outputGstPaise = toPaise(gstOutRow?.total_tax || 0);
    const inputGstPaise = toPaise(gstInRow?.input_gst || 0);
    const netGstPayablePaise = outputGstPaise - inputGstPaise;

    const totalArPaise = arRows.rows.reduce((s, r) => s + toPaise(r.balance_due), 0);
    const totalApPaise = apRows.rows.reduce((s, r) => s + toPaise(r.total_amount), 0);

    return {
      period: { from: startDate, to: endDate },
      pnl: {
        roomRevenue: formatMoney(roomPaise),
        posRevenue: formatMoney(posPaise),
        activityRevenue: formatMoney(actPaise),
        refunds: formatMoney(refundsPaise),
        netRevenue: formatMoney(netRevenuePaise),
        operatingExpenses: formatMoney(operatingExpensesPaise),
        channelCommissions: formatMoney(commissionsPaise),
        totalExpenses: formatMoney(totalExpensesPaise),
        netProfit: formatMoney(netProfitPaise),
        profitMarginPercent,
        expenseByCategory: expRow.rows,
      },
      gst: {
        outputCgst: gstOutRow?.cgst || '0.00',
        outputSgst: gstOutRow?.sgst || '0.00',
        outputTaxTotal: formatMoney(outputGstPaise),
        inputTaxCredit: formatMoney(inputGstPaise),
        netGstPayable: formatMoney(netGstPayablePaise),
      },
      balanceSnapshot: {
        accountsReceivable: formatMoney(totalArPaise),
        accountsPayable: formatMoney(totalApPaise),
        inventoryAssetValuation: formatMoney(toPaise(invValRow?.valuation || 0)),
      },
      cashFlowByMethod: cashFlowRows.rows,
      receivables: arRows.rows,
      payables: apRows.rows,
    };
  }

  @Get('accounts')
  @RequireAnyPermission('reports:view', 'dashboard:financial_visibility')
  async listAccounts(@CurrentUser() user: AuthUserContext) {
    await this.ensureDefaultAccounts(user.organizationId);
    const rows = await this.db.query(
      `SELECT coa.*,
              COALESCE((SELECT SUM(debit_amount) FROM journal_entry_lines jel WHERE jel.account_id = coa.id), 0) AS total_debit,
              COALESCE((SELECT SUM(credit_amount) FROM journal_entry_lines jel WHERE jel.account_id = coa.id), 0) AS total_credit
       FROM chart_of_accounts coa
       WHERE coa.organization_id = $1
       ORDER BY coa.code ASC`,
      [user.organizationId],
    );
    return { accounts: rows.rows };
  }

  @Post('accounts')
  @RequireAnyPermission('reports:export', 'settings:edit', 'pms:approve')
  async createAccount(
    @CurrentUser() user: AuthUserContext,
    @Body() body: { code: string; name: string; accountType: 'asset' | 'liability' | 'equity' | 'revenue' | 'expense' },
  ) {
    if (!body.code?.trim() || !body.name?.trim() || !body.accountType) {
      throw new BadRequestException('code, name, and accountType are required');
    }
    const row = await this.db.queryOne(
      `INSERT INTO chart_of_accounts (organization_id, code, name, account_type)
       VALUES ($1,$2,$3,$4) RETURNING *`,
      [user.organizationId, body.code.trim().toUpperCase(), body.name.trim(), body.accountType],
    );
    return { account: row };
  }

  @Get('expenses')
  @RequireAnyPermission('reports:view', 'dashboard:financial_visibility')
  async listExpenses(@CurrentUser() user: AuthUserContext, @Query('propertyId') propertyId?: string) {
    const pids = resolveScopedPropertyIds(user, propertyId);
    const rows = await this.db.query(
      `SELECT e.*, p.name AS property_name, s.name AS supplier_name, coa.code AS account_code, coa.name AS account_name
       FROM expenses e
       JOIN properties p ON p.id = e.property_id
       LEFT JOIN suppliers s ON s.id = e.supplier_id
       LEFT JOIN chart_of_accounts coa ON coa.id = e.account_id
       WHERE e.organization_id = $1 AND e.property_id = ANY($2::uuid[])
       ORDER BY e.expense_date DESC, e.created_at DESC LIMIT 100`,
      [user.organizationId, pids],
    );
    return { expenses: rows.rows };
  }

  @Post('expenses')
  @RequireAnyPermission('reports:export', 'settings:edit', 'pms:approve', 'pos:refund')
  async createExpense(
    @CurrentUser() user: AuthUserContext,
    @Body()
    body: {
      propertyId: string;
      expenseDate?: string;
      category?: string;
      vendorName: string;
      vendorGstin?: string;
      description: string;
      subtotalAmount: number;
      gstAmount?: number;
      paymentMethod?: string;
      paymentStatus?: 'paid' | 'unpaid';
      referenceNumber?: string;
      accountId?: string;
    },
  ) {
    await this.ensureDefaultAccounts(user.organizationId);
    const propertyId = assertSinglePropertyAccess(user, body.propertyId);
    if (!body.vendorName?.trim() || !body.description?.trim() || !body.subtotalAmount || Number(body.subtotalAmount) <= 0) {
      throw new BadRequestException('vendorName, description, and positive subtotalAmount are required');
    }

    const subPaise = toPaise(body.subtotalAmount);
    const gstPaise = toPaise(body.gstAmount || 0);
    const totalPaise = subPaise + gstPaise;
    const payStatus = body.paymentStatus === 'unpaid' ? 'unpaid' : 'paid';
    const payMethod = payStatus === 'unpaid' ? 'credit' : body.paymentMethod || 'bank_transfer';

    const result = await this.db.transaction(async (tx) => {
      const exp = await tx.queryOne<any>(
        `INSERT INTO expenses
         (organization_id, property_id, account_id, expense_number, expense_date, category, vendor_name, vendor_gstin,
          description, subtotal_amount, gst_amount, total_amount, payment_method, payment_status, paid_at, reference_number, created_by)
         VALUES ($1,$2,$3,$4,$5::date,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17) RETURNING *`,
        [
          user.organizationId,
          propertyId,
          body.accountId || null,
          generateCode('EXP'),
          body.expenseDate || new Date().toISOString().slice(0, 10),
          body.category || 'operating',
          body.vendorName.trim(),
          body.vendorGstin?.trim() || null,
          body.description.trim(),
          formatMoney(subPaise),
          formatMoney(gstPaise),
          formatMoney(totalPaise),
          payMethod,
          payStatus,
          payStatus === 'paid' ? new Date().toISOString() : null,
          body.referenceNumber?.trim() || null,
          user.userId,
        ],
      );

      // Auto-post balanced double-entry Journal Voucher
      const expAcc = await tx.queryOne<{ id: string }>(
        `SELECT id FROM chart_of_accounts WHERE organization_id = $1 AND code = $2`,
        [
          user.organizationId,
          body.category === 'food_cogs' ? '5000' : body.category === 'utilities' ? '5100' : body.category === 'payroll' ? '5200' : '5400',
        ],
      );
      const itcAcc = await tx.queryOne<{ id: string }>(
        `SELECT id FROM chart_of_accounts WHERE organization_id = $1 AND code = '2110'`,
        [user.organizationId],
      );
      const creditAcc = await tx.queryOne<{ id: string }>(
        `SELECT id FROM chart_of_accounts WHERE organization_id = $1 AND code = $2`,
        [user.organizationId, payStatus === 'unpaid' ? '2000' : payMethod === 'cash' ? '1000' : '1010'],
      );

      if (expAcc && creditAcc) {
        const jv = await tx.queryOne<any>(
          `INSERT INTO journal_entries
           (organization_id, property_id, entry_number, entry_date, reference_type, reference_id, narration, total_debit, total_credit, created_by)
           VALUES ($1,$2,$3,$4::date,'expense',$5,$6,$7,$7,$8) RETURNING *`,
          [
            user.organizationId,
            propertyId,
            generateCode('JV'),
            exp.expense_date,
            exp.id,
            `Expense ${exp.expense_number}: ${exp.vendor_name} — ${exp.description}`,
            formatMoney(totalPaise),
            user.userId,
          ],
        );
        await tx.query(
          `INSERT INTO journal_entry_lines (journal_entry_id, account_id, debit_amount, credit_amount, line_notes)
           VALUES ($1,$2,$3,0.00,$4)`,
          [jv.id, expAcc.id, formatMoney(subPaise), exp.description],
        );
        if (gstPaise > 0 && itcAcc) {
          await tx.query(
            `INSERT INTO journal_entry_lines (journal_entry_id, account_id, debit_amount, credit_amount, line_notes)
             VALUES ($1,$2,$3,0.00,'GST Input Tax Credit')`,
            [jv.id, itcAcc.id, formatMoney(gstPaise)],
          );
        }
        await tx.query(
          `INSERT INTO journal_entry_lines (journal_entry_id, account_id, debit_amount, credit_amount, line_notes)
           VALUES ($1,$2,0.00,$3,$4)`,
          [jv.id, creditAcc.id, formatMoney(totalPaise), payStatus === 'unpaid' ? 'Accounts Payable' : `Paid via ${payMethod}`],
        );
      }

      return exp;
    });

    await this.audit.log({
      organizationId: user.organizationId,
      propertyId,
      userId: user.userId,
      action: 'expense_created',
      module: 'accounting',
      recordId: result.id,
      newValue: { expenseNumber: result.expense_number, total: result.total_amount, status: result.payment_status },
    });
    return { expense: result };
  }

  @Patch('expenses/:id/pay')
  @RequireAnyPermission('reports:export', 'settings:edit', 'pms:approve', 'pos:refund')
  async settleVendorBill(
    @CurrentUser() user: AuthUserContext,
    @Param('id') id: string,
    @Body() body: { paymentMethod?: string; referenceNumber?: string },
  ) {
    await this.ensureDefaultAccounts(user.organizationId);
    const updated = await this.db.transaction(async (tx) => {
      const exp = await tx.queryOne<any>(
        `SELECT * FROM expenses WHERE id = $1 AND organization_id = $2 FOR UPDATE`,
        [id, user.organizationId],
      );
      if (!exp) throw new NotFoundException('Expense / Vendor bill not found');
      assertSinglePropertyAccess(user, exp.property_id);
      if (exp.payment_status === 'paid') throw new BadRequestException('Bill is already paid');

      const method = body.paymentMethod || 'bank_transfer';
      const row = await tx.queryOne<any>(
        `UPDATE expenses
         SET payment_status = 'paid', payment_method = $1, paid_at = NOW(),
             reference_number = COALESCE($2, reference_number)
         WHERE id = $3 RETURNING *`,
        [method, body.referenceNumber || null, id],
      );

      if (exp.purchase_order_id) {
        await tx.query(
          `UPDATE purchase_orders SET payment_status = 'paid', paid_amount = total_amount, updated_at = NOW() WHERE id = $1`,
          [exp.purchase_order_id],
        );
      }

      // Post AP Settlement Journal Voucher: Dr Accounts Payable (2000), Cr Cash/Bank (1000/1010)
      const apAcc = await tx.queryOne<{ id: string }>(`SELECT id FROM chart_of_accounts WHERE organization_id = $1 AND code = '2000'`, [user.organizationId]);
      const cashBankAcc = await tx.queryOne<{ id: string }>(
        `SELECT id FROM chart_of_accounts WHERE organization_id = $1 AND code = $2`,
        [user.organizationId, method === 'cash' ? '1000' : '1010'],
      );
      if (apAcc && cashBankAcc) {
        const jv = await tx.queryOne<any>(
          `INSERT INTO journal_entries
           (organization_id, property_id, entry_number, entry_date, reference_type, reference_id, narration, total_debit, total_credit, created_by)
           VALUES ($1,$2,$3,CURRENT_DATE,'ap_payment',$4,$5,$6,$6,$7) RETURNING *`,
          [user.organizationId, exp.property_id, generateCode('JV'), exp.id, `AP Settlement ${exp.expense_number} (${exp.vendor_name})`, exp.total_amount, user.userId],
        );
        await tx.query(
          `INSERT INTO journal_entry_lines (journal_entry_id, account_id, debit_amount, credit_amount, line_notes)
           VALUES ($1,$2,$3,0.00,'Clear Vendor Payable'), ($1,$4,0.00,$3,$5)`,
          [jv.id, apAcc.id, exp.total_amount, cashBankAcc.id, `Paid via ${method}`],
        );
      }

      return row;
    });

    return { expense: updated };
  }

  @Get('journals')
  @RequireAnyPermission('reports:view', 'dashboard:financial_visibility')
  async listJournals(@CurrentUser() user: AuthUserContext, @Query('propertyId') propertyId?: string) {
    const pids = resolveScopedPropertyIds(user, propertyId);
    const rows = await this.db.query(
      `SELECT je.*, p.name AS property_name,
              COALESCE(
                JSON_AGG(JSON_BUILD_OBJECT('accountCode', coa.code, 'accountName', coa.name,
                  'debitAmount', jel.debit_amount, 'creditAmount', jel.credit_amount, 'notes', jel.line_notes))
                FILTER (WHERE jel.id IS NOT NULL), '[]'::json
              ) AS lines
       FROM journal_entries je
       LEFT JOIN properties p ON p.id = je.property_id
       LEFT JOIN journal_entry_lines jel ON jel.journal_entry_id = je.id
       LEFT JOIN chart_of_accounts coa ON coa.id = jel.account_id
       WHERE je.organization_id = $1 AND (je.property_id IS NULL OR je.property_id = ANY($2::uuid[]))
       GROUP BY je.id, p.name
       ORDER BY je.entry_date DESC, je.created_at DESC LIMIT 60`,
      [user.organizationId, pids],
    );
    return { journals: rows.rows };
  }

  @Post('journals')
  @RequireAnyPermission('reports:export', 'settings:edit', 'pms:approve')
  async createJournalEntry(
    @CurrentUser() user: AuthUserContext,
    @Body()
    body: {
      propertyId?: string;
      entryDate?: string;
      narration: string;
      lines: Array<{ accountId: string; debitAmount?: number; creditAmount?: number; notes?: string }>;
    },
  ) {
    if (!body.narration?.trim() || !body.lines || body.lines.length < 2) {
      throw new BadRequestException('narration and at least 2 balanced journal lines are required');
    }
    let totalDebitPaise = 0;
    let totalCreditPaise = 0;
    for (const l of body.lines) {
      totalDebitPaise += toPaise(l.debitAmount || 0);
      totalCreditPaise += toPaise(l.creditAmount || 0);
    }
    if (totalDebitPaise <= 0 || totalDebitPaise !== totalCreditPaise) {
      throw new BadRequestException(
        `Journal entry must be balanced (Total Debit INR ${formatMoney(totalDebitPaise)} !== Total Credit INR ${formatMoney(totalCreditPaise)})`,
      );
    }

    const entry = await this.db.transaction(async (tx) => {
      const je = await tx.queryOne<any>(
        `INSERT INTO journal_entries
         (organization_id, property_id, entry_number, entry_date, reference_type, narration, total_debit, total_credit, created_by)
         VALUES ($1,$2,$3,$4::date,'manual',$5,$6,$7,$8) RETURNING *`,
        [
          user.organizationId,
          body.propertyId || null,
          generateCode('JV'),
          body.entryDate || new Date().toISOString().slice(0, 10),
          body.narration.trim(),
          formatMoney(totalDebitPaise),
          formatMoney(totalCreditPaise),
          user.userId,
        ],
      );
      for (const l of body.lines) {
        await tx.query(
          `INSERT INTO journal_entry_lines (journal_entry_id, account_id, debit_amount, credit_amount, line_notes)
           VALUES ($1,$2,$3,$4,$5)`,
          [je.id, l.accountId, formatMoney(toPaise(l.debitAmount || 0)), formatMoney(toPaise(l.creditAmount || 0)), l.notes || null],
        );
      }
      return je;
    });
    return { journal: entry };
  }
}
