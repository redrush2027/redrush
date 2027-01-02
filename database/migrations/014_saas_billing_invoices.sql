-- 014: Platform Super Admin SaaS Billing, Recurring Invoices & Cross-Tenant Accounting

CREATE TABLE IF NOT EXISTS saas_invoices (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  invoice_number VARCHAR(64) NOT NULL UNIQUE,
  organization_id UUID NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  plan_name VARCHAR(64) NOT NULL DEFAULT 'enterprise',
  billing_cycle VARCHAR(32) NOT NULL DEFAULT 'monthly',
  period_start DATE NOT NULL DEFAULT CURRENT_DATE,
  period_end DATE NOT NULL DEFAULT (CURRENT_DATE + INTERVAL '30 days')::date,
  due_date DATE NOT NULL DEFAULT (CURRENT_DATE + INTERVAL '7 days')::date,
  subtotal NUMERIC(12,2) NOT NULL DEFAULT 0,
  gst_percent NUMERIC(5,2) NOT NULL DEFAULT 18,
  gst_amount NUMERIC(12,2) NOT NULL DEFAULT 0,
  total_amount NUMERIC(12,2) NOT NULL DEFAULT 0,
  status VARCHAR(32) NOT NULL DEFAULT 'issued',
  auto_renew BOOLEAN NOT NULL DEFAULT TRUE,
  next_billing_date DATE,
  paid_at TIMESTAMPTZ,
  payment_method VARCHAR(32),
  payment_reference VARCHAR(120),
  line_items JSONB NOT NULL DEFAULT '[]'::jsonb,
  notes TEXT,
  created_by UUID REFERENCES users(id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_saas_invoices_org ON saas_invoices(organization_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_saas_invoices_status ON saas_invoices(status, due_date);
