-- ============================================================================
-- Rentcot Resort OS — 013 Super Admin Multi-Tenant SaaS Control Plane
-- Adds white-label domains, staging/live environment mode, and subscription
-- billing lock controls on organizations (ventures/agencies).
-- ============================================================================

ALTER TABLE organizations
  ADD COLUMN IF NOT EXISTS custom_domain VARCHAR(200),
  ADD COLUMN IF NOT EXISTS staging_domain VARCHAR(200),
  ADD COLUMN IF NOT EXISTS environment_mode VARCHAR(24) NOT NULL DEFAULT 'staging', -- staging, live
  ADD COLUMN IF NOT EXISTS billing_status VARCHAR(24) NOT NULL DEFAULT 'active', -- active, payment_due, suspended
  ADD COLUMN IF NOT EXISTS billing_due_amount NUMERIC(12,2) NOT NULL DEFAULT 0.00,
  ADD COLUMN IF NOT EXISTS billing_lock_message TEXT,
  ADD COLUMN IF NOT EXISTS plan_name VARCHAR(64) NOT NULL DEFAULT 'Enterprise Hospitality';

CREATE UNIQUE INDEX IF NOT EXISTS uq_organizations_custom_domain
  ON organizations(LOWER(custom_domain)) WHERE custom_domain IS NOT NULL AND custom_domain <> '';
