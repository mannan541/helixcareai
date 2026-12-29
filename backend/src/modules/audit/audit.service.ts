import { query, queryOne } from '../../config/database';
import { getTenantId } from '../../config/tenantContext';

export type ActivityChange = {
  field: string;
  label: string;
  from: string | null;
  to: string | null;
};

export type ActivityLogItem = {
  id: string;
  action: string;
  module: string;
  entityType: string | null;
  entityId: string | null;
  entityName: string | null;
  childId: string | null;
  actorId: string | null;
  actorName: string;
  actorRole: string | null;
  summary: string;
  changes: ActivityChange[];
  details: Record<string, unknown> | null;
  createdAt: string;
};

/**
 * Append-only audit log for compliance (who disabled/deleted whom, when).
 * Kept for data integrity and healthcare-like retention.
 */
export async function log(params: {
  action: string;
  userId?: string | null;
  adminId?: string | null;
  details?: Record<string, unknown> | null;
  tenantId?: string;
}): Promise<void> {
  const { action, userId, adminId, details } = params;
  const tenantId = params.tenantId ?? getTenantId();
  await query(
    `INSERT INTO audit_logs (tenant_id, action, user_id, admin_id, details)
     VALUES ($1, $2, $3, $4, $5::jsonb)`,
    [tenantId, action, userId ?? null, adminId ?? null, details ? JSON.stringify(details) : null]
  );
}

function normVal(v: unknown): string | null {
  if (v === undefined || v === null) return null;
  if (v instanceof Date) return v.toISOString().slice(0, 10);
  if (Array.isArray(v)) return v.length > 0 ? v.join(', ') : null;
  const s = String(v).trim();
  return s === '' ? null : s;
}

/**
 * Compute human-readable field diffs between a before/after snapshot.
 */
export function diffFields(
  before: Record<string, unknown>,
  after: Record<string, unknown>,
  fieldLabels: Array<{ beforeKey: string; afterKey?: string; label: string }>
): ActivityChange[] {
  const changes: ActivityChange[] = [];
  for (const { beforeKey, afterKey, label } of fieldLabels) {
    const aKey = afterKey ?? beforeKey;
    if (after[aKey] === undefined) continue;
    const from = normVal(before[beforeKey]);
    const to = normVal(after[aKey]);
    if (from !== to) {
      changes.push({ field: aKey, label, from, to });
    }
  }
  return changes;
}

function inferModuleFromAction(action: string): string {
  if (action.startsWith('child_')) return 'children';
  if (action.startsWith('session_')) return 'sessions';
  if (action.startsWith('appointment_') || action.startsWith('slot_')) return 'appointments';
  if (action.startsWith('assessment_')) return 'assessments';
  if (action.startsWith('resource_')) return 'resources';
  if (action.startsWith('invoice_') || action.startsWith('billing_') || action.startsWith('package_') || action.startsWith('plan_')) return 'billing';
  if (action.startsWith('role_')) return 'roles';
  if (action.startsWith('profile_')) return 'profile';
  if (action.startsWith('user_')) return 'users';
  return 'system';
}

function formatChangeText(changes: ActivityChange[]): string {
  if (changes.length === 0) return '';
  const parts = changes.slice(0, 4).map((c) => `${c.label}: "${c.from ?? '—'}" → "${c.to ?? '—'}"`);
  if (changes.length > 4) parts.push(`+${changes.length - 4} more`);
  return ` (${parts.join(', ')})`;
}

/**
 * Log a structured activity event for any module or profile.
 */
export async function logActivity(params: {
  action: string;
  module: string;
  actorId?: string | null;
  actorName?: string | null;
  actorRole?: string | null;
  entityType?: string | null;
  entityId?: string | null;
  entityName?: string | null;
  childId?: string | null;
  targetUserId?: string | null;
  summary?: string;
  changes?: ActivityChange[];
  extra?: Record<string, unknown>;
  tenantId?: string;
}): Promise<void> {
  const tenantId = params.tenantId ?? getTenantId();
  let actorName = params.actorName?.trim() || null;
  if (!actorName && params.actorId) {
    const actorRow = await queryOne<{ full_name: string }>('SELECT full_name FROM users WHERE id = $1', [params.actorId]);
    actorName = actorRow?.full_name ?? null;
  }
  const displayActor = actorName ?? 'System';
  const changes = params.changes ?? [];
  const defaultSummary = params.entityName
    ? `${displayActor} ${params.action.replace(/_/g, ' ')} "${params.entityName}"${formatChangeText(changes)}`
    : `${displayActor} ${params.action.replace(/_/g, ' ')}${formatChangeText(changes)}`;

  const details: Record<string, unknown> = {
    module: params.module,
    entityType: params.entityType ?? null,
    entityId: params.entityId ?? null,
    entityName: params.entityName ?? null,
    childId: params.childId ?? (params.entityType === 'child' ? params.entityId ?? null : null),
    actorId: params.actorId ?? null,
    actorName: displayActor,
    actorRole: params.actorRole ?? null,
    summary: params.summary ?? defaultSummary,
    ...(changes.length > 0 ? { changes } : {}),
    ...(params.extra ?? {}),
  };

  await log({
    action: params.action,
    userId: params.targetUserId ?? params.actorId ?? null,
    adminId: params.actorId ?? null,
    details,
    tenantId,
  });
}

