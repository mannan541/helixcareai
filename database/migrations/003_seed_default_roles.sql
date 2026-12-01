-- ============================================================================
-- Migration 003: Dynamic Initial Roles (Admin, Therapist, Parent) + Backfill
-- ============================================================================
-- 1. Adds base_role ('admin' | 'therapist' | 'parent') to custom_roles so
--    every dynamic role maps cleanly to underlying clinical behavior.
-- 2. Seeds initial editable Admin, Therapist, and Parent roles for every tenant
--    with the exact permissions currently used in the codebase.
-- 3. Assigns existing users to their corresponding dynamic role automatically.
-- 100% idempotent, zero data loss.
-- ============================================================================

DO $$
BEGIN
  ALTER TABLE custom_roles
    ADD COLUMN base_role VARCHAR(30) NOT NULL DEFAULT 'therapist'
    CHECK (base_role IN ('admin', 'therapist', 'parent'));
EXCEPTION WHEN duplicate_column THEN NULL;
END $$;

-- Seed Admin, Therapist, and Parent roles for every existing tenant
INSERT INTO custom_roles (tenant_id, name, slug, description, is_system, base_role, permissions)
SELECT
  t.id,
  r.name,
  r.slug,
  r.description,
  true,
  r.base_role,
  r.permissions::jsonb
FROM tenants t
CROSS JOIN (
  VALUES
    (
      'Admin',
      'admin',
      'Full clinic administration access across all enabled modules.',
      'admin',
      '{"children":true,"sessions":true,"appointments":true,"clinic_slots":true,"assessments":true,"resources":true,"billing":true,"analytics":true,"reports":true,"ai_chat":true,"users":true,"roles":true}'
    ),
    (
      'Therapist',
      'therapist',
      'Clinical access to children, sessions, schedules, assessments, resources, analytics, reports, and AI assistant.',
      'therapist',
      '{"children":true,"sessions":true,"appointments":true,"clinic_slots":false,"assessments":true,"resources":true,"billing":false,"analytics":true,"reports":true,"ai_chat":true,"users":false,"roles":false}'
    ),
    (
      'Parent',
      'parent',
      'Parent portal access to their children, sessions, schedule, resources, billing, reports, and AI assistant.',
      'parent',
      '{"children":true,"sessions":true,"appointments":true,"clinic_slots":false,"assessments":true,"resources":true,"billing":true,"analytics":true,"reports":true,"ai_chat":true,"users":false,"roles":false}'
    )
) AS r(name, slug, description, base_role, permissions)
WHERE t.deleted_at IS NULL
ON CONFLICT (tenant_id, slug) DO UPDATE
  SET base_role = EXCLUDED.base_role,
      is_system = true;

-- Assign every existing user (who doesn't already have a custom_role_id) to their matching dynamic role
UPDATE users u
SET custom_role_id = cr.id
FROM custom_roles cr
WHERE u.tenant_id = cr.tenant_id
  AND u.role = cr.slug
  AND u.role IN ('admin', 'therapist', 'parent')
  AND u.custom_role_id IS NULL;
