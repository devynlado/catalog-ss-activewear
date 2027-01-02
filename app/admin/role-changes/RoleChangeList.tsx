'use client';

import { useEffect, useState } from 'react';
import { ShieldAlert } from 'lucide-react';

interface RoleChangeRow {
  id: string;
  target_id: string | null;
  target_email: string | null;
  target_name: string | null;
  old_role: string | null;
  new_role: string;
  db_role: string;
  actor_id: string | null;
  actor_email: string | null;
  is_alert: boolean;
  alert_reason: string | null;
  alert_sent_at: string | null;
  alert_error: string | null;
  changed_at: string;
}

const PAGE_SIZE = 50;

function sourceLabel(dbRole: string): string {
  if (dbRole === 'service_role') return 'Server / script';
  if (dbRole === 'authenticated') return 'Website session';
  if (dbRole === 'postgres' || dbRole === 'supabase_admin') return 'SQL / Table Editor';
  return dbRole;
}

function formatWhen(iso: string): string {
  return new Date(iso).toLocaleString('en-US', {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
  });
}

export function RoleChangeList() {
  const [rows, setRows] = useState<RoleChangeRow[]>([]);
  const [total, setTotal] = useState(0);
  const [offset, setOffset] = useState(0);
  const [loading, setLoading] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [alertsOnly, setAlertsOnly] = useState(false);

  const fetchPage = async (nextOffset: number, replace: boolean) => {
    if (replace) setLoading(true);
    else setLoadingMore(true);
    try {
      const params = new URLSearchParams({
        limit: String(PAGE_SIZE),
        offset: String(nextOffset),
      });
      if (alertsOnly) params.set('alerts', '1');

      const res = await fetch(`/api/admin/role-changes?${params}`, {
        credentials: 'include',
      });
      const json = await res.json();
      if (!res.ok) {
        throw new Error(json.error || `HTTP ${res.status}`);
      }
      const next: RoleChangeRow[] = json.changes || [];
      setRows((prev) => (replace ? next : [...prev, ...next]));
      setTotal(json.total || 0);
      setOffset(nextOffset + next.length);
      setError(null);
    } catch (err) {
      console.error('[RoleChangeList] fetch failed:', err);
      setError(err instanceof Error ? err.message : 'Failed to load role changes');
    } finally {
      setLoading(false);
      setLoadingMore(false);
    }
  };

  useEffect(() => {
    fetchPage(0, true);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [alertsOnly]);

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-3 rounded-xl border border-stone-200 bg-white p-4 shadow-sm">
        <label className="flex items-center gap-2 text-sm text-slate-700">
          <input
            type="checkbox"
            checked={alertsOnly}
            onChange={(e) => setAlertsOnly(e.target.checked)}
            className="h-4 w-4 rounded border-stone-300 text-brand-600 focus:ring-brand-500"
          />
          Admin alerts only
        </label>
        <span className="ml-auto text-xs text-slate-400">
          {total > 0 ? `${total.toLocaleString()} entries` : ''}
        </span>
      </div>

      <div className="overflow-hidden rounded-xl border border-stone-200 bg-white shadow-sm">
        {loading && (
          <div className="flex items-center justify-center py-12">
            <div className="h-6 w-6 animate-spin rounded-full border-2 border-brand-500 border-t-transparent" />
          </div>
        )}
        {error && (
          <div className="m-4 rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">
            {error}
          </div>
        )}
        {!loading && !error && rows.length === 0 && (
          <div className="py-12 text-center text-sm text-slate-500">
            No role changes recorded yet.
          </div>
        )}

        {!loading && !error && rows.length > 0 && (
          <div className="overflow-x-auto">
            <table className="min-w-full text-left text-sm">
              <thead className="border-b border-stone-100 bg-stone-50 text-xs uppercase tracking-wider text-slate-500">
                <tr>
                  <th className="px-4 py-3 font-medium">When</th>
                  <th className="px-4 py-3 font-medium">Account</th>
                  <th className="px-4 py-3 font-medium">Change</th>
                  <th className="px-4 py-3 font-medium">Source</th>
                  <th className="px-4 py-3 font-medium">Alert</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-stone-100">
                {rows.map((row) => (
                  <tr key={row.id} className={row.is_alert ? 'bg-red-50/40' : ''}>
                    <td className="whitespace-nowrap px-4 py-3 text-slate-600">
                      {formatWhen(row.changed_at)}
                    </td>
                    <td className="px-4 py-3">
                      <div className="font-medium text-navy-800">
                        {row.target_email || 'Unknown account'}
                      </div>
                      {row.target_name && (
                        <div className="text-xs text-slate-500">{row.target_name}</div>
                      )}
                    </td>
                    <td className="px-4 py-3 text-slate-700">
                      <span className="font-mono text-xs">
                        {row.old_role || '—'} → {row.new_role}
                      </span>
                      {row.is_alert && (
                        <div className="mt-1 inline-flex items-center gap-1 text-xs text-red-700">
                          <ShieldAlert className="h-3.5 w-3.5" />
                          {row.alert_reason || 'Admin role change'}
                        </div>
                      )}
                    </td>
                    <td className="px-4 py-3 text-slate-600">
                      <div>{sourceLabel(row.db_role)}</div>
                      <div className="text-xs text-slate-400">
                        {row.actor_email || 'No website actor'}
                      </div>
                    </td>
                    <td className="px-4 py-3 text-xs text-slate-500">
                      {!row.is_alert && '—'}
                      {row.is_alert && row.alert_sent_at && 'Email sent'}
                      {row.is_alert && !row.alert_sent_at && (row.alert_error || 'Email pending')}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}

        {!loading && rows.length < total && (
          <div className="border-t border-stone-100 p-4 text-center">
            <button
              type="button"
              disabled={loadingMore}
              onClick={() => fetchPage(offset, false)}
              className="rounded-lg border border-stone-200 bg-white px-4 py-2 text-sm font-medium text-slate-700 hover:border-brand-300 hover:bg-brand-50 disabled:opacity-50"
            >
              {loadingMore ? 'Loading…' : `Load more (${total - rows.length} remaining)`}
            </button>
          </div>
        )}
      </div>
    </div>
  );
}
