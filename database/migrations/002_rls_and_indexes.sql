-- ============================================================================
-- Rentcot Resort OS — 002 Performance Indexes & Row-Level Security Policies
-- ============================================================================

-- High-value operational & reporting indexes
CREATE INDEX IF NOT EXISTS idx_properties_org ON properties(organization_id);
CREATE INDEX IF NOT EXISTS idx_rooms_property_status ON rooms(property_id, operational_status, housekeeping_status);
CREATE INDEX IF NOT EXISTS idx_reservations_property_dates ON reservations(property_id, check_in_date, check_out_date, status);
CREATE INDEX IF NOT EXISTS idx_reservations_guest ON reservations(guest_id);
CREATE INDEX IF NOT EXISTS idx_reservation_rooms_room ON reservation_rooms(room_id, reservation_id);
CREATE INDEX IF NOT EXISTS idx_folio_charges_folio ON folio_charges(folio_id, posted_at DESC);
CREATE INDEX IF NOT EXISTS idx_housekeeping_property_status ON housekeeping_tasks(property_id, status);
CREATE INDEX IF NOT EXISTS idx_pos_orders_property_created ON pos_orders(property_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_kot_orders_property_status ON kot_orders(property_id, status, created_at);
CREATE INDEX IF NOT EXISTS idx_invoices_property_issued ON invoices(property_id, issued_at DESC);
CREATE INDEX IF NOT EXISTS idx_payments_property_paid ON payments(property_id, paid_at DESC);
CREATE INDEX IF NOT EXISTS idx_inventory_items_property_stock ON inventory_items(property_id, current_stock, min_stock);
CREATE INDEX IF NOT EXISTS idx_inventory_tx_item_created ON inventory_transactions(item_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_guests_org_mobile ON guests(organization_id, mobile);
CREATE INDEX IF NOT EXISTS idx_leads_org_status ON leads(organization_id, status, follow_up_date);
CREATE INDEX IF NOT EXISTS idx_attendance_property_date ON attendance(property_id, attendance_date);
CREATE INDEX IF NOT EXISTS idx_audit_logs_org_created ON audit_logs(organization_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_notifications_user_read ON notifications(user_id, is_read, created_at DESC);

-- ============================================================================
-- PostgreSQL Row-Level Security (RLS) for Multi-Tenant Production Isolation
-- Set session context per transaction:
--   SET LOCAL app.organization_id = '<uuid>';
-- ============================================================================
ALTER TABLE properties ENABLE ROW LEVEL SECURITY;
ALTER TABLE reservations ENABLE ROW LEVEL SECURITY;
ALTER TABLE guests ENABLE ROW LEVEL SECURITY;
ALTER TABLE pos_orders ENABLE ROW LEVEL SECURITY;
ALTER TABLE invoices ENABLE ROW LEVEL SECURITY;
ALTER TABLE payments ENABLE ROW LEVEL SECURITY;
ALTER TABLE inventory_items ENABLE ROW LEVEL SECURITY;
ALTER TABLE inventory_transactions ENABLE ROW LEVEL SECURITY;
ALTER TABLE employees ENABLE ROW LEVEL SECURITY;
ALTER TABLE audit_logs ENABLE ROW LEVEL SECURITY;

DO $$
DECLARE
  tbl TEXT;
BEGIN
  FOREACH tbl IN ARRAY ARRAY[
    'properties','reservations','guests','pos_orders','invoices',
    'payments','inventory_items','inventory_transactions','employees','audit_logs'
  ] LOOP
    EXECUTE format('DROP POLICY IF EXISTS tenant_isolation_%I ON %I', tbl, tbl);
    EXECUTE format(
      'CREATE POLICY tenant_isolation_%I ON %I USING (
        current_setting(''app.organization_id'', true) IS NULL
        OR current_setting(''app.organization_id'', true) = ''''
        OR organization_id::text = current_setting(''app.organization_id'', true)
      )',
      tbl, tbl
    );
  END LOOP;
END $$;
