# Rentcot Resort OS — Admin & User Guide

## 1. Initial Tenant Credentials (Development Seed — Change Before Production!)
- **Organization Owner (All Properties)**: `owner@redrushadventureresort.com` / `RedRush@2026!`
- **Resort Front Desk (Red Rush Adventure Resort Only)**: `frontdesk@redrushadventureresort.com` / `FrontDesk@2026!`
- **Rentcot Platform Super Admin**: `admin@rentcot.com` / `Rentcot@2026!`

## 2. Switching Properties
Use the **Property Switcher** in the top-left header to toggle between:
- **All Properties — RED RUSH VENTURES** (consolidated executive view)
- **Red Rush Adventure Resort (RRAR)**
- **Red Rush Adventure Park (RRAP)**

Staff accounts restricted to a single property will only see their authorized property, and backend APIs enforce `403 Forbidden` on cross-property requests.

## 3. Core Daily Workflows
1. **New Booking / Walk-in**: Click **Create -> New Reservation / Walk-in** (or open **Reservations**), select property, unit, dates, guest details, and optional advance payment. Double-bookings are automatically blocked.
2. **Check-in & Guest Folio**: Open **Front Desk**, click **Check In** on an arrival to activate their Guest Folio.
3. **Restaurant / Adventure Activity Billing**: Open **POS & Billing**, tap items, choose Dine-in / Takeaway / Room Service / Activity Counter, and settle via UPI / Card / Cash or post directly as a **Room Charge** to any checked-in guest folio. Food items automatically dispatch to **Kitchen Display (KDS)**.
4. **Kitchen Order Fulfillment**: Open **Kitchen Display** on a tablet/screen to advance orders through `Accepted -> Preparing -> Ready -> Served`.
5. **QR Inventory Management**: Open **Inventory & QR** to print item QR labels, look up stock by QR token, or post Stock-In / Stock-Out movements to the immutable ledger.
6. **Guest Checkout**: In **Front Desk**, click **Folio & Checkout** on an in-house guest to review consolidated accommodation + POS charges, collect final balance, generate the GST invoice, and automatically trigger a **Housekeeping** turnover task.
7. **Direct Guest Bookings**: Share `/book` with guests for direct Red Rush branded online reservations.
