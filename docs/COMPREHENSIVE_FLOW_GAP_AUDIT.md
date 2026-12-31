# Rentcot Resort OS — Comprehensive End-to-End Flow & UX Gap Audit

**Audit Date:** 2026-12-31  
**Scope:** Full frontend (`apps/web`) + backend (`apps/api`) walkthrough across Owner, Super Master, Receptionist, Housekeeping, POS Cashier, Kitchen Staff, and Public Guest journeys.

---

## Critical Practical Flow Gaps Found (Fix Batch A — Highest Impact)

| ID | Flow / Area | Exact Gap Found in Code | Concrete Fix |
| :--- | :--- | :--- | :--- |
| **F1** | **Role-Smart Login Landing** | Logging in as Housekeeping, POS Cashier, or Kitchen Staff redirects to `/` (Executive Dashboard), where they lack `dashboard:view` permission (`403`). | Auto-redirect after login based on role: Kitchen → `/kitchen`, Cashier → `/pos`, Housekeeping → `/board`, Reception/Owner/Super Master → `/`. |
| **F2** | **Backend Enforcement on Disabled Properties** | Super Master disabling a property hides it from `/auth/me`, but `JwtAuthGuard` still includes disabled properties in `allowedPropertyIds` for non-super-admins. | Filter `AND status = 'active'` in `JwtAuthGuard` for non-super-admins so disabled properties (e.g., Adventure Park before payment) are 100% inaccessible at the API layer too. |
| **F3** | **Reservation Lifecycle Actions + B2B Booking** | `/reservations` supports creating bookings, but lacks UI actions to **Cancel**, **Mark No-Show**, **Record Advance/Partial Payment**, or **Link a B2B Partner Allotment** on booking. | Add `PATCH /pms/reservations/:id/status` + `POST /pms/reservations/:id/payments`, B2B Partner selector in New Reservation modal, and row action buttons on `/reservations`. |
| **F4** | **Branded GST Tax Invoice Print / PDF + Refund UI** | Invoices are created in PostgreSQL with CGST/SGST splits, but there is no clickable Red Rush branded GST Tax Invoice preview/print modal or Refund trigger in `/pos` & `/front-desk`. | Add `GET /pos/invoices/:id` (with line items) + Red Rush branded printable GST Tax Invoice modal (`GSTIN: 36COBPK6401E1ZD`, official logo, CGST/SGST breakdown, Print/PDF, and Audited Refund button). |
| **F5** | **Quick-Create (`+ Create`) Auto-Open Modals** | Header `+ Create` links (`/reservations?new=1`, `/crm?new=enquiry`, etc.) navigate to the page without auto-opening the form modal. | Read `?new=` query param on target pages to auto-open the exact creation modal in 1 click. |
| **F6** | **Missing Frontend "+ Add" Forms for Existing APIs** | Backend APIs already exist for adding **Rooms/Categories/Rates** (`/rooms`), **Inventory Items** (`/inventory`), **Employees/Leaves** (`/hr`), **POS Menu Items** (`/pos`), and **Users/Properties** (`/settings`), but their UI forms are not wired yet. | Add clean "+ Add" modals on `/rooms`, `/inventory`, `/hr`, and `/settings` (Users & New Property) so admins never need SQL or Swagger for daily setup. |
| **F7** | **Public `/book` Add-Ons + Instant Pre-Check-in Link** | `/book` calculates per-person tents & dynamic GST, but doesn't yet display **Camping & Adventure Add-On checkboxes** (Bonfire, BBQ, Kayak) or link directly to `/checkin/[ref]` after booking. | Wire `/public/booking/addons` checkboxes into `/book` checkout and add a one-click **"Complete Express Pre-Check-in & Sign Adventure Waiver"** button on confirmation. |

---

## Future-Proofing Enhancements (Fix Batch B — Next Phase)

| ID | Feature | Business Value |
| :--- | :--- | :--- |
| **E1** | **Dynamic Yield Pricing & Min-LOS Rules** | Auto-surge tariffs (+15–25%) when occupancy crosses 70% on weekends/holidays. |
| **E2** | **Guest Loyalty & Cashless Digital Wallet** | Prepaid QR wallet for Adventure Park + Bistro + repeat guest reward points. |
| **E3** | **Engineering Maintenance Auto-Block & Lost & Found** | Preventative maintenance tickets that auto-block rooms; photo-tagged Lost & Found matched to guests. |
| **E4** | **Full Mobile Stacked Cards on Remaining Tables** | Extend mobile card views (`md:hidden`) from `/board` & `/reservations` to `/inventory`, `/hr`, `/reports`, and `/settings`. |
| **E5** | **Production Cutover (Supabase Postgres 17 + Live Keys)** | Switch `DATABASE_URL` to Supabase Postgres 17, rotate JWT & staff passwords, provision Razorpay/WhatsApp/SMTP credentials. |
