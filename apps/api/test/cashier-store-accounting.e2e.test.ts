import 'reflect-metadata';
import test from 'node:test';
import assert from 'node:assert/strict';
import { NestFactory } from '@nestjs/core';
import { AppModule } from '../dist/app.module';

process.env.PGLITE_DATA_DIR = 'memory://';
process.env.DATABASE_URL = '';

let baseUrl = '';
let app: any;
let ownerToken = '';
let cashierToken = '';
let resortId = '';
let parkId = '';

async function api(path: string, opts: { method?: string; token?: string; body?: any } = {}) {
  const headers: Record<string, string> = { 'Content-Type': 'application/json' };
  if (opts.token) headers.Authorization = `Bearer ${opts.token}`;
  const res = await fetch(`${baseUrl}${path}`, {
    method: opts.method || 'GET',
    headers,
    body: opts.body ? JSON.stringify(opts.body) : undefined,
  });
  const text = await res.text();
  let json: any = null;
  try {
    json = JSON.parse(text);
  } catch {
    json = text;
  }
  return { status: res.status, data: json };
}

test('Cashier Role, Shifts, Store PO/GRN/BOM, Accounting & Admin User Governance E2E', async (t) => {
  app = await NestFactory.create(AppModule, { logger: ['error'] });
  app.setGlobalPrefix('api/v1');
  await app.listen(0);
  const addr = app.getHttpServer().address();
  baseUrl = `http://127.0.0.1:${addr.port}/api/v1`;

  t.after(async () => {
    await app.close();
  });

  await t.test('1. Account-wide Cashier role has complete resort cash flow & multi-property access', async () => {
    const ownerLogin = await api('/auth/login', {
      method: 'POST',
      body: { email: 'owner@redrushadventureresort.com', password: 'RedRush@2026!' },
    });
    assert.equal(ownerLogin.status, 201);
    ownerToken = ownerLogin.data.accessToken;
    resortId = ownerLogin.data.user.properties.find((p: any) => p.code === 'RRAR').id;
    parkId = ownerLogin.data.user.properties.find((p: any) => p.code === 'RRAP').id;

    const cLogin = await api('/auth/login', {
      method: 'POST',
      body: { email: 'cashier@redrushadventureresort.com', password: 'Cashier@2026!' },
    });
    assert.equal(cLogin.status, 201);
    cashierToken = cLogin.data.accessToken;
    assert.equal(cLogin.data.user.accessAllProperties, true);
    assert.equal(cLogin.data.user.properties.length, 2);

    // Cashier can inspect full resort accounting & cash flow across all properties
    const accRes = await api('/accounting/overview?propertyId=all', { token: cashierToken });
    assert.equal(accRes.status, 200);
    assert.ok(accRes.data.pnl);
  });

  await t.test('2. Admin Custom Role Creation, User Edit, Disable/Activate & Password Regenerate', async () => {
    // Create custom role with dedicated permissions
    const roleRes = await api('/roles', {
      method: 'POST',
      token: ownerToken,
      body: {
        name: 'Store Auditor',
        permissionCodes: ['dashboard:view', 'inventory:view', 'reports:view'],
      },
    });
    assert.equal(roleRes.status, 201);
    const customRoleId = roleRes.data.role.id;
    const customSlug = roleRes.data.role.slug;

    // Update custom role permissions
    const updRole = await api(`/roles/${customRoleId}/permissions`, {
      method: 'PATCH',
      token: ownerToken,
      body: { permissionCodes: ['dashboard:view', 'inventory:view', 'inventory:edit', 'reports:view'] },
    });
    assert.equal(updRole.status, 200);

    // Create staff login using custom role
    const createU = await api('/users', {
      method: 'POST',
      token: ownerToken,
      body: {
        fullName: 'Audit Test User',
        email: 'auditor.test@redrushadventureresort.com',
        password: 'InitialPassword@123',
        roleSlug: customSlug,
        accessAllProperties: true,
      },
    });
    assert.equal(createU.status, 201);
    const targetUserId = createU.data.id;

    // Disable account -> login must fail with 401
    const disableU = await api(`/users/${targetUserId}`, {
      method: 'PATCH',
      token: ownerToken,
      body: { status: 'disabled' },
    });
    assert.equal(disableU.status, 200);

    const disabledLogin = await api('/auth/login', {
      method: 'POST',
      body: { email: 'auditor.test@redrushadventureresort.com', password: 'InitialPassword@123' },
    });
    assert.equal(disabledLogin.status, 401);

    // Re-activate & switch role to cashier
    const enableU = await api(`/users/${targetUserId}`, {
      method: 'PATCH',
      token: ownerToken,
      body: { status: 'active', roleSlug: 'cashier', accessAllProperties: true },
    });
    assert.equal(enableU.status, 200);

    // Admin regenerates random password -> login succeeds with regenerated password
    const resetPwd = await api(`/users/${targetUserId}/reset-password`, {
      method: 'POST',
      token: ownerToken,
      body: { regenerate: true },
    });
    assert.equal(resetPwd.status, 201);
    assert.ok(resetPwd.data.generatedPassword);

    const newPwdLogin = await api('/auth/login', {
      method: 'POST',
      body: { email: 'auditor.test@redrushadventureresort.com', password: resetPwd.data.generatedPassword },
    });
    assert.equal(newPwdLogin.status, 201);
  });

  await t.test('3. Cashier Shift Open -> Drawer Movement -> POS Sale with Recipe BOM -> Shift Close Variance', async () => {
    // Open cashier shift with INR 2,000 float
    const openShift = await api('/pos/shifts/open', {
      method: 'POST',
      token: cashierToken,
      body: { propertyId: resortId, openingFloat: 2000 },
    });
    assert.equal(openShift.status, 201);
    const shiftId = openShift.data.shift.id;

    // Record petty cash drop of INR 300
    const mov = await api(`/pos/shifts/${shiftId}/movement`, {
      method: 'POST',
      token: cashierToken,
      body: { movementType: 'petty_cash', amount: 300, reason: 'Ice & lemon purchase' },
    });
    assert.equal(mov.status, 201);

    // Link a POS dish to a Store Inventory item via Recipe BOM
    const outletsRes = await api(`/pos/outlets?propertyId=${resortId}`, { token: ownerToken });
    const outlet = outletsRes.data.outlets[0];
    const prodsRes = await api(`/pos/products?propertyId=${resortId}&outletId=${outlet.id}`, { token: ownerToken });
    const dish = prodsRes.data.products[0];
    const invBeforeRes = await api(`/inventory/items?propertyId=${resortId}`, { token: ownerToken });
    const ing = invBeforeRes.data.items[0];
    const stockBefore = Number(ing.current_stock);

    const rec = await api('/inventory/recipes', {
      method: 'POST',
      token: ownerToken,
      body: { productId: dish.id, inventoryItemId: ing.id, quantityRequired: 2, unit: ing.unit },
    });
    assert.equal(rec.status, 201);

    // Cashier sells 2x dish in Cash -> auto-deducts 4 units from store stock & adds to cash sales!
    const sale = await api('/pos/orders', {
      method: 'POST',
      token: cashierToken,
      body: {
        propertyId: resortId,
        outletId: outlet.id,
        orderType: 'takeaway',
        items: [{ productId: dish.id, quantity: 2 }],
        payments: [{ amount: 1000, method: 'cash' }],
      },
    });
    assert.equal(sale.status, 201);

    const invAfterRes = await api(`/inventory/items?propertyId=${resortId}`, { token: ownerToken });
    const ingAfter = invAfterRes.data.items.find((i: any) => i.id === ing.id);
    assert.equal(Number(ingAfter.current_stock), stockBefore - 4);

    // Close shift with actual cash = expected - 50 -> variance = -50.00
    const shiftCheck = await api(`/pos/shifts?propertyId=${resortId}`, { token: cashierToken });
    const expectedCash = Number(shiftCheck.data.activeShift.live.expectedCash);
    assert.equal(expectedCash, 2000 + 1000 - 300);

    const closeShift = await api(`/pos/shifts/${shiftId}/close`, {
      method: 'POST',
      token: cashierToken,
      body: { actualCash: expectedCash - 50, closingNotes: 'Short by 50' },
    });
    assert.equal(closeShift.status, 201);
    assert.equal(Number(closeShift.data.shift.variance), -50);
  });

  await t.test('4. Store Suppliers, PO -> GRN -> Auto Accounting AP Bill -> Settle AP -> P&L & Journal Entry', async () => {
    const sup = await api('/inventory/suppliers', {
      method: 'POST',
      token: ownerToken,
      body: { name: 'Deccan Fresh Farms', contactPerson: 'Srinivas', phone: '+91 98480 99999', gstin: '36AABCT1234E1Z5' },
    });
    assert.equal(sup.status, 201);

    const itemsRes = await api(`/inventory/items?propertyId=${resortId}`, { token: ownerToken });
    const item = itemsRes.data.items[0];
    const beforeStock = Number(item.current_stock);

    const poRes = await api('/inventory/purchase-orders', {
      method: 'POST',
      token: ownerToken,
      body: {
        propertyId: resortId,
        supplierId: sup.data.supplier.id,
        items: [{ itemId: item.id, quantity: 20, unitCost: 150, taxRatePercent: 5 }],
      },
    });
    assert.equal(poRes.status, 201);

    // Receive GRN -> stock +20 AND unpaid Vendor Bill auto-created in Accounting AP!
    const grn = await api(`/inventory/purchase-orders/${poRes.data.purchaseOrder.id}/receive`, {
      method: 'POST',
      token: ownerToken,
      body: { notes: 'Received in good condition' },
    });
    assert.equal(grn.status, 201);
    assert.equal(grn.data.vendorBill.payment_status, 'unpaid');

    const itemsAfterGrn = await api(`/inventory/items?propertyId=${resortId}`, { token: ownerToken });
    const itemNow = itemsAfterGrn.data.items.find((i: any) => i.id === item.id);
    assert.equal(Number(itemNow.current_stock), beforeStock + 20);

    // Pay the AP vendor bill in Accounting -> marks PO paid & posts AP Journal Voucher!
    const payAp = await api(`/accounting/expenses/${grn.data.vendorBill.id}/pay`, {
      method: 'PATCH',
      token: ownerToken,
      body: { paymentMethod: 'bank_transfer' },
    });
    assert.equal(payAp.status, 200);
    assert.equal(payAp.data.expense.payment_status, 'paid');

    // Record manual operating expense + verify balanced Journal Entry validation
    const exp = await api('/accounting/expenses', {
      method: 'POST',
      token: ownerToken,
      body: {
        propertyId: resortId,
        category: 'utilities',
        vendorName: 'TSSPDCL Power',
        description: 'Resort monthly electricity bill',
        subtotalAmount: 12000,
        gstAmount: 0,
        paymentStatus: 'paid',
        paymentMethod: 'bank_transfer',
      },
    });
    assert.equal(exp.status, 201);

    const accs = await api('/accounting/accounts', { token: ownerToken });
    const cashAcc = accs.data.accounts.find((a: any) => a.code === '1000');
    const bankAcc = accs.data.accounts.find((a: any) => a.code === '1010');

    // Unbalanced journal must be rejected (400)
    const badJv = await api('/accounting/journals', {
      method: 'POST',
      token: ownerToken,
      body: {
        propertyId: resortId,
        narration: 'Unbalanced test',
        lines: [
          { accountId: bankAcc.id, debitAmount: 5000, creditAmount: 0 },
          { accountId: cashAcc.id, debitAmount: 0, creditAmount: 4000 },
        ],
      },
    });
    assert.equal(badJv.status, 400);

    // Balanced journal succeeds
    const goodJv = await api('/accounting/journals', {
      method: 'POST',
      token: ownerToken,
      body: {
        propertyId: resortId,
        narration: 'Cash deposited to Bank',
        lines: [
          { accountId: bankAcc.id, debitAmount: 5000, creditAmount: 0 },
          { accountId: cashAcc.id, debitAmount: 0, creditAmount: 5000 },
        ],
      },
    });
    assert.equal(goodJv.status, 201);

    // Inter-property stock transfer debits resort & credits adventure park!
    const trReq = await api('/inventory/transfers', {
      method: 'POST',
      token: ownerToken,
      body: { fromPropertyId: resortId, toPropertyId: parkId, itemId: item.id, quantity: 5 },
    });
    assert.equal(trReq.status, 201);
    const trApp = await api(`/inventory/transfers/${trReq.data.transfer.id}/approve`, {
      method: 'PATCH',
      token: ownerToken,
    });
    assert.equal(trApp.status, 200);
    assert.equal(trApp.data.transfer.status, 'completed');

    const parkItems = await api(`/inventory/items?propertyId=${parkId}`, { token: ownerToken });
    const creditedItem = parkItems.data.items.find((i: any) => i.sku === item.sku);
    assert.ok(creditedItem && Number(creditedItem.current_stock) >= 5);
  });

  await t.test('5. Super Admin SaaS Billing, Recurring Invoices, Revenue Analytics & Per-Venture Feature Flags', async () => {
    const superLogin = await api('/auth/login', {
      method: 'POST',
      body: { email: 'admin@rentcot.com', password: 'Rentcot@2026!', portal: 'superadmin' },
    });
    assert.ok(superLogin.status === 200 || superLogin.status === 201);
    const superToken = superLogin.data.accessToken;

    // Tenant login portal must reject Super Admin
    const blockedPortal = await api('/auth/login', {
      method: 'POST',
      body: { email: 'admin@rentcot.com', password: 'Rentcot@2026!', portal: 'tenant' },
    });
    assert.equal(blockedPortal.status, 403);

    // Overview returns organizations with per-venture featureFlags
    const ov = await api('/super-master/overview', { token: superToken });
    assert.equal(ov.status, 200);
    assert.ok(ov.data.organizations.length >= 1);
    const orgId = ov.data.organizations[0].id;
    assert.equal(typeof ov.data.organizations[0].featureFlags.ticketing, 'boolean');

    // Toggle per-venture feature flag (ticketing)
    const toggle = await api('/super-master/features', {
      method: 'PATCH',
      token: superToken,
      body: { organizationId: orgId, featureFlags: { ticketing: true, qr_entry: true } },
    });
    assert.equal(toggle.status, 200);
    assert.equal(toggle.data.featureFlags.ticketing, true);

    // Generate monthly recurring invoice batch
    const batch = await api('/super-master/invoices/generate-recurring', {
      method: 'POST',
      token: superToken,
    });
    assert.equal(batch.status, 201);
    assert.ok(batch.data.generatedCount >= 1);
    const invId = batch.data.invoices[0].id;

    // Mark invoice paid and verify accounting & revenue analytics
    const paid = await api(`/super-master/invoices/${invId}/status`, {
      method: 'PATCH',
      token: superToken,
      body: { status: 'paid', paymentMethod: 'bank_transfer' },
    });
    assert.equal(paid.status, 200);
    assert.equal(paid.data.invoice.status, 'paid');

    const billing = await api('/super-master/invoices', { token: superToken });
    assert.equal(billing.status, 200);
    assert.ok(billing.data.accounting.totalCollected > 0);
    assert.ok(billing.data.accounting.mrr > 0);
    assert.ok(Array.isArray(billing.data.revenueByVenture) && billing.data.revenueByVenture.length >= 1);
  });

  await t.test('6. CRM Guest Preferences, History, Feedback Satisfaction & Promotional Campaigns', async () => {
    const ownerLogin = await api('/auth/login', {
      method: 'POST',
      body: { email: 'owner@redrushadventureresort.com', password: 'RedRush@2026!', portal: 'tenant' },
    });
    assert.ok(ownerLogin.status === 200 || ownerLogin.status === 201);
    const token = ownerLogin.data.accessToken;
    const resortId = ownerLogin.data.user.properties[0].id;

    // Create guest with preferences & marketing consent
    const gCreate = await api('/crm/guests', {
      method: 'POST',
      token,
      body: {
        fullName: 'CRM VIP Guest',
        mobile: '+91 98480 99887',
        category: 'vip',
        whatsappOptIn: true,
        marketingConsent: true,
        preferences: { roomPreference: 'Lakeside Luxury Cottage', dietary: 'Vegetarian' },
      },
    });
    assert.equal(gCreate.status, 201);
    const guestId = gCreate.data.guest.id;

    // Update guest preferences
    const gPatch = await api(`/crm/guests/${guestId}`, {
      method: 'PATCH',
      token,
      body: { preferences: { roomPreference: 'Glamping Tent', dietary: 'Jain' } },
    });
    assert.equal(gPatch.status, 200);
    assert.equal(gPatch.data.guest.preferences.roomPreference, 'Glamping Tent');

    // Log feedback & verify satisfaction summary
    const fb = await api('/crm/feedback', {
      method: 'POST',
      token,
      body: { propertyId: resortId, guestId, rating: 5, comments: 'Excellent glamping stay!' },
    });
    assert.equal(fb.status, 201);
    const fbList = await api(`/crm/feedback?propertyId=${resortId}`, { token });
    assert.equal(fbList.status, 200);
    assert.ok(fbList.data.summary.totalReviews >= 1);

    // Create & send promotional campaign
    const camp = await api('/crm/campaigns', {
      method: 'POST',
      token,
      body: {
        propertyId: resortId,
        name: 'VIP Monsoon Escape',
        channel: 'whatsapp',
        targetSegment: 'vip',
        promoCode: 'VIP15',
        discountPercent: 15,
        message: 'Enjoy 15% off your next glamping stay!',
      },
    });
    assert.equal(camp.status, 201);
    const sent = await api(`/crm/campaigns/${camp.data.campaign.id}/send`, { method: 'POST', token });
    assert.equal(sent.status, 201);
    assert.equal(sent.data.campaign.status, 'sent');
    assert.ok(sent.data.campaign.sent_count >= 1);
  });
});
