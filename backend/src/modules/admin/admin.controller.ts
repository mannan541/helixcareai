import { Request, Response } from 'express';
import { queryOne } from '../../config/database';
import { getTenantId } from '../../config/tenantContext';
import { enforceTherapistQuota } from '../../middleware/quota';
import * as authService from '../auth/auth.service';
import * as auditService from '../audit/audit.service';
import * as childrenService from '../children/children.service';
import * as rolesService from '../roles/roles.service';

const DEFAULT_PASSWORD = '12345678';

export async function getDashboardCounts(req: Request, res: Response): Promise<void> {
  const tenantId = getTenantId();
  const row = await queryOne<{
    children: string;
    therapists: string;
    parents: string;
    admins: string;
    total_users: string;
    pending_users: string;
    clinic_slots: string;
    pending_appointments: string;
    total_appointments: string;
  }>(
    `SELECT
      (SELECT COUNT(*)::text FROM children WHERE tenant_id = $1 AND deleted_at IS NULL) AS children,
      (SELECT COUNT(*)::text FROM users WHERE tenant_id = $1 AND role = 'therapist' AND deleted_at IS NULL) AS therapists,
      (SELECT COUNT(*)::text FROM users WHERE tenant_id = $1 AND role = 'parent' AND deleted_at IS NULL) AS parents,
      (SELECT COUNT(*)::text FROM users WHERE tenant_id = $1 AND role = 'admin' AND deleted_at IS NULL) AS admins,
      (SELECT COUNT(*)::text FROM users WHERE tenant_id = $1 AND role <> 'super_admin' AND deleted_at IS NULL) AS total_users,
      (SELECT COUNT(*)::text FROM users WHERE tenant_id = $1 AND role <> 'super_admin' AND deleted_at IS NULL AND approved_at IS NULL) AS pending_users,
      (SELECT COUNT(*)::text FROM clinic_slots WHERE tenant_id = $1) AS clinic_slots,
      (SELECT COUNT(*)::text FROM appointments WHERE tenant_id = $1 AND status = 'pending') AS pending_appointments,
      (SELECT COUNT(*)::text FROM appointments WHERE tenant_id = $1) AS total_appointments`,
    [tenantId]
  );
  if (!row) {
    res.json({ children: 0, therapists: 0, parents: 0, admins: 0, totalUsers: 0, pendingUsers: 0, clinicSlots: 0, pendingAppointments: 0, totalAppointments: 0 });
    return;
  }
  res.json({
    children: parseInt(row.children, 10) || 0,
    therapists: parseInt(row.therapists, 10) || 0,
    parents: parseInt(row.parents, 10) || 0,
    admins: parseInt(row.admins, 10) || 0,
    totalUsers: parseInt(row.total_users, 10) || 0,
    pendingUsers: parseInt(row.pending_users, 10) || 0,
    clinicSlots: parseInt(row.clinic_slots, 10) || 0,
    pendingAppointments: parseInt(row.pending_appointments, 10) || 0,
    totalAppointments: parseInt(row.total_appointments, 10) || 0,
  });
}

export async function createUser(req: Request, res: Response): Promise<void> {
  const { email, fullName, role: rawRole, customRoleId, title, childIds } = req.body as {
    email: string;
    fullName: string;
    role?: string;
    customRoleId?: string | null;
    title?: string | null;
    childIds?: string[];
  };
  let role = rawRole;
  let resolvedCustomRoleId: string | null = customRoleId ?? null;
  if (resolvedCustomRoleId) {
    const customRole = await rolesService.getRoleById(resolvedCustomRoleId);
    if (!customRole) {
      res.status(404).json({ error: 'Selected role not found' });
      return;
    }
    role = customRole.base_role;
  }
  if (!role || !['admin', 'therapist', 'parent'].includes(role)) {
    res.status(400).json({ error: 'Role must be admin, therapist, or parent (or a valid custom role)' });
    return;
  }
  const tenantId = getTenantId();
  if (role === 'therapist') {
    await enforceTherapistQuota(tenantId);
  }
  const existing = await authService.findUserByEmailInTenant(email, tenantId);
  if (existing) {
    // If this email belongs to a user that is not currently active (disabled or soft-deleted), reactivate them instead of failing.
    if (!existing.is_active || existing.deleted_at || existing.disabled_at) {
      await authService.reactivateUserForSignup(existing.id);
      if (!existing.approved_at) {
        await authService.approveUser(existing.id);
      }
      if (role === 'parent' && childIds && Array.isArray(childIds) && childIds.length > 0) {
        await childrenService.assignChildrenToUser(childIds, existing.id);
      }
      await auditService
        .log({
          action: 'user_reactivated_by_admin',
          userId: existing.id,
          adminId: req.user!.userId,
          details: { email: existing.email, fullName: existing.full_name, role: existing.role },
        })
        .catch((err) => console.error('[audit] user_reactivated_by_admin failed:', err));

      res.status(200).json({
        user: { id: existing.id, email: existing.email, fullName: existing.full_name, role: existing.role, title: existing.title },
        message: 'Existing account for this email was reactivated. The user can sign in again.',
      });
      return;
    }
    res.status(409).json({ error: 'Email already registered' });
    return;
  }
  const titleToSet = (role === 'therapist' || role === 'parent') ? (title ?? null) : null;
  const user = await authService.createUser(
    email,
    DEFAULT_PASSWORD,
    fullName,
    role,
    titleToSet,
    true,
    undefined,
    undefined,
    tenantId,
    resolvedCustomRoleId
  );
  if (role === 'parent' && childIds && Array.isArray(childIds) && childIds.length > 0) {
    await childrenService.assignChildrenToUser(childIds, user.id);
  }
  await auditService
    .logActivity({
      action: 'user_created',
      module: 'users',
      actorId: req.user!.userId,
      actorRole: req.user!.role,
      entityType: 'user',
      entityId: user.id,
      entityName: user.full_name,
      targetUserId: user.id,
    })
    .catch((err) => console.error('[audit] user_created failed:', err));
  res.status(201).json({
    user: { id: user.id, email: user.email, fullName: user.full_name, role: user.role, customRoleId: user.custom_role_id, title: user.title },
    message: 'User created with default password 12345678. They can sign in immediately (no approval required).',
  });
}

