-- 015: CRM Guest Preferences & Promotional Campaign Records

ALTER TABLE guests
  ADD COLUMN IF NOT EXISTS preferences JSONB NOT NULL DEFAULT '{}'::jsonb;

CREATE TABLE IF NOT EXISTS promotional_campaigns (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id UUID NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  property_id UUID REFERENCES properties(id) ON DELETE SET NULL,
  name VARCHAR(160) NOT NULL,
  channel VARCHAR(32) NOT NULL DEFAULT 'whatsapp',
  target_segment VARCHAR(32) NOT NULL DEFAULT 'all',
  promo_code VARCHAR(40),
  discount_percent NUMERIC(5,2) NOT NULL DEFAULT 0,
  subject VARCHAR(200),
  message TEXT NOT NULL,
  status VARCHAR(32) NOT NULL DEFAULT 'draft',
  audience_count INTEGER NOT NULL DEFAULT 0,
  sent_count INTEGER NOT NULL DEFAULT 0,
  converted_count INTEGER NOT NULL DEFAULT 0,
  scheduled_at TIMESTAMPTZ,
  sent_at TIMESTAMPTZ,
  created_by UUID REFERENCES users(id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_promo_campaigns_org ON promotional_campaigns(organization_id, created_at DESC);
