# Rentcot Resort OS — Product Requirements Document (PRD)

**Version:** 2.0  
**Product:** Rentcot Resort & Event Management Operating System  
**Publisher:** Rentcot (Multi-tenant SaaS)  
**Initial Customer:** RED RUSH VENTURES (GSTIN: `36COBPK6401E1ZD`)  
**Initial Properties:**
1. **Red Rush Adventure Resort** (`RRAR`) — Sy No 97, Sarpanpally Lake Road, Vikarabad, Telangana, India – 501121
2. **Red Rush Adventure Park** (`RRAP`) — Sy No 97, Sarpanpally Lake Road, Vikarabad, Telangana, India – 501121

---

## 1. Product Vision & Scope

Rentcot Resort OS is an enterprise-grade, multi-tenant hospitality operating system uniting Property Management (PMS), Point of Sale (POS), Kitchen Display System (KDS/KOT), QR-based Inventory Management, Direct Booking Engine, CRM & Guest Management, Human Resource Management (HRMS), WhatsApp & Multi-Channel Communications, and Unified Management Reporting into a single modular monolith.

### Experience Benchmarks
- **Linear**: Fast keyboard-friendly navigation, clean density, minimal friction.
- **Stripe**: Crisp typography, financial clarity, consistent visual hierarchy.
- **Airbnb**: Effortless guest-facing accommodation discovery and direct booking.
- **Toast**: High-velocity 3-column restaurant and activity counter POS.
- **Notion**: Organized, contextual information architecture.

## 2. Brand Separation Architecture

| Layer | Brand | Palette | Usage |
|---|---|---|---|
| **Platform** | Rentcot Resort OS | Deep Navy `#0A1628`, Blue `#2563EB`, Cyan `#06B6D4`, White `#FFFFFF`, Slate `#F8FAFC` | Super Admin console, SaaS tenant management, subscriptions, platform settings |
| **Customer Tenant** | Red Rush Ventures | Deep Navy `#050A32`, Crimson Red `#F00018`, White `#FFFFFF`, Light Grey `#F5F6FA` | Property dashboard, property switcher, guest booking engine, invoices, receipts, emails, PDFs |

All tenant branding is dynamically stored in the `organizations` and `properties` tables (`theme_config`, `logo_url`) and never hardcoded into platform components.

## 3. Core Modules

1. **Executive Management Dashboard** — Live database KPIs (Booked vs Collected vs Outstanding vs Refunds vs Net Revenue), date filters, Recharts visualizations, operational overview, and deep-linked alerts.
2. **Property Management System (PMS)** — Multi-property config, room categories & units (Rooms, Cottages, Villas, Tents), effective-date rate plans, reservations with PostgreSQL overlap protection, interactive Booking Calendar, walk-in booking, check-in, folio management, checkout, and housekeeping.
3. **POS & Billing Management** — Multi-outlet (Restaurant, Café, Adventure Activity Counter, Reception Billing), product catalog, 3-column POS terminal, Dine-in / Takeaway / Room Service / Activity Counter orders, split & partial payments, room-charge posting to active guest folios, GST tax breakdown, printable receipts & invoices.
4. **Inventory & QR Code Management** — Item master with unique QR codes, printable QR labels, mobile camera/manual QR scan lookup, stock-in / stock-out / property transfers with approval, immutable inventory ledger, and low-stock alerts.
5. **Direct Booking Engine (`/book`)** — Public Red Rush branded booking portal, live availability, dynamic rate calculation, Razorpay payment adapter (server-side order + signature/webhook verification), OTA channel-manager readiness interface.
6. **Human Resource Management (HRMS)** — Employees, departments, attendance check-in/out & corrections, shifts & weekly roster, leave requests & approvals, salary records.
7. **CRM & Guest Management** — Centralized guest directory, complete stay/spend/payment/communication history, multi-channel enquiries, 7-stage lead pipeline, guest segmentation (New, Repeat, VIP, High-Value, Inactive), feedback & complaint resolution.
8. **Kitchen Order Management (KDS/KOT)** — Touchscreen full-screen Kitchen Display fed from POS, lifecycle `New -> Accepted -> Preparing -> Ready -> Served` (+ Cancel with reason), live elapsed timers, overdue highlighting, configurable audio alerts.
9. **WhatsApp & Communication** — Official WhatsApp Business adapter, templates, automated event triggers, delivery logs, retry handling, marketing opt-in/opt-out compliance.
10. **Unified Management Reporting** — PMS, POS, Inventory, HR, and CRM reports with date range, property/department filters, search, sorting, pagination, CSV/Excel/Print export, and server-side RBAC.

## 4. Non-Negotiable Principles
- Zero hardcoded dashboard metrics or browser-only persistence.
- Decimal-safe financial arithmetic (`NUMERIC(12,2)` in PostgreSQL, integer paise in shared calculators).
- Strict tenant and property isolation enforced at the backend and database layers.
- Third-party integrations (Razorpay, WhatsApp, SMTP, SMS, OTA) report `Not Configured` / `Awaiting Credentials` until live verification succeeds.
- Extensions (Event Ticketing, Full Accounting, Statutory Payroll, Legacy Migration, Hardware POS) are cleanly scoped as future approved extensions.