export async function getUser(req: Request, res: Response): Promise<void> {
  const id = req.params.id as string;
  const user = await authService.findUserById(id);
  if (!user) {
    res.status(404).json({ error: 'User not found' });
    return;
  }
  const toIsoOrString = (v: string | Date | null | undefined): string | null =>
    v == null ? null : (v as unknown) instanceof Date ? (v as Date).toISOString() : String(v);
  const payload: {
    id: string;
    email: string;
    fullName: string;
    role: string;
    customRoleId?: string | null;
    customRoleName?: string | null;
    title: string | null;
    approvedAt?: string | null;
    disabledAt?: string | null;
    childIds?: string[];
    mobileNumber?: string | null;
    showMobileToParents?: boolean;
  } = {
    id: user.id,
    email: user.email,
    fullName: user.full_name,
    role: user.role,
    customRoleId: user.custom_role_id ?? null,
    customRoleName: user.custom_role_name ?? null,
    title: user.title,
    approvedAt: toIsoOrString(user.approved_at),
    disabledAt: toIsoOrString(user.disabled_at),
    mobileNumber: user.mobile_number ?? undefined,
    showMobileToParents: user.role === 'therapist' ? user.show_mobile_to_parents : undefined,
  };
  if (user.role === 'parent') {
    payload.childIds = await childrenService.getChildIdsByUserId(id);
  }
  res.json({ user: payload });
}

