# Rentcot Resort OS — PostgreSQL Database Schema

All primary keys use `UUID` (`gen_random_uuid()`). All monetary columns use `NUMERIC(12,2)` (never floating point). All timestamps use `TIMESTAMPTZ`.

## Entity Groups

### 1. Organization & Access Control
- `organizations` — Tenant root (`id`, `name`, `slug`, `gstin`, `email`, `phone`, `address`, `logo_url`, `theme_config`, `status`)
- `properties` — Multi-property units (`id`, `organization_id`, `name`, `code`, `property_type`, `logo_url`, `address`, `phone`, `email`, `gstin`, `checkin_time`, `checkout_time`, `timezone`, `currency`, `invoice_prefix`, `theme_config`, `status`)
- `users` — Auth credentials (`id`, `organization_id`, `email`, `password_hash`, `is_super_admin`, `status`, `last_login_at`)
- `user_profiles` — Display profile (`user_id`, `full_name`, `phone`, `avatar_url`, `last_property_id`, `theme_preference`)
- `roles` — Built-in & custom roles (`id`, `organization_id`, `name`, `slug`, `is_system`)
- `permissions` — Granular module/action keys (`id`, `module`, `action`, `code`)
- `role_permissions` — Role-to-permission join
- `user_roles` — User-to-role join
- `user_property_access` — Property-level RBAC (`user_id`, `property_id`, `access_all_properties`)
- `sessions` — Refresh token hashes & session revocation

### 2. Property Management System (PMS)
- `room_categories` — Room/Cottage/Villa/Tent categories (`id`, `organization_id`, `property_id`, `name`, `code`, `accommodation_type`, `base_price`, `max_adults`, `max_children`, `amenities`, `images`, `description`)
- `rooms` — Physical units (`id`, `organization_id`, `property_id`, `category_id`, `room_number`, `name`, `floor`, `status`, `housekeeping_status`)
- `room_amenities` — Reusable amenity catalog
- `rate_plans` — Standard/Weekend/Seasonal/Holiday/Promo plans
- `room_rates` — Effective-date pricing rules (`category_id`, `rate_plan_id`, `start_date`, `end_date`, `weekday_price`, `weekend_price`, `extra_adult_price`, `extra_child_price`, `priority`)
- `room_blocks` — Maintenance/owner blocks preventing booking
- `reservations` — Booking header (`booking_reference`, `property_id`, `guest_id`, `check_in_date`, `check_out_date`, `adults`, `children`, `status`, `source`, `total_amount`, `tax_amount`, `discount_amount`, `advance_paid`, `balance_due`, `idempotency_key`)
- `reservation_rooms` — Room allocations per reservation (protected against date overlaps)
- `reservation_guests` — Additional occupants
- `guest_folios` — Active stay financial ledger
- `folio_charges` — Accommodation, POS room-charge, activity, service, tax & discount line items
- `checkin_records` — Verified check-in details & protected ID reference metadata
- `checkout_records` — Final settlement snapshot
- `housekeeping_tasks` — Room cleaning & maintenance workflow

### 3. CRM & Guest Management
- `guests`, `guest_preferences`, `guest_interactions`, `enquiries`, `leads`, `lead_activities`, `feedback`, `complaints`

### 4. POS & Kitchen (KDS/KOT)
- `outlets`, `tables`, `product_categories`, `products`, `product_variants`, `pos_orders`, `pos_order_items`, `kot_orders`, `kot_order_items`

### 5. Financial & Billing
- `invoices`, `invoice_items`, `payments`, `payment_allocations`, `refunds`, `tax_configurations`, `discounts`

### 6. Inventory & QR Code Management
- `inventory_categories`, `inventory_locations`, `suppliers`, `inventory_items` (with opaque `qr_token`), `inventory_transactions` (immutable ledger), `purchase_records`, `stock_transfers`, `stock_transfer_items`

### 7. HRMS
- `departments`, `designations`, `employees`, `attendance`, `shifts`, `shift_assignments`, `leave_requests`, `salary_records`

### 8. Communication & System
- `whatsapp_templates`, `communication_logs`, `notification_preferences`, `notifications`, `audit_logs`, `system_settings`, `integration_settings`, `webhook_events`, `background_jobs`

## Key Integrity Constraints
- **Booking Overlap Protection**: Enforced transactionally via row-level locking on `rooms` + date-range overlap check `check_in < existing_check_out AND check_out > existing_check_in` for active statuses (`tentative`, `confirmed`, `checked_in`) and `room_blocks`.
- **Immutable Financial & Inventory Ledgers**: `payments`, `refunds`, and `inventory_transactions` are append-only; corrections use explicit reversal/adjustment entries.
- **Idempotency**: `reservations.idempotency_key` and `webhook_events.external_event_id` carry unique indexes.
