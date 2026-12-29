import { api } from './client';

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
  createdAt: string;
};

export async function listActivityLogs(params?: {
  module?: string;
  entityType?: string;
  entityId?: string;
  q?: string;
  limit?: number;
  offset?: number;
}): Promise<{ logs: ActivityLogItem[]; total: number }> {
  const { data } = await api.get('/api/activity-logs', {
    params: { limit: 25, ...params },
  });
  return data;
}
