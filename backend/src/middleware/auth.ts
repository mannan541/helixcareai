import { Request, Response, NextFunction } from 'express';
import jwt from 'jsonwebtoken';
import { env } from '../config/env';
import { DEFAULT_TENANT_ID, runWithTenantContext } from '../config/tenantContext';
import {
  computeEffectivePermissions,
  sanitizeEnabledModules,
  type AppModuleKey,
  type ModulePermissionsMap,
} from '../config/modulesCatalog';
import * as authService from '../modules/auth/auth.service';
import { enforceAndMeterBandwidth } from './bandwidth';

export type JwtPayload = {
  userId: string;
  email: string;
  role: string;
  tenantId?: string;
};

declare global {
  namespace Express {
    interface Request {
      user?: JwtPayload & {
        tenantId: string;
        customRoleId?: string | null;
        customRoleName?: string | null;
      };
      tenantId?: string;
      permissions?: ModulePermissionsMap;
      enabledModules?: AppModuleKey[];
      bandwidthLimitMb?: number | null;
    }
  }
}

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export async function authMiddleware(req: Request, res: Response, next: NextFunction): Promise<void> {
  const authHeader = req.headers.authorization;
  if (!authHeader?.startsWith('Bearer ')) {
    res.status(401).json({ error: 'Missing or invalid authorization header' });
    return;
  }
  const token = authHeader.slice(7);
  try {
    const decoded = jwt.verify(token, env.JWT_SECRET) as JwtPayload;
    const access = await authService.getUserAccessContext(decoded.userId);
    if (!access) {
      res.status(401).json({ error: 'Account is disabled or deleted. You have been logged out.' });
      return;
    }
    if (access.role !== 'super_admin') {
      if (access.tenantStatus === 'suspended' || access.tenantStatus === 'cancelled') {
        res.status(403).json({ error: 'Your clinic account is currently suspended. Please contact support.' });
        return;
      }
      if (access.accessExpiresAt && new Date(access.accessExpiresAt).getTime() < Date.now()) {
        res.status(403).json({
          error: 'Your clinic access period has expired. Please renew your subscription or contact support.',
          code: 'ACCESS_EXPIRED',
        });
        return;
      }
    }

    // Super admin may optionally target a specific tenant via X-Tenant-Id header
    let effectiveTenantId = access.tenantId || decoded.tenantId || DEFAULT_TENANT_ID;
    const headerTenant = req.headers['x-tenant-id'];
    if (access.role === 'super_admin' && typeof headerTenant === 'string' && UUID_RE.test(headerTenant.trim())) {
      effectiveTenantId = headerTenant.trim();
    }

    const { permissions, enabledModules } = computeEffectivePermissions({
      baseRole: access.role,
      customRolePermissions: access.customRolePermissions,
      enabledModules: sanitizeEnabledModules(access.enabledModules),
    });

    req.user = {
      ...decoded,
      role: access.role,
      tenantId: effectiveTenantId,
      customRoleId: access.customRoleId,
      customRoleName: access.customRoleName,
    };
    req.tenantId = effectiveTenantId;
    req.permissions = permissions;
    req.enabledModules = enabledModules;
    req.bandwidthLimitMb = access.bandwidthLimitMb;

    runWithTenantContext(
      { tenantId: effectiveTenantId, userId: decoded.userId, role: access.role },
      () => {
        enforceAndMeterBandwidth(req, res, next).catch(next);
      }
    );
  } catch {
    res.status(401).json({ error: 'Invalid or expired token' });
  }
}

export function optionalAuth(req: Request, _res: Response, next: NextFunction): void {
  const authHeader = req.headers.authorization;
  if (authHeader?.startsWith('Bearer ')) {
    try {
      const decoded = jwt.verify(authHeader.slice(7), env.JWT_SECRET) as JwtPayload;
      const tenantId = decoded.tenantId || DEFAULT_TENANT_ID;
      req.user = { ...decoded, tenantId };
      req.tenantId = tenantId;
      runWithTenantContext({ tenantId, userId: decoded.userId, role: decoded.role }, () => next());
      return;
    } catch {
      // ignore
    }
  }
  next();
}
