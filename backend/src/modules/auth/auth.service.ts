import bcrypt from 'bcrypt';
import jwt from 'jsonwebtoken';
import { query, queryOne } from '../../config/database';
import { env } from '../../config/env';
import { getTenantId } from '../../config/tenantContext';
import { JwtPayload } from '../../middleware/auth';

const SALT_ROUNDS = 12;

export type UserRow = {
  id: string;
  tenant_id: string;
  email: string;
  password_hash: string;
  full_name: string;
  role: string;
  custom_role_id?: string | null;
  custom_role_name?: string | null;
  title: string | null;
  approved_at: string | null;
  deleted_at: string | null;
  disabled_at: string | null;
  is_active: boolean;
  mobile_number: string | null;
  show_mobile_to_parents: boolean;
};

export async function hashPassword(password: string): Promise<string> {
  return bcrypt.hash(password, SALT_ROUNDS);
}

export async function verifyPassword(password: string, hash: string): Promise<boolean> {
  return bcrypt.compare(password, hash);
}

/** Find user by email in a specific tenant (enforces one account per email per tenant). */
export async function findUserByEmailInTenant(email: string, tenantId: string = getTenantId()): Promise<UserRow | null> {
  return queryOne<UserRow>(
    `SELECT id, tenant_id, email, password_hash, full_name, role, title, approved_at, deleted_at, disabled_at, is_active,
     COALESCE(mobile_number, NULL) AS mobile_number, COALESCE(show_mobile_to_parents, false) AS show_mobile_to_parents
     FROM users WHERE LOWER(email) = $1 AND tenant_id = $2`,
    [email.toLowerCase().trim(), tenantId]
  );
}

export type UserWithTenantRow = UserRow & {
  tenant_name: string | null;
  tenant_slug: string | null;
};

/** Find all user accounts across tenants matching an email (for multi-tenant login). */
export async function findUsersByEmail(email: string): Promise<UserWithTenantRow[]> {
  return query<UserWithTenantRow>(
    `SELECT u.id, u.tenant_id, u.email, u.password_hash, u.full_name, u.role, u.title, u.approved_at, u.deleted_at, u.disabled_at, u.is_active,
            COALESCE(u.mobile_number, NULL) AS mobile_number, COALESCE(u.show_mobile_to_parents, false) AS show_mobile_to_parents,
            t.name AS tenant_name, t.slug AS tenant_slug
     FROM users u
     LEFT JOIN tenants t ON t.id = u.tenant_id
     WHERE LOWER(u.email) = $1
     ORDER BY u.created_at ASC`,
    [email.toLowerCase().trim()]
  );
}

/** Find user by email (legacy helper; returns first match). */
export async function findUserByEmail(email: string): Promise<UserRow | null> {
  const rows = await findUsersByEmail(email);
  return rows[0] ?? null;
}

/** Returns true if user exists and is not deleted and not disabled (for auth middleware). */
export async function userCanAccess(userId: string): Promise<boolean> {
  const row = await queryOne<{ id: string }>(
    'SELECT id FROM users WHERE id = $1 AND deleted_at IS NULL AND disabled_at IS NULL',
    [userId]
  );
  return row != null;
}

