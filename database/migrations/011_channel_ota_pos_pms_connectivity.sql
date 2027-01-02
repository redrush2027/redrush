-- ============================================================================
-- Rentcot Resort OS — 011 Channel Partners, OTA, POS, Restaurant & PMS Connectivity
-- Adds strict relational links between B2B Partners, OTA Channels, POS Orders,
-- Restaurant Tables, and PMS Reservations/Folios.
-- ============================================================================

-- 1. Link PMS Reservations to B2B Partners/Allotments & OTA Channels
ALTER TABLE reservations
  ADD COLUMN IF NOT EXISTS b2b_partner_id UUID REFERENCES b2b_partners(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS b2b_allotment_id UUID REFERENCES b2b_allotments(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS ota_channel_id UUID REFERENCES ota_channels(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS external_booking_id VARCHAR(120),
  ADD COLUMN IF NOT EXISTS commission_amount NUMERIC(12,2) NOT NULL DEFAULT 0.00;

CREATE UNIQUE INDEX IF NOT EXISTS uq_reservations_org_external_booking
  ON reservations(organization_id, external_booking_id)
  WHERE external_booking_id IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_reservations_b2b_partner
  ON reservations(b2b_partner_id) WHERE b2b_partner_id IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_reservations_ota_channel
  ON reservations(ota_channel_id) WHERE ota_channel_id IS NOT NULL;

-- 2. Enrich OTA Channels & Sync Logs for bidirectional ARI + Inbound Booking Sync
ALTER TABLE ota_channels
  ADD COLUMN IF NOT EXISTS commission_percent NUMERIC(5,2) NOT NULL DEFAULT 15.00,
  ADD COLUMN IF NOT EXISTS config_public JSONB NOT NULL DEFAULT '{}'::jsonb;

ALTER TABLE ota_sync_logs
  ADD COLUMN IF NOT EXISTS payload_summary JSONB;

-- 3. Link Restaurant Tables to Active Open POS Tabs & POS Orders to PMS Folios
ALTER TABLE tables
  ADD COLUMN IF NOT EXISTS active_order_id UUID REFERENCES pos_orders(id) ON DELETE SET NULL;

ALTER TABLE pos_orders
  ADD COLUMN IF NOT EXISTS folio_id UUID REFERENCES guest_folios(id) ON DELETE SET NULL;

CREATE INDEX IF NOT EXISTS idx_pos_orders_table_status
  ON pos_orders(table_id, status) WHERE table_id IS NOT NULL;
