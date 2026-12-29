import { Request, Response } from 'express';
import { queryOne } from '../../config/database';
import { DEFAULT_TENANT_ID } from '../../config/tenantContext';
import {
  computeEffectivePermissions,
  sanitizeEnabledModules,
} from '../../config/modulesCatalog';
import * as authService from './auth.service';
import { signToken } from './auth.service';
import * as childrenService from '../children/children.service';
import * as sessionsService from '../sessions/sessions.service';
import * as notificationsEmit from '../notifications/notifications.emit';
import * as auditService from '../audit/audit.service';
import * as appointmentsService from '../appointments/appointments.service';

async function getTenantSummary(tenantId: string) {
  const row = await queryOne<{
    id: string;
    name: string;
    slug: string;
    status: string;
    currency: string;
    timezone: string;
    logo_url: string | null;
    primary_color: string | null;
    access_expires_at: string | null;
    bandwidth_limit_mb: number | null;
    enabled_modules: unknown;
    plan_slug: string | null;
    plan_name: string | null;
    plan_bandwidth_mb: number | null;
  }>(
    `SELECT t.id, t.name, t.slug, t.status, t.currency, t.timezone, t.logo_url, t.primary_color,
            t.access_expires_at, t.bandwidth_limit_mb, t.enabled_modules,
            p.slug AS plan_slug, p.name AS plan_name, p.max_bandwidth_mb AS plan_bandwidth_mb
     FROM tenants t
     LEFT JOIN saas_plans p ON p.id = t.plan_id
     WHERE t.id = $1`,
    [tenantId]
  );
  if (!row) return undefined;
  return {
    id: row.id,
    name: row.name,
    slug: row.slug,
    status: row.status,
    currency: row.currency,
    timezone: row.timezone,
    logoUrl: row.logo_url,
    primaryColor: row.primary_color,
    accessExpiresAt: row.access_expires_at,
    bandwidthLimitMb: row.bandwidth_limit_mb ?? row.plan_bandwidth_mb ?? null,
    enabledModules: sanitizeEnabledModules(row.enabled_modules),
    planSlug: row.plan_slug,
    planName: row.plan_name,
  };
}

export async function listTherapists(req: Request, res: Response): Promise<void> {
  const limit = Math.min(Math.max(parseInt(req.query.limit as string) || 50, 1), 100);
  const offset = Math.max(parseInt(req.query.offset as string) || 0, 0);
  const search = (req.query.q as string)?.trim() || undefined;
  const { users, total } = await authService.findUsers({
    role: 'therapist',
    limit,
    offset,
    search,
  });
  const isParent = req.user!.role === 'parent';
  res.json({
    users: users.map((u) => {
      const base: Record<string, unknown> = { id: u.id, email: u.email, fullName: u.full_name, role: u.role, title: u.title };
      if (!isParent || u.show_mobile_to_parents) base.mobileNumber = u.mobile_number ?? undefined;
      else base.mobileNumber = undefined;
      return base;
    }),
    total,
    limit,
    offset,
  });
}

export async function register(req: Request, res: Response): Promise<void> {
  const { email, password, fullName, role, clinicSlug } = req.body as {
    email: string;
    password: string;
    fullName: string;
    role: string;
    clinicSlug?: string;
  };
  let targetTenantId = DEFAULT_TENANT_ID;
  if (clinicSlug && clinicSlug.trim()) {
    const tenant = await queryOne<{ id: string; status: string }>(
      `SELECT id, status FROM tenants WHERE slug = $1 AND deleted_at IS NULL`,
      [clinicSlug.trim().toLowerCase()]
    );
    if (!tenant || tenant.status === 'suspended' || tenant.status === 'cancelled') {
      res.status(404).json({ error: 'Clinic not found or not accepting registrations' });
      return;
    }
    targetTenantId = tenant.id;
  }
  const existing = await authService.findUserByEmailInTenant(email, targetTenantId);
  if (existing) {
    // If the email belongs to a user that is not currently active (disabled or soft-deleted), reactivate that account instead of failing.
    if (!existing.is_active || existing.deleted_at || existing.disabled_at) {
      await authService.reactivateUserForSignup(existing.id);
      await auditService
        .log({
          action: 'user_reactivated_via_signup',
          userId: existing.id,
          adminId: null,
          details: { email: existing.email },
          tenantId: existing.tenant_id,
        })
        .catch((err) => console.error('[audit] user_reactivated_via_signup failed:', err));

      res.status(200).json({
        user: {
          id: existing.id,
          email: existing.email,
          fullName: existing.full_name,
          role: existing.role,
          title: existing.title,
        },
        message:
          'We found an existing account for this email and are reactivating it. You can sign in once your account is approved.',
      });
      return;
    }
    res.status(409).json({ error: 'Email already registered' });
    return;
  }
  const user = await authService.createUser(email, password, fullName, role, undefined, false, undefined, undefined, targetTenantId);
  notificationsEmit.notifyAdminsOfSignupRequest({
    email: user.email,
    fullName: user.full_name,
    role: user.role,
    tenantId: targetTenantId,
  }).catch((err) => console.error('[notifications] notifyAdminsOfSignupRequest failed:', err));
  res.status(201).json({
    user: { id: user.id, email: user.email, fullName: user.full_name, role: user.role, title: user.title },
    message: 'Account created. You cannot sign in until an admin approves your account.',
  });
}