/** Returns active user's tenant, RBAC, time-limit & bandwidth context for auth middleware, or null if deleted/disabled. */
export async function getUserAccessContext(userId: string): Promise<{
  userId: string;
  tenantId: string;
  role: string;
  tenantStatus: string;
  accessExpiresAt: string | null;
  enabledModules: unknown;
  bandwidthLimitMb: number | null;
  customRoleId: string | null;
  customRoleName: string | null;
  customRolePermissions: Record<string, unknown> | null;
} | null> {
  const row = await queryOne<{
    id: string;
    tenant_id: string;
    role: string;
    custom_role_id: string | null;
    tenant_status: string | null;
    access_expires_at: string | null;
    enabled_modules: unknown;
    bandwidth_limit_mb: number | null;
    plan_bandwidth_mb: number | null;
    custom_role_name: string | null;
    custom_role_permissions: Record<string, unknown> | null;
  }>(
    `SELECT u.id, u.tenant_id, u.role, u.custom_role_id,
            t.status AS tenant_status, t.access_expires_at, t.enabled_modules, t.bandwidth_limit_mb,
            p.max_bandwidth_mb AS plan_bandwidth_mb,
            cr.name AS custom_role_name, cr.permissions AS custom_role_permissions
     FROM users u
     LEFT JOIN tenants t ON t.id = u.tenant_id
     LEFT JOIN saas_plans p ON p.id = t.plan_id
     LEFT JOIN custom_roles cr ON cr.id = u.custom_role_id AND cr.tenant_id = u.tenant_id
     WHERE u.id = $1 AND u.deleted_at IS NULL AND u.disabled_at IS NULL`,
    [userId]
  );
  if (!row) return null;
  return {
    userId: row.id,
    tenantId: row.tenant_id,
    role: row.role,
    tenantStatus: row.tenant_status ?? 'active',
    accessExpiresAt: row.access_expires_at,
    enabledModules: row.enabled_modules,
    bandwidthLimitMb: row.bandwidth_limit_mb ?? row.plan_bandwidth_mb ?? null,
    customRoleId: row.custom_role_id,
    customRoleName: row.custom_role_name,
    customRolePermissions: row.custom_role_permissions,
  };
}

export async function findUserById(id: string, scopedToTenant: boolean = true): Promise<Omit<UserRow, 'password_hash'> | null> {
  const tenantId = getTenantId();
  const row = await queryOne<UserRow>(
    scopedToTenant
      ? `SELECT u.id, u.tenant_id, u.email, u.password_hash, u.full_name, u.role, u.custom_role_id, cr.name AS custom_role_name, u.title, u.approved_at, u.deleted_at, u.disabled_at, u.is_active,
         u.mobile_number, COALESCE(u.show_mobile_to_parents, false) AS show_mobile_to_parents
         FROM users u
         LEFT JOIN custom_roles cr ON cr.id = u.custom_role_id AND cr.tenant_id = u.tenant_id
         WHERE u.id = $1 AND u.tenant_id = $2 AND u.deleted_at IS NULL`
      : `SELECT u.id, u.tenant_id, u.email, u.password_hash, u.full_name, u.role, u.custom_role_id, cr.name AS custom_role_name, u.title, u.approved_at, u.deleted_at, u.disabled_at, u.is_active,
         u.mobile_number, COALESCE(u.show_mobile_to_parents, false) AS show_mobile_to_parents
         FROM users u
         LEFT JOIN custom_roles cr ON cr.id = u.custom_role_id AND cr.tenant_id = u.tenant_id
         WHERE u.id = $1 AND u.deleted_at IS NULL`,
    scopedToTenant ? [id, tenantId] : [id]
  );
  if (!row) return null;
  const { password_hash: _, ...user } = row;
  return user;
}

/** Find user by id including soft-deleted/disabled (for admin restore). */
export async function findUserByIdIncludingDeleted(id: string): Promise<Omit<UserRow, 'password_hash'> | null> {
  const tenantId = getTenantId();
  const row = await queryOne<UserRow>(
    `SELECT id, tenant_id, email, password_hash, full_name, role, title, approved_at, deleted_at, disabled_at, is_active,
     mobile_number, COALESCE(show_mobile_to_parents, false) AS show_mobile_to_parents
     FROM users WHERE id = $1 AND tenant_id = $2`,
    [id, tenantId]
  );
  if (!row) return null;
  const { password_hash: _, ...user } = row;
  return user;
}

/** Verify that the given password matches the user's stored hash (for profile password change). */
export async function verifyUserPassword(userId: string, password: string): Promise<boolean> {
  const row = await queryOne<Pick<UserRow, 'password_hash'>>(
    'SELECT password_hash FROM users WHERE id = $1 AND deleted_at IS NULL',
    [userId]
  );
  if (!row) return false;
  return verifyPassword(password, row.password_hash);
}

export type UserListItem = { id: string; email: string; full_name: string; role: string; custom_role_id: string | null; custom_role_name: string | null; title: string | null; approved_at: string | null; disabled_at: string | null; deleted_at: string | null; mobile_number: string | null; show_mobile_to_parents: boolean; child_names: string[] | null };

