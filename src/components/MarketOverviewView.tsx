import { Clock, Globe, Radio } from 'lucide-react';
import type {
  CentralMarketAnalysisSnapshot,
  CentralMonitoringState,
  EmaStochasticProConfig,
  EmaStochasticProSnapshot,
  M15Candle,
  NormalizedTick,
  TradeSignal,
  UsdNewsEvent,
} from '../types/connectivity';
import { LivePriceChart } from './LivePriceChart';
import { M15StrategyChart } from './M15StrategyChart';

interface MarketOverviewViewProps {
  symbol: string;
  monitoring: CentralMonitoringState | null;
  analysis: CentralMarketAnalysisSnapshot | null;
  ticks: NormalizedTick[];
  closedCandles: M15Candle[];
  currentCandle: M15Candle | null;
  closedM5Candles?: M15Candle[];
  currentM5Candle?: M15Candle | null;
  emaPro?: EmaStochasticProSnapshot | null;
  emaConfig?: EmaStochasticProConfig | null;
  activeSignal?: TradeSignal;
  newsEvents?: UsdNewsEvent[];
  lusakaDate?: string;
  lusakaTime?: string;
  onRefresh: () => void;
  isRefreshing: boolean;
}

export function MarketOverviewView({
  symbol,
  monitoring,
  analysis,
  ticks,
  closedCandles,
  currentCandle,
  closedM5Candles,
  currentM5Candle,
  emaPro,
  emaConfig,
  activeSignal,
  newsEvents = [],
  lusakaDate,
  lusakaTime,
  onRefresh,
  isRefreshing,
}: MarketOverviewViewProps) {
  const livePrice = monitoring?.lastTickPrice ?? analysis?.marketOverview.currentPrice ?? null;
  const feedState = monitoring?.feedState ?? (monitoring?.feedConnected ? 'LIVE' : 'OFFLINE');
  const feedLabel =
    feedState === 'LIVE'
      ? 'TickerAll Live'
      : feedState === 'MARKET_CLOSED'
        ? 'Connected · Market Closed'
        : feedState === 'CACHED'
          ? 'Connected · Cached Quote'
          : feedState === 'STALE'
            ? 'Stale · Reconnecting'
            : 'Feed Offline';
  const feedIconColor =
    feedState === 'LIVE'
      ? 'text-emerald-400'
      : feedState === 'MARKET_CLOSED' || feedState === 'CACHED'
        ? 'text-sky-400'
        : 'text-amber-400';
  const lastTickTime = monitoring?.lastTickAt ?? monitoring?.lastCandleAt ?? null;
  const lastTickFormatted = lastTickTime
    ? new Date(lastTickTime).toLocaleString(undefined, { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' })
    : '—';

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl sm:text-2xl font-semibold text-white tracking-tight">Market Overview</h1>
          <p className="text-xs sm:text-sm text-slate-400 mt-1">
            Live TickerAll {symbol} price feed, session status, multi-timeframe EMA alignment, and scheduled USD news events.
          </p>
        </div>
        <div className="flex items-center gap-2 text-xs font-mono tabular-nums text-slate-300">
          <Clock className="w-3.5 h-3.5 text-[#D4A853]" />
          {lusakaDate ?? '—'} {lusakaTime ?? '—'} CAT
        </div>
      </div>

      {/* Top Market Metrics */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4">
        <div className="bg-[#0E131D] border border-white/10 rounded-lg p-4">
          <div className="text-[11px] uppercase tracking-wider text-slate-400">
            {feedState === 'LIVE' ? 'Live Gold Price' : 'Last Gold Price'}
          </div>
          <div className="mt-1 text-xl font-mono font-semibold tabular-nums text-white">
            {typeof livePrice === 'number'
              ? `$${livePrice.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`
              : 'Unavailable'}
          </div>
          <div className="mt-1 text-xs flex items-center gap-1.5 text-slate-400">
            <Radio className={`w-3.5 h-3.5 shrink-0 ${feedIconColor}`} />
            <span className="truncate">{feedLabel} · {lastTickFormatted}</span>
          </div>
        </div>

        <div className="bg-[#0E131D] border border-white/10 rounded-lg p-4">
          <div className="text-[11px] uppercase tracking-wider text-slate-400">Market Bias</div>
          <div className="mt-1 text-lg font-semibold text-white">
            {analysis?.marketOverview.marketBias ?? 'UNAVAILABLE'}
          </div>
          <div className="mt-1 text-xs text-slate-400">
            HTF {analysis?.marketOverview.htfTrend ?? '—'} · LTF {analysis?.marketOverview.ltfTrend ?? '—'}
          </div>
        </div>

        <div className="bg-[#0E131D] border border-white/10 rounded-lg p-4">
          <div className="text-[11px] uppercase tracking-wider text-slate-400">Spread</div>
          <div className="mt-1 text-lg font-mono font-semibold tabular-nums text-white">
            {typeof analysis?.marketOverview.spreadPoints === 'number'
              ? `${analysis.marketOverview.spreadPoints.toFixed(0)} pts`
              : 'Unavailable'}
          </div>
          <div className="mt-1 text-xs text-slate-400">
            {analysis?.marketOverview.spreadLabel ?? 'Waiting for two-sided quote'}
          </div>
        </div>

        <div className="bg-[#0E131D] border border-white/10 rounded-lg p-4">
          <div className="text-[11px] uppercase tracking-wider text-slate-400">Session</div>
          <div className="mt-1 text-base font-semibold text-white">
            {analysis?.marketOverview.isWeekend
              ? 'Weekend Closed'
              : analysis?.marketOverview.sessionPhase.replace(/_/g, ' ') ?? '—'}
          </div>
          <div className="mt-1 text-xs text-slate-400 flex items-center gap-1">
            <Globe className="w-3.5 h-3.5" /> Africa/Lusaka (CAT)
          </div>
        </div>
      </div>

      {/* Live Tick Chart */}
      <LivePriceChart
        ticks={ticks}
        symbol={symbol}
        onRunProbe={onRefresh}
        isProbing={isRefreshing}
      />

      {/* Strategy Candles Chart */}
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

      {/* Multi-TF Alignment Matrix & News */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <section className="bg-[#0E131D] border border-white/10 rounded-lg p-4 sm:p-6 space-y-3">
          <h2 className="text-sm font-semibold uppercase tracking-wider text-[#D4A853]">
            EMA Alignment Matrix
          </h2>
          {analysis ? (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs border-collapse">
                <thead>
                  <tr className="border-b border-white/10 text-[11px] uppercase tracking-wider text-slate-400">
                    <th className="py-2 pr-3 font-medium">TF</th>
                    <th className="py-2 pr-3 font-medium">Alignment</th>
                    <th className="py-2 pr-3 font-medium">Crossover</th>
                    <th className="py-2 font-medium">Bars</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-white/6 font-mono tabular-nums">
                  {[analysis.emaAnalysis.h1, analysis.emaAnalysis.m15, analysis.emaAnalysis.m5].map((tf) => (
                    <tr key={tf.timeframe}>
                      <td className="py-2.5 pr-3 font-semibold text-white">{tf.timeframe}</td>
                      <td className="py-2.5 pr-3 text-slate-300">{tf.alignment.replace(/_/g, ' ')}</td>
                      <td className="py-2.5 pr-3 text-slate-300">{tf.recentCrossover.replace(/_/g, ' ')}</td>
                      <td className="py-2.5 text-slate-400">{tf.barsCount}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            <p className="text-xs text-slate-400">No alignment snapshot available yet.</p>
          )}
        </section>

        <section className="bg-[#0E131D] border border-white/10 rounded-lg p-4 sm:p-6 space-y-3">
          <h2 className="text-sm font-semibold uppercase tracking-wider text-[#D4A853]">
            Configured USD News Events
          </h2>
          {newsEvents.filter((n) => n.enabled).length === 0 ? (
            <p className="text-xs text-slate-400">No active high-impact USD news windows configured today.</p>
          ) : (
            <ul className="divide-y divide-white/6 text-xs">
              {newsEvents
                .filter((n) => n.enabled)
                .map((ev) => (
                  <li key={ev.id} className="py-2.5 flex items-center justify-between gap-2">
                    <span className="text-slate-200">{ev.title}</span>
                    <span className="font-mono tabular-nums text-slate-400 shrink-0">
                      {ev.timeLusaka} CAT · {ev.impact}
                    </span>
                  </li>
                ))}
            </ul>
          )}
        </section>
      </div>
    </div>
  );
}
