-- ============================================================================
-- Rentcot Resort OS — 003 PMS P0 Enterprise Pack
-- Night Audit, Contactless Pre-Check-in + Digital Waivers, Group & Split Folios,
-- India Dynamic GST Slabs & FRRO C-Form Foreign Guest Compliance
-- ============================================================================

-- 1. Group booking & corporate billing metadata on reservations
ALTER TABLE reservations ADD COLUMN IF NOT EXISTS group_code VARCHAR(48);
ALTER TABLE reservations ADD COLUMN IF NOT EXISTS company_name VARCHAR(200);
ALTER TABLE reservations ADD COLUMN IF NOT EXISTS company_gstin VARCHAR(32);

-- 2. Split-folio routing bucket on folio_charges (primary, company, personal, activities)
ALTER TABLE folio_charges ADD COLUMN IF NOT EXISTS folio_bucket VARCHAR(32) NOT NULL DEFAULT 'primary';

-- 3. Night Audit & End-of-Day (EOD) Rollover ledger
CREATE TABLE IF NOT EXISTS night_audits (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id UUID NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  property_id UUID NOT NULL REFERENCES properties(id) ON DELETE CASCADE,
  business_date DATE NOT NULL,
  rooms_occupied INTEGER NOT NULL DEFAULT 0,
  room_charges_posted INTEGER NOT NULL DEFAULT 0,
  no_shows_marked INTEGER NOT NULL DEFAULT 0,
  room_revenue_posted NUMERIC(12,2) NOT NULL DEFAULT 0.00,
  pos_revenue_total NUMERIC(12,2) NOT NULL DEFAULT 0.00,
  cash_collected NUMERIC(12,2) NOT NULL DEFAULT 0.00,
  upi_collected NUMERIC(12,2) NOT NULL DEFAULT 0.00,
  card_collected NUMERIC(12,2) NOT NULL DEFAULT 0.00,
  bank_collected NUMERIC(12,2) NOT NULL DEFAULT 0.00,
  status VARCHAR(32) NOT NULL DEFAULT 'closed',
  notes TEXT,
  run_by UUID REFERENCES users(id) ON DELETE SET NULL,
  completed_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (property_id, business_date)
);

-- 4. Contactless Pre-Check-in, Digital Adventure Liability Waivers & FRRO C-Form
CREATE TABLE IF NOT EXISTS pre_checkin_submissions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id UUID NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  property_id UUID NOT NULL REFERENCES properties(id) ON DELETE CASCADE,
  reservation_id UUID NOT NULL UNIQUE REFERENCES reservations(id) ON DELETE CASCADE,
  guest_name VARCHAR(200) NOT NULL,
  mobile VARCHAR(40),
  email VARCHAR(200),
  id_document_type VARCHAR(48) NOT NULL DEFAULT 'Aadhaar',
  id_number_masked VARCHAR(64) NOT NULL,
  nationality VARCHAR(80) NOT NULL DEFAULT 'Indian',
  is_foreign_national BOOLEAN NOT NULL DEFAULT FALSE,
  passport_number VARCHAR(64),
  visa_number VARCHAR(64),
  visa_valid_until DATE,
  arriving_from VARCHAR(160),
  next_destination VARCHAR(160),
  emergency_contact_name VARCHAR(160),
  emergency_contact_phone VARCHAR(40),
  adventure_waiver_accepted BOOLEAN NOT NULL DEFAULT FALSE,
  waiver_signature_name VARCHAR(200),
  waiver_signed_at TIMESTAMPTZ,
  c_form_status VARCHAR(32) NOT NULL DEFAULT 'not_required', -- not_required, pending_submission, submitted
  submitted_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_reservations_group_code ON reservations(organization_id, group_code);
CREATE INDEX IF NOT EXISTS idx_night_audits_property_date ON night_audits(property_id, business_date DESC);
CREATE INDEX IF NOT EXISTS idx_pre_checkin_foreign ON pre_checkin_submissions(organization_id, is_foreign_national, c_form_status);
