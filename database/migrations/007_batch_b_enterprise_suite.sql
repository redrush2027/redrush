-- ============================================================================
-- Rentcot Resort OS — 007 Batch B Enterprise Suite
-- Dynamic Yield Pricing, Guest Loyalty & Cashless Wallet,
-- Preventative Engineering Maintenance + Lost & Found, and OTA Channel Hub
-- ============================================================================

-- 1. Dynamic Yield Pricing & Min-LOS Rules
CREATE TABLE IF NOT EXISTS yield_pricing_rules (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id UUID NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  property_id UUID NOT NULL REFERENCES properties(id) ON DELETE CASCADE,
  name VARCHAR(160) NOT NULL,
  min_occupancy_percent INTEGER NOT NULL DEFAULT 70,
  max_occupancy_percent INTEGER NOT NULL DEFAULT 100,
  price_adjustment_percent NUMERIC(6,2) NOT NULL DEFAULT 15.00, -- positive = surge, negative = stimulus discount
  min_los_nights INTEGER NOT NULL DEFAULT 1,
  apply_weekends_only BOOLEAN NOT NULL DEFAULT FALSE,
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 2. Guest Loyalty & Cashless Digital Wallet
CREATE TABLE IF NOT EXISTS guest_wallets (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id UUID NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  guest_id UUID NOT NULL UNIQUE REFERENCES guests(id) ON DELETE CASCADE,
  tier VARCHAR(32) NOT NULL DEFAULT 'silver', -- silver, gold, platinum
  loyalty_points INTEGER NOT NULL DEFAULT 0,
  wallet_balance NUMERIC(12,2) NOT NULL DEFAULT 0.00,
  qr_wallet_token VARCHAR(80) NOT NULL UNIQUE,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS wallet_transactions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id UUID NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  property_id UUID REFERENCES properties(id) ON DELETE SET NULL,
  wallet_id UUID NOT NULL REFERENCES guest_wallets(id) ON DELETE CASCADE,
  transaction_type VARCHAR(32) NOT NULL, -- topup, spend_pos, spend_activity, points_earned, points_redeemed, refund
  amount_delta NUMERIC(12,2) NOT NULL DEFAULT 0.00,
  points_delta INTEGER NOT NULL DEFAULT 0,
  balance_after NUMERIC(12,2) NOT NULL DEFAULT 0.00,
  notes TEXT,
  created_by UUID REFERENCES users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 3. Preventative Engineering Maintenance (with Auto Room-Block Sync) & Lost & Found
CREATE TABLE IF NOT EXISTS maintenance_tickets (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id UUID NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  property_id UUID NOT NULL REFERENCES properties(id) ON DELETE CASCADE,
  room_id UUID REFERENCES rooms(id) ON DELETE SET NULL,
  room_block_id UUID REFERENCES room_blocks(id) ON DELETE SET NULL,
  title VARCHAR(200) NOT NULL,
  category VARCHAR(48) NOT NULL DEFAULT 'general', -- hvac, plumbing, electrical, pool, tent_gear, general
  priority VARCHAR(24) NOT NULL DEFAULT 'normal', -- low, normal, high, urgent
  status VARCHAR(32) NOT NULL DEFAULT 'open', -- open, in_progress, resolved
  auto_block_room BOOLEAN NOT NULL DEFAULT FALSE,
  notes TEXT,
  reported_by UUID REFERENCES users(id) ON DELETE SET NULL,
  resolved_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS lost_and_found (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id UUID NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  property_id UUID NOT NULL REFERENCES properties(id) ON DELETE CASCADE,
  room_id UUID REFERENCES rooms(id) ON DELETE SET NULL,
  guest_id UUID REFERENCES guests(id) ON DELETE SET NULL,
  item_name VARCHAR(200) NOT NULL,
  found_location VARCHAR(160) NOT NULL,
  description TEXT,
  status VARCHAR(32) NOT NULL DEFAULT 'logged', -- logged, guest_notified, claimed, disposed
  found_by_name VARCHAR(140),
  claimed_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 4. OTA Channel Manager Hub (MakeMyTrip, Goibibo, Booking.com, Agoda, Airbnb)
CREATE TABLE IF NOT EXISTS ota_channels (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id UUID NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  channel_code VARCHAR(48) NOT NULL,
  display_name VARCHAR(120) NOT NULL,
  status VARCHAR(32) NOT NULL DEFAULT 'not_configured', -- not_configured, awaiting_credentials, connected
  rate_markup_percent NUMERIC(5,2) NOT NULL DEFAULT 15.00,
  auto_sync_inventory BOOLEAN NOT NULL DEFAULT FALSE,
  last_sync_at TIMESTAMPTZ,
  last_message TEXT,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (organization_id, channel_code)
);

CREATE TABLE IF NOT EXISTS ota_room_mappings (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id UUID NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  property_id UUID NOT NULL REFERENCES properties(id) ON DELETE CASCADE,
  channel_id UUID NOT NULL REFERENCES ota_channels(id) ON DELETE CASCADE,
  category_id UUID NOT NULL REFERENCES room_categories(id) ON DELETE CASCADE,
  external_room_id VARCHAR(120) NOT NULL,
  external_rate_plan_id VARCHAR(120),
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  UNIQUE (channel_id, category_id)
);

CREATE TABLE IF NOT EXISTS ota_sync_logs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id UUID NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  channel_id UUID NOT NULL REFERENCES ota_channels(id) ON DELETE CASCADE,
  direction VARCHAR(24) NOT NULL DEFAULT 'outbound_ari', -- outbound_ari, inbound_booking
  status VARCHAR(32) NOT NULL DEFAULT 'awaiting_credentials',
  summary TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_yield_rules_prop ON yield_pricing_rules(property_id, is_active);
CREATE INDEX IF NOT EXISTS idx_maint_tickets_prop ON maintenance_tickets(property_id, status);
CREATE INDEX IF NOT EXISTS idx_lost_found_prop ON lost_and_found(property_id, status);