/** Correlated subquery: names of children linked to this user (only non-empty for parent role). */
const CHILD_NAMES_SUBQUERY = `(
  SELECT array_agg(c.first_name || ' ' || c.last_name ORDER BY c.first_name)
  FROM children c WHERE c.user_id = users.id AND c.deleted_at IS NULL
) AS child_names`;

const CUSTOM_ROLE_NAME_SUBQUERY = `(
  SELECT cr.name FROM custom_roles cr WHERE cr.id = users.custom_role_id AND cr.tenant_id = users.tenant_id LIMIT 1
) AS custom_role_name`;

const SORT_COLUMNS = ['full_name', 'email', 'role', 'approved_at', 'disabled_at', 'deleted_at'] as const;
type SortColumn = (typeof SORT_COLUMNS)[number];
function orderClause(sortBy?: string, sortOrder?: string): string {
  const col = sortBy && SORT_COLUMNS.includes(sortBy as SortColumn) ? sortBy : 'full_name';
  const dir = sortOrder === 'desc' ? 'DESC' : 'ASC';
  return `ORDER BY ${col} ${dir} NULLS LAST`;
}

export async function findUsers(opts: {
  role?: string;
  limit: number;
  offset: number;
  search?: string;
  /** When true, only approved users; when false, only pending (approved_at IS NULL). Omit for all. */
  approved?: boolean;
  sortBy?: string;
  sortOrder?: 'asc' | 'desc';
}): Promise<{ users: UserListItem[]; total: number }> {
  const tenantId = getTenantId();
  const { role, limit, offset, search, approved, sortBy, sortOrder } = opts;
  const conditions: string[] = ['tenant_id = $1', "role <> 'super_admin'"];
  const params: unknown[] = [tenantId];
  let i = 2;
  if (role) {
    conditions.push(`role = $${i++}`);
    params.push(role);
  }
  if (search && search.trim()) {
    conditions.push(`(email ILIKE $${i++} OR full_name ILIKE $${i++})`);
    const term = `%${search.trim()}%`;
    params.push(term, term);
  }
  if (approved === true) conditions.push('approved_at IS NOT NULL');
  else if (approved === false) conditions.push('approved_at IS NULL');
  conditions.push('deleted_at IS NULL');
  const where = `WHERE ${conditions.join(' AND ')}`;
  const countRows = await query<{ count: string }>(
    `SELECT COUNT(*)::text as count FROM users ${where}`,
    params
  );
  const total = parseInt(countRows[0]?.count ?? '0', 10);
  const limitIdx = params.length + 1;
  const offsetIdx = params.length + 2;
  const users = await query<UserListItem>(
    `SELECT id, email, full_name, role, custom_role_id, ${CUSTOM_ROLE_NAME_SUBQUERY}, title, approved_at, disabled_at, NULL::timestamptz AS deleted_at, mobile_number, COALESCE(show_mobile_to_parents, false) AS show_mobile_to_parents, ${CHILD_NAMES_SUBQUERY} FROM users ${where} ${orderClause(sortBy, sortOrder)} LIMIT $${limitIdx} OFFSET $${offsetIdx}`,
    [...params, limit, offset]
  );
  return { users, total };
}

