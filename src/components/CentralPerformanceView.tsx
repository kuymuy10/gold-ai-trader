import type { CentralPerformanceStats } from '../types/connectivity';

interface CentralPerformanceViewProps {
  performance: CentralPerformanceStats | null;
  isLoading: boolean;
}

export function CentralPerformanceView({ performance, isLoading }: CentralPerformanceViewProps) {
  if (isLoading) {
    return <div className="p-6 text-sm text-slate-400">Loading central performance record...</div>;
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

  const closedDecisions = performance.winningSignals + performance.losingSignals;

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-xl sm:text-2xl font-semibold text-white tracking-tight">Central Signal Performance</h1>
        <p className="text-xs sm:text-sm text-slate-400 mt-1">
          Transparent outcome record across all published central signals with zero double counting.
        </p>
      </div>

      {/* Headline Metrics */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4">
        <div className="bg-[#0E131D] border border-white/10 rounded-lg p-4">
          <div className="text-[11px] uppercase tracking-wider text-slate-400">Win Rate (Closed W/L)</div>
          <div className="mt-1.5 text-2xl font-mono font-semibold tabular-nums text-[#D4A853]">
            {closedDecisions > 0 ? `${performance.winRatePct.toFixed(1)}%` : '—'}
          </div>
          <div className="text-xs text-slate-400 mt-1 font-mono tabular-nums">
            {performance.winningSignals} Wins · {performance.losingSignals} Losses
          </div>
        </div>

        <div className="bg-[#0E131D] border border-white/10 rounded-lg p-4">
          <div className="text-[11px] uppercase tracking-wider text-slate-400">Total Published</div>
          <div className="mt-1.5 text-2xl font-mono font-semibold tabular-nums text-white">
            {performance.totalPublishedSignals}
          </div>
          <div className="text-xs text-slate-400 mt-1 font-mono tabular-nums">
            {performance.actionableSignals} actionable BUY/SELL
          </div>
        </div>

        <div className="bg-[#0E131D] border border-white/10 rounded-lg p-4">
          <div className="text-[11px] uppercase tracking-wider text-slate-400">Average R:R</div>
          <div className="mt-1.5 text-2xl font-mono font-semibold tabular-nums text-white">
            {performance.averageRr > 0 ? `1:${performance.averageRr.toFixed(2)}` : '—'}
          </div>
          <div className="text-xs text-slate-400 mt-1">
            Target ratio across setups
          </div>
        </div>

        <div className="bg-[#0E131D] border border-white/10 rounded-lg p-4">
          <div className="text-[11px] uppercase tracking-wider text-slate-400">Open / Active</div>
          <div className="mt-1.5 text-2xl font-mono font-semibold tabular-nums text-sky-300">
            {performance.activeOrPendingSignals}
          </div>
          <div className="text-xs text-slate-400 mt-1 font-mono tabular-nums">
            {performance.expiredSignals} exp · {performance.cancelledSignals} canc
          </div>
        </div>
      </div>

      {/* Distinct Outcomes */}
      <section className="bg-[#0E131D] border border-white/10 rounded-lg p-4 sm:p-6 space-y-4">
        <h2 className="text-sm font-semibold uppercase tracking-wider text-[#D4A853]">
          Outcome Breakdown (No Double Counting)
        </h2>
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-4 text-xs font-mono tabular-nums">
          <div>
            <div className="text-slate-400">Highest TP1 Wins</div>
            <div className="mt-1 text-xl font-semibold text-emerald-400">{performance.highestTp1OnlyWins}</div>
            <div className="text-slate-500 mt-0.5">Total TP1 touches: {performance.tp1Hits}</div>
          </div>
          <div>
            <div className="text-slate-400">Highest TP2 Wins</div>
            <div className="mt-1 text-xl font-semibold text-emerald-400">{performance.highestTp2OnlyWins}</div>
            <div className="text-slate-500 mt-0.5">Total TP2 touches: {performance.tp2Hits}</div>
          </div>
          <div>
            <div className="text-slate-400">Full TP3 Wins</div>
            <div className="mt-1 text-xl font-semibold text-emerald-300">{performance.highestTp3Wins}</div>
            <div className="text-slate-500 mt-0.5">Total TP3 touches: {performance.tp3Hits}</div>
          </div>
          <div>
            <div className="text-slate-400">Stop Loss Hits</div>
            <div className="mt-1 text-xl font-semibold text-rose-400">{performance.slHits}</div>
            <div className="text-slate-500 mt-0.5">Closed losses</div>
          </div>
        </div>
        <p className="text-xs text-slate-400 pt-3 border-t border-white/8 leading-relaxed">
          {performance.methodologyNote}
        </p>
      </section>

      {/* Breakdown tables */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <section className="bg-[#0E131D] border border-white/10 rounded-lg p-4 sm:p-6 space-y-3">
          <h2 className="text-sm font-semibold uppercase tracking-wider text-slate-300">By Instrument</h2>
          {performance.byInstrument.length === 0 ? (
            <p className="text-xs text-slate-400">No instrument outcomes recorded yet.</p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs border-collapse font-mono tabular-nums">
                <thead>
                  <tr className="border-b border-white/10 text-[11px] uppercase tracking-wider text-slate-400">
                    <th className="py-2 pr-3 font-medium">Pair</th>
                    <th className="py-2 pr-3 font-medium">W/L</th>
                    <th className="py-2 pr-3 font-medium">Exp/Canc</th>
                    <th className="py-2 font-medium">Win %</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-white/6">
                  {performance.byInstrument.map((b) => (
                    <tr key={b.key}>
                      <td className="py-2 pr-3 font-semibold text-white">{b.key}</td>
                      <td className="py-2 pr-3 text-slate-300">{b.wins}/{b.losses}</td>
                      <td className="py-2 pr-3 text-slate-400">{b.expired}/{b.cancelled}</td>
                      <td className="py-2 text-[#D4A853]">{b.wins + b.losses > 0 ? `${b.winRatePct.toFixed(1)}%` : '—'}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>

        <section className="bg-[#0E131D] border border-white/10 rounded-lg p-4 sm:p-6 space-y-3">
          <h2 className="text-sm font-semibold uppercase tracking-wider text-slate-300">By Timeframe</h2>
          {performance.byTimeframe.length === 0 ? (
            <p className="text-xs text-slate-400">No timeframe outcomes recorded yet.</p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs border-collapse font-mono tabular-nums">
                <thead>
                  <tr className="border-b border-white/10 text-[11px] uppercase tracking-wider text-slate-400">
                    <th className="py-2 pr-3 font-medium">Timeframe</th>
                    <th className="py-2 pr-3 font-medium">W/L</th>
                    <th className="py-2 pr-3 font-medium">Active</th>
                    <th className="py-2 font-medium">Win %</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-white/6">
                  {performance.byTimeframe.map((b) => (
                    <tr key={b.key}>
                      <td className="py-2 pr-3 font-semibold text-white">{b.key}</td>
                      <td className="py-2 pr-3 text-slate-300">{b.wins}/{b.losses}</td>
                      <td className="py-2 pr-3 text-slate-400">{b.active}</td>
                      <td className="py-2 text-[#D4A853]">{b.wins + b.losses > 0 ? `${b.winRatePct.toFixed(1)}%` : '—'}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>
      </div>
    </div>
  );
}
