-- ============================================================================
-- Migration 001: Multi-Tenant SaaS Architecture (Zero Data Loss, Idempotent)
-- ============================================================================
-- Safe to run on both fresh databases and the live production database.
-- All existing rows are automatically assigned to the Default Production Tenant
-- ('00000000-0000-4000-8000-000000000001') with zero data loss or downtime.
-- ============================================================================

-- 1. SaaS Platform Plans (Platform -> Clinic billing tiers)
CREATE TABLE IF NOT EXISTS saas_plans (
  id                       UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  slug                     VARCHAR(64) NOT NULL UNIQUE,
  name                     VARCHAR(120) NOT NULL,
  description              TEXT,
  price_monthly_cents      INTEGER NOT NULL DEFAULT 0 CHECK (price_monthly_cents >= 0),
  price_yearly_cents       INTEGER NOT NULL DEFAULT 0 CHECK (price_yearly_cents >= 0),
  currency                 VARCHAR(3) NOT NULL DEFAULT 'USD',
  max_children             INTEGER, -- NULL = unlimited
  max_therapists           INTEGER, -- NULL = unlimited
  max_ai_queries_per_month INTEGER, -- NULL = unlimited
  max_storage_mb           INTEGER, -- NULL = unlimited
  features                 JSONB NOT NULL DEFAULT '{}',
  is_active                BOOLEAN NOT NULL DEFAULT true,
  created_at               TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at               TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

DROP TRIGGER IF EXISTS saas_plans_updated_at ON saas_plans;
CREATE TRIGGER saas_plans_updated_at BEFORE UPDATE ON saas_plans
  FOR EACH ROW EXECUTE PROCEDURE set_updated_at();

INSERT INTO saas_plans (id, slug, name, description, price_monthly_cents, price_yearly_cents, currency, max_children, max_therapists, max_ai_queries_per_month, max_storage_mb, features) VALUES
  (
    'c0000001-0001-4000-8000-000000000001',
    'starter',
    'Starter Clinic',
    'For small practices getting started with digital session tracking and AI insights.',
    4900, 49000, 'USD',
    25, 5, 500, 1024,
    '{"ai_chat": true, "custom_assessments": true, "billing": true, "white_label": false}'::jsonb
  ),
  (
    'c0000001-0001-4000-8000-000000000002',
    'growth',
    'Growth Clinic',
    'For growing autism therapy centers with multiple therapists and higher AI usage.',
    14900, 149000, 'USD',
    150, 25, 5000, 10240,
    '{"ai_chat": true, "custom_assessments": true, "billing": true, "white_label": true}'::jsonb
  ),
  (
    'c0000001-0001-4000-8000-000000000003',
    'enterprise',
    'Enterprise',
    'Unlimited children, therapists, AI queries, and custom branding for multi-branch networks.',
    39900, 399000, 'USD',
    NULL, NULL, NULL, NULL,
    '{"ai_chat": true, "custom_assessments": true, "billing": true, "white_label": true, "priority_support": true}'::jsonb
  )
ON CONFLICT (slug) DO NOTHING;

-- 2. Tenants (Clinics / Organizations)
CREATE TABLE IF NOT EXISTS tenants (
  id                     UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  name                   VARCHAR(255) NOT NULL,
  slug                   VARCHAR(100) NOT NULL UNIQUE,
  status                 VARCHAR(30) NOT NULL DEFAULT 'active'
                         CHECK (status IN ('trial', 'active', 'past_due', 'suspended', 'cancelled')),
  plan_id                UUID REFERENCES saas_plans(id) ON DELETE SET NULL,
  trial_ends_at          TIMESTAMPTZ,
  subscription_status    VARCHAR(30) NOT NULL DEFAULT 'active',
  stripe_customer_id     VARCHAR(255),
  stripe_subscription_id VARCHAR(255),
  contact_email          VARCHAR(255),
  contact_phone          VARCHAR(50),
  logo_url               TEXT,
  primary_color          VARCHAR(20),
  currency               VARCHAR(3) NOT NULL DEFAULT 'AED',
  timezone               VARCHAR(64) NOT NULL DEFAULT 'Asia/Dubai',
  settings               JSONB NOT NULL DEFAULT '{}',
  created_at             TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at             TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  deleted_at             TIMESTAMPTZ
);

CREATE INDEX IF NOT EXISTS idx_tenants_slug ON tenants(slug);
CREATE INDEX IF NOT EXISTS idx_tenants_status ON tenants(status);

DROP TRIGGER IF EXISTS tenants_updated_at ON tenants;
CREATE TRIGGER tenants_updated_at BEFORE UPDATE ON tenants
  FOR EACH ROW EXECUTE PROCEDURE set_updated_at();

-- Seed the Default / Existing Production Tenant on Enterprise (unlimited) so the live clinic
-- experiences zero restrictions and retains 100% of existing data & AED defaults.
INSERT INTO tenants (id, name, slug, status, plan_id, subscription_status, currency, timezone)
VALUES (
  '00000000-0000-4000-8000-000000000001',
  'HelixCareAI Main Clinic',
  'default',
  'active',
  'c0000001-0001-4000-8000-000000000003',
  'active',
  'AED',
  'Asia/Dubai'
)
ON CONFLICT (id) DO NOTHING;

-- 3. Monthly Usage Metering per Tenant
CREATE TABLE IF NOT EXISTS tenant_usage (
  id               UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  tenant_id        UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  period_month     VARCHAR(7) NOT NULL, -- YYYY-MM
  ai_queries_count INTEGER NOT NULL DEFAULT 0,
  storage_bytes    BIGINT NOT NULL DEFAULT 0,
  updated_at       TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE(tenant_id, period_month)
);
CREATE INDEX IF NOT EXISTS idx_tenant_usage_tenant_period ON tenant_usage(tenant_id, period_month);

-- 4. Expand users.role CHECK constraint to include 'super_admin'
DO $$
DECLARE
  c_name TEXT;
BEGIN
  SELECT conname INTO c_name
  FROM pg_constraint
  WHERE conrelid = 'users'::regclass
    AND contype = 'c'
    AND pg_get_constraintdef(oid) LIKE '%role%';
  IF c_name IS NOT NULL THEN
    EXECUTE format('ALTER TABLE users DROP CONSTRAINT %I', c_name);
  END IF;
  ALTER TABLE users ADD CONSTRAINT users_role_check
    CHECK (role IN ('super_admin', 'admin', 'therapist', 'parent'));
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

-- 5. Add tenant_id to all domain tables (instant metadata-only default in PG 11+; backfills existing rows to Default Tenant)
DO $$
DECLARE
  tbl TEXT;
  tables TEXT[] := ARRAY[
    'users',
    'children',
    'guardians',
    'child_guardians',
    'therapy_centers',
    'therapy_plans',
    'child_therapists',
    'sessions',
    'session_comments',
    'child_progress_logs',
    'notifications',
    'embeddings',
    'therapy_embeddings',
    'chat_logs',
    'audit_logs',
    'appointments',
    'clinic_slots',
    'child_assessments',
    'custom_assessment_templates',
    'therapy_resources',
    'child_resource_assignments',
    'therapy_packages',
    'subscription_plans',
    'child_packages',
    'child_subscriptions',
    'invoices',
    'invoice_payments'
  ];
BEGIN
  FOREACH tbl IN ARRAY tables LOOP
    BEGIN
      EXECUTE format(
        'ALTER TABLE %I ADD COLUMN tenant_id UUID NOT NULL DEFAULT ''00000000-0000-4000-8000-000000000001'' REFERENCES tenants(id) ON DELETE RESTRICT',
        tbl
      );
    EXCEPTION WHEN duplicate_column THEN
      NULL;
    END;
    EXECUTE format('CREATE INDEX IF NOT EXISTS idx_%s_tenant_id ON %I(tenant_id)', tbl, tbl);
  END LOOP;
END $$;

-- 6. Make unique business identifiers tenant-scoped instead of globally unique
-- children.child_code -> unique per tenant
DO $$
BEGIN
  ALTER TABLE children DROP CONSTRAINT IF EXISTS children_child_code_key;
EXCEPTION WHEN undefined_object THEN NULL;
END $$;
CREATE UNIQUE INDEX IF NOT EXISTS idx_children_tenant_child_code
  ON children(tenant_id, child_code) WHERE child_code IS NOT NULL;

-- invoices.invoice_number -> unique per tenant
DO $$
BEGIN
  ALTER TABLE invoices DROP CONSTRAINT IF EXISTS invoices_invoice_number_key;
EXCEPTION WHEN undefined_object THEN NULL;
END $$;
CREATE UNIQUE INDEX IF NOT EXISTS idx_invoices_tenant_invoice_number
  ON invoices(tenant_id, invoice_number);