export async function updateUser(req: Request, res: Response): Promise<void> {
  const id = req.params.id as string;
  const { fullName, role: rawRole, customRoleId, title, password, childIds, mobileNumber, showMobileToParents } = req.body as {
    fullName?: string;
    role?: 'admin' | 'therapist' | 'parent';
    customRoleId?: string | null;
    title?: string | null;
    password?: string;
    childIds?: string[];
    mobileNumber?: string | null;
    showMobileToParents?: boolean;
  };
  const user = await authService.findUserById(id);
  if (!user) {
    res.status(404).json({ error: 'User not found' });
    return;
  }
  if (user.role === 'super_admin') {
    res.status(403).json({ error: 'Cannot modify a platform super admin account here' });
    return;
  }

  let role = rawRole;
  let nextCustomRoleId: string | null | undefined = customRoleId;
  if (customRoleId) {
    const customRole = await rolesService.getRoleById(customRoleId);
    if (!customRole) {
      res.status(404).json({ error: 'Selected role not found' });
      return;
    }
    role = customRole.base_role;
  } else if (role !== undefined && role !== user.role && customRoleId === undefined) {
    // When base role changes without explicit customRoleId (e.g. one-click Make Admin), link to that role's default dynamic role
    const matched = await queryOne<{ id: string }>(
      `SELECT id FROM custom_roles WHERE tenant_id = $1 AND slug = $2 LIMIT 1`,
      [getTenantId(), role]
    );
    if (matched) nextCustomRoleId = matched.id;
  }

  const roleChanged = (role !== undefined && role !== user.role) || (nextCustomRoleId !== undefined && nextCustomRoleId !== user.custom_role_id);
  if (roleChanged) {
    if (role !== undefined && !['admin', 'therapist', 'parent'].includes(role)) {
      res.status(400).json({ error: 'Role must be admin, therapist, or parent' });
      return;
    }
    if (id === req.user!.userId) {
      res.status(400).json({ error: 'You cannot change your own role' });
      return;
    }
    if (role === 'therapist' && user.role !== 'therapist') {
      await enforceTherapistQuota(getTenantId());
    }
  }
  const effectiveRole = role ?? user.role;
  const updateData: Parameters<typeof authService.updateUser>[1] = {
    fullName: fullName?.trim(),
    role: role && role !== user.role ? role : undefined,
    customRoleId: nextCustomRoleId !== undefined ? nextCustomRoleId : undefined,
    title: title !== undefined ? (title === null || title === '' ? null : String(title).trim()) : undefined,
    password: password && password.length > 0 ? password : undefined,
  };
  if (mobileNumber !== undefined) updateData.mobileNumber = mobileNumber === null || mobileNumber === '' ? null : String(mobileNumber).trim() || null;
  if (effectiveRole === 'therapist' && showMobileToParents !== undefined) updateData.showMobileToParents = showMobileToParents === true;
  const updated = await authService.updateUser(id, updateData);
  const userToReturn = updated ?? user;
  if (!updated && !(effectiveRole === 'parent' && childIds !== undefined && Array.isArray(childIds))) {
    res.status(400).json({ error: 'Nothing to update' });
    return;
  }
  if (roleChanged) {
    await auditService
      .log({
        action: 'user_role_changed',
        userId: id,
        adminId: req.user!.userId,
        details: {
          email: user.email,
          oldRole: user.role,
          newRole: effectiveRole,
          oldCustomRoleId: user.custom_role_id ?? null,
          newCustomRoleId: nextCustomRoleId ?? user.custom_role_id ?? null,
        },
      })
      .catch((err) => console.error('[audit] user_role_changed failed:', err));
  }
  if (userToReturn.role === 'parent' && childIds !== undefined && Array.isArray(childIds)) {
    const validIds = childIds.filter((c): c is string => typeof c === 'string' && /^[0-9a-f-]{36}$/i.test(c));
    await childrenService.setParentChildren(userToReturn.id, validIds);
  }
  const userChanges = auditService.diffFields(
    user as unknown as Record<string, unknown>,
    {
      fullName: userToReturn.full_name,
      role: userToReturn.role,
      title: userToReturn.title,
      mobileNumber: userToReturn.mobile_number,
    },
    [
      { beforeKey: 'full_name', afterKey: 'fullName', label: 'Full name' },
      { beforeKey: 'role', afterKey: 'role', label: 'Role' },
      { beforeKey: 'title', afterKey: 'title', label: 'Title' },
      { beforeKey: 'mobile_number', afterKey: 'mobileNumber', label: 'Mobile number' },
    ]
  );
  await auditService
    .logActivity({
      action: 'user_updated',
      module: 'users',
      actorId: req.user!.userId,
      actorRole: req.user!.role,
      entityType: 'user',
      entityId: userToReturn.id,
      entityName: userToReturn.full_name,
      targetUserId: userToReturn.id,
      changes: userChanges,
    })
    .catch((err) => console.error('[audit] user_updated failed:', err));
  res.json({
    user: {
      id: userToReturn.id,
      email: userToReturn.email,
      fullName: userToReturn.full_name,
      role: userToReturn.role,
      customRoleId: userToReturn.custom_role_id ?? null,
      title: userToReturn.title,
      mobileNumber: userToReturn.mobile_number ?? undefined,
      showMobileToParents: userToReturn.role === 'therapist' ? userToReturn.show_mobile_to_parents : undefined,
    },
  });
}

export async function listUsers(req: Request, res: Response): Promise<void> {
  const role = req.query.role as string | undefined;
  const limit = Math.min(Math.max(parseInt(req.query.limit as string) || 20, 1), 100);
  const offset = Math.max(parseInt(req.query.offset as string) || 0, 0);
  const search = (req.query.q as string)?.trim() || undefined;
  const pending = req.query.pending === 'true' || req.query.pending === '1';
  const archived = req.query.archived === 'true' || req.query.archived === '1';
  const sortBy = (req.query.sortBy as string)?.trim() || undefined;
  const sortOrder = req.query.sortOrder === 'desc' ? 'desc' as const : 'asc' as const;
  const toIsoOrString = (v: string | Date | null | undefined): string | null =>
    v == null ? null : (v as unknown) instanceof Date ? (v as Date).toISOString() : String(v);
  const { users, total } = archived
    ? await authService.findUsersArchived({ role, limit, offset, search, sortBy, sortOrder })
    : await authService.findUsers({ role, limit, offset, search, approved: pending ? false : undefined, sortBy, sortOrder });
  res.json({
    users: users.map((u) => ({
      id: u.id,
      email: u.email,
      fullName: u.full_name,
      role: u.role,
      customRoleId: u.custom_role_id ?? null,
      customRoleName: u.custom_role_name ?? null,
      title: u.title,
      approvedAt: toIsoOrString(u.approved_at),
      disabledAt: toIsoOrString(u.disabled_at),
      deletedAt: toIsoOrString(u.deleted_at),
      mobileNumber: u.mobile_number ?? undefined,
      showMobileToParents: u.role === 'therapist' ? u.show_mobile_to_parents : undefined,
      childNames: u.role === 'parent' ? (u.child_names ?? []) : undefined,
    })),
    total,
    limit,
    offset,
  });
}

