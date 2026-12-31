-- ============================================================================
-- Rentcot Resort OS — 010 Red Rush River-Named Accommodation Architecture
-- Supports internal_name preservation, standalone single-property categories,
-- pending-inventory campsite categories, unique unit_code, active/inactive
-- archival (preserving booking history), and unit-level OTA mappings.
-- ============================================================================

-- 1. Extend room_categories (Accommodation Property / Category table)
ALTER TABLE room_categories
  ADD COLUMN IF NOT EXISTS internal_name VARCHAR(160),
  ADD COLUMN IF NOT EXISTS is_standalone BOOLEAN NOT NULL DEFAULT FALSE,
  ADD COLUMN IF NOT EXISTS is_pending_inventory BOOLEAN NOT NULL DEFAULT FALSE,
  ADD COLUMN IF NOT EXISTS location VARCHAR(200);

UPDATE room_categories
SET internal_name = name
WHERE internal_name IS NULL;

-- 2. Extend rooms (Individual Accommodation Unit table)
ALTER TABLE rooms
  ADD COLUMN IF NOT EXISTS unit_code VARCHAR(64),
  ADD COLUMN IF NOT EXISTS is_active BOOLEAN NOT NULL DEFAULT TRUE;

UPDATE rooms
SET unit_code = room_number
WHERE unit_code IS NULL;

-- Unique unit code per property (never relying on display name as primary ID)
CREATE UNIQUE INDEX IF NOT EXISTS uq_rooms_property_unit_code
  ON rooms(property_id, unit_code)
  WHERE unit_code IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_rooms_category_active
  ON rooms(category_id, is_active, is_archived, operational_status);

-- 3. Extend ota_room_mappings for both category-level & individual unit-level mapping
ALTER TABLE ota_room_mappings
  ADD COLUMN IF NOT EXISTS unit_id UUID REFERENCES rooms(id) ON DELETE CASCADE,
  ADD COLUMN IF NOT EXISTS ota_property_id VARCHAR(120),
  ADD COLUMN IF NOT EXISTS notes TEXT;

ALTER TABLE ota_room_mappings
  DROP CONSTRAINT IF EXISTS ota_room_mappings_channel_id_category_id_key;

CREATE UNIQUE INDEX IF NOT EXISTS uq_ota_map_channel_category
  ON ota_room_mappings(channel_id, category_id)
  WHERE unit_id IS NULL;

CREATE UNIQUE INDEX IF NOT EXISTS uq_ota_map_channel_unit
  ON ota_room_mappings(channel_id, unit_id)
  WHERE unit_id IS NOT NULL;

-- 4. Store internal category mapping snapshot on reservations/reports via join,
--    and keep booking confirmation/invoice lookup fast by room_id
CREATE INDEX IF NOT EXISTS idx_reservation_rooms_room_cat
  ON reservation_rooms(room_id, category_id, reservation_id);
