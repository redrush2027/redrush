-- ============================================================================
-- Rentcot Resort OS (Red Rush Ventures) — Unified Supabase SQL Migration Script
-- Safe & Idempotent: Combines migrations 001 through 010
-- ============================================================================

BEGIN;

CREATE TABLE IF NOT EXISTS _schema_migrations (
  filename VARCHAR(255) PRIMARY KEY,
  applied_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- >>> MIGRATION: 001_initial_schema.sql
-- ============================================================================
-- Rentcot Resort OS — 001 Initial Normalized Multi-Tenant PostgreSQL Schema
-- All primary keys: UUID | All monetary values: NUMERIC(12,2) | UTC TIMESTAMPTZ
-- ============================================================================

-- 1. ORGANIZATION & ACCESS CONTROL
CREATE TABLE IF NOT EXISTS organizations (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  name VARCHAR(200) NOT NULL,
  slug VARCHAR(120) NOT NULL UNIQUE,
  gstin VARCHAR(32),
  email VARCHAR(200),
  phone VARCHAR(40),
  address TEXT,
  logo_url TEXT,
  theme_config JSONB NOT NULL DEFAULT '{}'::jsonb,
  status VARCHAR(32) NOT NULL DEFAULT 'active',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS properties (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id UUID NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  name VARCHAR(200) NOT NULL,
  code VARCHAR(32) NOT NULL,
  property_type VARCHAR(64) NOT NULL DEFAULT 'resort',
  description TEXT,
  logo_url TEXT,
  address TEXT,
  city VARCHAR(120),
  state VARCHAR(120),
  country VARCHAR(120) DEFAULT 'India',
  postal_code VARCHAR(24),
  phone VARCHAR(40),
  email VARCHAR(200),
  gstin VARCHAR(32),
  checkin_time VARCHAR(16) NOT NULL DEFAULT '14:00',
  checkout_time VARCHAR(16) NOT NULL DEFAULT '11:00',
  timezone VARCHAR(64) NOT NULL DEFAULT 'Asia/Kolkata',
  currency VARCHAR(8) NOT NULL DEFAULT 'INR',
  invoice_prefix VARCHAR(24) NOT NULL DEFAULT 'INV',
  invoice_counter INTEGER NOT NULL DEFAULT 1000,
  theme_config JSONB NOT NULL DEFAULT '{}'::jsonb,
  status VARCHAR(32) NOT NULL DEFAULT 'active',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (organization_id, code)
);

CREATE TABLE IF NOT EXISTS users (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id UUID NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  email VARCHAR(200) NOT NULL UNIQUE,
  password_hash TEXT NOT NULL,
  is_super_admin BOOLEAN NOT NULL DEFAULT FALSE,
  status VARCHAR(32) NOT NULL DEFAULT 'active',
  last_login_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS user_profiles (
  user_id UUID PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  full_name VARCHAR(200) NOT NULL,
  phone VARCHAR(40),
  avatar_url TEXT,
  last_property_id UUID REFERENCES properties(id) ON DELETE SET NULL,
  theme_preference VARCHAR(32) NOT NULL DEFAULT 'light',
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS roles (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id UUID REFERENCES organizations(id) ON DELETE CASCADE,
  name VARCHAR(120) NOT NULL,
  slug VARCHAR(80) NOT NULL,
  description TEXT,
  is_system BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (organization_id, slug)
);

CREATE TABLE IF NOT EXISTS permissions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  module VARCHAR(64) NOT NULL,
  action VARCHAR(64) NOT NULL,
  code VARCHAR(128) NOT NULL UNIQUE,
  description TEXT
);

CREATE TABLE IF NOT EXISTS role_permissions (
  role_id UUID NOT NULL REFERENCES roles(id) ON DELETE CASCADE,
  permission_id UUID NOT NULL REFERENCES permissions(id) ON DELETE CASCADE,
  PRIMARY KEY (role_id, permission_id)
);

CREATE TABLE IF NOT EXISTS user_roles (
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  role_id UUID NOT NULL REFERENCES roles(id) ON DELETE CASCADE,
  PRIMARY KEY (user_id, role_id)
);

CREATE TABLE IF NOT EXISTS user_property_access (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  property_id UUID REFERENCES properties(id) ON DELETE CASCADE,
  access_all_properties BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS sessions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  refresh_token_hash TEXT NOT NULL,
  user_agent TEXT,
  ip_address VARCHAR(64),
  expires_at TIMESTAMPTZ NOT NULL,
  revoked_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 2. CRM & GUEST MANAGEMENT (created before reservations so guests FK works)
CREATE TABLE IF NOT EXISTS guests (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id UUID NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  guest_code VARCHAR(40) NOT NULL,
  full_name VARCHAR(200) NOT NULL,
  mobile VARCHAR(40) NOT NULL,
  email VARCHAR(200),
  address TEXT,
  city VARCHAR(120),
  category VARCHAR(40) NOT NULL DEFAULT 'new', -- new, repeat, vip, high_value, inactive
  marketing_consent BOOLEAN NOT NULL DEFAULT FALSE,
  whatsapp_opt_in BOOLEAN NOT NULL DEFAULT FALSE,
  notes TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (organization_id, guest_code)
);

CREATE TABLE IF NOT EXISTS guest_preferences (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id UUID NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  guest_id UUID NOT NULL REFERENCES guests(id) ON DELETE CASCADE,
  preference_key VARCHAR(80) NOT NULL,
  preference_value TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS guest_interactions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id UUID NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  property_id UUID REFERENCES properties(id) ON DELETE SET NULL,
  guest_id UUID NOT NULL REFERENCES guests(id) ON DELETE CASCADE,
  channel VARCHAR(40) NOT NULL, -- phone, whatsapp, email, in_person
  summary TEXT NOT NULL,
  created_by UUID REFERENCES users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 3. PROPERTY MANAGEMENT SYSTEM (PMS)
CREATE TABLE IF NOT EXISTS room_amenities (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id UUID NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  name VARCHAR(100) NOT NULL,
  icon VARCHAR(64),
  UNIQUE (organization_id, name)
);

CREATE TABLE IF NOT EXISTS room_categories (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id UUID NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  property_id UUID NOT NULL REFERENCES properties(id) ON DELETE CASCADE,
  name VARCHAR(160) NOT NULL,
  code VARCHAR(40) NOT NULL,
  accommodation_type VARCHAR(40) NOT NULL DEFAULT 'room', -- room, cottage, villa, tent, chalet
  base_price NUMERIC(12,2) NOT NULL DEFAULT 0.00,
  seasonal_price NUMERIC(12,2),
  max_adults INTEGER NOT NULL DEFAULT 2,
  max_children INTEGER NOT NULL DEFAULT 2,
  extra_adult_price NUMERIC(12,2) NOT NULL DEFAULT 1000.00,
  extra_child_price NUMERIC(12,2) NOT NULL DEFAULT 500.00,
  tax_rate_percent NUMERIC(5,2) NOT NULL DEFAULT 12.00,
  amenities JSONB NOT NULL DEFAULT '[]'::jsonb,
  images JSONB NOT NULL DEFAULT '[]'::jsonb,
  description TEXT,
  status VARCHAR(32) NOT NULL DEFAULT 'active',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (property_id, code)
);

CREATE TABLE IF NOT EXISTS rooms (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id UUID NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  property_id UUID NOT NULL REFERENCES properties(id) ON DELETE CASCADE,
  category_id UUID NOT NULL REFERENCES room_categories(id) ON DELETE RESTRICT,
  room_number VARCHAR(40) NOT NULL,
  name VARCHAR(160) NOT NULL,
  floor VARCHAR(40) DEFAULT 'Ground',
  adult_capacity INTEGER NOT NULL DEFAULT 2,
  child_capacity INTEGER NOT NULL DEFAULT 2,
  operational_status VARCHAR(32) NOT NULL DEFAULT 'available', -- available, occupied, maintenance, out_of_service
  housekeeping_status VARCHAR(32) NOT NULL DEFAULT 'clean', -- dirty, cleaning_assigned, cleaning_in_progress, clean, inspected, maintenance_required
  notes TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (property_id, room_number)
);

CREATE TABLE IF NOT EXISTS rate_plans (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id UUID NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  property_id UUID NOT NULL REFERENCES properties(id) ON DELETE CASCADE,
  name VARCHAR(140) NOT NULL,
  plan_type VARCHAR(40) NOT NULL DEFAULT 'standard', -- standard, weekend, seasonal, holiday, promo
  meal_plan VARCHAR(40) NOT NULL DEFAULT 'CP', -- EP, CP, MAP, AP
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS room_rates (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id UUID NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  property_id UUID NOT NULL REFERENCES properties(id) ON DELETE CASCADE,
  category_id UUID NOT NULL REFERENCES room_categories(id) ON DELETE CASCADE,
  rate_plan_id UUID REFERENCES rate_plans(id) ON DELETE SET NULL,
  name VARCHAR(160) NOT NULL,
  start_date DATE NOT NULL,
  end_date DATE NOT NULL,
  weekday_price NUMERIC(12,2) NOT NULL,
  weekend_price NUMERIC(12,2) NOT NULL,
  extra_adult_price NUMERIC(12,2) NOT NULL DEFAULT 1000.00,
  extra_child_price NUMERIC(12,2) NOT NULL DEFAULT 500.00,
  priority INTEGER NOT NULL DEFAULT 10,
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS room_blocks (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id UUID NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  property_id UUID NOT NULL REFERENCES properties(id) ON DELETE CASCADE,
  room_id UUID NOT NULL REFERENCES rooms(id) ON DELETE CASCADE,
  start_date DATE NOT NULL,
  end_date DATE NOT NULL,
  reason VARCHAR(200) NOT NULL,
  created_by UUID REFERENCES users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS reservations (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id UUID NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  property_id UUID NOT NULL REFERENCES properties(id) ON DELETE CASCADE,
  booking_reference VARCHAR(48) NOT NULL UNIQUE,
  guest_id UUID NOT NULL REFERENCES guests(id) ON DELETE RESTRICT,
  rate_plan_id UUID REFERENCES rate_plans(id) ON DELETE SET NULL,
  check_in_date DATE NOT NULL,
  check_out_date DATE NOT NULL,
  adults INTEGER NOT NULL DEFAULT 2,
  children INTEGER NOT NULL DEFAULT 0,
  status VARCHAR(32) NOT NULL DEFAULT 'confirmed', -- enquiry, tentative, confirmed, checked_in, checked_out, cancelled, no_show
  source VARCHAR(48) NOT NULL DEFAULT 'direct', -- direct, walk_in, phone, whatsapp, booking_engine, ota_booking, ota_mmt, ota_agoda
  subtotal_amount NUMERIC(12,2) NOT NULL DEFAULT 0.00,
  discount_amount NUMERIC(12,2) NOT NULL DEFAULT 0.00,
  tax_amount NUMERIC(12,2) NOT NULL DEFAULT 0.00,
  total_amount NUMERIC(12,2) NOT NULL DEFAULT 0.00,
  advance_paid NUMERIC(12,2) NOT NULL DEFAULT 0.00,
  balance_due NUMERIC(12,2) NOT NULL DEFAULT 0.00,
  special_requests TEXT,
  cancellation_reason TEXT,
  idempotency_key VARCHAR(120) UNIQUE,
  created_by UUID REFERENCES users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CHECK (check_out_date > check_in_date)
);

CREATE TABLE IF NOT EXISTS reservation_rooms (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id UUID NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  property_id UUID NOT NULL REFERENCES properties(id) ON DELETE CASCADE,
  reservation_id UUID NOT NULL REFERENCES reservations(id) ON DELETE CASCADE,
  room_id UUID NOT NULL REFERENCES rooms(id) ON DELETE RESTRICT,
  category_id UUID NOT NULL REFERENCES room_categories(id) ON DELETE RESTRICT,
  nightly_rate NUMERIC(12,2) NOT NULL,
  nights INTEGER NOT NULL,
  line_total NUMERIC(12,2) NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS reservation_guests (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  reservation_id UUID NOT NULL REFERENCES reservations(id) ON DELETE CASCADE,
  full_name VARCHAR(200) NOT NULL,
  age INTEGER,
  id_type VARCHAR(48),
  id_reference_masked VARCHAR(64)
);

CREATE TABLE IF NOT EXISTS guest_folios (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id UUID NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  property_id UUID NOT NULL REFERENCES properties(id) ON DELETE CASCADE,
  reservation_id UUID NOT NULL UNIQUE REFERENCES reservations(id) ON DELETE CASCADE,
  guest_id UUID NOT NULL REFERENCES guests(id) ON DELETE RESTRICT,
  folio_number VARCHAR(48) NOT NULL UNIQUE,
  status VARCHAR(32) NOT NULL DEFAULT 'open', -- open, settled, closed
  total_charges NUMERIC(12,2) NOT NULL DEFAULT 0.00,
  total_payments NUMERIC(12,2) NOT NULL DEFAULT 0.00,
  balance_due NUMERIC(12,2) NOT NULL DEFAULT 0.00,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS folio_charges (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id UUID NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  property_id UUID NOT NULL REFERENCES properties(id) ON DELETE CASCADE,
  folio_id UUID NOT NULL REFERENCES guest_folios(id) ON DELETE CASCADE,
  charge_type VARCHAR(40) NOT NULL, -- accommodation, pos_restaurant, pos_activity, service, discount, tax
  reference_id UUID,
  description VARCHAR(240) NOT NULL,
  quantity NUMERIC(10,2) NOT NULL DEFAULT 1,
  unit_price NUMERIC(12,2) NOT NULL,
  tax_amount NUMERIC(12,2) NOT NULL DEFAULT 0.00,
  total_amount NUMERIC(12,2) NOT NULL,
  posted_by UUID REFERENCES users(id) ON DELETE SET NULL,
  posted_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS checkin_records (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id UUID NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  property_id UUID NOT NULL REFERENCES properties(id) ON DELETE CASCADE,
  reservation_id UUID NOT NULL REFERENCES reservations(id) ON DELETE CASCADE,
  guest_id UUID NOT NULL REFERENCES guests(id) ON DELETE RESTRICT,
  room_id UUID NOT NULL REFERENCES rooms(id) ON DELETE RESTRICT,
  id_document_type VARCHAR(48),
  id_reference_masked VARCHAR(64),
  verified_by UUID REFERENCES users(id) ON DELETE SET NULL,
  notes TEXT,
  checked_in_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS checkout_records (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id UUID NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  property_id UUID NOT NULL REFERENCES properties(id) ON DELETE CASCADE,
  reservation_id UUID NOT NULL REFERENCES reservations(id) ON DELETE CASCADE,
  folio_id UUID NOT NULL REFERENCES guest_folios(id) ON DELETE RESTRICT,
  invoice_id UUID,
  final_total NUMERIC(12,2) NOT NULL,
  final_paid NUMERIC(12,2) NOT NULL,
  outstanding_at_checkout NUMERIC(12,2) NOT NULL DEFAULT 0.00,
  processed_by UUID REFERENCES users(id) ON DELETE SET NULL,
  notes TEXT,
  checked_out_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 4. HRMS (created before housekeeping_tasks so employee assignment FK works)
CREATE TABLE IF NOT EXISTS departments (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id UUID NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  property_id UUID REFERENCES properties(id) ON DELETE CASCADE,
  name VARCHAR(120) NOT NULL,
  code VARCHAR(40) NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS designations (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id UUID NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  department_id UUID REFERENCES departments(id) ON DELETE SET NULL,
  title VARCHAR(120) NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS employees (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id UUID NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  property_id UUID NOT NULL REFERENCES properties(id) ON DELETE CASCADE,
  user_id UUID REFERENCES users(id) ON DELETE SET NULL,
  employee_code VARCHAR(40) NOT NULL,
  full_name VARCHAR(200) NOT NULL,
  phone VARCHAR(40),
  email VARCHAR(200),
  address TEXT,
  department_id UUID REFERENCES departments(id) ON DELETE SET NULL,
  designation_id UUID REFERENCES designations(id) ON DELETE SET NULL,
  joining_date DATE NOT NULL,
  employment_status VARCHAR(32) NOT NULL DEFAULT 'active', -- active, on_leave, suspended, terminated
  emergency_contact VARCHAR(200),
  documents JSONB NOT NULL DEFAULT '[]'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (organization_id, employee_code)
);

CREATE TABLE IF NOT EXISTS housekeeping_tasks (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id UUID NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  property_id UUID NOT NULL REFERENCES properties(id) ON DELETE CASCADE,
  room_id UUID NOT NULL REFERENCES rooms(id) ON DELETE CASCADE,
  assigned_employee_id UUID REFERENCES employees(id) ON DELETE SET NULL,
  task_type VARCHAR(48) NOT NULL DEFAULT 'checkout_clean', -- checkout_clean, stayover_clean, deep_clean, maintenance
  priority VARCHAR(24) NOT NULL DEFAULT 'normal', -- low, normal, high, urgent
  status VARCHAR(32) NOT NULL DEFAULT 'dirty', -- dirty, cleaning_assigned, cleaning_in_progress, clean, inspected, maintenance_required
  notes TEXT,
  started_at TIMESTAMPTZ,
  completed_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 5. POS & KITCHEN DISPLAY SYSTEM (KOT)
CREATE TABLE IF NOT EXISTS outlets (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id UUID NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  property_id UUID NOT NULL REFERENCES properties(id) ON DELETE CASCADE,
  name VARCHAR(160) NOT NULL,
  code VARCHAR(40) NOT NULL,
  outlet_type VARCHAR(48) NOT NULL, -- restaurant, cafe, bar, activity_counter, reception
  service_charge_percent NUMERIC(5,2) NOT NULL DEFAULT 0.00,
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (property_id, code)
);

CREATE TABLE IF NOT EXISTS tables (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id UUID NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  property_id UUID NOT NULL REFERENCES properties(id) ON DELETE CASCADE,
  outlet_id UUID NOT NULL REFERENCES outlets(id) ON DELETE CASCADE,
  table_number VARCHAR(32) NOT NULL,
  capacity INTEGER NOT NULL DEFAULT 4,
  status VARCHAR(32) NOT NULL DEFAULT 'available', -- available, occupied, reserved
  UNIQUE (outlet_id, table_number)
);

CREATE TABLE IF NOT EXISTS product_categories (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id UUID NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  property_id UUID NOT NULL REFERENCES properties(id) ON DELETE CASCADE,
  outlet_id UUID REFERENCES outlets(id) ON DELETE CASCADE,
  name VARCHAR(120) NOT NULL,
  sort_order INTEGER NOT NULL DEFAULT 0,
  is_active BOOLEAN NOT NULL DEFAULT TRUE
);

CREATE TABLE IF NOT EXISTS inventory_categories (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id UUID NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  name VARCHAR(120) NOT NULL,
  UNIQUE (organization_id, name)
);

CREATE TABLE IF NOT EXISTS inventory_locations (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id UUID NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  property_id UUID REFERENCES properties(id) ON DELETE CASCADE,
  name VARCHAR(160) NOT NULL,
  is_central BOOLEAN NOT NULL DEFAULT FALSE
);

CREATE TABLE IF NOT EXISTS suppliers (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id UUID NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  name VARCHAR(200) NOT NULL,
  contact_person VARCHAR(160),
  phone VARCHAR(40),
  email VARCHAR(200),
  gstin VARCHAR(32),
  address TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS inventory_items (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id UUID NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  property_id UUID NOT NULL REFERENCES properties(id) ON DELETE CASCADE,
  category_id UUID REFERENCES inventory_categories(id) ON DELETE SET NULL,
  supplier_id UUID REFERENCES suppliers(id) ON DELETE SET NULL,
  location_id UUID REFERENCES inventory_locations(id) ON DELETE SET NULL,
  sku VARCHAR(64) NOT NULL,
  name VARCHAR(200) NOT NULL,
  description TEXT,
  unit VARCHAR(32) NOT NULL DEFAULT 'pcs',
  purchase_price NUMERIC(12,2) NOT NULL DEFAULT 0.00,
  current_stock NUMERIC(12,3) NOT NULL DEFAULT 0.000,
  min_stock NUMERIC(12,3) NOT NULL DEFAULT 5.000,
  reorder_level NUMERIC(12,3) NOT NULL DEFAULT 10.000,
  qr_token VARCHAR(80) NOT NULL UNIQUE,
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (property_id, sku)
);

CREATE TABLE IF NOT EXISTS products (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id UUID NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  property_id UUID NOT NULL REFERENCES properties(id) ON DELETE CASCADE,
  outlet_id UUID NOT NULL REFERENCES outlets(id) ON DELETE CASCADE,
  category_id UUID REFERENCES product_categories(id) ON DELETE SET NULL,
  inventory_item_id UUID REFERENCES inventory_items(id) ON DELETE SET NULL,
  sku VARCHAR(64) NOT NULL,
  name VARCHAR(200) NOT NULL,
  description TEXT,
  image_url TEXT,
  selling_price NUMERIC(12,2) NOT NULL,
  tax_rate_percent NUMERIC(5,2) NOT NULL DEFAULT 5.00,
  unit VARCHAR(32) NOT NULL DEFAULT 'unit',
  requires_kot BOOLEAN NOT NULL DEFAULT FALSE,
  station VARCHAR(64) DEFAULT 'Main Kitchen',
  is_available BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (property_id, sku)
);

CREATE TABLE IF NOT EXISTS product_variants (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  product_id UUID NOT NULL REFERENCES products(id) ON DELETE CASCADE,
  name VARCHAR(120) NOT NULL,
  price_delta NUMERIC(12,2) NOT NULL DEFAULT 0.00
);

CREATE TABLE IF NOT EXISTS pos_orders (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id UUID NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  property_id UUID NOT NULL REFERENCES properties(id) ON DELETE CASCADE,
  outlet_id UUID NOT NULL REFERENCES outlets(id) ON DELETE RESTRICT,
  order_number VARCHAR(48) NOT NULL UNIQUE,
  order_type VARCHAR(32) NOT NULL DEFAULT 'dine_in', -- dine_in, takeaway, room_service, activity_counter
  table_id UUID REFERENCES tables(id) ON DELETE SET NULL,
  guest_id UUID REFERENCES guests(id) ON DELETE SET NULL,
  reservation_id UUID REFERENCES reservations(id) ON DELETE SET NULL,
  room_id UUID REFERENCES rooms(id) ON DELETE SET NULL,
  subtotal_amount NUMERIC(12,2) NOT NULL DEFAULT 0.00,
  discount_amount NUMERIC(12,2) NOT NULL DEFAULT 0.00,
  tax_amount NUMERIC(12,2) NOT NULL DEFAULT 0.00,
  service_charge_amount NUMERIC(12,2) NOT NULL DEFAULT 0.00,
  total_amount NUMERIC(12,2) NOT NULL DEFAULT 0.00,
  paid_amount NUMERIC(12,2) NOT NULL DEFAULT 0.00,
  payment_status VARCHAR(32) NOT NULL DEFAULT 'pending', -- pending, partially_paid, paid, refunded, partially_refunded
  status VARCHAR(32) NOT NULL DEFAULT 'open', -- open, completed, cancelled
  notes TEXT,
  cashier_id UUID REFERENCES users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS pos_order_items (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  pos_order_id UUID NOT NULL REFERENCES pos_orders(id) ON DELETE CASCADE,
  product_id UUID NOT NULL REFERENCES products(id) ON DELETE RESTRICT,
  product_name VARCHAR(200) NOT NULL,
  quantity NUMERIC(10,2) NOT NULL,
  unit_price NUMERIC(12,2) NOT NULL,
  discount_amount NUMERIC(12,2) NOT NULL DEFAULT 0.00,
  tax_rate_percent NUMERIC(5,2) NOT NULL DEFAULT 5.00,
  tax_amount NUMERIC(12,2) NOT NULL DEFAULT 0.00,
  total_amount NUMERIC(12,2) NOT NULL,
  modifiers JSONB NOT NULL DEFAULT '[]'::jsonb,
  notes TEXT
);

CREATE TABLE IF NOT EXISTS kot_orders (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id UUID NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  property_id UUID NOT NULL REFERENCES properties(id) ON DELETE CASCADE,
  pos_order_id UUID NOT NULL REFERENCES pos_orders(id) ON DELETE CASCADE,
  outlet_id UUID NOT NULL REFERENCES outlets(id) ON DELETE RESTRICT,
  kot_number VARCHAR(48) NOT NULL UNIQUE,
  station VARCHAR(64) NOT NULL DEFAULT 'Main Kitchen',
  table_label VARCHAR(48),
  room_label VARCHAR(48),
  guest_name VARCHAR(200),
  status VARCHAR(32) NOT NULL DEFAULT 'new', -- new, accepted, preparing, ready, served, cancelled
  cancellation_reason TEXT,
  notes TEXT,
  accepted_at TIMESTAMPTZ,
  preparing_at TIMESTAMPTZ,
  ready_at TIMESTAMPTZ,
  served_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS kot_order_items (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  kot_order_id UUID NOT NULL REFERENCES kot_orders(id) ON DELETE CASCADE,
  product_name VARCHAR(200) NOT NULL,
  quantity NUMERIC(10,2) NOT NULL,
  special_instructions TEXT
);

-- 6. FINANCIAL & BILLING
CREATE TABLE IF NOT EXISTS tax_configurations (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id UUID NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  property_id UUID REFERENCES properties(id) ON DELETE CASCADE,
  name VARCHAR(120) NOT NULL,
  rate_percent NUMERIC(5,2) NOT NULL,
  cgst_percent NUMERIC(5,2) NOT NULL,
  sgst_percent NUMERIC(5,2) NOT NULL,
  category VARCHAR(48) NOT NULL DEFAULT 'accommodation', -- accommodation, restaurant, activity
  is_active BOOLEAN NOT NULL DEFAULT TRUE
);

CREATE TABLE IF NOT EXISTS discounts (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id UUID NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  property_id UUID REFERENCES properties(id) ON DELETE CASCADE,
  code VARCHAR(48) NOT NULL,
  name VARCHAR(140) NOT NULL,
  discount_type VARCHAR(24) NOT NULL DEFAULT 'percentage', -- percentage, fixed
  value NUMERIC(12,2) NOT NULL,
  is_active BOOLEAN NOT NULL DEFAULT TRUE
);

CREATE TABLE IF NOT EXISTS invoices (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id UUID NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  property_id UUID NOT NULL REFERENCES properties(id) ON DELETE CASCADE,
  invoice_number VARCHAR(64) NOT NULL UNIQUE,
  invoice_type VARCHAR(32) NOT NULL, -- reservation, pos, consolidated_checkout
  reservation_id UUID REFERENCES reservations(id) ON DELETE SET NULL,
  pos_order_id UUID REFERENCES pos_orders(id) ON DELETE SET NULL,
  guest_id UUID REFERENCES guests(id) ON DELETE SET NULL,
  customer_name VARCHAR(200) NOT NULL,
  customer_gstin VARCHAR(32),
  subtotal_amount NUMERIC(12,2) NOT NULL DEFAULT 0.00,
  discount_amount NUMERIC(12,2) NOT NULL DEFAULT 0.00,
  cgst_amount NUMERIC(12,2) NOT NULL DEFAULT 0.00,
  sgst_amount NUMERIC(12,2) NOT NULL DEFAULT 0.00,
  tax_amount NUMERIC(12,2) NOT NULL DEFAULT 0.00,
  service_charge_amount NUMERIC(12,2) NOT NULL DEFAULT 0.00,
  total_amount NUMERIC(12,2) NOT NULL DEFAULT 0.00,
  paid_amount NUMERIC(12,2) NOT NULL DEFAULT 0.00,
  refunded_amount NUMERIC(12,2) NOT NULL DEFAULT 0.00,
  balance_due NUMERIC(12,2) NOT NULL DEFAULT 0.00,
  status VARCHAR(32) NOT NULL DEFAULT 'issued', -- issued, partially_paid, paid, refunded, void
  issued_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  created_by UUID REFERENCES users(id) ON DELETE SET NULL
);

CREATE TABLE IF NOT EXISTS invoice_items (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  invoice_id UUID NOT NULL REFERENCES invoices(id) ON DELETE CASCADE,
  description VARCHAR(240) NOT NULL,
  hsn_sac VARCHAR(24),
  quantity NUMERIC(10,2) NOT NULL DEFAULT 1,
  unit_price NUMERIC(12,2) NOT NULL,
  discount_amount NUMERIC(12,2) NOT NULL DEFAULT 0.00,
  tax_rate_percent NUMERIC(5,2) NOT NULL DEFAULT 0.00,
  tax_amount NUMERIC(12,2) NOT NULL DEFAULT 0.00,
  total_amount NUMERIC(12,2) NOT NULL
);

CREATE TABLE IF NOT EXISTS payments (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id UUID NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  property_id UUID NOT NULL REFERENCES properties(id) ON DELETE CASCADE,
  payment_reference VARCHAR(64) NOT NULL UNIQUE,
  invoice_id UUID REFERENCES invoices(id) ON DELETE SET NULL,
  reservation_id UUID REFERENCES reservations(id) ON DELETE SET NULL,
  pos_order_id UUID REFERENCES pos_orders(id) ON DELETE SET NULL,
  guest_id UUID REFERENCES guests(id) ON DELETE SET NULL,
  amount NUMERIC(12,2) NOT NULL CHECK (amount > 0),
  payment_method VARCHAR(32) NOT NULL, -- cash, upi, card, bank_transfer, payment_gateway, room_charge
  status VARCHAR(32) NOT NULL DEFAULT 'paid', -- pending, paid, failed, refunded
  gateway_provider VARCHAR(48),
  gateway_order_id VARCHAR(120),
  gateway_payment_id VARCHAR(120),
  notes TEXT,
  recorded_by UUID REFERENCES users(id) ON DELETE SET NULL,
  paid_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS payment_allocations (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  payment_id UUID NOT NULL REFERENCES payments(id) ON DELETE CASCADE,
  invoice_id UUID NOT NULL REFERENCES invoices(id) ON DELETE CASCADE,
  allocated_amount NUMERIC(12,2) NOT NULL CHECK (allocated_amount > 0),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS refunds (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id UUID NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  property_id UUID NOT NULL REFERENCES properties(id) ON DELETE CASCADE,
  payment_id UUID REFERENCES payments(id) ON DELETE SET NULL,
  invoice_id UUID REFERENCES invoices(id) ON DELETE SET NULL,
  reservation_id UUID REFERENCES reservations(id) ON DELETE SET NULL,
  amount NUMERIC(12,2) NOT NULL CHECK (amount > 0),
  refund_method VARCHAR(32) NOT NULL,
  reason TEXT NOT NULL,
  status VARCHAR(32) NOT NULL DEFAULT 'completed',
  processed_by UUID REFERENCES users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 7. INVENTORY LEDGER & TRANSFERS
CREATE TABLE IF NOT EXISTS inventory_transactions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id UUID NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  property_id UUID NOT NULL REFERENCES properties(id) ON DELETE CASCADE,
  item_id UUID NOT NULL REFERENCES inventory_items(id) ON DELETE RESTRICT,
  location_id UUID REFERENCES inventory_locations(id) ON DELETE SET NULL,
  transaction_type VARCHAR(40) NOT NULL, -- purchase, opening_stock, transfer_received, adjustment_in, consumption, damage, wastage, transfer_out, adjustment_out
  quantity_delta NUMERIC(12,3) NOT NULL,
  balance_after NUMERIC(12,3) NOT NULL,
  unit_cost NUMERIC(12,2) NOT NULL DEFAULT 0.00,
  reference_type VARCHAR(48),
  reference_id UUID,
  notes TEXT,
  created_by UUID REFERENCES users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS purchase_records (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id UUID NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  property_id UUID NOT NULL REFERENCES properties(id) ON DELETE CASCADE,
  supplier_id UUID REFERENCES suppliers(id) ON DELETE SET NULL,
  po_number VARCHAR(48) NOT NULL UNIQUE,
  total_amount NUMERIC(12,2) NOT NULL DEFAULT 0.00,
  status VARCHAR(32) NOT NULL DEFAULT 'received',
  notes TEXT,
  created_by UUID REFERENCES users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS stock_transfers (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id UUID NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  from_property_id UUID NOT NULL REFERENCES properties(id) ON DELETE RESTRICT,
  to_property_id UUID NOT NULL REFERENCES properties(id) ON DELETE RESTRICT,
  transfer_number VARCHAR(48) NOT NULL UNIQUE,
  status VARCHAR(32) NOT NULL DEFAULT 'pending', -- pending, approved, completed, rejected
  notes TEXT,
  requested_by UUID REFERENCES users(id) ON DELETE SET NULL,
  approved_by UUID REFERENCES users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS stock_transfer_items (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  transfer_id UUID NOT NULL REFERENCES stock_transfers(id) ON DELETE CASCADE,
  item_id UUID NOT NULL REFERENCES inventory_items(id) ON DELETE RESTRICT,
  quantity NUMERIC(12,3) NOT NULL CHECK (quantity > 0)
);

-- 8. CRM ENQUIRIES, LEADS & FEEDBACK
CREATE TABLE IF NOT EXISTS enquiries (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id UUID NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  property_id UUID REFERENCES properties(id) ON DELETE SET NULL,
  guest_id UUID REFERENCES guests(id) ON DELETE SET NULL,
  contact_name VARCHAR(200) NOT NULL,
  phone VARCHAR(40) NOT NULL,
  email VARCHAR(200),
  source VARCHAR(48) NOT NULL DEFAULT 'website', -- website, whatsapp, phone, walk_in, social_media, referral, other
  check_in_date DATE,
  check_out_date DATE,
  guest_count INTEGER DEFAULT 2,
  message TEXT,
  status VARCHAR(32) NOT NULL DEFAULT 'new',
  assigned_to UUID REFERENCES users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS leads (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id UUID NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  property_id UUID REFERENCES properties(id) ON DELETE SET NULL,
  enquiry_id UUID REFERENCES enquiries(id) ON DELETE SET NULL,
  guest_id UUID REFERENCES guests(id) ON DELETE SET NULL,
  title VARCHAR(200) NOT NULL,
  contact_name VARCHAR(200) NOT NULL,
  phone VARCHAR(40) NOT NULL,
  email VARCHAR(200),
  source VARCHAR(48) NOT NULL DEFAULT 'website',
  estimated_value NUMERIC(12,2) NOT NULL DEFAULT 0.00,
  status VARCHAR(32) NOT NULL DEFAULT 'new', -- new, contacted, follow_up, interested, negotiation, converted, lost
  follow_up_date DATE,
  assigned_to UUID REFERENCES users(id) ON DELETE SET NULL,
  notes TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS lead_activities (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  lead_id UUID NOT NULL REFERENCES leads(id) ON DELETE CASCADE,
  activity_type VARCHAR(48) NOT NULL,
  notes TEXT NOT NULL,
  created_by UUID REFERENCES users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS feedback (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id UUID NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  property_id UUID NOT NULL REFERENCES properties(id) ON DELETE CASCADE,
  guest_id UUID REFERENCES guests(id) ON DELETE SET NULL,
  reservation_id UUID REFERENCES reservations(id) ON DELETE SET NULL,
  rating INTEGER NOT NULL CHECK (rating BETWEEN 1 AND 5),
  comments TEXT,
  is_complaint BOOLEAN NOT NULL DEFAULT FALSE,
  resolution_status VARCHAR(32) NOT NULL DEFAULT 'open', -- open, in_progress, resolved
  assigned_employee_id UUID REFERENCES employees(id) ON DELETE SET NULL,
  resolution_notes TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS complaints (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id UUID NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  property_id UUID NOT NULL REFERENCES properties(id) ON DELETE CASCADE,
  guest_id UUID REFERENCES guests(id) ON DELETE SET NULL,
  subject VARCHAR(200) NOT NULL,
  description TEXT NOT NULL,
  severity VARCHAR(24) NOT NULL DEFAULT 'medium',
  status VARCHAR(32) NOT NULL DEFAULT 'open',
  assigned_employee_id UUID REFERENCES employees(id) ON DELETE SET NULL,
  resolved_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 9. HRMS ATTENDANCE, SHIFTS, LEAVES & SALARIES
CREATE TABLE IF NOT EXISTS attendance (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id UUID NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  property_id UUID NOT NULL REFERENCES properties(id) ON DELETE CASCADE,
  employee_id UUID NOT NULL REFERENCES employees(id) ON DELETE CASCADE,
  attendance_date DATE NOT NULL,
  check_in_at TIMESTAMPTZ,
  check_out_at TIMESTAMPTZ,
  status VARCHAR(32) NOT NULL DEFAULT 'present', -- present, late, early_exit, absent, half_day, on_leave
  correction_status VARCHAR(32) DEFAULT 'none',
  notes TEXT,
  UNIQUE (employee_id, attendance_date)
);

CREATE TABLE IF NOT EXISTS shifts (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id UUID NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  property_id UUID NOT NULL REFERENCES properties(id) ON DELETE CASCADE,
  name VARCHAR(120) NOT NULL,
  start_time VARCHAR(16) NOT NULL,
  end_time VARCHAR(16) NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS shift_assignments (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id UUID NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  property_id UUID NOT NULL REFERENCES properties(id) ON DELETE CASCADE,
  employee_id UUID NOT NULL REFERENCES employees(id) ON DELETE CASCADE,
  shift_id UUID NOT NULL REFERENCES shifts(id) ON DELETE CASCADE,
  shift_date DATE NOT NULL,
  UNIQUE (employee_id, shift_date)
);

CREATE TABLE IF NOT EXISTS leave_requests (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id UUID NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  property_id UUID NOT NULL REFERENCES properties(id) ON DELETE CASCADE,
  employee_id UUID NOT NULL REFERENCES employees(id) ON DELETE CASCADE,
  leave_type VARCHAR(48) NOT NULL, -- casual, sick, earned, unpaid
  start_date DATE NOT NULL,
  end_date DATE NOT NULL,
  reason TEXT NOT NULL,
  status VARCHAR(32) NOT NULL DEFAULT 'pending', -- pending, approved, rejected
  reviewed_by UUID REFERENCES users(id) ON DELETE SET NULL,
  reviewed_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS salary_records (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id UUID NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  property_id UUID NOT NULL REFERENCES properties(id) ON DELETE CASCADE,
  employee_id UUID NOT NULL REFERENCES employees(id) ON DELETE CASCADE,
  pay_month VARCHAR(7) NOT NULL, -- YYYY-MM
  basic_salary NUMERIC(12,2) NOT NULL DEFAULT 0.00,
  allowances NUMERIC(12,2) NOT NULL DEFAULT 0.00,
  advances NUMERIC(12,2) NOT NULL DEFAULT 0.00,
  deductions NUMERIC(12,2) NOT NULL DEFAULT 0.00,
  net_payable NUMERIC(12,2) NOT NULL DEFAULT 0.00,
  status VARCHAR(32) NOT NULL DEFAULT 'draft', -- draft, approved, recorded
  notes TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (employee_id, pay_month)
);

-- 10. COMMUNICATIONS, NOTIFICATIONS & SYSTEM
CREATE TABLE IF NOT EXISTS whatsapp_templates (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id UUID NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  name VARCHAR(120) NOT NULL,
  event_trigger VARCHAR(64) NOT NULL,
  language VARCHAR(16) NOT NULL DEFAULT 'en',
  body_template TEXT NOT NULL,
  approval_status VARCHAR(32) NOT NULL DEFAULT 'pending_provider',
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS communication_logs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id UUID NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  property_id UUID REFERENCES properties(id) ON DELETE SET NULL,
  guest_id UUID REFERENCES guests(id) ON DELETE SET NULL,
  channel VARCHAR(32) NOT NULL, -- whatsapp, email, sms
  recipient VARCHAR(200) NOT NULL,
  template_name VARCHAR(120),
  message_body TEXT NOT NULL,
  status VARCHAR(32) NOT NULL DEFAULT 'queued', -- queued, sent, delivered, failed, skipped_no_consent, awaiting_credentials
  error_message TEXT,
  retry_count INTEGER NOT NULL DEFAULT 0,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS notification_preferences (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  event_type VARCHAR(64) NOT NULL,
  in_app BOOLEAN NOT NULL DEFAULT TRUE,
  email BOOLEAN NOT NULL DEFAULT FALSE,
  whatsapp BOOLEAN NOT NULL DEFAULT FALSE,
  UNIQUE (user_id, event_type)
);

CREATE TABLE IF NOT EXISTS notifications (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id UUID NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  property_id UUID REFERENCES properties(id) ON DELETE SET NULL,
  user_id UUID REFERENCES users(id) ON DELETE CASCADE,
  event_type VARCHAR(64) NOT NULL,
  title VARCHAR(200) NOT NULL,
  message TEXT NOT NULL,
  link_url VARCHAR(240),
  is_read BOOLEAN NOT NULL DEFAULT FALSE,
  dedupe_key VARCHAR(160),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS audit_logs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id UUID NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  property_id UUID REFERENCES properties(id) ON DELETE SET NULL,
  user_id UUID REFERENCES users(id) ON DELETE SET NULL,
  action VARCHAR(64) NOT NULL,
  module VARCHAR(64) NOT NULL,
  record_id VARCHAR(120),
  previous_value JSONB,
  new_value JSONB,
  ip_address VARCHAR(64),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS system_settings (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id UUID NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  property_id UUID REFERENCES properties(id) ON DELETE CASCADE,
  setting_key VARCHAR(120) NOT NULL,
  setting_value JSONB NOT NULL DEFAULT '{}'::jsonb,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS integration_settings (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id UUID NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  property_id UUID REFERENCES properties(id) ON DELETE CASCADE,
  provider VARCHAR(64) NOT NULL, -- razorpay, whatsapp, smtp_email, sms, ota_channel_manager, storage, maps
  display_name VARCHAR(120) NOT NULL,
  status VARCHAR(32) NOT NULL DEFAULT 'not_configured', -- not_configured, awaiting_credentials, connected, error
  config_public JSONB NOT NULL DEFAULT '{}'::jsonb,
  last_tested_at TIMESTAMPTZ,
  last_error TEXT,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (organization_id, provider)
);

CREATE TABLE IF NOT EXISTS webhook_events (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id UUID REFERENCES organizations(id) ON DELETE SET NULL,
  provider VARCHAR(64) NOT NULL,
  external_event_id VARCHAR(160) NOT NULL UNIQUE,
  event_type VARCHAR(80) NOT NULL,
  payload JSONB NOT NULL,
  processed_at TIMESTAMPTZ,
  status VARCHAR(32) NOT NULL DEFAULT 'received',
  error_message TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS background_jobs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id UUID REFERENCES organizations(id) ON DELETE CASCADE,
  job_type VARCHAR(80) NOT NULL,
  payload JSONB NOT NULL DEFAULT '{}'::jsonb,
  status VARCHAR(32) NOT NULL DEFAULT 'pending',
  attempts INTEGER NOT NULL DEFAULT 0,
  run_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  last_error TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

INSERT INTO _schema_migrations (filename) VALUES ('001_initial_schema.sql') ON CONFLICT (filename) DO NOTHING;

-- >>> MIGRATION: 002_rls_and_indexes.sql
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

INSERT INTO _schema_migrations (filename) VALUES ('002_rls_and_indexes.sql') ON CONFLICT (filename) DO NOTHING;

-- >>> MIGRATION: 003_pms_p0_pack.sql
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

INSERT INTO _schema_migrations (filename) VALUES ('003_pms_p0_pack.sql') ON CONFLICT (filename) DO NOTHING;

-- >>> MIGRATION: 004_tent_glamping_engine.sql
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

INSERT INTO _schema_migrations (filename) VALUES ('004_tent_glamping_engine.sql') ON CONFLICT (filename) DO NOTHING;

-- >>> MIGRATION: 005_tents_b2b_and_slots.sql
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

INSERT INTO _schema_migrations (filename) VALUES ('005_tents_b2b_and_slots.sql') ON CONFLICT (filename) DO NOTHING;

-- >>> MIGRATION: 006_bulk_import_and_rollback.sql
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

INSERT INTO _schema_migrations (filename) VALUES ('006_bulk_import_and_rollback.sql') ON CONFLICT (filename) DO NOTHING;

-- >>> MIGRATION: 007_batch_b_enterprise_suite.sql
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

INSERT INTO _schema_migrations (filename) VALUES ('007_batch_b_enterprise_suite.sql') ON CONFLICT (filename) DO NOTHING;

-- >>> MIGRATION: 008_supabase_rls_and_razorpay_vault.sql
-- ============================================================================
-- Rentcot Resort OS — 008 Encrypted Integration Vault, Payment Idempotency & Supabase RLS Lockdown
-- ============================================================================

-- 1. Encrypted credential column on integration_settings (AES-256-GCM ciphertext, never exposed via config_public)
ALTER TABLE integration_settings
  ADD COLUMN IF NOT EXISTS config_encrypted TEXT;

-- 2. Gateway order & payment tracking on reservations + unique gateway payment index for race-free idempotency
ALTER TABLE reservations
  ADD COLUMN IF NOT EXISTS gateway_order_id VARCHAR(120),
  ADD COLUMN IF NOT EXISTS gateway_payment_id VARCHAR(120);

CREATE INDEX IF NOT EXISTS idx_reservations_gateway_order
  ON reservations(gateway_order_id)
  WHERE gateway_order_id IS NOT NULL;

CREATE UNIQUE INDEX IF NOT EXISTS uq_payments_gateway_payment_id
  ON payments(gateway_payment_id)
  WHERE gateway_payment_id IS NOT NULL;

-- 3. Harden Row-Level Security across ALL public tables for Supabase production safety
-- Ensures PostgREST anon/authenticated keys cannot read or mutate backend-managed tables directly,
-- while the NestJS backend connection (postgres / table owner) operates seamlessly.
DO $$
DECLARE
  rec RECORD;
BEGIN
  FOR rec IN
    SELECT tablename
    FROM pg_tables
    WHERE schemaname = 'public'
  LOOP
    EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY', rec.tablename);
  END LOOP;

  -- Tighten existing tenant_isolation policies so empty session context is only permitted for non-PostgREST backend roles
  FOR rec IN
    SELECT tablename
    FROM pg_tables
    WHERE schemaname = 'public'
      AND tablename IN (
        'properties','reservations','guests','pos_orders','invoices',
        'payments','inventory_items','inventory_transactions','employees','audit_logs'
      )
  LOOP
    EXECUTE format('DROP POLICY IF EXISTS tenant_isolation_%I ON public.%I', rec.tablename, rec.tablename);
    EXECUTE format(
      'CREATE POLICY tenant_isolation_%I ON public.%I USING (
        current_user NOT IN (''anon'', ''authenticated'')
        AND (
          NULLIF(current_setting(''app.organization_id'', true), '''') IS NULL
          OR organization_id::text = current_setting(''app.organization_id'', true)
        )
      )',
      rec.tablename, rec.tablename
    );
  END LOOP;

  -- Revoke direct PostgREST anon/authenticated table access on Supabase if those roles exist
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') THEN
    EXECUTE 'REVOKE ALL ON ALL TABLES IN SCHEMA public FROM anon';
  END IF;
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') THEN
    EXECUTE 'REVOKE ALL ON ALL TABLES IN SCHEMA public FROM authenticated';
  END IF;
END $$;

INSERT INTO _schema_migrations (filename) VALUES ('008_supabase_rls_and_razorpay_vault.sql') ON CONFLICT (filename) DO NOTHING;

-- >>> MIGRATION: 009_room_blocks_block_type.sql
-- ============================================================================
-- Rentcot Resort OS — 009 Ensure room_blocks.block_type Column Exists
-- ============================================================================

ALTER TABLE room_blocks
  ADD COLUMN IF NOT EXISTS block_type VARCHAR(48) NOT NULL DEFAULT 'maintenance';

INSERT INTO _schema_migrations (filename) VALUES ('009_room_blocks_block_type.sql') ON CONFLICT (filename) DO NOTHING;

-- >>> MIGRATION: 010_river_accommodations.sql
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

INSERT INTO _schema_migrations (filename) VALUES ('010_river_accommodations.sql') ON CONFLICT (filename) DO NOTHING;

COMMIT;