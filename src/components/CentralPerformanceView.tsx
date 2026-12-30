import { useState } from 'react';
import type {
  CentralPerformanceStats,
  CentralSignalRecord,
  ScheduledPerformanceReport,
  StrategyMode,
} from '../types/connectivity';

interface CentralPerformanceViewProps {
  performance: CentralPerformanceStats | null;
  daily?: ScheduledPerformanceReport | null;
  weekly?: ScheduledPerformanceReport | null;
  monthly?: ScheduledPerformanceReport | null;
  reports?: ScheduledPerformanceReport[];
  signals?: CentralSignalRecord[];
  activeMode?: StrategyMode;
  isLoading: boolean;
}

type PerfTab = 'OVERALL' | 'DAILY' | 'WEEKLY' | 'MONTHLY' | 'REPORTS';

function pct(val: number, denom: number): string {
  return denom > 0 ? `${val.toFixed(1)}%` : '—';
}

export function CentralPerformanceView({
  performance,
  daily,
  weekly,
  monthly,
  reports = [],
  signals = [],
  activeMode,
  isLoading,
}: CentralPerformanceViewProps) {
  const [tab, setTab] = useState<PerfTab>('OVERALL');
  const [expandedReportId, setExpandedReportId] = useState<string | null>(null);

  if (isLoading) {
    return <div className="p-6 text-sm text-slate-400">Loading performance reports...</div>;
  }

  if (!performance) {
    return (
      <div className="space-y-4">
        <h1 className="text-xl sm:text-2xl font-semibold text-white">Signal Performance</h1>
        <div className="bg-[#0E131D] border border-white/10 rounded-lg p-6 text-sm text-slate-400">
          Performance data is not yet available.
        </div>
      </div>
    );
  }

  const periodReport = tab === 'DAILY' ? daily : tab === 'WEEKLY' ? weekly : tab === 'MONTHLY' ? monthly : null;
  const completedCount =
    periodReport?.completedSignals ??
    performance.completedSignals ??
    performance.winningSignals + performance.losingSignals + (performance.breakevenSignals ?? 0);
  const winCount = periodReport?.winningSignals ?? performance.winningSignals;
  const lossCount = periodReport?.losingSignals ?? performance.losingSignals;
  const beCount = periodReport?.breakevenSignals ?? performance.breakevenSignals ?? 0;
  const totalCount = periodReport?.totalSignals ?? performance.actionableSignals;
  const pendingCount = periodReport?.pendingSignals ?? performance.activeOrPendingSignals;
  const expCount = periodReport?.expiredSignals ?? performance.expiredSignals;
  const cancCount = periodReport?.cancelledSignals ?? performance.cancelledSignals;
  const tp1Hits = periodReport?.tp1Hits ?? performance.tp1Hits;
  const tp2Hits = periodReport?.tp2Hits ?? performance.tp2Hits;
  const tp3Hits = periodReport?.tp3Hits ?? performance.tp3Hits;
  const slHits = periodReport?.slHits ?? performance.slHits;
  const winRatePct = periodReport?.winRatePct ?? performance.winRatePct;
  const decisiveWinRatePct = periodReport?.decisiveWinRatePct ?? performance.decisiveWinRatePct ?? winRatePct;
  const avgPlannedRr = periodReport?.averagePlannedRr ?? performance.averagePlannedRr ?? performance.averageRr;
  const avgAchievedRr = periodReport?.averageAchievedRr ?? performance.averageAchievedRr ?? 0;
  const avgRealizedRr = periodReport?.averageRealizedRr ?? performance.averageRealizedRr ?? avgAchievedRr;
  const tp1HitPct = periodReport?.tp1HitPct ?? performance.tp1HitPct ?? (completedCount > 0 ? (tp1Hits / completedCount) * 100 : 0);
  const tp2HitPct = periodReport?.tp2HitPct ?? performance.tp2HitPct ?? (completedCount > 0 ? (tp2Hits / completedCount) * 100 : 0);
  const tp3HitPct = periodReport?.tp3HitPct ?? performance.tp3HitPct ?? (completedCount > 0 ? (tp3Hits / completedCount) * 100 : 0);
  const byMode = periodReport?.byMode ?? performance.byMode;

  const tabs: Array<{ id: PerfTab; label: string }> = [
    { id: 'OVERALL', label: 'Overall' },
    { id: 'DAILY', label: 'Daily (CAT)' },
    { id: 'WEEKLY', label: 'Weekly (Mon–Sun)' },
    { id: 'MONTHLY', label: 'Monthly' },
    { id: 'REPORTS', label: `Historical Reports (${reports.length})` },
  ];

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="text-xl sm:text-2xl font-semibold text-white tracking-tight">
            Performance Reports &amp; Mode Analytics
          </h1>
          <p className="text-xs sm:text-sm text-slate-400 mt-1">
            Verified Africa/Lusaka (UTC+2) performance across Strict, Balanced, and Easy modes. Win rate = Wins ÷ Completed (Wins + Losses + Breakeven) × 100.
          </p>
        </div>
        {activeMode && (
          <span className="px-2.5 py-1 rounded text-xs font-mono font-bold border border-[#D4A853]/45 bg-[#D4A853]/15 text-[#E5B85C]">
            ACTIVE MODE: {activeMode}
          </span>
        )}
      </div>

      {/* Period tabs */}
      <div className="flex flex-wrap gap-2">
        {tabs.map((t) => (
          <button
            key={t.id}
            type="button"
            onClick={() => setTab(t.id)}
            className={`min-h-[40px] px-3.5 py-2 rounded text-xs font-medium border transition-colors whitespace-nowrap ${
              tab === t.id
                ? 'bg-[#D4A853] border-[#D4A853] text-[#0B0F17] font-semibold'
                : 'bg-[#0E131D] border-white/10 text-slate-300 hover:bg-white/[0.06]'
            }`}
          >
            {t.label}
          </button>
        ))}
      </div>

      {tab === 'REPORTS' ? (
        <section className="bg-[#0E131D] border border-white/10 rounded-lg overflow-hidden">
          {reports.length === 0 ? (
            <div className="p-6 text-sm text-slate-400">
              No archived scheduled reports yet. Automated reports generate at Daily 23:55 CAT, Weekly Monday 08:00 CAT, and Monthly 1st 08:00 CAT.
            </div>
          ) : (
            <div className="divide-y divide-white/8">
              {reports.map((r) => {
                const isOpen = expandedReportId === r.id;
                const contributing = signals.filter((s) => r.contributingSignalIds.includes(s.id));
                return (
                  <div key={r.id} className="p-4 space-y-3">
                    <button
                      type="button"
                      onClick={() => setExpandedReportId(isOpen ? null : r.id)}
                      className="w-full flex flex-wrap items-center justify-between gap-3 text-left"
                    >
                      <div className="flex flex-wrap items-center gap-2.5">
                        <span className="px-2 py-0.5 rounded text-[10px] font-mono font-bold bg-[#D4A853]/15 text-[#E5B85C] border border-[#D4A853]/35">
                          {r.period}
                        </span>
                        <span className="text-sm font-semibold text-white">{r.periodLabel}</span>
                        <span className="text-xs text-slate-400 font-mono">{r.generatedAtLusaka}</span>
                      </div>
                      <div className="flex flex-wrap items-center gap-3 text-xs font-mono tabular-nums">
                        <span className="text-slate-300">{r.totalSignals} signals</span>
                        <span className="text-[#D4A853] font-semibold">
                          {pct(r.winRatePct, r.completedSignals)} WR
                        </span>
                        <span className={r.telegramSent ? 'text-emerald-400' : 'text-slate-500'}>
                          {r.telegramSent ? 'Telegram Sent' : 'Saved Only'}
                        </span>
                      </div>
                    </button>
                    {isOpen && (
                      <div className="pt-3 border-t border-white/8 space-y-3 text-xs font-mono tabular-nums">
                        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-slate-300">
                          <div>Completed: <strong className="text-white">{r.completedSignals}</strong></div>
                          <div>Wins / Losses / BE: <strong className="text-white">{r.winningSignals}/{r.losingSignals}/{r.breakevenSignals}</strong></div>
                          <div>TP1 / TP2 / TP3: <strong className="text-emerald-300">{r.tp1Hits} ({(r.tp1HitPct ?? 0).toFixed(0)}%) / {r.tp2Hits} ({(r.tp2HitPct ?? 0).toFixed(0)}%) / {r.tp3Hits} ({(r.tp3HitPct ?? 0).toFixed(0)}%)</strong></div>
                          <div>Planned / Realized RR: <strong className="text-[#E5B85C]">{(r.averagePlannedRr ?? 0) > 0 ? `1:${(r.averagePlannedRr ?? 0).toFixed(2)}` : '—'} / {r.completedSignals > 0 ? `${(r.averageRealizedRr ?? r.averageAchievedRr ?? 0) >= 0 ? '+' : ''}${(r.averageRealizedRr ?? r.averageAchievedRr ?? 0).toFixed(2)}R` : '—'}</strong></div>
                        </div>
                        <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                          {(['STRICT', 'BALANCED', 'EASY'] as StrategyMode[]).map((m) => (
                            <div key={m} className="rounded bg-[#0B0F17] border border-white/8 p-2.5">
                              <div className="text-[#E5B85C] font-bold">{m}</div>
                              <div className="text-slate-300 mt-1">
                                {r.byMode[m].winningSignals}W / {r.byMode[m].losingSignals}L / {r.byMode[m].breakevenSignals}BE · {pct(r.byMode[m].winRatePct, r.byMode[m].completedSignals)}
                              </div>
                            </div>
                          ))}
                        </div>
                        {contributing.length > 0 && (
                          <div className="space-y-1">
                            <div className="text-[11px] uppercase tracking-wider text-slate-400 font-sans">
                              Contributing Signals ({contributing.length})
                            </div>
                            <div className="max-h-40 overflow-y-auto space-y-1">
                              {contributing.map((cs) => (
                                <div key={cs.id} className="flex flex-wrap items-center justify-between gap-2 px-2 py-1 rounded bg-[#0B0F17] border border-white/6">
                                  <span>{cs.direction} {cs.instrument} · {cs.strategyMode ?? 'STRICT'}</span>
                                  <span className="text-slate-400">{cs.status.replace(/_/g, ' ')}</span>
                                </div>
                              ))}
                            </div>
                          </div>
                        )}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </section>
      ) : (
        <>
          {periodReport && (
            <div className="text-xs font-mono text-slate-400">
              Reporting period: <strong className="text-slate-200">{periodReport.periodLabel}</strong> ({periodReport.startDateLusaka} to {periodReport.endDateLusaka} · CAT)
              {periodReport.previousMonthComparison && (
                <span className="ml-3 text-[#E5B85C]">
                  vs {periodReport.previousMonthComparison.previousPeriodLabel}:{' '}
                  {periodReport.previousMonthComparison.winRateDeltaPct >= 0 ? '+' : ''}
                  {periodReport.previousMonthComparison.winRateDeltaPct.toFixed(1)}% WR
                </span>
              )}
            </div>
          )}

          {/* Headline Metrics */}
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4">
            <div className="bg-[#0E131D] border border-white/10 rounded-lg p-4">
              <div className="text-[11px] uppercase tracking-wider text-slate-400">Win Rate (Completed)</div>
              <div className="mt-1.5 text-2xl font-mono font-semibold tabular-nums text-[#D4A853]">
                {pct(winRatePct, completedCount)}
              </div>
              <div className="text-xs text-slate-400 mt-1 font-mono tabular-nums">
                {winCount}W · {lossCount}L · {beCount}BE
              </div>
              {beCount > 0 && (
                <div className="text-[11px] text-slate-500 mt-0.5 font-mono">
                  Decisive WR: {pct(decisiveWinRatePct, winCount + lossCount)}
                </div>
              )}
            </div>

            <div className="bg-[#0E131D] border border-white/10 rounded-lg p-4">
              <div className="text-[11px] uppercase tracking-wider text-slate-400">Total Signals</div>
              <div className="mt-1.5 text-2xl font-mono font-semibold tabular-nums text-white">
                {totalCount}
              </div>
              <div className="text-xs text-slate-400 mt-1 font-mono tabular-nums">
                {completedCount} completed
              </div>
            </div>

            <div className="bg-[#0E131D] border border-white/10 rounded-lg p-4">
              <div className="text-[11px] uppercase tracking-wider text-slate-400">TP / SL Hits</div>
              <div className="mt-1.5 text-sm font-mono font-semibold tabular-nums text-emerald-300">
                TP1: {tp1Hits} ({pct(tp1HitPct, completedCount)}) · TP2: {tp2Hits} ({pct(tp2HitPct, completedCount)}) · TP3: {tp3Hits} ({pct(tp3HitPct, completedCount)})
              </div>
              <div className="text-xs text-rose-400 mt-1 font-mono tabular-nums">
                SL Hits: {slHits}
              </div>
            </div>

            <div className="bg-[#0E131D] border border-white/10 rounded-lg p-4">
              <div className="text-[11px] uppercase tracking-wider text-slate-400">Avg Planned / Realized RR</div>
              <div className="mt-1.5 text-lg font-mono font-semibold tabular-nums text-white">
                {avgPlannedRr > 0 ? `1:${avgPlannedRr.toFixed(2)}` : '—'} /{' '}
                <span className={avgRealizedRr > 0 ? 'text-emerald-400' : avgRealizedRr < 0 ? 'text-rose-400' : 'text-slate-300'}>
                  {completedCount > 0 ? `${avgRealizedRr >= 0 ? '+' : ''}${avgRealizedRr.toFixed(2)}R` : '—'}
                </span>
              </div>
              <div className="text-xs text-slate-400 mt-1 font-mono tabular-nums">
                Achieved: {completedCount > 0 ? `${avgAchievedRr >= 0 ? '+' : ''}${avgAchievedRr.toFixed(2)}R` : '—'} · {pendingCount} pend · {expCount} exp · {cancCount} canc
              </div>
            </div>
          </div>

          {/* Separate Performance by Strategy Mode */}
          {byMode && (
            <section className="bg-[#0E131D] border border-white/10 rounded-lg p-4 sm:p-6 space-y-4">
              <h2 className="text-sm font-semibold uppercase tracking-wider text-[#D4A853]">
                Strategy Mode Comparison
              </h2>
              <div className="grid grid-cols-1 md:grid-cols-3 gap-4 text-xs font-mono tabular-nums">
                {(['STRICT', 'BALANCED', 'EASY'] as StrategyMode[]).map((mode) => {
                  const m = byMode[mode];
                  const isCurr = activeMode === mode;
                  return (
                    <div
                      key={mode}
                      className={`rounded-lg border p-4 space-y-2 ${
                        isCurr ? 'border-[#D4A853]/60 bg-[#D4A853]/8' : 'border-white/10 bg-[#0B0F17]'
                      }`}
                    >
                      <div className="flex items-center justify-between">
                        <span className="font-bold text-sm text-white">{mode} MODE</span>
                        {isCurr && <span className="text-[10px] text-[#E5B85C] uppercase">Active</span>}
                      </div>
                      <div className="text-2xl font-semibold text-[#D4A853]">
                        {pct(m.winRatePct, m.completedSignals)}
                      </div>
                      <div className="text-slate-300">
                        Total: {m.totalSignals} · Completed: {m.completedSignals}
                      </div>
                      <div className="text-slate-400">
                        {m.winningSignals}W · {m.losingSignals}L · {m.breakevenSignals}BE · {m.pendingSignals} Pending
                      </div>
                      <div className="text-emerald-400/90">
                        TP1: {m.tp1Hits} ({pct(m.tp1HitPct ?? 0, m.completedSignals)}) · TP2: {m.tp2Hits} ({pct(m.tp2HitPct ?? 0, m.completedSignals)}) · TP3: {m.tp3Hits} ({pct(m.tp3HitPct ?? 0, m.completedSignals)})
                      </div>
                      <div className="text-slate-300">
                        Avg RR: {(m.averagePlannedRr ?? 0) > 0 ? `1:${(m.averagePlannedRr ?? 0).toFixed(2)}` : '—'} planned · {m.completedSignals > 0 ? `${(m.averageRealizedRr ?? m.averageAchievedRr ?? 0) >= 0 ? '+' : ''}${(m.averageRealizedRr ?? m.averageAchievedRr ?? 0).toFixed(2)}R` : '—'} realized
                      </div>
                      <div className="text-rose-400/90">SL Hits: {m.slHits}</div>
                    </div>
                  );
                })}
              </div>
            </section>
          )}

          {/* Distinct Outcomes */}
          <section className="bg-[#0E131D] border border-white/10 rounded-lg p-4 sm:p-6 space-y-4">
            <h2 className="text-sm font-semibold uppercase tracking-wider text-[#D4A853]">
              Overall Outcome Breakdown (No Double Counting)
            </h2>
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-4 text-xs font-mono tabular-nums">
              <div>
                <div className="text-slate-400">Highest TP1 Wins</div>
                <div className="mt-1 text-xl font-semibold text-emerald-400">{performance.highestTp1OnlyWins}</div>
                <div className="text-slate-500 mt-0.5">Total TP1 hits: {performance.tp1Hits}</div>
              </div>
              <div>
                <div className="text-slate-400">Highest TP2 Wins</div>
                <div className="mt-1 text-xl font-semibold text-emerald-400">{performance.highestTp2OnlyWins}</div>
                <div className="text-slate-500 mt-0.5">Total TP2 hits: {performance.tp2Hits}</div>
              </div>
              <div>
                <div className="text-slate-400">Full TP3 Wins</div>
                <div className="mt-1 text-xl font-semibold text-emerald-300">{performance.highestTp3Wins}</div>
                <div className="text-slate-500 mt-0.5">Total TP3 hits: {performance.tp3Hits}</div>
              </div>
              <div>
                <div className="text-slate-400">Stop Loss / Breakeven</div>
                <div className="mt-1 text-xl font-semibold text-rose-400">{performance.slHits}</div>
                <div className="text-slate-500 mt-0.5">Breakeven: {performance.breakevenSignals ?? 0}</div>
              </div>
            </div>
            <p className="text-xs text-slate-400 pt-3 border-t border-white/8 leading-relaxed">
              {performance.methodologyNote}
            </p>
          </section>
        </>
      )}
    </div>
  );
}