export async function disableUser(req: Request, res: Response): Promise<void> {
  const id = req.params.id as string;
  if (id === req.user!.userId) {
    res.status(400).json({ error: 'You cannot disable your own account' });
    return;
  }
  const user = await authService.findUserById(id);
  if (!user) {
    res.status(404).json({ error: 'User not found' });
    return;
  }
  if (user.role === 'super_admin') {
    res.status(403).json({ error: 'Cannot disable a platform super admin account' });
    return;
  }
  const updated = await authService.disableUser(id);
  if (!updated) {
    res.status(400).json({ error: 'User is already disabled or not found' });
    return;
  }
  await auditService.log({
    action: 'user_disabled',
    userId: id,
    adminId: req.user!.userId,
    details: { email: user.email, fullName: user.full_name, role: user.role },
  }).catch((err) => console.error('[audit] log user_disabled failed:', err));
  res.json({
    user: { id: user.id, email: user.email, fullName: user.full_name, role: user.role, title: user.title, disabledAt: new Date().toISOString() },
    message: 'User disabled. They cannot sign in and will be logged out on next request.',
  });
}

export async function enableUser(req: Request, res: Response): Promise<void> {
  const id = req.params.id as string;
  const user = await authService.findUserByIdIncludingDeleted(id);
  if (!user) {
    res.status(404).json({ error: 'User not found' });
    return;
  }
  if (user.deleted_at) {
    await authService.reactivateUserForSignup(id);
    await authService.approveUser(id);
    await auditService
      .log({
        action: 'user_reactivated_by_admin',
        userId: id,
        adminId: req.user!.userId,
        details: { email: user.email, fullName: user.full_name, role: user.role },
      })
      .catch((err) => console.error('[audit] user_reactivated_by_admin failed:', err));
    res.json({
      user: { id: user.id, email: user.email, fullName: user.full_name, role: user.role, title: user.title, disabledAt: null, deletedAt: null },
      message: 'User reactivated. They can sign in again.',
    });
    return;
  }
  if (user.disabled_at) {
    const updated = await authService.enableUser(id);
    if (!updated) {
      res.status(400).json({ error: 'User is not disabled or not found' });
      return;
    }
    res.json({
      user: { id: user.id, email: user.email, fullName: user.full_name, role: user.role, title: user.title, disabledAt: null },
      message: 'User re-enabled. They can sign in again.',
    });
    return;
  }
  res.status(400).json({ error: 'User is not disabled or deleted' });
}

export async function deleteUser(req: Request, res: Response): Promise<void> {
  const id = req.params.id as string;
  if (id === req.user!.userId) {
    res.status(400).json({ error: 'You cannot delete your own account' });
    return;
  }
  const user = await authService.findUserById(id);
  if (!user) {
    res.status(404).json({ error: 'User not found' });
    return;
  }
  if (user.role === 'super_admin') {
    res.status(403).json({ error: 'Cannot delete a platform super admin account' });
    return;
  }
  const updated = await authService.deleteUser(id, req.user!.userId);
  if (!updated) {
    res.status(400).json({ error: 'User not found or already deleted' });
    return;
  }
  await auditService.log({
    action: 'user_deleted',
    userId: id,
    adminId: req.user!.userId,
    details: { email: user.email, fullName: user.full_name, role: user.role },
  }).catch((err) => console.error('[audit] log user_deleted failed:', err));
  res.json({
    message: 'User deleted. They cannot sign in and will be logged out on next request.',
  });
}

export async function approveUser(req: Request, res: Response): Promise<void> {
  const id = req.params.id as string;
  const user = await authService.findUserById(id);
  if (!user) {
    res.status(404).json({ error: 'User not found' });
    return;
  }
  const updated = await authService.approveUser(id);
  if (!updated) {
    res.status(400).json({ error: 'User is already approved or not found' });
    return;
  }
  res.json({
    user: { id: user.id, email: user.email, fullName: user.full_name, role: user.role, title: user.title },
    message: 'User approved. They can now sign in.',
  });
}
