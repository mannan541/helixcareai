import { useEffect, useState } from 'react';
import { listActivityLogs, type ActivityLogItem } from '../api/activityLogs';
import { errorMessage } from '../api/client';
import { useAuth } from '../context/AuthContext';
import { canViewActivityLogs } from '../components/ActivityLogSection';
import {
  Card,
  EmptyState,
  ErrorMessage,
  PageTitle,
  Spinner,
  btnSecondary,
  inputCls,
} from '../components/ui';
import { formatDateTime } from '../utils/format';

const MODULE_OPTIONS = [
  { value: '', label: 'All modules' },
  { value: 'children', label: 'Children' },
  { value: 'profile', label: 'Profiles' },
  { value: 'sessions', label: 'Sessions' },
  { value: 'appointments', label: 'Appointments' },
  { value: 'assessments', label: 'Assessments' },
  { value: 'resources', label: 'Resources' },
  { value: 'billing', label: 'Billing' },
  { value: 'users', label: 'Users' },
  { value: 'roles', label: 'Roles & Permissions' },
];

export default function ActivityLogPage() {
  const { user } = useAuth();
  const allowed = canViewActivityLogs(user);

  const [moduleFilter, setModuleFilter] = useState('');
  const [query, setQuery] = useState('');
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
        module: moduleFilter || undefined,
        q: query.trim() || undefined,
        limit: 40,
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
    const t = setTimeout(() => load(0, false), 250);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [allowed, moduleFilter, query]);

  if (!allowed) {
    return <ErrorMessage error="You do not have permission to view activity logs." />;
  }

  return (
    <div className="space-y-4">
      <PageTitle>Activity Log</PageTitle>

      <div className="flex flex-wrap gap-3">
        <select
          className={`${inputCls} max-w-xs`}
          value={moduleFilter}
          onChange={(e) => setModuleFilter(e.target.value)}
        >
          {MODULE_OPTIONS.map((o) => (
            <option key={o.value} value={o.value}>
              {o.label}
            </option>
          ))}
        </select>
        <input
          className={`${inputCls} max-w-sm`}
          placeholder="Search user, child, or action…"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
        />
      </div>

      {loading ? (
        <Spinner />
      ) : error ? (
        <ErrorMessage error={error} onRetry={() => load(0, false)} />
      ) : logs.length === 0 ? (
        <EmptyState>No activity logs found</EmptyState>
      ) : (
        <Card className="space-y-2.5">
          {logs.map((log) => (
            <div
              key={log.id}
              className="rounded-lg border border-slate-100 bg-slate-50/70 px-3 py-2.5 text-sm"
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
            <div className="pt-2 text-center">
              <button
                type="button"
                className={btnSecondary}
                onClick={() => load(logs.length, true)}
              >
                Load more ({total - logs.length} remaining)
              </button>
            </div>
          )}
        </Card>
      )}
    </div>
  );
}
