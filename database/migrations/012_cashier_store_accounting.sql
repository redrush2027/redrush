-- ============================================================================
-- Rentcot Resort OS — 012 Cashier Shifts, Store PO/GRN, Recipe BOM & Accounting
-- Adds cashier cash-drawer shift reconciliation, store procurement (PO/GRN),
-- POS-to-Store recipe/BOM ingredient mapping, Chart of Accounts, Expenses/AP,
-- and Double-Entry Journal Vouchers.
-- ============================================================================

-- 1. Cashier Shifts & Cash Drawer Movements
CREATE TABLE IF NOT EXISTS cashier_shifts (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id UUID NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  property_id UUID NOT NULL REFERENCES properties(id) ON DELETE CASCADE,
  outlet_id UUID REFERENCES outlets(id) ON DELETE SET NULL,
  cashier_id UUID NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  shift_code VARCHAR(48) NOT NULL UNIQUE,
  status VARCHAR(24) NOT NULL DEFAULT 'open', -- open, closed
  opening_float NUMERIC(12,2) NOT NULL DEFAULT 0.00,
  cash_sales_total NUMERIC(12,2) NOT NULL DEFAULT 0.00,
  upi_sales_total NUMERIC(12,2) NOT NULL DEFAULT 0.00,
  card_sales_total NUMERIC(12,2) NOT NULL DEFAULT 0.00,
  bank_sales_total NUMERIC(12,2) NOT NULL DEFAULT 0.00,
  cash_in_total NUMERIC(12,2) NOT NULL DEFAULT 0.00,
  cash_out_total NUMERIC(12,2) NOT NULL DEFAULT 0.00,
  expected_cash NUMERIC(12,2) NOT NULL DEFAULT 0.00,
  actual_cash NUMERIC(12,2),
  variance NUMERIC(12,2) NOT NULL DEFAULT 0.00,
  opening_notes TEXT,
  closing_notes TEXT,
  opened_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  closed_at TIMESTAMPTZ
);

