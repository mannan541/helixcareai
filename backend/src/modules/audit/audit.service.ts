import { query } from '../../config/database';
import { getTenantId } from '../../config/tenantContext';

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
