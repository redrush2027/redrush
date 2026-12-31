# Rentcot Resort OS — System Architecture

## 1. Architectural Style: Modular Monolith

Rentcot Resort OS is implemented as a **Modular Monolith** within a `pnpm` monorepo. A modular monolith guarantees ACID transactions across reservations, guest folios, POS billing, payments, and inventory deductions while preserving strict NestJS module boundaries for future extraction if scale demands.

```
rentcot-resort-os/
├── apps/
│   ├── api/                 # NestJS REST API + OpenAPI/Swagger + PostgreSQL
│   │   ├── src/
│   │   │   ├── core/        # Database, Auth, RBAC, Tenant Guard, Audit, Events
│   │   │   ├── modules/     # pms, pos, kot, inventory, crm, hrms, reports, booking, integrations, dashboard, search
│   │   │   └── main.ts
│   │   └── test/            # Unit & Integration tests
│   └── web/                 # Next.js App Router + Tailwind CSS + TanStack Query + Recharts + PWA
│       ├── public/brands/red-rush/  # Official Red Rush logo assets
│       └── src/
│           ├── app/         # (auth), (app) admin shell, /book public booking engine, /kds fullscreen
│           ├── components/  # Design system primitives, shell, charts, forms, modals
│           └── lib/         # API client, tenant theme provider, query hooks, formatters
├── packages/
│   └── shared/              # Shared TypeScript DTOs, Zod schemas, Decimal/Paise money & GST engine
├── database/
│   └── migrations/          # Versioned PostgreSQL SQL migrations (001_initial_schema.sql, 002_rls_and_indexes.sql)
└── docs/                    # Master technical & operational documentation
```

## 2. Database & Multi-Tenant Layer

- **Engine**: PostgreSQL 17 (UUID primary keys, `NUMERIC(12,2)` for all monetary values, foreign keys, composite indexes, Row-Level Security policies).
- **Local & Production Compatibility**:
  - In production / staging (e.g., Supabase PostgreSQL or AWS RDS), `apps/api` connects via `pg.Pool` using `DATABASE_URL`.
  - In local environments without a system PostgreSQL daemon, `apps/api` seamlessly boots an embedded real PostgreSQL 17 engine (`@electric-sql/pglite`) persisted to `.data/rentcot-pg`, executing the exact same SQL migrations, transactions, triggers, and parameterized queries.
- **Tenant Isolation**:
  - Every tenant-owned record carries `organization_id` and (for property-scoped entities) `property_id`.
  - Every authenticated request passes through `JwtAuthGuard` -> `TenantContextGuard` -> `PermissionsGuard`.
  - Property access is validated against `user_property_access` on the server; `All Properties` mode filters explicitly to the user's permitted property IDs.

## 3. Cross-Module Integration Flows

1. **Reservation -> Room Availability -> Folio**:
   - Creating/confirming a reservation runs inside a serializable/locked PostgreSQL transaction checking overlapping active bookings (`tentative`, `confirmed`, `checked_in`) and `room_blocks` for the same room.
   - Check-in initializes/activates a `guest_folios` record and updates room status to `occupied`.
2. **POS -> KOT -> Inventory -> Folio**:
   - Creating a POS order generates `pos_orders` + `pos_order_items`, optionally spawns a `kot_orders` ticket for kitchen items, and if payment method is `room_charge`, validates active stay + matching property and posts a `folio_charges` line item.
   - Inventory-linked items record permanent `inventory_transactions` ledger entries.
3. **Checkout -> Consolidated Invoice -> Payments -> Housekeeping**:
   - Checkout aggregates accommodation charges, POS room charges, activity charges, discounts, and GST into a finalized `invoices` record.
   - Settling payment records immutable `payments` rows, marks checkout complete, and auto-creates a `housekeeping_tasks` record (`dirty`).
4. **Event-Driven Notifications & Audit Logging**:
   - Domain events (`booking.created`, `payment.received`, `kot.ready`, `inventory.low_stock`, etc.) dispatch in-app `notifications` and queue communication adapter jobs (WhatsApp / Email / SMS) respecting consent and duplicate prevention.
   - Mutating endpoints write redacted entries to `audit_logs`.

## 4. Integration Adapter Pattern

All external integrations (`RazorpayAdapter`, `WhatsAppAdapter`, `SmtpEmailAdapter`, `SmsAdapter`, `OtaChannelAdapter`) implement a common `IntegrationAdapter` interface:
- `getStatus()`: returns `not_configured` | `awaiting_credentials` | `connected` | `error`
- `testConnection()`: performs a live verification call; only marks `connected` on verified success
- `handleWebhook()`: verifies cryptographic signatures and enforces idempotency via `webhook_events`