CREATE TABLE IF NOT EXISTS cash_drawer_movements (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id UUID NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  property_id UUID NOT NULL REFERENCES properties(id) ON DELETE CASCADE,
  shift_id UUID NOT NULL REFERENCES cashier_shifts(id) ON DELETE CASCADE,
  movement_type VARCHAR(24) NOT NULL, -- cash_in, cash_out, petty_cash, safe_drop
  amount NUMERIC(12,2) NOT NULL CHECK (amount > 0),
  reason TEXT NOT NULL,
  recorded_by UUID REFERENCES users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 2. Store Procurement: Purchase Orders (PO) & Goods Receipt Note (GRN)
CREATE TABLE IF NOT EXISTS purchase_orders (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id UUID NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  property_id UUID NOT NULL REFERENCES properties(id) ON DELETE CASCADE,
  supplier_id UUID NOT NULL REFERENCES suppliers(id) ON DELETE RESTRICT,
  po_number VARCHAR(48) NOT NULL UNIQUE,
  status VARCHAR(24) NOT NULL DEFAULT 'ordered', -- draft, ordered, received, cancelled
  expected_date DATE,
  subtotal_amount NUMERIC(12,2) NOT NULL DEFAULT 0.00,
  tax_amount NUMERIC(12,2) NOT NULL DEFAULT 0.00,
  total_amount NUMERIC(12,2) NOT NULL DEFAULT 0.00,
  paid_amount NUMERIC(12,2) NOT NULL DEFAULT 0.00,
  payment_status VARCHAR(24) NOT NULL DEFAULT 'unpaid', -- unpaid, partially_paid, paid
  notes TEXT,
  created_by UUID REFERENCES users(id) ON DELETE SET NULL,
  received_by UUID REFERENCES users(id) ON DELETE SET NULL,
  received_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS purchase_order_items (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  purchase_order_id UUID NOT NULL REFERENCES purchase_orders(id) ON DELETE CASCADE,
  item_id UUID NOT NULL REFERENCES inventory_items(id) ON DELETE RESTRICT,
  item_name VARCHAR(200) NOT NULL,
  quantity_ordered NUMERIC(12,3) NOT NULL CHECK (quantity_ordered > 0),
  quantity_received NUMERIC(12,3) NOT NULL DEFAULT 0,
  unit_cost NUMERIC(12,2) NOT NULL DEFAULT 0.00,
  tax_rate_percent NUMERIC(5,2) NOT NULL DEFAULT 0.00,
  line_total NUMERIC(12,2) NOT NULL DEFAULT 0.00
);

-- 3. POS Dish -> Store Inventory Recipe / BOM Mapping
CREATE TABLE IF NOT EXISTS product_recipes (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id UUID NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  product_id UUID NOT NULL REFERENCES products(id) ON DELETE CASCADE,
  inventory_item_id UUID NOT NULL REFERENCES inventory_items(id) ON DELETE CASCADE,
  quantity_required NUMERIC(12,3) NOT NULL CHECK (quantity_required > 0),
  unit VARCHAR(32) NOT NULL DEFAULT 'pcs',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (product_id, inventory_item_id)
);

-- 4. Full Accounting: Chart of Accounts, Expenses / Vendor Bills & Double-Entry Journals
CREATE TABLE IF NOT EXISTS chart_of_accounts (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id UUID NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  code VARCHAR(24) NOT NULL,
  name VARCHAR(160) NOT NULL,
  account_type VARCHAR(24) NOT NULL, -- asset, liability, equity, revenue, expense
  is_system BOOLEAN NOT NULL DEFAULT FALSE,
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (organization_id, code)
);

CREATE TABLE IF NOT EXISTS expenses (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id UUID NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  property_id UUID NOT NULL REFERENCES properties(id) ON DELETE CASCADE,
  supplier_id UUID REFERENCES suppliers(id) ON DELETE SET NULL,
  account_id UUID REFERENCES chart_of_accounts(id) ON DELETE SET NULL,
  purchase_order_id UUID REFERENCES purchase_orders(id) ON DELETE SET NULL,
  expense_number VARCHAR(48) NOT NULL UNIQUE,
  expense_date DATE NOT NULL DEFAULT CURRENT_DATE,
  category VARCHAR(64) NOT NULL DEFAULT 'operating', -- food_cogs, utilities, maintenance, payroll, marketing, supplies, operating
  vendor_name VARCHAR(200) NOT NULL,
  vendor_gstin VARCHAR(32),
  description TEXT NOT NULL,
  subtotal_amount NUMERIC(12,2) NOT NULL DEFAULT 0.00,
  gst_amount NUMERIC(12,2) NOT NULL DEFAULT 0.00,
  total_amount NUMERIC(12,2) NOT NULL DEFAULT 0.00,
  payment_method VARCHAR(32) NOT NULL DEFAULT 'bank_transfer', -- cash, upi, card, bank_transfer, credit
  payment_status VARCHAR(24) NOT NULL DEFAULT 'paid', -- paid, unpaid
  paid_at TIMESTAMPTZ,
  reference_number VARCHAR(120),
  created_by UUID REFERENCES users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS journal_entries (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id UUID NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  property_id UUID REFERENCES properties(id) ON DELETE SET NULL,
  entry_number VARCHAR(48) NOT NULL UNIQUE,
  entry_date DATE NOT NULL DEFAULT CURRENT_DATE,
  reference_type VARCHAR(48), -- expense, purchase_order, manual, night_audit
  reference_id UUID,
  narration TEXT NOT NULL,
  total_debit NUMERIC(12,2) NOT NULL DEFAULT 0.00,
  total_credit NUMERIC(12,2) NOT NULL DEFAULT 0.00,
  created_by UUID REFERENCES users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS journal_entry_lines (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  journal_entry_id UUID NOT NULL REFERENCES journal_entries(id) ON DELETE CASCADE,
  account_id UUID NOT NULL REFERENCES chart_of_accounts(id) ON DELETE RESTRICT,
  debit_amount NUMERIC(12,2) NOT NULL DEFAULT 0.00,
  credit_amount NUMERIC(12,2) NOT NULL DEFAULT 0.00,
  line_notes TEXT
);

CREATE INDEX IF NOT EXISTS idx_cashier_shifts_prop_status ON cashier_shifts(property_id, status, opened_at DESC);
CREATE INDEX IF NOT EXISTS idx_purchase_orders_prop_status ON purchase_orders(property_id, status, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_expenses_prop_date ON expenses(property_id, expense_date DESC, payment_status);
CREATE INDEX IF NOT EXISTS idx_journal_entries_org_date ON journal_entries(organization_id, entry_date DESC);
