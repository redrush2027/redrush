# Rentcot Resort OS — Security Architecture & Controls

## 1. Authentication & Session Security
- Passwords hashed with `scrypt` (Node.js native `crypto.scryptSync` with per-user 16-byte cryptographic salt and timing-safe comparison `crypto.timingSafeEqual`).
- Short-lived signed JWT access tokens (15m–1h) + rotating refresh tokens stored hashed in `sessions`.
- Secure logout revokes active session tokens immediately.

## 2. Multi-Tenant & Property Isolation
- Every tenant-owned table includes `organization_id` (and `property_id` where property-scoped).
- Server-side `TenantContextGuard` derives `organizationId` exclusively from the verified JWT/user record—never trusted from request body.
- Property selector (`X-Property-Id` or query `propertyId`) is validated against `user_property_access` on every request; unauthorized property access returns `403 Forbidden`.
- PostgreSQL Row-Level Security (RLS) policies are included in `database/migrations/002_rls_and_indexes.sql` for Supabase/Postgres production deployments.

## 3. Role-Based Access Control (RBAC)
- 13 built-in roles (`super_admin`, `org_owner`, `property_manager`, `front_office_manager`, `receptionist`, `restaurant_manager`, `cashier`, `kitchen_staff`, `inventory_manager`, `hr_manager`, `employee`, `accountant`, `management_viewer`) + support for custom roles.
- Granular permissions (`view`, `create`, `edit`, `delete`, `approve`, `export`, `refund`, `financial_visibility`) enforced via `@RequirePermissions(...)` guards on backend controllers.

## 4. Data & Input Security
- Parameterized SQL queries exclusively (zero string interpolation in SQL).
- Strict DTO validation via Zod / NestJS validation pipes.
- Helmet security headers, CORS allowlist, and rate limiting on auth & public booking endpoints.
- Sensitive fields (`password`, `password_hash`, `token`, `secret`, `api_key`, `id_number`) automatically redacted from `audit_logs`.
- Inventory QR codes encode opaque tokens (`RR-QR-<uuid>`) resolved only through authenticated API endpoints—never exposing purchase price or stock data publicly.
- Privileged secrets (DB credentials, JWT secrets, Razorpay secret, WhatsApp API token) are backend-only environment variables and never exposed to Next.js client bundles (`NEXT_PUBLIC_*`).
