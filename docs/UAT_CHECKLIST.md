# Rentcot Resort OS — UAT & Production Go-Live Checklist

## Functional UAT
- [x] Real email/password login, JWT auth, session logout
- [x] Multi-property switcher (`All Properties`, `Red Rush Adventure Resort`, `Red Rush Adventure Park`)
- [x] Property-level RBAC isolation verified (`403 Forbidden` on unauthorized property)
- [x] Conflict-protected reservation creation & idempotency verified (`409 Conflict` on overlap)
- [x] Guest check-in -> POS room-charge -> KOT lifecycle -> Consolidated checkout -> Partial refund verified end-to-end
- [x] Inventory QR lookup & immutable stock ledger verified
- [x] Unified Management Reports JSON & CSV export verified
- [x] Public `/book` Direct Booking Engine live availability & reservation flow verified

## Pre-Production Operations Checklist
- [ ] Provision managed PostgreSQL 17 (Supabase or AWS RDS) and set `DATABASE_URL`
- [ ] Apply `database/migrations/001_initial_schema.sql` and `002_rls_and_indexes.sql`
- [ ] Replace `JWT_SECRET` and `JWT_REFRESH_SECRET` with 64-byte random hex secrets
- [ ] Rotate all initial seeded user passwords before production cutover
- [ ] Provision and test live credentials for Razorpay, WhatsApp Business Cloud API, and SMTP Email in `apps/api/.env`
- [ ] Configure HTTPS TLS, automated daily PostgreSQL backups, and Sentry error tracking
