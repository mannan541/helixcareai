import { Request, Response, NextFunction } from 'express';
import { query, queryOne } from '../config/database';

function currentPeriodMonth(): string {
  const now = new Date();
  return `${now.getUTCFullYear()}-${String(now.getUTCMonth() + 1).padStart(2, '0')}`;
}

export async function recordBandwidthUsage(tenantId: string, bytes: number): Promise<void> {
  if (!tenantId || bytes <= 0) return;
  const period = currentPeriodMonth();
  await query(
    `INSERT INTO tenant_usage (tenant_id, period_month, bandwidth_bytes)
     VALUES ($1, $2, $3)
     ON CONFLICT (tenant_id, period_month)
     DO UPDATE SET bandwidth_bytes = tenant_usage.bandwidth_bytes + $3, updated_at = NOW()`,
    [tenantId, period, Math.round(bytes)]
  ).catch((err) => console.error('[bandwidth] recordBandwidthUsage failed:', err));
}

/**
 * Enforces monthly data bandwidth quota (when configured on the tenant or its plan)
 * and meters incoming + outgoing request bytes per tenant.
 */
export async function enforceAndMeterBandwidth(
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> {
  const tenantId = req.tenantId;
  if (!tenantId) {
    next();
    return;
  }

  const limitMb = req.bandwidthLimitMb;
  if (req.user?.role !== 'super_admin' && limitMb != null && limitMb > 0) {
    const period = currentPeriodMonth();
    const row = await queryOne<{ bandwidth_bytes: string }>(
      `SELECT bandwidth_bytes::text AS bandwidth_bytes FROM tenant_usage WHERE tenant_id = $1 AND period_month = $2`,
      [tenantId, period]
    );
    const usedBytes = parseInt(row?.bandwidth_bytes ?? '0', 10);
    const limitBytes = limitMb * 1024 * 1024;
    if (usedBytes >= limitBytes) {
      res.status(403).json({
        error: `Monthly data bandwidth limit (${limitMb} MB) exceeded for your clinic. Please upgrade your plan or contact support.`,
        code: 'BANDWIDTH_LIMIT_EXCEEDED',
      });
      return;
    }
  }

  // Meter request + response byte size without blocking the response
  const reqBytes = parseInt(String(req.headers['content-length'] ?? '0'), 10) || 0;
  let resBytes = 0;

  const origWrite = res.write.bind(res);
  const origEnd = res.end.bind(res);

  res.write = ((chunk: unknown, ...args: unknown[]) => {
    if (chunk) {
      resBytes += Buffer.isBuffer(chunk) ? chunk.length : Buffer.byteLength(String(chunk));
    }
    return (origWrite as (...a: unknown[]) => boolean)(chunk, ...args);
  }) as typeof res.write;

  res.end = ((chunk?: unknown, ...args: unknown[]) => {
    if (chunk && typeof chunk !== 'function') {
      resBytes += Buffer.isBuffer(chunk) ? chunk.length : Buffer.byteLength(String(chunk));
    }
    return (origEnd as (...a: unknown[]) => Response)(chunk, ...args);
  }) as typeof res.end;

  res.on('finish', () => {
    const totalBytes = reqBytes + resBytes;
    if (totalBytes > 0) {
      recordBandwidthUsage(tenantId, totalBytes).catch(() => {});
    }
  });

  next();
}
