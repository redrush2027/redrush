# Rentcot Resort OS — REST API Specification

Base URL: `/api/v1`  
OpenAPI / Swagger UI: `/api/docs`  
Authentication: `Authorization: Bearer <access_token>` (short-lived JWT + HttpOnly/secure refresh token flow)  
Tenant & Property Scope Header: `X-Property-Id: <property_uuid | all>` (validated server-side against `user_property_access`)

## Endpoint Groups

### Auth & Access (`/api/v1/auth`, `/api/v1/users`, `/api/v1/roles`)
- `POST /auth/login` — Email/password authentication, returns access & refresh tokens + user context + permitted properties
- `POST /auth/refresh` — Rotate refresh token
- `POST /auth/logout` — Revoke session
- `GET /auth/me` — Current user, roles, permissions, organization & properties
- `PATCH /auth/preferences` — Persist last-selected property & theme preference
- `GET/POST/PATCH /users` — User management & invitations
- `GET/POST/PATCH /roles` — Role & permission matrix management

### Properties & Settings (`/api/v1/properties`, `/api/v1/settings`)
- `GET/POST/PATCH /properties` — Property setup, GSTIN, check-in/out times, branding theme
- `GET/PATCH /integrations` — Integration adapter status & credential configuration
- `POST /integrations/:provider/test` — Live connection verification
- `GET /audit-logs` — Filtered redacted audit trail

### Executive Dashboard & Global Search (`/api/v1/dashboard`, `/api/v1/search`)
- `GET /dashboard/summary?propertyId=&range=&from=&to=` — Live KPIs (booked, collected, outstanding, refunds, net revenue, occupancy, arrivals/departures, alerts)
- `GET /dashboard/analytics?propertyId=&range=` — Revenue trends, property split, category split, payment methods, booking sources
- `GET /search?q=&propertyId=` — Categorized global search across guests, phones, bookings, rooms, invoices, orders, inventory, employees

### PMS (`/api/v1/pms`)
- `GET/POST/PATCH /pms/categories` — Room categories
- `GET/POST/PATCH /pms/rooms` — Accommodations & operational status
- `GET/POST/PATCH /pms/rates` — Effective-date rate rules & live rate quote (`GET /pms/rates/quote`)
- `GET/POST/PATCH /pms/reservations` — Reservations CRUD, walk-ins, conflict-checked creation
- `GET /pms/calendar?from=&to=&propertyId=` — Calendar occupancy, bookings & maintenance blocks
- `POST /pms/reservations/:id/reassign-room` — Server-validated drag-and-drop room allocation
- `POST /pms/reservations/:id/checkin` — Guest check-in + folio activation
- `GET /pms/reservations/:id/folio` — Guest folio charges & balance
- `POST /pms/reservations/:id/checkout` — Final invoice consolidation, payment settlement, housekeeping task creation
- `GET/POST/PATCH /pms/housekeeping` — Housekeeping tasks, assignment & status transitions

### POS, Billing & KDS (`/api/v1/pos`, `/api/v1/kot`)
- `GET/POST/PATCH /pos/outlets` — Outlets (Restaurant, Café, Activity Counter, Reception)
- `GET/POST/PATCH /pos/products` — Product catalog & categories
- `GET/POST /pos/orders` — Create POS orders, calculate GST/discounts, auto-dispatch KOT, optionally post `room_charge` to active folio
- `POST /pos/orders/:id/payments` — Record full, partial, or split payments
- `POST /pos/invoices/:id/refund` — Record audited refund
- `GET /pos/invoices` & `GET /pos/invoices/:id` — Printable GST invoice data
- `GET /kot` & `PATCH /kot/:id/status` — Kitchen Display orders & lifecycle transitions (`new -> accepted -> preparing -> ready -> served | cancelled`)

### Inventory & QR (`/api/v1/inventory`)
- `GET/POST/PATCH /inventory/items` — Inventory master with opaque `qr_token`
- `GET /inventory/qr/:token` — Authenticated QR scan resolution
- `POST /inventory/transactions` — Stock-in / Stock-out with atomic balance update + immutable ledger
- `GET /inventory/ledger` — Full stock movement audit ledger
- `GET/POST /inventory/transfers` & `PATCH /inventory/transfers/:id/approve` — Property stock transfers
- `GET /inventory/alerts` — Low stock & zero stock alerts

### CRM & Guest Management (`/api/v1/crm`)
- `GET/POST/PATCH /crm/guests` & `GET /crm/guests/:id/history` — Guest profile + full history
- `GET/POST/PATCH /crm/enquiries` — Multi-channel enquiry capture
- `GET/POST/PATCH /crm/leads` — 7-stage lead pipeline
- `GET/POST/PATCH /crm/feedback` — Feedback & complaint resolution

### HRMS (`/api/v1/hrms`)
- `GET/POST/PATCH /hrms/departments` & `/hrms/employees`
- `GET/POST /hrms/attendance/check-in` & `/check-out` & `/hrms/attendance`
- `GET/POST /hrms/shifts` & `/hrms/shift-assignments`
- `GET/POST/PATCH /hrms/leaves` — Leave requests & approval workflow
- `GET/POST /hrms/salaries` — Salary structures & records

### Direct Booking Engine (Public — `/api/v1/public/booking`)
- `GET /public/booking/properties` — Public property branding & details
- `GET /public/booking/availability?propertyId=&checkIn=&checkOut=&adults=&children=` — Live room availability & pricing
- `POST /public/booking/reserve` — Idempotent public booking + Razorpay order creation
- `POST /public/booking/webhooks/razorpay` — Cryptographically verified payment webhook

### Communications & Reports (`/api/v1/communications`, `/api/v1/reports`)
- `GET/POST /communications/templates`, `GET /communications/logs`, `POST /communications/send`
- `GET /reports/:type` (`pms`, `pos`, `inventory`, `hr`, `crm`) with `format=json|csv`
