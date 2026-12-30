import { AlertTriangle, CheckCircle2, Layers, TrendingDown, TrendingUp } from 'lucide-react';
import type {
  CentralEmaTimeframeAnalysis,
  CentralMarketAnalysisSnapshot,
  EmaStochasticProConfig,
  EmaStochasticProSnapshot,
  M15Candle,
  StrategyMode,
  TradeSignal,
} from '../types/connectivity';
import { M15StrategyChart } from './M15StrategyChart';

interface SmcAnalysisViewProps {
  analysis: CentralMarketAnalysisSnapshot | null;
  activeMode?: StrategyMode;
  symbol: string;
  closedCandles: M15Candle[];
  currentCandle: M15Candle | null;
  closedM5Candles?: M15Candle[];
  currentM5Candle?: M15Candle | null;
  emaPro?: EmaStochasticProSnapshot | null;
  emaConfig?: EmaStochasticProConfig | null;
  activeSignal?: TradeSignal;
}

function fmt(val: number | null | undefined, digits = 2): string {
  if (typeof val !== 'number' || !Number.isFinite(val)) return 'Unavailable';
  return `$${val.toLocaleString(undefined, {
    minimumFractionDigits: digits,
    maximumFractionDigits: digits,
  })}`;
}

function EmaTableBlock({ tf }: { tf: CentralEmaTimeframeAnalysis }) {
  return (
    <div className="border-t border-white/8 pt-4 space-y-2.5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="text-sm font-semibold text-white">
          {tf.timeframe} Timeframe{' '}
          <span className="text-xs font-mono font-normal text-slate-400">
            ({tf.barsCount} closed bars)
          </span>
        </div>
        <div className="text-xs font-mono text-slate-300">
          Alignment: <strong className="text-white">{tf.alignment.replace(/_/g, ' ')}</strong>
          {' · '}Crossover: <strong className="text-white">{tf.recentCrossover.replace(/_/g, ' ')}</strong>
          {' · '}SMC: <strong className="text-white">{tf.smcAgreement}</strong>
        </div>
      </div>

      {!tf.available ? (
        <p className="text-xs text-slate-400">{tf.summary}</p>
      ) : (
        <>
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs border-collapse">
              <thead>
                <tr className="border-b border-white/10 text-[11px] uppercase tracking-wider text-slate-400">
                  <th className="py-2 pr-3 font-medium">EMA</th>
                  <th className="py-2 pr-3 font-medium">Value</th>
                  <th className="py-2 pr-3 font-medium">Price Position</th>
                  <th className="py-2 pr-3 font-medium">Slope</th>
                  <th className="py-2 font-medium">Role</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-white/6">
                {tf.emas.map((ema) => (
                  <tr key={ema.period}>
                    <td className="py-2 pr-3 font-mono font-semibold text-[#D4A853] whitespace-nowrap">
                      EMA {ema.period}
                    </td>
                    <td className="py-2 pr-3 font-mono tabular-nums text-white whitespace-nowrap">
                      {fmt(ema.value)}
                    </td>
                    <td className="py-2 pr-3 font-mono text-slate-300 whitespace-nowrap">
                      {ema.priceRelation}
                    </td>
                    <td
                      className={`py-2 pr-3 font-mono whitespace-nowrap ${
                        ema.slope === 'RISING'
                          ? 'text-emerald-400'
                          : ema.slope === 'FALLING'
                            ? 'text-rose-400'
                            : 'text-slate-400'
                      }`}
                    >
                      {ema.slope}
                    </td>
                    <td className="py-2 text-slate-400">{ema.role}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <p className="text-xs text-slate-400">{tf.summary}</p>
        </>
      )}
    </div>
  );
}

export function SmcAnalysisView({
  analysis,
  activeMode,
  symbol,
  closedCandles,
  currentCandle,
  closedM5Candles,
  currentM5Candle,
  emaPro,
  emaConfig,
  activeSignal,
}: SmcAnalysisViewProps) {
  if (!analysis) {
    return (
      <div className="space-y-4">
        <h1 className="text-xl sm:text-2xl font-semibold text-white">SMC Market Analysis</h1>
        <div className="bg-[#0E131D] border border-white/10 rounded-lg p-6 text-sm text-slate-300">
          Market analysis snapshot is not yet available. Ensure the TickerAll market data feed is connected and has loaded historical candles.
        </div>
      </div>
    );
  }

  const effectiveMode: StrategyMode = activeMode ?? analysis.activeMode ?? 'BALANCED';
  const modeGuidance =
    effectiveMode === 'STRICT'
      ? {
          emaRole: 'COMPULSORY ALIGNMENT',
          detail:
            'SMC confirmation, EMA 9/21/50/200 alignment, Stochastic confirmation, and H1/M15/M5 agreement are all required before a signal is published.',
        }
      : effectiveMode === 'BALANCED'
        ? {
            emaRole: 'SUPPORTING INDICATORS ONLY',
            detail:
              'SMC confirmation and Stochastic momentum are compulsory. EMA 9/21 provide extra context and confidence scoring, but disagreement does NOT reject a valid setup. Both continuation and reversal setups are allowed.',
          }
        : {
            emaRole: 'EXCLUDED FROM ENTRY QUALIFICATION',
            detail:
              'SMC confirmation and Stochastic momentum are compulsory (Stochastic alone never triggers a signal). EMA 9/21 are shown for chart context only and are completely excluded from entry qualification. Both continuation and reversal setups are allowed.',
          };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <div className="flex flex-wrap items-center gap-2.5">
            <h1 className="text-xl sm:text-2xl font-semibold text-white tracking-tight">
              Comprehensive SMC Market Analysis
            </h1>
            <span className="px-2 py-0.5 rounded text-[11px] font-mono font-semibold border border-[#D4A853]/40 bg-[#D4A853]/12 text-[#E5B85C]">
              {effectiveMode} MODE
            </span>
          </div>
          <p className="text-xs sm:text-sm text-slate-400 mt-1">
            {analysis.instrument} · Updated {analysis.lusakaTime} CAT · Source: {analysis.dataSourceLabel}
          </p>
        </div>
        <div className="text-xs font-mono tabular-nums text-slate-300 text-right">
          <div>
            Feed: <strong className={analysis.feedConnected ? 'text-emerald-400' : 'text-amber-400'}>
              {analysis.feedConnected ? 'CONNECTED' : 'OFFLINE'}
            </strong>
          </div>
          {analysis.confidenceLevel && (
            <div className="text-[11px] text-[#E5B85C] mt-0.5">{analysis.confidenceLevel}</div>
          )}
        </div>
      </div>

      {/* Active Strategy Mode Explanation Banner */}
      <div className="rounded-lg border border-[#D4A853]/30 bg-[#D4A853]/8 px-4 py-3 text-xs space-y-1">
        <div className="flex flex-wrap items-center gap-2 font-mono">
          <span className="font-bold text-[#E5B85C]">ACTIVE STRATEGY: {effectiveMode} MODE</span>
          <span aria-hidden="true" className="text-slate-500">·</span>
          <span className="text-white font-semibold">EMA 9/21 ROLE: {modeGuidance.emaRole}</span>
        </div>
        <p className="text-slate-300 leading-relaxed">{modeGuidance.detail}</p>
      </div>

      {!analysis.dataAvailable && (
        <div className="flex items-start gap-2.5 p-4 rounded-lg border border-amber-500/35 bg-amber-500/10 text-xs text-amber-200">
          <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5 text-amber-400" />
          <div>
            <strong className="text-amber-100">Insufficient Live Market Data: </strong>
            {analysis.unavailableReason ?? 'Calculated indicators and SMC zones are marked Unavailable until sufficient closed TickerAll candles are received.'}
          </div>
        </div>
      )}

      {/* Embedded Chart */}
      <div className="bg-[#0E131D] border border-white/10 rounded-lg p-4">
        <M15StrategyChart
          symbol={symbol}
          closedCandles={closedCandles}
          currentCandle={currentCandle}
          closedM5Candles={closedM5Candles}
          currentM5Candle={currentM5Candle}
          emaPro={emaPro}
          emaConfig={emaConfig}
          activeSignal={activeSignal}
        />
      </div>

      {/* Multi-Timeframe Alignment Matrix (H1 -> M15 -> M5) */}
      {analysis.multiTimeframeAlignment && (
        <section className="bg-[#0E131D] border border-[#D4A853]/30 rounded-lg p-4 sm:p-6 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-sm font-semibold uppercase tracking-wider text-[#D4A853]">
              Multi-Timeframe Alignment (H1 → M15 → M5 · Completed Candles)
            </h2>
            <span className="text-xs font-mono font-semibold text-white">
              {analysis.multiTimeframeAlignment.alignedLabel}
            </span>
          </div>
          <div className="grid grid-cols-1 md:grid-cols-3 gap-3 text-xs">
            <div className="rounded bg-[#0B0F17] border border-white/8 p-3.5 space-y-1">
              <div className="text-[10px] uppercase tracking-wider text-slate-400">H1 · Primary Market Bias</div>
              <div className={`text-sm font-mono font-bold ${analysis.multiTimeframeAlignment.h1Bias === 'BULLISH' ? 'text-emerald-400' : analysis.multiTimeframeAlignment.h1Bias === 'BEARISH' ? 'text-rose-400' : 'text-amber-300'}`}>
                {analysis.multiTimeframeAlignment.h1Bias}
              </div>
              <p className="text-[11px] text-slate-400">{analysis.multiTimeframeAlignment.h1Summary}</p>
            </div>
            <div className="rounded bg-[#0B0F17] border border-white/8 p-3.5 space-y-1">
              <div className="text-[10px] uppercase tracking-wider text-slate-400">M15 · Structure &amp; Setup</div>
              <div className={`text-sm font-mono font-bold ${analysis.multiTimeframeAlignment.m15Setup === 'BULLISH' ? 'text-emerald-400' : analysis.multiTimeframeAlignment.m15Setup === 'BEARISH' ? 'text-rose-400' : 'text-amber-300'}`}>
                {analysis.multiTimeframeAlignment.m15Setup.replace(/_/g, ' ')}
              </div>
              <p className="text-[11px] text-slate-400">{analysis.multiTimeframeAlignment.m15Summary}</p>
            </div>
            <div className="rounded bg-[#0B0F17] border border-white/8 p-3.5 space-y-1">
              <div className="text-[10px] uppercase tracking-wider text-slate-400">M5 · Entry Confirmation</div>
              <div className={`text-sm font-mono font-bold ${analysis.multiTimeframeAlignment.m5Entry === 'BULLISH' ? 'text-emerald-400' : analysis.multiTimeframeAlignment.m5Entry === 'BEARISH' ? 'text-rose-400' : 'text-amber-300'}`}>
                {analysis.multiTimeframeAlignment.m5Entry}
              </div>
              <p className="text-[11px] text-slate-400">{analysis.multiTimeframeAlignment.m5Summary}</p>
            </div>
          </div>
          {analysis.multiTimeframeAlignment.rejectionReasons.length > 0 && (
            <div className="rounded bg-amber-500/8 border border-amber-500/25 p-3 text-xs space-y-1">
              <div className="font-semibold text-amber-300 uppercase tracking-wider text-[10px]">
                Reasons for WAIT / Rejection
              </div>
              <ul className="list-disc list-inside text-amber-100/90 space-y-0.5">
                {analysis.multiTimeframeAlignment.rejectionReasons.map((r, i) => (
                  <li key={i}>{r}</li>
                ))}
              </ul>
            </div>
          )}
        </section>
      )}

      {/* Section A: Market Overview */}
      <section className="bg-[#0E131D] border border-white/10 rounded-lg p-4 sm:p-6 space-y-4">
        <h2 className="text-sm font-semibold uppercase tracking-wider text-[#D4A853]">
          A. Market Overview
        </h2>
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-4 text-xs">
          <div>
            <div className="text-slate-400">Current Price</div>
            <div className="mt-1 text-base font-mono font-semibold tabular-nums text-white">
              {fmt(analysis.marketOverview.currentPrice)}
            </div>
          </div>
          <div>
            <div className="text-slate-400">Overall Bias</div>
            <div className="mt-1 text-base font-semibold text-white">
              {analysis.marketOverview.marketBias}
            </div>
          </div>
          <div>
            <div className="text-slate-400">HTF / LTF Trend</div>
            <div className="mt-1 text-sm font-mono text-slate-200">
              {analysis.marketOverview.htfTrend} / {analysis.marketOverview.ltfTrend}
            </div>
          </div>
          <div>
            <div className="text-slate-400">Condition · Volatility</div>
            <div className="mt-1 text-sm font-mono text-slate-200">
              {analysis.marketOverview.marketCondition.replace(/_/g, ' ')} · {analysis.marketOverview.volatilityLabel}
            </div>
          </div>
          <div>
            <div className="text-slate-400">Recent Direction</div>
            <div className="mt-1 text-sm font-mono text-slate-200">{analysis.marketOverview.recentDirection}</div>
          </div>
          <div>
            <div className="text-slate-400">Session</div>
            <div className="mt-1 text-sm font-mono text-slate-200">
              {analysis.marketOverview.isWeekend ? 'WEEKEND CLOSED' : analysis.marketOverview.sessionPhase.replace(/_/g, ' ')}
            </div>
          </div>
          <div className="col-span-2">
            <div className="text-slate-400">Spread</div>
            <div className="mt-1 text-sm font-mono tabular-nums text-slate-200">
              {typeof analysis.marketOverview.spreadPoints === 'number'
                ? `${analysis.marketOverview.spreadPoints.toFixed(0)} pts · ${analysis.marketOverview.spreadLabel}`
                : analysis.marketOverview.spreadLabel}
            </div>
          </div>
        </div>
      </section>

      {/* Section B: Market Structure */}
      <section className="bg-[#0E131D] border border-white/10 rounded-lg p-4 sm:p-6 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-sm font-semibold uppercase tracking-wider text-[#D4A853]">
            B. Market Structure ({analysis.marketStructure.timeframeUsed})
          </h2>
          <span className="text-xs font-mono text-slate-300">
            Structure: <strong className="text-white">{analysis.marketStructure.trendStructure}</strong>
            {' · '}Sequence: <strong className="text-white">{analysis.marketStructure.sequenceLabel}</strong>
          </span>
        </div>
        <p className="text-sm text-slate-300 leading-relaxed">{analysis.marketStructure.plainSummary}</p>

        {analysis.marketStructure.available ? (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4 pt-2 border-t border-white/8 text-xs">
            <div className="space-y-2">
              <div className="font-semibold text-slate-200">Confirmed BOS / CHoCH Events</div>
              {analysis.marketStructure.recentConfirmedEvents.length === 0 ? (
                <p className="text-slate-400">No confirmed structural breaks in the current lookback window.</p>
              ) : (
                <ul className="space-y-1.5 font-mono tabular-nums">
                  {analysis.marketStructure.recentConfirmedEvents.map((ev, idx) => (
                    <li key={`${ev.type}-${ev.openTimeMs}-${idx}`} className="flex items-center justify-between gap-2 text-slate-300">
                      <span className={ev.type.includes('BULL') ? 'text-emerald-400' : 'text-rose-400'}>
                        {ev.type.replace(/_/g, ' ')} ({ev.confirmationLabel})
                      </span>
                      <span>{fmt(ev.price)} · {ev.timeLusaka}</span>
                    </li>
                  ))}
                </ul>
              )}
            </div>
            <div className="space-y-2">
              <div className="font-semibold text-slate-200">Recent Swing Points</div>
              <div className="grid grid-cols-2 gap-3 font-mono tabular-nums">
                <div>
                  <div className="text-slate-400 mb-1">Swing Highs</div>
                  {analysis.marketStructure.swingHighs.slice(-3).reverse().map((s) => (
                    <div key={`sh-${s.openTimeMs}`} className="text-rose-300">
                      {fmt(s.price)} <span className="text-slate-500">{s.timeLusaka}</span>
                    </div>
                  ))}
                </div>
                <div>
                  <div className="text-slate-400 mb-1">Swing Lows</div>
                  {analysis.marketStructure.swingLows.slice(-3).reverse().map((s) => (
                    <div key={`sl-${s.openTimeMs}`} className="text-emerald-300">
                      {fmt(s.price)} <span className="text-slate-500">{s.timeLusaka}</span>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          </div>
        ) : (
          <p className="text-xs text-slate-400">Structure unavailable — waiting for sufficient closed candles.</p>
        )}
      </section>

      {/* Section C: Liquidity Analysis */}
      <section className="bg-[#0E131D] border border-white/10 rounded-lg p-4 sm:p-6 space-y-4">
        <h2 className="text-sm font-semibold uppercase tracking-wider text-[#D4A853]">
          C. Liquidity Analysis (BSL, SSL, EQH, EQL &amp; Sweeps)
        </h2>
        <p className="text-sm text-slate-300 leading-relaxed">{analysis.liquidityAnalysis.plainSummary}</p>

        {analysis.liquidityAnalysis.available && (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-6 pt-2 border-t border-white/8 text-xs">
            <div className="space-y-2">
              <div className="font-semibold text-rose-300">Buy-Side Liquidity Pools (Above Price)</div>
              {analysis.liquidityAnalysis.buySidePools.length === 0 ? (
                <p className="text-slate-400">No active BSL/EQH pools detected.</p>
              ) : (
                <ul className="space-y-1.5 font-mono tabular-nums">
                  {analysis.liquidityAnalysis.buySidePools.map((p, i) => (
                    <li key={`bsl-${i}`} className="flex items-center justify-between gap-2 text-slate-300">
                      <span>{p.type} · {p.status}</span>
                      <span className="text-white">{fmt(p.price)}</span>
                    </li>
                  ))}
                </ul>
              )}
            </div>

            <div className="space-y-2">
              <div className="font-semibold text-emerald-300">Sell-Side Liquidity Pools (Below Price)</div>
              {analysis.liquidityAnalysis.sellSidePools.length === 0 ? (
                <p className="text-slate-400">No active SSL/EQL pools detected.</p>
              ) : (
                <ul className="space-y-1.5 font-mono tabular-nums">
                  {analysis.liquidityAnalysis.sellSidePools.map((p, i) => (
                    <li key={`ssl-${i}`} className="flex items-center justify-between gap-2 text-slate-300">
                      <span>{p.type} · {p.status}</span>
                      <span className="text-white">{fmt(p.price)}</span>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          </div>
        )}
        {analysis.liquidityAnalysis.lastSweep && (
          <div className="pt-2 border-t border-white/8 text-xs text-slate-300">
            <strong className="text-[#D4A853]">Latest Confirmed Sweep: </strong>
            {analysis.liquidityAnalysis.lastSweep.label} at{' '}
            <span className="font-mono tabular-nums text-white">{fmt(analysis.liquidityAnalysis.lastSweep.sweptLevel)}</span>{' '}
            ({analysis.liquidityAnalysis.lastSweep.timeLusaka} CAT).
          </div>
        )}
      </section>

      {/* Section D & E: Order Blocks & Fair Value Gaps */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <section className="bg-[#0E131D] border border-white/10 rounded-lg p-4 sm:p-6 space-y-4">
          <h2 className="text-sm font-semibold uppercase tracking-wider text-[#D4A853] flex items-center gap-2">
            <Layers className="w-4 h-4" /> D. Order Block Analysis
          </h2>
          <p className="text-xs text-slate-300">{analysis.orderBlockAnalysis.plainSummary}</p>
          <div className="space-y-3 text-xs pt-2 border-t border-white/8">
            <div>
              <div className="font-semibold text-emerald-400 mb-1.5">Bullish Order Blocks (Demand)</div>
              {analysis.orderBlockAnalysis.bullishObs.length === 0 ? (
                <p className="text-slate-400">None detected in current lookback.</p>
              ) : (
                <ul className="space-y-1.5 font-mono tabular-nums">
                  {analysis.orderBlockAnalysis.bullishObs.map((ob, i) => (
                    <li key={`bob-${i}`} className="space-y-0.5">
                      <div className="flex flex-wrap justify-between gap-2 text-slate-300">
                        <span>{fmt(ob.low)} – {fmt(ob.high)}</span>
                        <span className={ob.status === 'FRESH' ? 'text-emerald-400 font-semibold' : ob.status === 'INVALIDATED' ? 'text-rose-400 line-through' : 'text-amber-300'}>
                          {ob.status} · {ob.timeLusaka}
                        </span>
                      </div>
                      <div className="font-sans text-[10px] text-slate-500">{ob.note}</div>
                    </li>
                  ))}
                </ul>
              )}
            </div>
            <div className="pt-2 border-t border-white/6">
              <div className="font-semibold text-rose-400 mb-1.5">Bearish Order Blocks (Supply)</div>
              {analysis.orderBlockAnalysis.bearishObs.length === 0 ? (
                <p className="text-slate-400">None detected in current lookback.</p>
              ) : (
                <ul className="space-y-1.5 font-mono tabular-nums">
                  {analysis.orderBlockAnalysis.bearishObs.map((ob, i) => (
                    <li key={`sob-${i}`} className="space-y-0.5">
                      <div className="flex flex-wrap justify-between gap-2 text-slate-300">
                        <span>{fmt(ob.low)} – {fmt(ob.high)}</span>
                        <span className={ob.status === 'FRESH' ? 'text-emerald-400 font-semibold' : ob.status === 'INVALIDATED' ? 'text-rose-400 line-through' : 'text-amber-300'}>
                          {ob.status} · {ob.timeLusaka}
                        </span>
                      </div>
                      <div className="font-sans text-[10px] text-slate-500">{ob.note}</div>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          </div>
        </section>

        <section className="bg-[#0E131D] border border-white/10 rounded-lg p-4 sm:p-6 space-y-4">
          <h2 className="text-sm font-semibold uppercase tracking-wider text-[#D4A853]">
            E. Fair Value Gap (FVG) Analysis
          </h2>
          <p className="text-xs text-slate-300">{analysis.fvgAnalysis.plainSummary}</p>
          <div className="space-y-3 text-xs pt-2 border-t border-white/8">
            <div>
              <div className="font-semibold text-emerald-400 mb-1.5">Bullish FVGs</div>
              {analysis.fvgAnalysis.bullishFvgs.length === 0 ? (
                <p className="text-slate-400">No bullish imbalances found.</p>
              ) : (
                <ul className="space-y-1.5 font-mono tabular-nums">
                  {analysis.fvgAnalysis.bullishFvgs.map((fvg, i) => (
                    <li key={`bfvg-${i}`} className="flex flex-wrap justify-between gap-2 text-slate-300">
                      <span>{fmt(fvg.bottom)} – {fmt(fvg.top)}</span>
                      <span className={fvg.status === 'OPEN' ? 'text-emerald-400 font-semibold' : fvg.status === 'PARTIALLY_FILLED' ? 'text-amber-300' : 'text-slate-500 line-through'}>
                        {fvg.status === 'FILLED' ? 'FILLED (MITIGATED)' : fvg.status.replace(/_/g, ' ')} ({fvg.fillPct.toFixed(0)}%)
                      </span>
                    </li>
                  ))}
                </ul>
              )}
            </div>
            <div className="pt-2 border-t border-white/6">
              <div className="font-semibold text-rose-400 mb-1.5">Bearish FVGs</div>
              {analysis.fvgAnalysis.bearishFvgs.length === 0 ? (
                <p className="text-slate-400">No bearish imbalances found.</p>
              ) : (
                <ul className="space-y-1.5 font-mono tabular-nums">
                  {analysis.fvgAnalysis.bearishFvgs.map((fvg, i) => (
                    <li key={`sfvg-${i}`} className="flex flex-wrap justify-between gap-2 text-slate-300">
                      <span>{fmt(fvg.bottom)} – {fmt(fvg.top)}</span>
                      <span className={fvg.status === 'OPEN' ? 'text-emerald-400 font-semibold' : fvg.status === 'PARTIALLY_FILLED' ? 'text-amber-300' : 'text-slate-500 line-through'}>
                        {fvg.status === 'FILLED' ? 'FILLED (MITIGATED)' : fvg.status.replace(/_/g, ' ')} ({fvg.fillPct.toFixed(0)}%)
                      </span>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          </div>
        </section>
      </div>

      {/* Section F: Complete EMA 9/21/50/200 Analysis */}
      <section className="bg-[#0E131D] border border-white/10 rounded-lg p-4 sm:p-6 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-sm font-semibold uppercase tracking-wider text-[#D4A853]">
            F. Complete EMA 9 / 21 / 50 / 200 Analysis
          </h2>
          <span className="text-xs font-mono text-slate-300">
            Role ({effectiveMode}): <strong className="text-[#E5B85C]">{modeGuidance.emaRole}</strong>
            {' · '}Cross-TF: <strong className="text-white">{analysis.emaAnalysis.crossTimeframeAgreement.replace(/_/g, ' ')}</strong>
          </span>
        </div>
        <p className="text-sm text-slate-300">{analysis.emaAnalysis.plainSummary}</p>
        <EmaTableBlock tf={analysis.emaAnalysis.h1} />
        <EmaTableBlock tf={analysis.emaAnalysis.m15} />
        <EmaTableBlock tf={analysis.emaAnalysis.m5} />
      </section>

      {/* Section G: RSI 14, ATR 14 & Stochastic */}
      <section className="bg-[#0E131D] border border-white/10 rounded-lg p-4 sm:p-6 space-y-4">
        <h2 className="text-sm font-semibold uppercase tracking-wider text-[#D4A853]">
          G. RSI 14, ATR 14 &amp; Stochastic Momentum
        </h2>
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4 text-xs">
          <div className="pt-2 md:pt-0 space-y-1.5">
            <div className="font-semibold text-white">RSI 14 (M15)</div>
            <div className="text-lg font-mono tabular-nums text-[#D4A853]">
              {analysis.momentumAndVolatility.rsi14M15.value !== null
                ? analysis.momentumAndVolatility.rsi14M15.value.toFixed(1)
                : 'Unavailable'}
            </div>
            <div className="text-slate-400">
              {analysis.momentumAndVolatility.rsi14M15.condition.replace(/_/g, ' ')} · Momentum: {analysis.momentumAndVolatility.rsi14M15.momentum}
            </div>
            <p className="text-slate-300">{analysis.momentumAndVolatility.rsi14M15.plainSummary}</p>
          </div>

          <div className="pt-3 md:pt-0 border-t md:border-t-0 border-white/8 space-y-1.5">
            <div className="font-semibold text-white">ATR 14 (M15 Volatility → SL)</div>
            <div className="text-lg font-mono tabular-nums text-white">
              {fmt(analysis.momentumAndVolatility.atrM15.value)}
            </div>
            <div className="text-slate-400">
              {analysis.momentumAndVolatility.atrM15.volatilityLabel} · Suggested SL Dist: {fmt(analysis.momentumAndVolatility.atrM15.recommendedSlDistance)}
            </div>
            <p className="text-slate-300">{analysis.momentumAndVolatility.atrM15.plainSummary}</p>
          </div>

          <div className="pt-3 lg:pt-0 border-t lg:border-t-0 border-white/8 space-y-1.5">
            <div className="font-semibold text-white">Stochastic (M5 14,3,3)</div>
            <div className="text-lg font-mono tabular-nums text-white">
              %K {analysis.momentumAndVolatility.stochasticM5.k !== null ? analysis.momentumAndVolatility.stochasticM5.k.toFixed(1) : '—'}
              {' / '}%D {analysis.momentumAndVolatility.stochasticM5.d !== null ? analysis.momentumAndVolatility.stochasticM5.d.toFixed(1) : '—'}
            </div>
            <div className="text-slate-400">
              {analysis.momentumAndVolatility.stochasticM5.zone} · {analysis.momentumAndVolatility.stochasticM5.cross.replace(/_/g, ' ')}
            </div>
            <p className="text-slate-300">{analysis.momentumAndVolatility.stochasticM5.note}</p>
          </div>
        </div>
      </section>

      {/* Section H: Complete Trade Setup Analysis */}
      <section className="bg-[#0E131D] border border-white/10 rounded-lg p-4 sm:p-6 space-y-4">
        <h2 className="text-sm font-semibold uppercase tracking-wider text-[#D4A853]">
          H. Complete Trade Setup Analysis
        </h2>
        <div className="grid grid-cols-1 md:grid-cols-2 gap-6 text-xs">
          <div className="space-y-2">
            <div className="flex items-center gap-1.5 font-semibold text-emerald-400">
              <TrendingUp className="w-4 h-4" /> Case for BUY
            </div>
            <ul className="space-y-1.5 text-slate-300 list-disc pl-4">
              {analysis.tradeSetupAnalysis.bullishCase.map((line, i) => (
                <li key={`buy-${i}`}>{line}</li>
              ))}
            </ul>
          </div>
          <div className="space-y-2">
            <div className="flex items-center gap-1.5 font-semibold text-rose-400">
              <TrendingDown className="w-4 h-4" /> Case for SELL
            </div>
            <ul className="space-y-1.5 text-slate-300 list-disc pl-4">
              {analysis.tradeSetupAnalysis.bearishCase.map((line, i) => (
                <li key={`sell-${i}`}>{line}</li>
              ))}
            </ul>
          </div>
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 pt-4 border-t border-white/8 text-xs font-mono tabular-nums">
          <div>
            <div className="text-slate-400">Price Zone</div>
            <div className="text-white font-semibold mt-0.5">{analysis.tradeSetupAnalysis.priceZone}</div>
          </div>
          <div>
            <div className="text-slate-400">Equilibrium</div>
            <div className="text-white font-semibold mt-0.5">{fmt(analysis.tradeSetupAnalysis.equilibriumPrice)}</div>
          </div>
          <div>
            <div className="text-slate-400">Invalidation</div>
            <div className="text-rose-300 font-semibold mt-0.5">{fmt(analysis.tradeSetupAnalysis.invalidationLevel)}</div>
          </div>
          <div>
            <div className="text-slate-400">Confidence</div>
            <div className="text-[#D4A853] font-semibold mt-0.5">{analysis.tradeSetupAnalysis.confidenceScore}/100</div>
          </div>
        </div>

        <p className="text-xs text-slate-400">
          {analysis.tradeSetupAnalysis.invalidationReason} · {analysis.tradeSetupAnalysis.disclaimer}
        </p>
      </section>

      {/* Section I: Final AI Market Verdict */}
      <section className="bg-[#0E131D] border border-[#D4A853]/35 rounded-lg p-4 sm:p-6 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-sm font-semibold uppercase tracking-wider text-[#D4A853] flex items-center gap-2">
            <CheckCircle2 className="w-4 h-4" /> I. Final AI Market Verdict
          </h2>
          <span className="text-xs font-mono text-slate-400">
            Action: <strong className="text-white">{analysis.finalVerdict.action}</strong>
            {' · '}Source: {analysis.finalVerdict.source === 'GEMINI_AI' ? 'Gemini AI' : 'Deterministic Engine'}
          </span>
        </div>
        <h3 className="text-lg font-semibold text-white">{analysis.finalVerdict.headline}</h3>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-sm text-slate-300 pt-1">
          <p><strong className="text-white">Current Direction: </strong>{analysis.finalVerdict.currentDirection}</p>
          <p><strong className="text-white">Recommended Action: </strong>{analysis.finalVerdict.actionToTake}</p>
          <p><strong className="text-white">Structure &amp; EMA: </strong>{analysis.finalVerdict.structureSummary} {analysis.finalVerdict.emaSummary}</p>
          <p><strong className="text-white">Liquidity Target: </strong>{analysis.finalVerdict.liquidityTarget}</p>
        </div>
        <p className="text-xs text-slate-400 pt-2 border-t border-white/8">
          <strong className="text-slate-200">What to wait for: </strong>
          {analysis.finalVerdict.whatToWaitFor}
        </p>
      </section>
    </div>
  );
}
