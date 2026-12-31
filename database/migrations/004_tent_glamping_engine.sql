-- ============================================================================
-- Rentcot Resort OS — 004 Tent & Glamping-Native PMS Engine
-- Per-person vs Per-tent pricing, Zone Pitch Maps, Camping Add-on Bundles,
-- and Weather / Monsoon Safety Holds
-- ============================================================================

ALTER TABLE room_categories ADD COLUMN IF NOT EXISTS pricing_mode VARCHAR(32) NOT NULL DEFAULT 'per_unit'; -- per_unit, per_person
ALTER TABLE room_categories ADD COLUMN IF NOT EXISTS tent_setup_type VARCHAR(32); -- luxury_glamping, swiss_tent, alpine_dome, byo_pitch
ALTER TABLE room_categories ADD COLUMN IF NOT EXISTS zone_name VARCHAR(80) DEFAULT 'Main Resort';
ALTER TABLE room_categories ADD COLUMN IF NOT EXISTS weather_sensitive BOOLEAN NOT NULL DEFAULT FALSE;

CREATE TABLE IF NOT EXISTS glamping_addons (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id UUID NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  property_id UUID NOT NULL REFERENCES properties(id) ON DELETE CASCADE,
  name VARCHAR(160) NOT NULL,
  category VARCHAR(48) NOT NULL DEFAULT 'camping', -- camping, adventure, dining, gear
  description TEXT,
  price NUMERIC(12,2) NOT NULL,
  pricing_unit VARCHAR(32) NOT NULL DEFAULT 'per_booking', -- per_booking, per_person, per_night
  tax_rate_percent NUMERIC(5,2) NOT NULL DEFAULT 18.00,
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS reservation_addons (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id UUID NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  reservation_id UUID NOT NULL REFERENCES reservations(id) ON DELETE CASCADE,
  addon_id UUID NOT NULL REFERENCES glamping_addons(id) ON DELETE RESTRICT,
  addon_name VARCHAR(160) NOT NULL,
  quantity INTEGER NOT NULL DEFAULT 1,
  unit_price NUMERIC(12,2) NOT NULL,
  tax_amount NUMERIC(12,2) NOT NULL DEFAULT 0.00,
  total_amount NUMERIC(12,2) NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS weather_holds (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id UUID NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  property_id UUID NOT NULL REFERENCES properties(id) ON DELETE CASCADE,
  zone_name VARCHAR(80) NOT NULL,
  start_date DATE NOT NULL,
  end_date DATE NOT NULL,
  severity VARCHAR(24) NOT NULL DEFAULT 'warning', -- advisory, warning, severe
  reason VARCHAR(240) NOT NULL,
  block_new_bookings BOOLEAN NOT NULL DEFAULT TRUE,
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  created_by UUID REFERENCES users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_glamping_addons_prop ON glamping_addons(property_id, is_active);
CREATE INDEX IF NOT EXISTS idx_weather_holds_prop_active ON weather_holds(property_id, is_active, start_date, end_date);
