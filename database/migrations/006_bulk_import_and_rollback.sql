-- ============================================================================
-- Rentcot Resort OS — 006 Bulk Excel/CSV Inventory Import, Dynamic Renaming,
-- One-Click Event Rollback & Import Audit History
-- ============================================================================

CREATE TABLE IF NOT EXISTS inventory_import_batches (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id UUID NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  property_id UUID NOT NULL REFERENCES properties(id) ON DELETE CASCADE,
  batch_code VARCHAR(48) NOT NULL UNIQUE,
  event_label VARCHAR(160),
  filename VARCHAR(200),
  created_count INTEGER NOT NULL DEFAULT 0,
  updated_count INTEGER NOT NULL DEFAULT 0,
  status VARCHAR(32) NOT NULL DEFAULT 'applied', -- applied, rolled_back
  previous_snapshot JSONB NOT NULL DEFAULT '[]'::jsonb,
  imported_by UUID REFERENCES users(id) ON DELETE SET NULL,
  imported_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  rolled_back_by UUID REFERENCES users(id) ON DELETE SET NULL,
  rolled_back_at TIMESTAMPTZ
);

ALTER TABLE rooms ADD COLUMN IF NOT EXISTS import_batch_id UUID REFERENCES inventory_import_batches(id) ON DELETE SET NULL;
CREATE INDEX IF NOT EXISTS idx_rooms_import_batch ON rooms(import_batch_id);
CREATE INDEX IF NOT EXISTS idx_import_batches_prop ON inventory_import_batches(property_id, imported_at DESC);