/** List only archived users (soft-deleted or disabled). */
export async function findUsersArchived(opts: {
  role?: string;
  limit: number;
  offset: number;
  search?: string;
  sortBy?: string;
  sortOrder?: 'asc' | 'desc';
}): Promise<{ users: UserListItem[]; total: number }> {
  const tenantId = getTenantId();
  const { role, limit, offset, search, sortBy, sortOrder } = opts;
  const conditions: string[] = ['tenant_id = $1', "role <> 'super_admin'", '(deleted_at IS NOT NULL OR disabled_at IS NOT NULL)'];
  const params: unknown[] = [tenantId];
  let i = 2;
  if (role) {
    conditions.push(`role = $${i++}`);
    params.push(role);
  }
  if (search && search.trim()) {
    conditions.push(`(email ILIKE $${i++} OR full_name ILIKE $${i++})`);
    const term = `%${search.trim()}%`;
    params.push(term, term);
  }
  const where = `WHERE ${conditions.join(' AND ')}`;
  const countRows = await query<{ count: string }>(
    `SELECT COUNT(*)::text as count FROM users ${where}`,
    params
  );
  const total = parseInt(countRows[0]?.count ?? '0', 10);
  const limitIdx = params.length + 1;
  const offsetIdx = params.length + 2;
  const users = await query<UserListItem>(
    `SELECT id, email, full_name, role, custom_role_id, ${CUSTOM_ROLE_NAME_SUBQUERY}, title, approved_at, disabled_at, deleted_at, mobile_number, COALESCE(show_mobile_to_parents, false) AS show_mobile_to_parents, ${CHILD_NAMES_SUBQUERY} FROM users ${where} ${orderClause(sortBy, sortOrder)} LIMIT $${limitIdx} OFFSET $${offsetIdx}`,
    [...params, limit, offset]
  );
  return { users, total };
}

export async function createUser(
  email: string,
  password: string,
  fullName: string,
  role: string,
  title?: string | null,
  approved: boolean = false,
  mobileNumber?: string | null,
  showMobileToParents?: boolean,
  tenantId: string = getTenantId(),
  customRoleId?: string | null
): Promise<{ id: string; tenant_id: string; email: string; full_name: string; role: string; custom_role_id: string | null; title: string | null; mobile_number: string | null; show_mobile_to_parents: boolean }> {
  const emailNorm = email.toLowerCase().trim();
  const hash = await hashPassword(password);
  const approvedAt = approved ? new Date() : null;
  const show = showMobileToParents === true;
  let resolvedCustomRoleId = customRoleId ?? null;
  if (!resolvedCustomRoleId && ['admin', 'therapist', 'parent'].includes(role)) {
    const defaultRole = await queryOne<{ id: string }>(
      `SELECT id FROM custom_roles WHERE tenant_id = $1 AND slug = $2 LIMIT 1`,
      [tenantId, role]
    );
    resolvedCustomRoleId = defaultRole?.id ?? null;
  }
  const rows = await query<{ id: string; tenant_id: string; email: string; full_name: string; role: string; custom_role_id: string | null; title: string | null; mobile_number: string | null; show_mobile_to_parents: boolean }>(
    `INSERT INTO users (tenant_id, email, password_hash, full_name, role, custom_role_id, title, approved_at, mobile_number, show_mobile_to_parents)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)
     RETURNING id, tenant_id, email, full_name, role, custom_role_id, title, mobile_number, show_mobile_to_parents`,
    [tenantId, emailNorm, hash, fullName.trim(), role, resolvedCustomRoleId, title ?? null, approvedAt, (mobileNumber ?? '').trim() || null, show]
  );
  return rows[0];
}

/** Set user as approved so they can sign in. Returns true if updated. */
export async function approveUser(id: string): Promise<boolean> {
  const tenantId = getTenantId();
  const result = await query(
    'UPDATE users SET approved_at = NOW(), updated_at = NOW() WHERE id = $1 AND tenant_id = $2 AND deleted_at IS NULL AND approved_at IS NULL RETURNING id',
    [id, tenantId]
  );
  return result.length > 0;
}

/** Get IDs of all approved admin users in the current tenant (e.g. for broadcasting notifications). Excludes disabled/deleted. */
export async function getAdminUserIds(tenantId: string = getTenantId()): Promise<string[]> {
  const rows = await query<{ id: string }>(
    "SELECT id FROM users WHERE tenant_id = $1 AND role = 'admin' AND deleted_at IS NULL AND disabled_at IS NULL AND approved_at IS NOT NULL",
    [tenantId]
  );
  return rows.map((r) => r.id);
}

/** Disable user (they cannot login; existing token will be rejected on next request). Returns true if updated. */
export async function disableUser(id: string): Promise<boolean> {
  const tenantId = getTenantId();
  const result = await query(
    'UPDATE users SET disabled_at = NOW(), is_active = false, updated_at = NOW() WHERE id = $1 AND tenant_id = $2 AND deleted_at IS NULL AND disabled_at IS NULL RETURNING id',
    [id, tenantId]
  );
  return result.length > 0;
}

