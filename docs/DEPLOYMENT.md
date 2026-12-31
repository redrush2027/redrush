# Rentcot Resort OS — Production Deployment Guide

## 1. Infrastructure Prerequisites
- **Database**: PostgreSQL 17 (Managed Supabase PostgreSQL or AWS RDS with automated daily PITR backups).
- **Backend (`apps/api`)**: Node.js 22+ LTS container (Railway, Render, Fly.io, AWS ECS, or GCP Cloud Run) behind HTTPS TLS 1.3.
- **Frontend (`apps/web`)**: Next.js 15 deployment (Vercel, Cloud Run, or Node standalone container).
- **Optional Redis**: Recommended for distributed rate limiting and high-volume webhook/WhatsApp job queues.

## 2. Environment Configuration
Copy `.env.example` to `.env` in `apps/api` and `apps/web`. Never deploy with development secrets or demo seed passwords.

### Required Backend Variables (`apps/api/.env`)
- `NODE_ENV=production`
- `PORT=4000`
- `DATABASE_URL=postgresql://user:pass@host:5432/rentcot?sslmode=require`
- `JWT_SECRET=<64-char-random-hex>`
- `JWT_REFRESH_SECRET=<64-char-random-hex>`
- `CORS_ORIGINS=https://app.rentcot.com,https://book.redrushadventureresort.com`
- `RAZORPAY_KEY_ID` / `RAZORPAY_KEY_SECRET` / `RAZORPAY_WEBHOOK_SECRET`
- `WHATSAPP_API_URL` / `WHATSAPP_PHONE_NUMBER_ID` / `WHATSAPP_ACCESS_TOKEN`
- `SMTP_HOST` / `SMTP_PORT` / `SMTP_USER` / `SMTP_PASS` / `SMTP_FROM`

### Required Frontend Variables (`apps/web/.env.local`)
- `NEXT_PUBLIC_API_URL=https://api.rentcot.com/api/v1`

## 3. Database Migration & Supabase Deployment
```bash
psql "$DATABASE_URL" -f database/migrations/001_initial_schema.sql
psql "$DATABASE_URL" -f database/migrations/002_rls_and_indexes.sql
```
*(Or apply via Supabase SQL Editor / `supabase db push`.)*

## 4. Backup & Disaster Recovery
- Enable continuous WAL archiving / Point-in-Time Recovery (PITR) with 30-day retention.
- Schedule daily `pg_dump --format=custom` encrypted backups to off-region S3/GCS bucket.
- Test restore quarterly into a staging database and verify row counts on `reservations`, `invoices`, `payments`, and `inventory_transactions`.

## 5. Monitoring, HTTPS & Rollback
- Health probe: `GET /api/v1/health` (verifies API + PostgreSQL connectivity).
- Configure Sentry / OpenTelemetry DSN for error tracking & slow-query alerting.
- Rollback: Immutable container tags allow instant traffic switch back to previous release; database migrations are forward-compatible (additive-first).