type RawAuditRow = {
  id: string;
  action: string;
  user_id: string | null;
  admin_id: string | null;
  details: Record<string, unknown> | null;
  created_at: string;
  actor_full_name: string | null;
  target_full_name: string | null;
};

export async function listActivityLogs(params: {
  module?: string;
  entityType?: string;
  entityId?: string;
  q?: string;
  limit?: number;
  offset?: number;
}): Promise<{ logs: ActivityLogItem[]; total: number }> {
  const tenantId = getTenantId();
  const limit = Math.min(Math.max(params.limit ?? 50, 1), 100);
  const offset = Math.max(params.offset ?? 0, 0);

  const where: string[] = ['a.tenant_id = $1'];
  const values: unknown[] = [tenantId];
  let idx = 2;

  if (params.module) {
    where.push(`(a.details->>'module' = $${idx} OR (a.details->>'module' IS NULL AND a.action LIKE $${idx + 1}))`);
    values.push(params.module, `${params.module.replace(/s$/, '')}_%`);
    idx += 2;
  }

  if (params.entityType && params.entityId) {
    if (params.entityType === 'child') {
      where.push(`((a.details->>'entityType' = 'child' AND a.details->>'entityId' = $${idx}) OR a.details->>'childId' = $${idx})`);
      values.push(params.entityId);
      idx++;
    } else if (params.entityType === 'user') {
      where.push(`((a.details->>'entityType' = 'user' AND a.details->>'entityId' = $${idx}) OR a.user_id::text = $${idx})`);
      values.push(params.entityId);
      idx++;
    } else {
      where.push(`(a.details->>'entityType' = $${idx} AND a.details->>'entityId' = $${idx + 1})`);
      values.push(params.entityType, params.entityId);
      idx += 2;
    }
  } else if (params.entityId) {
    where.push(`(a.details->>'entityId' = $${idx} OR a.details->>'childId' = $${idx} OR a.user_id::text = $${idx})`);
    values.push(params.entityId);
    idx++;
  }

  if (params.q?.trim()) {
    const q = `%${params.q.trim()}%`;
    where.push(
      `(a.action ILIKE $${idx} OR a.details->>'summary' ILIKE $${idx} OR a.details->>'actorName' ILIKE $${idx} OR a.details->>'entityName' ILIKE $${idx} OR actor_u.full_name ILIKE $${idx})`
    );
    values.push(q);
    idx++;
  }

  const whereSql = where.join(' AND ');

  const countRows = await query<{ count: string }>(
    `SELECT COUNT(*)::text AS count
     FROM audit_logs a
     LEFT JOIN users actor_u ON actor_u.id = a.admin_id
     WHERE ${whereSql}`,
    values
  );
  const total = parseInt(countRows[0]?.count ?? '0', 10);

  const rows = await query<RawAuditRow>(
    `SELECT a.id, a.action, a.user_id, a.admin_id, a.details, a.created_at,
            actor_u.full_name AS actor_full_name,
            target_u.full_name AS target_full_name
     FROM audit_logs a
     LEFT JOIN users actor_u ON actor_u.id = a.admin_id
     LEFT JOIN users target_u ON target_u.id = a.user_id
     WHERE ${whereSql}
     ORDER BY a.created_at DESC
     LIMIT $${idx} OFFSET $${idx + 1}`,
    [...values, limit, offset]
  );

  const logs: ActivityLogItem[] = rows.map((r) => {
    const d = r.details ?? {};
    const moduleName = (typeof d.module === 'string' && d.module) || inferModuleFromAction(r.action);
    const actorName =
      (typeof d.actorName === 'string' && d.actorName) ||
      r.actor_full_name ||
      'System';
    const entityName =
      (typeof d.entityName === 'string' && d.entityName) ||
      r.target_full_name ||
      null;
    const changes = Array.isArray(d.changes) ? (d.changes as ActivityChange[]) : [];
    const summary =
      (typeof d.summary === 'string' && d.summary) ||
      (entityName
        ? `${actorName} ${r.action.replace(/_/g, ' ')} "${entityName}"`
        : `${actorName} ${r.action.replace(/_/g, ' ')}`);

    return {
      id: r.id,
      action: r.action,
      module: moduleName,
      entityType: typeof d.entityType === 'string' ? d.entityType : null,
      entityId: typeof d.entityId === 'string' ? d.entityId : null,
      entityName,
      childId: typeof d.childId === 'string' ? d.childId : null,
      actorId: (typeof d.actorId === 'string' ? d.actorId : r.admin_id) ?? null,
      actorName,
      actorRole: typeof d.actorRole === 'string' ? d.actorRole : null,
      summary,
      changes,
      details: r.details,
      createdAt: r.created_at,
    };
  });

  return { logs, total };
}