/** Re-enable a disabled user. Returns true if updated. */
export async function enableUser(id: string): Promise<boolean> {
  const tenantId = getTenantId();
  const result = await query(
    'UPDATE users SET disabled_at = NULL, is_active = true, updated_at = NOW() WHERE id = $1 AND tenant_id = $2 AND deleted_at IS NULL AND disabled_at IS NOT NULL RETURNING id',
    [id, tenantId]
  );
  return result.length > 0;
}

/**
 * Reactivate a user that was previously soft-deleted and/or disabled when they attempt to sign up again.
 * Clears deleted/disabled flags and marks the account as active. Existing approval status is preserved.
 */
export async function reactivateUserForSignup(id: string): Promise<boolean> {
  const result = await query(
    'UPDATE users SET deleted_at = NULL, deleted_by = NULL, disabled_at = NULL, is_active = true, updated_at = NOW() WHERE id = $1 RETURNING id',
    [id]
  );
  return result.length > 0;
}

/** Soft-delete user (set deleted_at; they cannot login; existing token rejected). Children/therapy data remain. Returns true if updated. */
export async function deleteUser(id: string, deletedByUserId: string): Promise<boolean> {
  const tenantId = getTenantId();
  const result = await query(
    'UPDATE users SET deleted_at = NOW(), deleted_by = $1, is_active = false, updated_at = NOW() WHERE id = $2 AND tenant_id = $3 AND deleted_at IS NULL RETURNING id',
    [deletedByUserId, id, tenantId]
  );
  return result.length > 0;
}

export function signToken(payload: JwtPayload): string {
  return jwt.sign(payload, env.JWT_SECRET, { expiresIn: env.JWT_EXPIRES_IN } as jwt.SignOptions);
}

export async function updateUser(
  id: string,
  data: {
    fullName?: string;
    role?: 'admin' | 'therapist' | 'parent';
    customRoleId?: string | null;
    password?: string;
    title?: string | null;
    mobileNumber?: string | null;
    showMobileToParents?: boolean;
  }
): Promise<{ id: string; email: string; full_name: string; role: string; custom_role_id: string | null; title: string | null; mobile_number: string | null; show_mobile_to_parents: boolean } | null> {
  const updates: string[] = [];
  const values: unknown[] = [];
  let i = 1;
  if (data.fullName !== undefined) {
    updates.push(`full_name = $${i++}`);
    values.push(data.fullName.trim());
  }
  if (data.role !== undefined && ['admin', 'therapist', 'parent'].includes(data.role)) {
    updates.push(`role = $${i++}`);
    values.push(data.role);
  }
  if (data.customRoleId !== undefined) {
    updates.push(`custom_role_id = $${i++}`);
    values.push(data.customRoleId);
  }
  if (data.password !== undefined && data.password.length > 0) {
    updates.push(`password_hash = $${i++}`);
    values.push(await hashPassword(data.password));
  }
  if (data.title !== undefined) {
    updates.push(`title = $${i++}`);
    values.push(data.title?.trim() ?? null);
  }
  if (data.mobileNumber !== undefined) {
    updates.push(`mobile_number = $${i++}`);
    values.push((data.mobileNumber ?? '').trim() || null);
  }
  if (data.showMobileToParents !== undefined) {
    updates.push(`show_mobile_to_parents = $${i++}`);
    values.push(data.showMobileToParents === true);
  }
  if (updates.length === 0) return null;
  values.push(id);
  const rows = await query<{ id: string; email: string; full_name: string; role: string; custom_role_id: string | null; title: string | null; mobile_number: string | null; show_mobile_to_parents: boolean }>(
    `UPDATE users SET ${updates.join(', ')}, updated_at = NOW() WHERE id = $${i}
     RETURNING id, email, full_name, role, custom_role_id, title, mobile_number, show_mobile_to_parents`,
    values
  );
  return rows[0] ?? null;
}
