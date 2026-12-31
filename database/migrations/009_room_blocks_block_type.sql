-- ============================================================================
-- Rentcot Resort OS — 009 Ensure room_blocks.block_type Column Exists
-- ============================================================================

ALTER TABLE room_blocks
  ADD COLUMN IF NOT EXISTS block_type VARCHAR(48) NOT NULL DEFAULT 'maintenance';
