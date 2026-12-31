-- ============================================================================
-- Rentcot Resort OS — 005 Custom/Event Tents, B2B Partner Allotments,
-- and Day-Use / Hourly Activity Slot Inventory
-- ============================================================================

-- 1. Custom & Temporary Event Tents metadata on rooms
ALTER TABLE rooms ADD COLUMN IF NOT EXISTS tent_style VARCHAR(48); -- couple, family, group, custom
ALTER TABLE rooms ADD COLUMN IF NOT EXISTS is_temporary_event_tent BOOLEAN NOT NULL DEFAULT FALSE;
ALTER TABLE rooms ADD COLUMN IF NOT EXISTS event_label VARCHAR(120);
ALTER TABLE rooms ADD COLUMN IF NOT EXISTS is_archived BOOLEAN NOT NULL DEFAULT FALSE;

-- 2. B2B Partners & Tent/Room Allotments
CREATE TABLE IF NOT EXISTS b2b_partners (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id UUID NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  name VARCHAR(160) NOT NULL,
  code VARCHAR(40) NOT NULL,
  contact_name VARCHAR(140),
  phone VARCHAR(40),
  email VARCHAR(200),
  commission_percent NUMERIC(5,2) NOT NULL DEFAULT 10.00,
  status VARCHAR(32) NOT NULL DEFAULT 'active',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (organization_id, code)
);

CREATE TABLE IF NOT EXISTS b2b_allotments (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id UUID NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  property_id UUID NOT NULL REFERENCES properties(id) ON DELETE CASCADE,
  partner_id UUID NOT NULL REFERENCES b2b_partners(id) ON DELETE CASCADE,
  category_id UUID NOT NULL REFERENCES room_categories(id) ON DELETE RESTRICT,
  start_date DATE NOT NULL,
  end_date DATE NOT NULL,
  allotted_count INTEGER NOT NULL CHECK (allotted_count > 0),
  sold_count INTEGER NOT NULL DEFAULT 0 CHECK (sold_count >= 0),
  net_rate NUMERIC(12,2) NOT NULL DEFAULT 0.00,
  notes TEXT,
  status VARCHAR(32) NOT NULL DEFAULT 'active', -- active, released, completed
  created_by UUID REFERENCES users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 3. Day-Use, Hourly & Adventure Activity Slot Inventory
CREATE TABLE IF NOT EXISTS activity_slots (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id UUID NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  property_id UUID NOT NULL REFERENCES properties(id) ON DELETE CASCADE,
  name VARCHAR(160) NOT NULL,
  slot_type VARCHAR(32) NOT NULL DEFAULT 'activity_slot', -- activity_slot, day_use_cabana, hourly_space
  start_time VARCHAR(16) NOT NULL,
  end_time VARCHAR(16) NOT NULL,
  max_capacity INTEGER NOT NULL DEFAULT 10,
  price NUMERIC(12,2) NOT NULL DEFAULT 0.00,
  tax_rate_percent NUMERIC(5,2) NOT NULL DEFAULT 18.00,
  instructor_name VARCHAR(120),
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS activity_slot_bookings (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id UUID NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  property_id UUID NOT NULL REFERENCES properties(id) ON DELETE CASCADE,
  slot_id UUID NOT NULL REFERENCES activity_slots(id) ON DELETE RESTRICT,
  booking_reference VARCHAR(48) NOT NULL UNIQUE,
  booking_date DATE NOT NULL,
  guest_name VARCHAR(200) NOT NULL,
  guest_mobile VARCHAR(40),
  reservation_id UUID REFERENCES reservations(id) ON DELETE SET NULL,
  quantity INTEGER NOT NULL CHECK (quantity > 0),
  unit_price NUMERIC(12,2) NOT NULL,
  tax_amount NUMERIC(12,2) NOT NULL DEFAULT 0.00,
  total_amount NUMERIC(12,2) NOT NULL,
  payment_method VARCHAR(32) NOT NULL DEFAULT 'upi',
  status VARCHAR(32) NOT NULL DEFAULT 'confirmed', -- confirmed, checked_in, completed, cancelled
  created_by UUID REFERENCES users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_b2b_allotments_prop_dates ON b2b_allotments(property_id, status, start_date, end_date);
CREATE INDEX IF NOT EXISTS idx_activity_slot_bookings_slot_date ON activity_slot_bookings(slot_id, booking_date, status);
