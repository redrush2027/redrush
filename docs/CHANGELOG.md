# Rentcot Resort OS — Changelog

## [2.0.0] - 2026-12-31
### Initial Enterprise Build
- Established monorepo (`apps/api`, `apps/web`, `packages/shared`, `database/migrations`).
- Integrated official Red Rush Adventure Resort logo assets under `/public/brands/red-rush/` with strict brand separation between Rentcot Platform and Red Rush Ventures tenant themes.
- Configured initial tenant **RED RUSH VENTURES** (`GSTIN: 36COBPK6401E1ZD`) with two properties: **Red Rush Adventure Resort** and **Red Rush Adventure Park**.
- Implemented PostgreSQL schema covering Organizations, Multi-Property RBAC, PMS, POS, KDS/KOT, Inventory + QR Ledger, CRM, HRMS, Direct Booking Engine, Communications, Audit Logs, and Unified Reporting.
- Built NestJS REST API with Swagger docs, tenant/property isolation, overlap-protected reservations, decimal-safe billing, and integration adapters.
- Built Next.js responsive PWA frontend with Executive Dashboard, Property Switcher, Global Search, Quick Create, PMS Calendar/Front Desk/Housekeeping, 3-column POS, full-screen KDS, QR Inventory, CRM Pipeline, HRMS, Reports, Settings, and public `/book` Direct Booking Engine.
