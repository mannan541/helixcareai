import { useEffect, useState } from 'react';
import { listActivityLogs, type ActivityLogItem } from '../api/activityLogs';
import type { User } from '../api/types';
import { errorMessage } from '../api/client';
import { useAuth } from '../context/AuthContext';
import { Card, Spinner, ErrorMessage, btnSecondary } from './ui';
import { formatDateTime } from '../utils/format';

export function canViewActivityLogs(user: User | null | undefined): boolean {
  if (!user) return false;
  return (
    user.role === 'super_admin' ||
    user.role === 'admin' ||
    user.permissions?.activity_logs === true
  );
}

type Props = {
  module?: string;
  entityType?: string;
  entityId?: string;
  title?: string;
  limit?: number;
  refreshKey?: string | number;
};

export default function ActivityLogSection({
  module,
  entityType,
  entityId,
  title = 'Activity Log',
  limit = 15,
  refreshKey,
}: Props) {
  const { user } = useAuth();
  const allowed = canViewActivityLogs(user);

  const [logs, setLogs] = useState<ActivityLogItem[]>([]);
  const [total, setTotal] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const load = async (offset = 0, append = false) => {
    if (!allowed) return;
    if (!append) setLoading(true);
    setError('');
    try {
      const res = await listActivityLogs({
        module,
        entityType,
        entityId,
        limit,
        offset,
      });
      setLogs((prev) => (append ? [...prev, ...res.logs] : res.logs));
      setTotal(res.total);
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (allowed) {
      load(0, false);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [allowed, module, entityType, entityId, refreshKey]);

  if (!allowed) return null;

  return (
    <Card>
      <div className="mb-3 flex items-center justify-between gap-2">
        <div>
          <h2 className="font-bold text-slate-900">{title}</h2>
          <p className="text-xs text-slate-500">Who made changes and when</p>
        </div>
        <button
          type="button"
          className="rounded-lg border border-slate-300 bg-white px-2.5 py-1 text-xs font-semibold text-slate-700 hover:bg-slate-50"
          onClick={() => load(0, false)}
        >
          Refresh
        </button>
      </div>

      {loading ? (
        <Spinner className="py-4" />
      ) : error ? (
        <ErrorMessage error={error} onRetry={() => load(0, false)} />
      ) : logs.length === 0 ? (
        <p className="text-sm text-slate-500">No activity recorded yet.</p>
      ) : (
        <div className="space-y-2.5">
          {logs.map((log) => (
            <div
              key={log.id}
              className="rounded-lg border border-slate-100 bg-slate-50/70 px-3 py-2 text-sm"
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="font-semibold text-slate-900">{log.actorName}</span>
                  {log.actorRole && (
                    <span className="rounded bg-slate-200 px-1.5 py-0.5 text-[10px] font-semibold uppercase text-slate-700">
                      {log.actorRole.replace('_', ' ')}
                    </span>
                  )}
                  <span className="rounded bg-blue-50 px-1.5 py-0.5 text-[10px] font-semibold uppercase text-blue-700">
                    {log.module}
                  </span>
                </div>
                <span className="text-xs text-slate-500">{formatDateTime(log.createdAt)}</span>
              </div>
              <p className="mt-1 text-slate-700">{log.summary}</p>
              {log.changes && log.changes.length > 0 && (
                <div className="mt-1.5 flex flex-wrap gap-1.5">
                  {log.changes.map((c, idx) => (
                    <span
                      key={`${log.id}-${c.field}-${idx}`}
                      className="rounded border border-slate-200 bg-white px-2 py-0.5 text-xs text-slate-700"
                    >
                      <span className="font-medium">{c.label}:</span>{' '}
                      <span className="text-slate-400 line-through">{c.from ?? '—'}</span>{' '}
                      → <span className="font-semibold text-slate-900">{c.to ?? '—'}</span>
                    </span>
                  ))}
                </div>
              )}
            </div>
          ))}
          {logs.length < total && (
            <div className="pt-1 text-center">
              <button
                type="button"
                className={btnSecondary}
                onClick={() => load(logs.length, true)}
              >
                Load more ({total - logs.length} remaining)
              </button>
            </div>
          )}
        </div>
      )}
    </Card>
  );
}
