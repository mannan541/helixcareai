import { query, queryOne } from '../../config/database';
import { getTenantId } from '../../config/tenantContext';
import {
  sanitizePermissionsMap,
  type ModulePermissionsMap,
} from '../../config/modulesCatalog';

export type BaseRoleType = 'admin' | 'therapist' | 'parent';

export type CustomRoleRow = {
  id: string;
  tenant_id: string;
  name: string;
  slug: string;
  description: string | null;
  is_system: boolean;
  base_role: BaseRoleType;
  permissions: ModulePermissionsMap;
  created_by: string | null;
  created_at: string;
  updated_at: string;
};

export type AssignedRoleUser = {
  id: string;
  full_name: string;
  email: string;
  role: string;
};

export type CustomRoleWithUsers = CustomRoleRow & {
  assigned_users: AssignedRoleUser[];
};

function slugifyRole(name: string): string {
  return (
    name
      .toLowerCase()
      .trim()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 80) || `role-${Date.now()}`
  );
}

export async function listRoles(): Promise<CustomRoleWithUsers[]> {
  const tenantId = getTenantId();
  const roles = await query<CustomRoleRow>(
    `SELECT * FROM custom_roles WHERE tenant_id = $1 ORDER BY is_system DESC, name ASC`,
    [tenantId]
  );
  if (roles.length === 0) return [];

  const users = await query<AssignedRoleUser & { custom_role_id: string }>(
    `SELECT id, full_name, email, role, custom_role_id
     FROM users
     WHERE tenant_id = $1 AND custom_role_id IS NOT NULL AND deleted_at IS NULL
     ORDER BY full_name ASC`,
    [tenantId]
  );

  const byRole = new Map<string, AssignedRoleUser[]>();
  for (const u of users) {
    if (!byRole.has(u.custom_role_id)) byRole.set(u.custom_role_id, []);
    byRole.get(u.custom_role_id)!.push({
      id: u.id,
      full_name: u.full_name,
      email: u.email,
      role: u.role,
    });
  }

  return roles.map((r) => ({
    ...r,
    permissions: sanitizePermissionsMap(r.permissions),
    assigned_users: byRole.get(r.id) ?? [],
  }));
}

export async function getRoleById(id: string): Promise<CustomRoleRow | null> {
  const tenantId = getTenantId();
  const row = await queryOne<CustomRoleRow>(
    `SELECT * FROM custom_roles WHERE id = $1 AND tenant_id = $2`,
    [id, tenantId]
  );
  if (!row) return null;
  return { ...row, permissions: sanitizePermissionsMap(row.permissions) };
}

export async function createRole(
  createdBy: string,
  data: {
    name: string;
    description?: string | null;
    baseRole?: BaseRoleType;
    permissions: Record<string, unknown>;
  }
): Promise<CustomRoleRow> {
  const tenantId = getTenantId();
  let slug = slugifyRole(data.name);
  const existing = await queryOne<{ id: string }>(
    `SELECT id FROM custom_roles WHERE tenant_id = $1 AND slug = $2`,
    [tenantId, slug]
  );
  if (existing) {
    slug = `${slug}-${Math.floor(100 + Math.random() * 900)}`;
  }

  const baseRole: BaseRoleType =
    data.baseRole && ['admin', 'therapist', 'parent'].includes(data.baseRole)
      ? data.baseRole
      : 'therapist';
  const perms = sanitizePermissionsMap(data.permissions);
  const rows = await query<CustomRoleRow>(
    `INSERT INTO custom_roles (tenant_id, name, slug, description, base_role, permissions, created_by)
     VALUES ($1, $2, $3, $4, $5, $6::jsonb, $7)
     RETURNING *`,
    [tenantId, data.name.trim(), slug, data.description?.trim() || null, baseRole, JSON.stringify(perms), createdBy]
  );
  return { ...rows[0], permissions: perms };
}

export async function updateRole(
  id: string,
  data: Partial<{
    name: string;
    description: string | null;
    baseRole: BaseRoleType;
    permissions: Record<string, unknown>;
  }>
): Promise<CustomRoleRow | null> {
  const tenantId = getTenantId();
  const existing = await getRoleById(id);
  if (!existing) return null;

  const baseRole =
    data.baseRole && ['admin', 'therapist', 'parent'].includes(data.baseRole)
      ? data.baseRole
      : existing.base_role;
  const perms = data.permissions !== undefined ? sanitizePermissionsMap(data.permissions) : existing.permissions;
  const rows = await query<CustomRoleRow>(
    `UPDATE custom_roles SET
       name = COALESCE($3, name),
       description = COALESCE($4, description),
       base_role = $5,
       permissions = $6::jsonb,
       updated_at = NOW()
     WHERE id = $1 AND tenant_id = $2
     RETURNING *`,
    [
      id,
      tenantId,
      data.name?.trim(),
      data.description !== undefined ? (data.description?.trim() || null) : undefined,
      baseRole,
      JSON.stringify(perms),
    ]
  );
  if (!rows[0]) return null;
  return { ...rows[0], permissions: perms };
}

export async function deleteRole(id: string): Promise<boolean> {
  const tenantId = getTenantId();
  const rows = await query(
    `DELETE FROM custom_roles WHERE id = $1 AND tenant_id = $2 AND is_system = false RETURNING id`,
    [id, tenantId]
  );
  return rows.length > 0;
}

/**
 * Assign a custom role to one or multiple users inside the active tenant.
 * mode = 'replace' sets this exact set of users to the role (unassigning users removed from the list).
 * mode = 'add' adds the given users to the role without unassigning others.
 */
export async function assignRoleToUsers(
  roleId: string,
  userIds: string[],
  mode: 'add' | 'replace' = 'replace'
): Promise<{ assignedCount: number }> {
  const tenantId = getTenantId();
  const role = await getRoleById(roleId);
  if (!role) {
    throw Object.assign(new Error('Role not found'), { statusCode: 404 });
  }

  const validIds = [...new Set(userIds.filter((id) => /^[0-9a-f-]{36}$/i.test(id)))];

  if (mode === 'replace') {
    if (validIds.length === 0) {
      await query(
        `UPDATE users SET custom_role_id = NULL, updated_at = NOW()
         WHERE tenant_id = $1 AND custom_role_id = $2 AND role <> 'super_admin'`,
        [tenantId, roleId]
      );
      return { assignedCount: 0 };
    }
    await query(
      `UPDATE users SET custom_role_id = NULL, updated_at = NOW()
       WHERE tenant_id = $1 AND custom_role_id = $2 AND role <> 'super_admin' AND id != ALL($3::uuid[])`,
      [tenantId, roleId, validIds]
    );
  }

  if (validIds.length === 0) return { assignedCount: 0 };

  const updated = await query<{ id: string }>(
    `UPDATE users SET custom_role_id = $1, role = $4, updated_at = NOW()
     WHERE tenant_id = $2 AND id = ANY($3::uuid[]) AND role <> 'super_admin' AND deleted_at IS NULL
     RETURNING id`,
    [roleId, tenantId, validIds, role.base_role]
  );

  return { assignedCount: updated.length };
}

export async function unassignRoleFromUser(userId: string): Promise<boolean> {
  const tenantId = getTenantId();
  const rows = await query<{ id: string }>(
    `UPDATE users SET custom_role_id = NULL, updated_at = NOW()
     WHERE id = $1 AND tenant_id = $2 AND role <> 'super_admin'
     RETURNING id`,
    [userId, tenantId]
  );
  return rows.length > 0;
}