export async function login(req: Request, res: Response): Promise<void> {
  const { email, password, tenantId: requestedTenantId, clinicSlug } = req.body as {
    email: string;
    password: string;
    tenantId?: string;
    clinicSlug?: string;
  };
  let candidates = await authService.findUsersByEmail(email);
  if (requestedTenantId) {
    candidates = candidates.filter((u) => u.tenant_id === requestedTenantId);
  } else if (clinicSlug && clinicSlug.trim()) {
    const slugNorm = clinicSlug.trim().toLowerCase();
    candidates = candidates.filter((u) => (u.tenant_slug ?? '').toLowerCase() === slugNorm);
  }

  if (candidates.length === 0) {
    res.status(401).json({ error: 'Invalid email or password' });
    return;
  }

  // Filter out soft-deleted accounts unless all are deleted
  const nonDeleted = candidates.filter((u) => !u.deleted_at);
  if (nonDeleted.length === 0) {
    res.status(401).json({ error: 'Invalid email or password' });
    return;
  }

  // Verify password against matching accounts
  const matched: authService.UserWithTenantRow[] = [];
  for (const c of nonDeleted) {
    const ok = await authService.verifyPassword(password, c.password_hash);
    if (ok) matched.push(c);
  }

  if (matched.length === 0) {
    res.status(401).json({ error: 'Invalid email or password' });
    return;
  }

  // If this email + password matches multiple clinics, ask the user which clinic to sign into
  if (matched.length > 1) {
    res.json({
      requiresTenantSelection: true,
      tenants: matched.map((m) => ({
        id: m.tenant_id,
        name: m.tenant_name || 'Clinic',
        slug: m.tenant_slug || 'default',
        role: m.role,
      })),
    });
    return;
  }

  const user = matched[0];
  if (user.disabled_at) {
    res.status(403).json({ error: 'Your account has been disabled. Contact support.' });
    return;
  }
  if (!user.approved_at) {
    res.status(403).json({ error: 'Account pending approval. An admin must approve your account before you can sign in.' });
    return;
  }
  const tenantId = user.tenant_id || DEFAULT_TENANT_ID;
  const tenant = await getTenantSummary(tenantId);
  if (user.role !== 'super_admin' && tenant) {
    if (tenant.status === 'suspended' || tenant.status === 'cancelled') {
      res.status(403).json({ error: 'Your clinic account is currently suspended. Please contact support.' });
      return;
    }
    if (tenant.accessExpiresAt && new Date(tenant.accessExpiresAt).getTime() < Date.now()) {
      res.status(403).json({
        error: 'Your clinic access period has expired. Please renew your subscription or contact support.',
        code: 'ACCESS_EXPIRED',
      });
      return;
    }
  }
  const accessCtx = await authService.getUserAccessContext(user.id);
  const { permissions, enabledModules } = computeEffectivePermissions({
    baseRole: user.role,
    customRolePermissions: accessCtx?.customRolePermissions,
    enabledModules: tenant?.enabledModules ?? null,
  });
  const token = signToken({
    userId: user.id,
    email: user.email,
    role: user.role,
    tenantId,
  });
  const fullUser = await authService.findUserById(user.id, false);
  const u = fullUser ?? user;
  res.json({
    user: {
      id: u.id,
      tenantId,
      email: u.email,
      fullName: u.full_name,
      role: u.role,
      customRoleId: accessCtx?.customRoleId ?? null,
      customRoleName: accessCtx?.customRoleName ?? null,
      permissions,
      title: u.title,
      mobileNumber: u.mobile_number ?? undefined,
      showMobileToParents: u.role === 'therapist' ? u.show_mobile_to_parents : undefined,
    },
    tenant: tenant ? { ...tenant, enabledModules } : undefined,
    token,
  });
}

