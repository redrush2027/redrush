-- ============================================================================
-- Rentcot Resort OS — 008 Encrypted Integration Vault, Payment Idempotency & Supabase RLS Lockdown
-- ============================================================================

-- 1. Encrypted credential column on integration_settings (AES-256-GCM ciphertext, never exposed via config_public)
ALTER TABLE integration_settings
  ADD COLUMN IF NOT EXISTS config_encrypted TEXT;

-- 2. Gateway order & payment tracking on reservations + unique gateway payment index for race-free idempotency
ALTER TABLE reservations
  ADD COLUMN IF NOT EXISTS gateway_order_id VARCHAR(120),
  ADD COLUMN IF NOT EXISTS gateway_payment_id VARCHAR(120);

CREATE INDEX IF NOT EXISTS idx_reservations_gateway_order
  ON reservations(gateway_order_id)
  WHERE gateway_order_id IS NOT NULL;

CREATE UNIQUE INDEX IF NOT EXISTS uq_payments_gateway_payment_id
  ON payments(gateway_payment_id)
  WHERE gateway_payment_id IS NOT NULL;

-- 3. Harden Row-Level Security across ALL public tables for Supabase production safety
-- Ensures PostgREST anon/authenticated keys cannot read or mutate backend-managed tables directly,
-- while the NestJS backend connection (postgres / table owner) operates seamlessly.
DO $$
DECLARE
  rec RECORD;
BEGIN
  FOR rec IN
    SELECT tablename
    FROM pg_tables
    WHERE schemaname = 'public'
  LOOP
    EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY', rec.tablename);
  END LOOP;

  -- Tighten existing tenant_isolation policies so empty session context is only permitted for non-PostgREST backend roles
  FOR rec IN
    SELECT tablename
    FROM pg_tables
    WHERE schemaname = 'public'
      AND tablename IN (
        'properties','reservations','guests','pos_orders','invoices',
        'payments','inventory_items','inventory_transactions','employees','audit_logs'
      )
  LOOP
    EXECUTE format('DROP POLICY IF EXISTS tenant_isolation_%I ON public.%I', rec.tablename, rec.tablename);
    EXECUTE format(
      'CREATE POLICY tenant_isolation_%I ON public.%I USING (
        current_user NOT IN (''anon'', ''authenticated'')
        AND (
          NULLIF(current_setting(''app.organization_id'', true), '''') IS NULL
          OR organization_id::text = current_setting(''app.organization_id'', true)
        )
      )',
      rec.tablename, rec.tablename
    );
  END LOOP;

  -- Revoke direct PostgREST anon/authenticated table access on Supabase if those roles exist
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') THEN
    EXECUTE 'REVOKE ALL ON ALL TABLES IN SCHEMA public FROM anon';
  END IF;
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') THEN
    EXECUTE 'REVOKE ALL ON ALL TABLES IN SCHEMA public FROM authenticated';
  END IF;
END $$;
