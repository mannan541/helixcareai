import { Request, Response } from 'express';
import * as auditService from './audit.service';

export async function list(req: Request, res: Response): Promise<void> {
  if (!req.user) {
    res.status(401).json({ error: 'Authentication required' });
    return;
  }
  const canView =
    req.user.role === 'super_admin' ||
    req.user.role === 'admin' ||
    req.permissions?.activity_logs === true;

  if (!canView) {
    res.status(403).json({ error: 'You do not have permission to view activity logs' });
    return;
  }

  const limit = Math.min(Math.max(parseInt(req.query.limit as string, 10) || 50, 1), 100);
  const offset = Math.max(parseInt(req.query.offset as string, 10) || 0, 0);
  const module = typeof req.query.module === 'string' && req.query.module.trim() ? req.query.module.trim() : undefined;
  const entityType =
    typeof req.query.entityType === 'string' && req.query.entityType.trim() ? req.query.entityType.trim() : undefined;
  const entityId =
    typeof req.query.entityId === 'string' && req.query.entityId.trim() ? req.query.entityId.trim() : undefined;
  const q = typeof req.query.q === 'string' && req.query.q.trim() ? req.query.q.trim() : undefined;

  const { logs, total } = await auditService.listActivityLogs({
    module,
    entityType,
    entityId,
    q,
    limit,
    offset,
  });

  res.json({ logs, total, limit, offset });
}
