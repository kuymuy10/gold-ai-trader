import { useState } from 'react';
import { ChevronDown, ChevronUp } from 'lucide-react';
import type { CentralSignalRecord, CentralSignalStatus } from '../types/connectivity';

interface CentralSignalHistoryViewProps {
  signals: CentralSignalRecord[];
  isLoading: boolean;
}

type HistoryFilter =
  | 'ALL'
  | 'BUY'
  | 'SELL'
  | 'ACTIVE'
  | 'TP_HIT'
  | 'STOP_LOSS_HIT'
  | 'EXPIRED'
  | 'CANCELLED';

function fmt(v: number | null | undefined): string {
  if (typeof v !== 'number' || !Number.isFinite(v)) return '—';
  return `$${v.toFixed(2)}`;
}

function statusClass(status: CentralSignalStatus): string {
  if (status === 'TP1_HIT' || status === 'TP2_HIT' || status === 'TP3_HIT') return 'text-emerald-400';
  if (status === 'STOP_LOSS_HIT') return 'text-rose-400';
  if (status === 'EXPIRED' || status === 'CANCELLED') return 'text-slate-400';
  return 'text-[#D4A853]';
}

export function CentralSignalHistoryView({ signals, isLoading }: CentralSignalHistoryViewProps) {
  const [filter, setFilter] = useState<HistoryFilter>('ALL');
  const [expandedId, setExpandedId] = useState<string | null>(null);

  const filtered = signals.filter((s) => {
    if (filter === 'ALL') return true;
    if (filter === 'BUY') return s.direction === 'BUY';
    if (filter === 'SELL') return s.direction === 'SELL';
    if (filter === 'ACTIVE') return s.status === 'NEW' || s.status === 'ACTIVE' || s.status === 'ENTRY_REACHED';
    if (filter === 'TP_HIT') return s.status === 'TP1_HIT' || s.status === 'TP2_HIT' || s.status === 'TP3_HIT';
    return s.status === filter;
  });

  const filters: Array<{ id: HistoryFilter; label: string }> = [
    { id: 'ALL', label: 'All' },
    { id: 'BUY', label: 'BUY' },
    { id: 'SELL', label: 'SELL' },
    { id: 'ACTIVE', label: 'Active' },
    { id: 'TP_HIT', label: 'TP Hit' },
    { id: 'STOP_LOSS_HIT', label: 'SL Hit' },
    { id: 'EXPIRED', label: 'Expired' },
    { id: 'CANCELLED', label: 'Cancelled' },
  ];

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-xl sm:text-2xl font-semibold text-white tracking-tight">Central Signal History</h1>
        <p className="text-xs sm:text-sm text-slate-400 mt-1">
          One shared historical record of every published central signal and its confirmed live status transitions.
        </p>
      </div>

      {/* Filter buttons */}
      <div className="flex flex-wrap gap-2">
        {filters.map((f) => (
          <button
            key={f.id}
            type="button"
            onClick={() => setFilter(f.id)}
            className={`min-h-[44px] px-3.5 py-2 rounded text-xs font-medium border transition-colors whitespace-nowrap shrink-0 ${
              filter === f.id
                ? 'bg-[#D4A853] border-[#D4A853] text-[#0B0F17]'
                : 'bg-[#0E131D] border-white/10 text-slate-300 hover:bg-white/[0.06]'
            }`}
          >
            {f.label}
          </button>
        ))}
      </div>

      <div className="bg-[#0E131D] border border-white/10 rounded-lg overflow-hidden">
        {isLoading ? (
          <div className="p-6 text-sm text-slate-400">Loading central signal history...</div>
        ) : filtered.length === 0 ? (
          <div className="p-6 text-sm text-slate-400">
            No central signals match this filter yet.
          </div>
        ) : (
          <div className="divide-y divide-white/8">
            {filtered.map((sig) => {
              const isOpen = expandedId === sig.id;
              return (
                <div key={sig.id} className="p-4">
                  <button
                    type="button"
                    onClick={() => setExpandedId(isOpen ? null : sig.id)}
                    className="w-full min-h-[44px] flex flex-wrap items-center justify-between gap-3 text-left"
                  >
                    <div className="space-y-1 min-w-0">
                      <div className="flex flex-wrap items-center gap-2 text-xs font-mono tabular-nums">
                        <span className="font-semibold text-white">{sig.instrument}</span>
                        <span
                          className={`font-bold ${
                            sig.direction === 'BUY'
                              ? 'text-emerald-400'
                              : sig.direction === 'SELL'
                                ? 'text-rose-400'
                                : 'text-slate-300'
                          }`}
                        >
                          {sig.direction}
                        </span>
                        <span aria-hidden="true" className="text-slate-600">·</span>
                        <span className="text-slate-400">{sig.lusakaDate} {sig.lusakaTime} CAT</span>
                        <span aria-hidden="true" className="text-slate-600">·</span>
                        <span className={statusClass(sig.status)}>{sig.status.replace(/_/g, ' ')}</span>
                      </div>
                      <div className="text-xs font-mono tabular-nums text-slate-300 flex flex-wrap gap-x-4 gap-y-1">
                        <span>Entry {fmt(sig.entryPrice)}</span>
                        <span className="text-rose-300">SL {fmt(sig.stopLoss)}</span>
                        <span className="text-emerald-300">TP1 {fmt(sig.tp1)}</span>
                        <span className="text-emerald-300">TP2 {fmt(sig.tp2)}</span>
                        <span className="text-emerald-300">TP3 {fmt(sig.tp3)}</span>
                        <span>Score {sig.confidenceScore}/100</span>
                      </div>
                    </div>
                    {isOpen ? (
                      <ChevronUp className="w-4 h-4 text-slate-400 shrink-0" />
                    ) : (
                      <ChevronDown className="w-4 h-4 text-slate-400 shrink-0" />
                    )}
                  </button>

                  {isOpen && (
                    <div className="mt-4 pt-4 border-t border-white/8 space-y-3 text-xs">
                      <p className="text-slate-300 leading-relaxed">{sig.rationale}</p>
                      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                        <div className="space-y-1.5">
                          <div className="font-semibold text-white">Status Timeline</div>
                          <ul className="space-y-1 font-mono tabular-nums text-slate-400">
                            {sig.statusHistory.map((ev, i) => (
                              <li key={`${sig.id}-ev-${i}`}>
                                <span className="text-slate-200">{ev.status.replace(/_/g, ' ')}</span> · {ev.lusakaTime} ·{' '}
                                {fmt(ev.price)} — {ev.note}
                              </li>
                            ))}
                          </ul>
                        </div>
                        <div className="space-y-1.5">
                          <div className="font-semibold text-white">Quick Execution Reference</div>
                          <p className="text-slate-400">
                            Source: {sig.source.replace(/_/g, ' ')} · Timeframe: {sig.timeframe}
                            {sig.rrRatio ? ` · R:R 1:${sig.rrRatio.toFixed(2)}` : ''}
                            {sig.achievedR !== null ? ` · Achieved ${sig.achievedR > 0 ? '+' : ''}${sig.achievedR.toFixed(2)}R` : ''}
                          </p>
                          <p className="text-slate-400">{sig.howToTakeTrade.chasingWarning}</p>
                        </div>
                      </div>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}
