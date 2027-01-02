import { useCallback, useEffect, useState } from 'react';
import { RefreshCw, ScrollText } from 'lucide-react';
import type { SystemLogRow } from '../types/subscription';

const CATEGORIES = [
  '',
  'XM_MASTER',
  'TICKERALL',
  'SUBSCRIPTION',
  'PAYMENT',
  'REFERRAL',
  'TELEGRAM',
  'MT5',
  'SECURITY',
];

export function AdminSystemLogsPanel() {
  const [logs, setLogs] = useState<SystemLogRow[]>([]);
  const [category, setCategory] = useState('');
  const [busy, setBusy] = useState(false);

  const loadLogs = useCallback(async () => {
    setBusy(true);
    try {
      const qs = category ? `?category=${encodeURIComponent(category)}` : '';
      const res = await fetch(`/api/admin/system-logs${qs}`);
      const json = (await res.json().catch(() => ({}))) as { ok?: boolean; logs?: SystemLogRow[] };
      if (res.ok && json.ok && json.logs) {
        setLogs(json.logs);
      }
    } finally {
      setBusy(false);
    }
  }, [category]);

  useEffect(() => {
    void loadLogs();
  }, [loadLogs]);

  return (
    <section className="rounded-lg border border-white/10 bg-[#0E131D] p-4 sm:p-5 space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <ScrollText className="w-4 h-4 text-[#D4A853]" />
          <h2 className="text-sm font-semibold uppercase tracking-wider text-[#E5B85C]">
            System Logs (Secrets Redacted)
          </h2>
        </div>
        <div className="flex items-center gap-2">
          <select
            value={category}
            onChange={(e) => setCategory(e.target.value)}
            className="min-h-[36px] px-2.5 rounded bg-[#0B0F17] border border-white/12 text-xs text-white"
          >
            {CATEGORIES.map((c) => (
              <option key={c || 'ALL'} value={c}>
                {c || 'All Categories'}
              </option>
            ))}
          </select>
          <button
            type="button"
            disabled={busy}
            onClick={() => void loadLogs()}
            className="min-h-[36px] inline-flex items-center gap-1 px-3 rounded border border-white/15 bg-white/[0.04] text-xs text-slate-200 disabled:opacity-50"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${busy ? 'animate-spin' : ''}`} /> Refresh
          </button>
        </div>
      </div>

      <div className="overflow-x-auto">
        <table className="w-full text-xs text-left">
          <thead className="text-[10px] uppercase text-slate-400 border-b border-white/10">
            <tr>
              <th className="py-2 pr-3">Time</th>
              <th className="py-2 pr-3">Category</th>
              <th className="py-2 pr-3">Level</th>
              <th className="py-2 pr-3">Actor</th>
              <th className="py-2">Message</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-white/5">
            {logs.length === 0 ? (
              <tr>
                <td colSpan={5} className="py-4 text-center text-slate-400">
                  No logs recorded for this filter.
                </td>
              </tr>
            ) : (
              logs.map((row) => (
                <tr key={row.id}>
                  <td className="py-2 pr-3 font-mono text-[11px] text-slate-400 whitespace-nowrap">
                    {new Date(row.createdAt).toLocaleString()}
                  </td>
                  <td className="py-2 pr-3 font-mono text-[#E5B85C]">{row.category}</td>
                  <td className={`py-2 pr-3 font-mono ${row.level === 'ERROR' ? 'text-rose-300' : row.level === 'WARN' ? 'text-amber-300' : 'text-emerald-300'}`}>
                    {row.level}
                  </td>
                  <td className="py-2 pr-3 font-mono text-[11px] text-slate-300">{row.actor}</td>
                  <td className="py-2 text-slate-200">{row.message}</td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>
    </section>
  );
}
