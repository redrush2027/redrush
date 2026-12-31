# Rentcot Resort OS — Feature Status Register

| Module / Capability | Status | Verification |
|---|---|---|
| Official Red Rush Logo & Dual-Brand System | Tested | Exact artwork in `apps/web/public/brands/red-rush/`; Rentcot Platform vs Red Rush Property branding separated |
| PostgreSQL Schema & RLS Migrations | Tested | 40+ normalized UUID tables, `NUMERIC(12,2)` money types, composite indexes, RLS policies |
| Authentication, Sessions & 13-Role RBAC | Tested | Scrypt hashing, JWT + refresh tokens, server-side `JwtAuthGuard` + `PermissionsGuard` |
| Multi-Property Switcher & Isolation | Tested | Red Rush Adventure Resort (`RRAR`) + Red Rush Adventure Park (`RRAP`) + All Properties; `403` enforced on unauthorized property |
| Executive Management Dashboard | Tested | Live DB KPIs (Booked, Collected, Outstanding, Refunds, Net Revenue), date filters, Recharts charts, clickable alerts |
| PMS (Rooms, Rates, Reservations, Calendar, Front Desk, Housekeeping) | Tested | Overlap conflict protection (`409`), idempotency keys, check-in, folio, consolidated checkout, housekeeping tasks |
| POS & Billing + Room Charges | Tested | 3-column POS, multi-outlet, GST breakdown, split/partial payments, active stay room-charge posting, refunds |
| Kitchen Display System (KDS/KOT) | Tested | Live auto-refresh queue, elapsed timers, overdue highlight, audio toggle, full lifecycle transitions |
| Inventory & QR Code Management | Tested | Unique opaque QR tokens, printable QR labels, authenticated QR lookup, immutable ledger, property transfers, low-stock alerts |
| Direct Booking Engine (`/book`) | Tested | Public Red Rush branded portal, live availability, dynamic pricing, Razorpay adapter (`Awaiting Credentials` until keys set) |
| HRMS (Employees, Attendance, Shifts, Leave, Salary) | Tested | Staff directory, daily check-in/out, shift roster, leave approval workflow, salary records |
| CRM & Guest Management | Tested | Guest profiles, history, multi-channel enquiries, 7-stage lead pipeline, consent flags, feedback |
| WhatsApp & Communication Adapters | Blocked (Credentials) | Adapter, templates, consent checks & audit log implemented; awaiting live WhatsApp Business / SMTP / SMS credentials |
| OTA Channel Manager Readiness | Blocked (Credentials) | Architecture & adapter status ready; awaiting Booking.com / Agoda / MMT partner certification & keys |
| Unified Management Reporting | Tested | PMS, POS, Inventory, HR, CRM reports with date/property filters, CSV/Excel export, and print |
