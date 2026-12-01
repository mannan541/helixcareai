-- ============================================================================
-- Migration 004: Tenant-Scoped Unique Email (Same Email Across Multiple Tenants)
-- ============================================================================
-- Drops the global UNIQUE constraint on users.email and replaces it with a
-- per-tenant unique index on (tenant_id, LOWER(email)).
-- Allows one person/email to own or belong to accounts across different clinics
-- while still enforcing at most one account per email within a single clinic.
-- 100% idempotent, zero data loss.
-- ============================================================================

DO $$
DECLARE
  c_name TEXT;
BEGIN
  SELECT conname INTO c_name
  FROM pg_constraint
  WHERE conrelid = 'users'::regclass
    AND contype = 'u'
    AND pg_get_constraintdef(oid) LIKE '%(email)%';
  IF c_name IS NOT NULL THEN
    EXECUTE format('ALTER TABLE users DROP CONSTRAINT %I', c_name);
  END IF;
END $$;

CREATE UNIQUE INDEX IF NOT EXISTS idx_users_tenant_email
  ON users(tenant_id, LOWER(email));
