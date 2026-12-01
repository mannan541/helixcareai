import { Request, Response, NextFunction } from 'express';
import { APP_MODULES, type AppModuleKey } from '../config/modulesCatalog';

const MODULE_LABELS = new Map(APP_MODULES.map((m) => [m.key, m.label]));

/**
 * Middleware enforcing:
 * 1) The clinic (tenant) has this module enabled.
 * 2) The authenticated user's effective role permissions allow this module.
 * Platform super_admin is always allowed.
 */
export function requireModule(moduleKey: AppModuleKey) {
  return (req: Request, res: Response, next: NextFunction): void => {
    if (!req.user) {
      res.status(401).json({ error: 'Authentication required' });
      return;
    }
    if (req.user.role === 'super_admin') {
      next();
      return;
    }

    const label = MODULE_LABELS.get(moduleKey) ?? moduleKey;
    if (req.enabledModules && !req.enabledModules.includes(moduleKey)) {
      res.status(403).json({
        error: `The ${label} module is not enabled for your clinic. Contact your platform administrator.`,
        code: 'MODULE_DISABLED',
        module: moduleKey,
      });
      return;
    }

    if (req.permissions && req.permissions[moduleKey] !== true) {
      res.status(403).json({
        error: `Your role does not have access to the ${label} module.`,
        code: 'PERMISSION_DENIED',
        module: moduleKey,
      });
      return;
    }

    next();
  };
}
