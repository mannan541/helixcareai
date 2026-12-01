-- ============================================================================
-- Migration 002: Role-Based Permissions (RBAC), Selective Clinic Modules,
--                Time-Based Access Limits & Data Bandwidth Quotas
-- ============================================================================
-- 100% additive, idempotent, zero data loss.
-- Existing Default Production Tenant retains ALL modules (NULL = all) and
-- unlimited time & bandwidth (NULL = unlimited).
-- ============================================================================

-- 1. Tenants: selective modules, time-based access expiry, and bandwidth cap
DO $$ BEGIN ALTER TABLE tenants ADD COLUMN enabled_modules JSONB; EXCEPTION WHEN duplicate_column THEN NULL; END $$;
DO $$ BEGIN ALTER TABLE tenants ADD COLUMN access_expires_at TIMESTAMPTZ; EXCEPTION WHEN duplicate_column THEN NULL; END $$;
DO $$ BEGIN ALTER TABLE tenants ADD COLUMN bandwidth_limit_mb INTEGER CHECK (bandwidth_limit_mb IS NULL OR bandwidth_limit_mb > 0); EXCEPTION WHEN duplicate_column THEN NULL; END $$;

-- 2. SaaS Plans: default bandwidth cap & default modules
DO $$ BEGIN ALTER TABLE saas_plans ADD COLUMN max_bandwidth_mb INTEGER; EXCEPTION WHEN duplicate_column THEN NULL; END $$;
DO $$ BEGIN ALTER TABLE saas_plans ADD COLUMN default_modules JSONB; EXCEPTION WHEN duplicate_column THEN NULL; END $$;

-- Set sensible defaults on starter & growth plans (enterprise stays NULL = unlimited)
UPDATE saas_plans SET max_bandwidth_mb = 2048 WHERE slug = 'starter' AND max_bandwidth_mb IS NULL;
UPDATE saas_plans SET max_bandwidth_mb = 10240 WHERE slug = 'growth' AND max_bandwidth_mb IS NULL;

-- 3. Tenant Usage: monthly data bandwidth tracking (in bytes)
DO $$ BEGIN ALTER TABLE tenant_usage ADD COLUMN bandwidth_bytes BIGINT NOT NULL DEFAULT 0; EXCEPTION WHEN duplicate_column THEN NULL; END $$;

-- 4. Custom Roles per Tenant (module-wise allow/disallow permissions)
CREATE TABLE IF NOT EXISTS custom_roles (
  id          UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  tenant_id   UUID NOT NULL DEFAULT '00000000-0000-4000-8000-000000000001' REFERENCES tenants(id) ON DELETE CASCADE,
  name        VARCHAR(120) NOT NULL,
  slug        VARCHAR(120) NOT NULL,
  description TEXT,
  is_system   BOOLEAN NOT NULL DEFAULT false,
  -- Module-wise permissions map, e.g. { "children": true, "sessions": true, "billing": false, ... }
  permissions JSONB NOT NULL DEFAULT '{}',
  created_by  UUID REFERENCES users(id) ON DELETE SET NULL,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at  TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE(tenant_id, slug)
);

CREATE INDEX IF NOT EXISTS idx_custom_roles_tenant_id ON custom_roles(tenant_id);

DROP TRIGGER IF EXISTS custom_roles_updated_at ON custom_roles;
CREATE TRIGGER custom_roles_updated_at BEFORE UPDATE ON custom_roles
  FOR EACH ROW EXECUTE PROCEDURE set_updated_at();

-- 5. Link users to an optional custom_role_id (NULL = use default permissions for users.role)
DO $$
BEGIN
  ALTER TABLE users ADD COLUMN custom_role_id UUID REFERENCES custom_roles(id) ON DELETE SET NULL;
EXCEPTION WHEN duplicate_column THEN NULL;
END $$;

CREATE INDEX IF NOT EXISTS idx_users_custom_role_id ON users(custom_role_id);