export async function me(req: Request, res: Response): Promise<void> {
  if (!req.user) {
    res.status(401).json({ error: 'Not authenticated' });
    return;
  }
  const user = await authService.findUserById(req.user.userId, false);
  if (!user) {
    res.status(404).json({ error: 'User not found' });
    return;
  }
  const tenant = await getTenantSummary(req.user.tenantId);
  res.json({
    user: {
      id: user.id,
      tenantId: req.user.tenantId,
      email: user.email,
      fullName: user.full_name,
      role: user.role,
      customRoleId: req.user.customRoleId ?? null,
      customRoleName: req.user.customRoleName ?? null,
      permissions: req.permissions,
      title: user.title,
      mobileNumber: user.mobile_number ?? undefined,
      showMobileToParents: user.role === 'therapist' ? user.show_mobile_to_parents : undefined,
    },
    tenant: tenant ? { ...tenant, enabledModules: req.enabledModules ?? tenant.enabledModules } : undefined,
  });
}

export async function updateProfile(req: Request, res: Response): Promise<void> {
  if (!req.user) {
    res.status(401).json({ error: 'Not authenticated' });
    return;
  }
  const { fullName, password, currentPassword, mobileNumber, showMobileToParents } = req.body as {
    fullName?: string;
    password?: string;
    currentPassword?: string;
    mobileNumber?: string | null;
    showMobileToParents?: boolean;
  };
  const newPassword = password && password.length > 0 ? password : undefined;
  if (newPassword && req.user.role !== 'admin') {
    if (!currentPassword || typeof currentPassword !== 'string' || currentPassword.length === 0) {
      res.status(400).json({ error: 'Current password is required to set a new password' });
      return;
    }
    const valid = await authService.verifyUserPassword(req.user.userId, currentPassword);
    if (!valid) {
      res.status(401).json({ error: 'Current password is incorrect' });
      return;
    }
  }
  const beforeUser = await authService.findUserById(req.user.userId, false);
  const updates: Parameters<typeof authService.updateUser>[1] = {
    fullName: fullName?.trim(),
    password: newPassword,
  };
  if (mobileNumber !== undefined) updates.mobileNumber = mobileNumber === '' ? null : (mobileNumber as string)?.trim() || null;
  if (req.user.role === 'therapist' && showMobileToParents !== undefined) updates.showMobileToParents = showMobileToParents === true;
  const updated = await authService.updateUser(req.user.userId, updates);
  if (!updated) {
    res.status(400).json({ error: 'Nothing to update' });
    return;
  }
  const changes = beforeUser
    ? auditService.diffFields(
        beforeUser as unknown as Record<string, unknown>,
        {
          fullName: updated.full_name,
          mobileNumber: updated.mobile_number,
        },
        [
          { beforeKey: 'full_name', afterKey: 'fullName', label: 'Full name' },
          { beforeKey: 'mobile_number', afterKey: 'mobileNumber', label: 'Mobile number' },
        ]
      )
    : [];
  await auditService
    .logActivity({
      action: 'profile_updated',
      module: 'profile',
      actorId: req.user.userId,
      actorName: updated.full_name,
      actorRole: req.user.role,
      entityType: 'user',
      entityId: updated.id,
      entityName: updated.full_name,
      targetUserId: updated.id,
      changes,
    })
    .catch((err) => console.error('[audit] profile_updated failed:', err));
  res.json({
    user: {
      id: updated.id,
      email: updated.email,
      fullName: updated.full_name,
      role: updated.role,
      title: updated.title,
      mobileNumber: updated.mobile_number ?? undefined,
      showMobileToParents: updated.role === 'therapist' ? updated.show_mobile_to_parents : undefined,
    },
  });
}

/** Dashboard counts for therapist/parent: children count and sessions count (role-specific). */
export async function getDashboardCounts(req: Request, res: Response): Promise<void> {
  if (!req.user) {
    res.status(401).json({ error: 'Not authenticated' });
    return;
  }
  const { userId, role } = req.user;
  const { total: children } = await childrenService.findByUserId(userId, role, { limit: 1, offset: 0 });
  let sessions = 0;
  if (role === 'therapist') {
    sessions = await sessionsService.countByTherapistId(userId);
  } else if (role === 'parent') {
    sessions = await sessionsService.countForParentUserId(userId);
  }

  // Appointment counts
  const totalAppointments = await appointmentsService.count(
    role === 'therapist' ? { therapistId: userId } : { parentId: userId }
  );
  const pendingAppointments = await appointmentsService.count({
    status: 'pending',
    ...(role === 'therapist' ? { therapistId: userId } : { parentId: userId })
  });

  res.json({ children, sessions, totalAppointments, pendingAppointments });
}
