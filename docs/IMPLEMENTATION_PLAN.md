# Rentcot Resort OS — Implementation Plan

## Phase 1: Foundation
- Monorepo setup (`apps/api`, `apps/web`, `packages/shared`, `database/migrations`)
- Official Red Rush logo asset extraction & dual-brand token system
- Full PostgreSQL schema migrations & seed for RED RUSH VENTURES (Red Rush Adventure Resort + Red Rush Adventure Park)
- Authentication, RBAC (13 roles), Multi-tenant & Property Isolation guards, Audit Logging
- Application Shell (Collapsible Sidebar, Property Switcher, Global Search, Quick Create, Notifications)

## Phase 2: Property Management System (PMS)
- Property setup & branding theme config
- Room Categories, Rooms/Cottages/Villas/Tents, Effective-date Rate Plans
- Reservations with PostgreSQL overlap conflict prevention & idempotency
- Interactive Booking Calendar (Daily/Weekly/Monthly + Room reallocation)
- Walk-in Booking, Check-in, Guest Folio, Checkout & Final Invoice
- Housekeeping Dashboard & Task Assignment

## Phase 3: POS, Billing, KDS & Inventory
- Multi-outlet setup (Restaurant, Café, Adventure Activity Counter, Reception Billing)
- Product catalog & 3-column high-speed POS terminal
- Split/partial payments, GST breakdown, Room-Charge posting to active guest folios
- Real-time Kitchen Display System (KOT) with elapsed timers & station workflow
- Inventory Master, unique QR code generation & printable labels, QR lookup, immutable Inventory Ledger, Property Stock Transfers, Low-Stock Alerts

## Phase 4: CRM & HRMS
- Centralized Guest Database, full Guest History, Segmentation
- Multi-channel Enquiries, 7-stage Lead Pipeline, Feedback & Complaints
- Employees, Departments, Attendance Check-in/out, Shifts & Roster, Leave Requests & Approvals, Salary Records

## Phase 5: Direct Booking Engine & Integrations
- Customer-facing Red Rush branded `/book` booking portal with live availability & pricing
- Independent Integration Adapters: Razorpay (server-side order + HMAC signature/webhook verification), WhatsApp Business, SMTP Email, SMS, OTA Channel Manager readiness

## Phase 6: Unified Management Reporting & Analytics
- Executive Dashboard with real DB KPIs (Booked vs Collected vs Outstanding vs Refunds vs Net Revenue) and Recharts analytics
- Unified Reports module (PMS, POS, Inventory, HR, CRM) with filters, sorting, pagination, CSV/Excel/Print export

## Phase 7: Verification, QA & Production Handover
- Unit tests (pricing, GST, discounts, refunds, occupancy, inventory balance, RBAC)
- Integration tests (auth, overlap prevention, POS -> KOT -> Folio -> Checkout, inventory ledger, cross-tenant isolation)
- Live browser verification (Desktop & Mobile responsive checks)
- Deployment, Backup, Admin Guide, User Guide & UAT Checklist
