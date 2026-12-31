# Rentcot Resort OS — Testing & QA Plan

## 1. Unit Test Suite (`packages/shared` & `apps/api`)
- Decimal-safe monetary calculations (paise precision, zero floating-point drift)
- GST & tax calculation (CGST/SGST split, inclusive vs exclusive, discounts)
- Effective-date rate plan selection (weekday vs weekend vs seasonal vs extra guest)
- Booking date-overlap detection logic
- Payment allocation (partial, split, overpayment guard) & refund calculation
- Occupancy percentage & RevPAR calculation
- Inventory running balance & low-stock threshold checks
- RBAC permission & property access authorization logic

## 2. Backend Integration Test Suite (`apps/api`)
- Authentication lifecycle (login, invalid password, `/auth/me`, refresh, logout)
- Tenant & property isolation (user restricted to Property A receives `403` on Property B)
- Reservation creation, idempotency, and double-booking conflict rejection (`409 Conflict`)
- End-to-end hospitality lifecycle:
  1. Create reservation -> Record advance payment -> Check-in
  2. Create POS order (Dine-in + Room Charge) -> Verify KOT ticket created -> Advance KOT (`new -> accepted -> preparing -> ready -> served`) -> Verify charge posted to active guest folio
  3. Record Inventory Stock-In & Stock-Out -> Verify immutable ledger & accurate balance
  4. Execute Guest Checkout -> Verify consolidated invoice (accommodation + POS room charges + GST) -> Settle final balance -> Verify Housekeeping task auto-created
  5. Process partial refund -> Verify refund record & dashboard net revenue accuracy
- CRM enquiry -> lead conversion & HRMS attendance/leave approval workflows
- Razorpay webhook signature verification & idempotent duplicate rejection

## 3. UI & Responsive Verification
- Verify live Next.js + NestJS stack in browser across Desktop (1440px), Tablet (768px), and Mobile (390px).
- Confirm zero console errors, zero broken links, zero non-functional buttons, and accurate Red Rush branding.
