# Rentcot Resort OS — UI/UX Design System

## 1. Visual Philosophy
Clean, high-signal, enterprise SaaS hospitality interface inspired by **Linear** (speed & navigation), **Stripe** (typographic & financial clarity), **Airbnb** (guest booking polish), and **Toast** (touch-optimized POS).

- **Do**: Clean surfaces, generous whitespace, crisp 1px borders, subtle shadows, clear status pills, tabular numerals (`font-variant-numeric: tabular-nums`) for all currency and quantities.
- **Avoid**: Heavy gradients, cluttered ERP grids, tiny unreadable text, gratuitous animations, or modal overload.

## 2. Dual-Layer Brand Token Architecture

### Layer A: Rentcot Platform Theme (Super Admin / SaaS Layer)
- Primary Navy: `#0A1628`
- Accent Blue: `#2563EB`
- Highlight Cyan: `#06B6D4`
- Surface: `#FFFFFF` / `#F8FAFC`
- Border: `#E2E8F0`
- Text Primary: `#0F172A` | Muted: `#64748B`

### Layer B: Red Rush Ventures Property Theme (Default Active Tenant)
Derived strictly from the official uploaded `RedRush_AdventureResort_Navy` artwork:
- Brand Deep Navy: `#050A32`
- Brand Crimson Red: `#F00018`
- Pure White: `#FFFFFF`
- Canvas Light Grey: `#F5F6FA`
- Subtle Border: `#E4E7F0`
- Hover Navy: `#0D1552`

### Semantic Status Tokens
- Success / Confirmed / Clean / Paid: `#10B981` (bg `#ECFDF5`, text `#065F46`)
- Warning / Pending / Tentative / Low Stock: `#F59E0B` (bg `#FFFBEB`, text `#92400E`)
- Danger / Overdue / Dirty / Cancelled / Failed: `#EF4444` (bg `#FEF2F2`, text `#991B1B`)
- Info / Checked-In / Preparing: `#2563EB` (bg `#EFF6FF`, text `#1E40AF`)

## 3. Official Logo Governance
- Source asset stored verbatim at `/public/brands/red-rush/red-rush-original.png` (and `red-rush-print.png`, `red-rush-favicon.png`).
- Always rendered with `object-contain` on `#050A32` navy containers to preserve exact artwork, proportions, star symbol, and typography without distortion.

## 4. Typography
- Font Family: `Inter` (UI & body), `JetBrains Mono` (Booking refs, SKUs, GSTIN, Invoice numbers, QR codes).
- Financial numbers always use `tabular-nums`.

## 5. Responsive Breakpoints
- **Desktop (`>= 1280px`)**: Collapsible left sidebar (256px / 72px), 64px top header with Property Switcher, Global Search (`Cmd+K`), Quick Create, Notifications, User Profile.
- **Tablet (`768px - 1279px`)**: Slide-over navigation drawer, touch-friendly 44px+ controls, 2-column POS/KDS layouts.
- **Mobile (`< 768px`)**: Bottom navigation bar (Overview, Reservations, POS, Inventory/QR, More), card-based data lists, full-screen QR scanner & forms.
