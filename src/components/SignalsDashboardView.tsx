import { useEffect, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowDownRight,
  ArrowUpRight,
  BookOpen,
  Calculator,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Clock,
  Info,
  Minus,
  Radio,
  ShieldAlert,
  Target,
} from 'lucide-react';
import type {
  CentralMarketAnalysisSnapshot,
  CentralMonitoringState,
  CentralPerformanceStats,
  CentralSignalRecord,
  CentralSignalStatus,
  StrategyMode,
} from '../types/connectivity';
import { formatDualTimestamp } from '../utils/timeFormat';
import {
  calculateSignalRiskReward,
  formatAchievedRr,
  formatRrRatio,
  getRrBadgeClasses,
  getRrColorEmoji,
  getRrTextClass,
} from '../utils/riskReward';

interface SignalsDashboardViewProps {
  mode: 'dashboard' | 'signals';
  activeMode?: StrategyMode;
  monitoring: CentralMonitoringState | null;
  latestActiveSignal: CentralSignalRecord | null;
  activeSignals: CentralSignalRecord[];
  analysis: CentralMarketAnalysisSnapshot | null;
  performance: CentralPerformanceStats | null;
  livePrice: number | null;
  onNavigate: (tab: 'signals' | 'smc' | 'market' | 'history' | 'performance' | 'notifications' | 'account') => void;
  onRefresh: () => void;
  isRefreshing: boolean;
  selectedSignalId?: string | null;
}

function fmtPrice(value: number | null | undefined, digits = 2): string {
  if (typeof value !== 'number' || !Number.isFinite(value)) return 'Unavailable';
  return `$${value.toLocaleString(undefined, {
    minimumFractionDigits: digits,
    maximumFractionDigits: digits,
  })}`;
}

function formatStatusLabel(status: CentralSignalStatus): string {
  return status.replace(/_/g, ' ');
}

function getStatusTextClass(status: CentralSignalStatus): string {
  if (status === 'TP1_HIT' || status === 'TP2_HIT' || status === 'TP3_HIT') {
    return 'text-emerald-400';
  }
  if (status === 'STOP_LOSS_HIT' || status === 'INVALIDATED') return 'text-rose-400';
  if (status === 'REVIEW_REQUIRED') return 'text-amber-300';
  if (status === 'EXPIRED' || status === 'CANCELLED') return 'text-slate-400';
  if (status === 'ENTRY_REACHED' || status === 'ACTIVE') return 'text-[#D4A853]';
  return 'text-sky-300';
}

function getDirectionTone(direction: 'BUY' | 'SELL' | 'WAIT', status?: CentralSignalStatus) {
  if (status === 'CANCELLED') {
    return {
      border: 'border-slate-500/35',
      bg: 'bg-slate-600/10',
      text: 'text-slate-300',
      solid: 'bg-slate-600 text-white',
      label: 'CANCELLED',
      Icon: Minus,
    };
  }
  if (direction === 'BUY') {
    return {
      border: 'border-emerald-500/35',
      bg: 'bg-emerald-500/8',
      text: 'text-emerald-400',
      solid: 'bg-emerald-500 text-[#07110D]',
      label: 'BUY SIGNAL',
      Icon: ArrowUpRight,
    };
  }
  if (direction === 'SELL') {
    return {
      border: 'border-rose-500/35',
      bg: 'bg-rose-500/8',
      text: 'text-rose-400',
      solid: 'bg-rose-500 text-white',
      label: 'SELL SIGNAL',
      Icon: ArrowDownRight,
    };
  }
  return {
    border: 'border-amber-400/35',
    bg: 'bg-amber-400/8',
    text: 'text-amber-300',
    solid: 'bg-amber-400 text-[#0B0F17]',
    label: 'WAIT · NO CONFIRMED SETUP',
    Icon: Minus,
  };
}

function SignalCard({
  signal,
  livePrice,
  defaultExpanded = true,
  highlighted = false,
}: {
  signal: CentralSignalRecord;
  livePrice: number | null;
  defaultExpanded?: boolean;
  highlighted?: boolean;
}) {
  const cardRef = useRef<HTMLElement | null>(null);
  const [guideOpen, setGuideOpen] = useState(defaultExpanded || highlighted);
  const [calcOpen, setCalcOpen] = useState(false);

  useEffect(() => {
    if (highlighted) {
      setGuideOpen(true);
      cardRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' });
    }
  }, [highlighted]);
  const [glossaryOpen, setGlossaryOpen] = useState(false);
  const [accountBalanceInput, setAccountBalanceInput] = useState('500');
  const [riskPctInput, setRiskPctInput] = useState('1');

  const tone = getDirectionTone(signal.direction, signal.status);
  const DirectionIcon = tone.Icon;
  const currentPrice = livePrice ?? signal.lastMonitoredPrice ?? signal.currentPriceAtCreation;

  const stopDistPrice =
    typeof signal.entryPrice === 'number' &&
    typeof signal.stopLoss === 'number' &&
    Number.isFinite(signal.entryPrice) &&
    Number.isFinite(signal.stopLoss)
      ? Math.abs(signal.entryPrice - signal.stopLoss)
      : signal.howToTakeTrade.lotSizeFormula.stopDistancePrice;

  const contractSize = signal.howToTakeTrade.lotSizeFormula.contractSize || 100;
  const parsedBalance = Number(accountBalanceInput);
  const parsedRisk = Number(riskPctInput);
  const riskUsd =
    Number.isFinite(parsedBalance) && parsedBalance > 0 && Number.isFinite(parsedRisk) && parsedRisk > 0
      ? (parsedBalance * parsedRisk) / 100
      : null;
  const computedLots =
    riskUsd !== null && typeof stopDistPrice === 'number' && stopDistPrice > 0
      ? Math.max(0.01, Math.floor((riskUsd / (stopDistPrice * contractSize)) * 100) / 100)
      : null;
  const exactLotRaw =
    riskUsd !== null && typeof stopDistPrice === 'number' && stopDistPrice > 0
      ? riskUsd / (stopDistPrice * contractSize)
      : null;

  const isExpiredOrCancelled =
    signal.status === 'EXPIRED' ||
    signal.status === 'CANCELLED' ||
    signal.status === 'INVALIDATED';
  const isReviewRequired = signal.status === 'REVIEW_REQUIRED';

  return (
    <article
      ref={cardRef}
      className={`border ${
        highlighted ? 'border-[#D4A853] ring-1 ring-[#D4A853]/50' : tone.border
      } bg-[#0E131D] rounded-lg overflow-hidden`}
    >
      {/* Header strip */}
      <div className={`px-4 py-4 sm:px-6 ${tone.bg} border-b border-white/10`}>
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="space-y-1.5 min-w-0">
            <div className="flex flex-wrap items-center gap-2 text-xs text-slate-300 font-mono tabular-nums">
              <span className="font-semibold text-white">{signal.instrument}</span>
              <span aria-hidden="true" className="text-slate-600">·</span>
              <span>{signal.timeframe}</span>
              <span aria-hidden="true" className="text-slate-600">·</span>
              <span>{signal.generatedAt ? formatDualTimestamp(signal.generatedAt) : `${signal.lusakaDate} ${signal.lusakaTime} CAT`}</span>
            </div>
            <div className="flex flex-wrap items-center gap-2.5">
              <span className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded text-sm font-bold tracking-wide ${tone.solid}`}>
                <DirectionIcon className="w-4 h-4" />
                {tone.label}
              </span>
              <span className="px-2 py-0.5 rounded text-[11px] font-mono font-semibold border border-[#D4A853]/40 bg-[#D4A853]/12 text-[#E5B85C]">
                {signal.strategyMode ?? 'BALANCED'} MODE
              </span>
              <span className={`text-xs font-semibold tracking-wider uppercase font-mono ${getStatusTextClass(signal.status)}`}>
                Status: {formatStatusLabel(signal.status)}
              </span>
            </div>
          </div>

          <div className="text-left sm:text-right font-mono tabular-nums">
            <div className="text-[11px] uppercase tracking-wider text-slate-400">Live Market Price</div>
            <div className="text-xl sm:text-2xl font-semibold text-white">{fmtPrice(currentPrice)}</div>
            <div className="text-xs text-slate-400 mt-0.5">
              Trend: <span className="text-slate-200 font-medium">{signal.marketTrend}</span>
              {' · '}
              <span className="text-[#D4A853] font-semibold">
                {signal.confidenceLevel ?? `${signal.confidenceScore}/100`}
              </span>
              {signal.confidenceLevel ? ` (${signal.confidenceScore}/100)` : ''}
            </div>
          </div>
        </div>

        {isExpiredOrCancelled && (
          <div className="mt-3 flex items-start gap-2 text-xs text-amber-300 bg-amber-500/10 border border-amber-500/25 rounded px-3 py-2">
            <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
            <span>
              Do not enter this setup. Signal is {formatStatusLabel(signal.status)}. Wait for a fresh confirmed central signal.
            </span>
          </div>
        )}

        {isReviewRequired && (
          <div className="mt-3 flex items-start gap-2 text-xs text-amber-200 bg-amber-500/15 border border-amber-400/35 rounded px-3 py-2">
            <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5 text-amber-300" />
            <span>
              <strong>Needs Admin Review: </strong>
              {signal.reviewReason || 'Price crossed multiple levels in the same tick. Outcome is held pending verification — do not assume win or loss.'}
            </span>
          </div>
        )}
      </div>

      {/* Price levels grid */}
      <div className="p-4 sm:p-6 space-y-5">
        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-x-4 gap-y-4">
          <div className="min-w-0">
            <div className="text-[11px] uppercase tracking-wider text-slate-400">Entry Price</div>
            <div className="mt-1 text-base font-mono font-semibold tabular-nums text-white">
              {fmtPrice(signal.entryPrice)}
            </div>
          </div>
          <div className="min-w-0 col-span-2 sm:col-span-1">
            <div className="text-[11px] uppercase tracking-wider text-slate-400">Entry Zone</div>
            <div className="mt-1 text-sm font-mono font-medium tabular-nums text-slate-200 break-words">
              {typeof signal.entryZoneMin === 'number' && typeof signal.entryZoneMax === 'number'
                ? `${fmtPrice(signal.entryZoneMin)} – ${fmtPrice(signal.entryZoneMax)}`
                : 'Wait for setup'}
            </div>
          </div>
          <div className="min-w-0">
            <div className="text-[11px] uppercase tracking-wider text-rose-400">Stop Loss</div>
            <div className="mt-1 text-base font-mono font-semibold tabular-nums text-rose-300">
              {fmtPrice(signal.stopLoss)}
            </div>
          </div>
          <div className="min-w-0">
            <div className="text-[11px] uppercase tracking-wider text-emerald-400">Take Profit 1</div>
            <div className="mt-1 text-base font-mono font-semibold tabular-nums text-emerald-300">
              {fmtPrice(signal.tp1)}
            </div>
          </div>
          <div className="min-w-0">
            <div className="text-[11px] uppercase tracking-wider text-emerald-400">Take Profit 2</div>
            <div className="mt-1 text-base font-mono font-semibold tabular-nums text-emerald-300">
              {fmtPrice(signal.tp2)}
            </div>
          </div>
          <div className="min-w-0">
            <div className="text-[11px] uppercase tracking-wider text-emerald-400">Take Profit 3</div>
            <div className="mt-1 text-base font-mono font-semibold tabular-nums text-emerald-300">
              {fmtPrice(signal.tp3)}
            </div>
          </div>
        </div>

        {/* Target progress strip */}
        {signal.direction !== 'WAIT' && (
          <div className="pt-3 border-t border-white/8">
            <div className="flex flex-wrap items-center gap-2 text-[11px] font-mono">
              <span className="text-slate-400 uppercase tracking-wider mr-1">Target Progress:</span>
              <span className={`px-2 py-0.5 rounded border ${signal.entryReachedAt ? 'border-emerald-500/40 bg-emerald-500/15 text-emerald-300' : 'border-white/10 bg-white/[0.03] text-slate-400'}`}>
                Entry {signal.entryReachedAt ? '✓' : '…'}
              </span>
              <span className={`px-2 py-0.5 rounded border ${signal.tp1HitAt ? 'border-emerald-500/50 bg-emerald-500/20 text-emerald-300 font-semibold' : 'border-white/10 bg-white/[0.03] text-slate-400'}`}>
                TP1 {signal.tp1HitAt ? 'HIT ✓' : '—'}
              </span>
              <span className={`px-2 py-0.5 rounded border ${signal.tp2HitAt ? 'border-emerald-500/50 bg-emerald-500/20 text-emerald-300 font-semibold' : 'border-white/10 bg-white/[0.03] text-slate-400'}`}>
                TP2 {signal.tp2HitAt ? 'HIT ✓' : '—'}
              </span>
              <span className={`px-2 py-0.5 rounded border ${signal.tp3HitAt ? 'border-emerald-500/60 bg-emerald-500/25 text-emerald-200 font-bold' : 'border-white/10 bg-white/[0.03] text-slate-400'}`}>
                TP3 {signal.tp3HitAt ? 'COMPLETED ✓' : '—'}
              </span>
              {signal.slHitAt && (
                <span className="px-2 py-0.5 rounded border border-rose-500/45 bg-rose-500/15 text-rose-300 font-semibold">
                  {signal.closedOutcome === 'BREAKEVEN' ? 'BREAKEVEN' : 'SL HIT'}
                </span>
              )}
            </div>
          </div>
        )}

        {/* Automatic Risk-to-Reward Breakdown */}
        {signal.direction !== 'WAIT' && (() => {
          const rr = calculateSignalRiskReward({
            direction: signal.direction,
            entryPrice: signal.entryPrice,
            stopLoss: signal.stopLoss,
            tp1: signal.tp1,
            tp2: signal.tp2,
            tp3: signal.tp3,
            actualEntryPrice: signal.entryFilledPrice ?? signal.entryPrice,
            actualExitPrice: signal.exitPrice ?? null,
            transactionCostPoints: signal.riskReward?.transactionCostPoints ?? null,
          });
          const achRr = signal.riskReward?.achievedRr ?? rr.achievedRr ?? signal.achievedR;
          return (
            <div className="pt-4 border-t border-white/8 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-xs font-semibold uppercase tracking-wider text-slate-300">
                  Risk-to-Reward Breakdown (Price Distance)
                </span>
                <span className={`inline-flex items-center gap-1.5 px-2 py-0.5 rounded border text-[11px] font-mono font-semibold ${getRrBadgeClasses(rr.plannedRr)}`}>
                  <span>{getRrColorEmoji(rr.plannedRr)}</span>
                  Planned {formatRrRatio(rr.plannedRr)}
                  {typeof achRr === 'number' && Number.isFinite(achRr) ? ` · Achieved ${formatAchievedRr(achRr)}` : ' · Achieved Pending'}
                </span>
              </div>
              <div className="grid grid-cols-2 sm:grid-cols-5 gap-2.5 text-xs font-mono tabular-nums">
                <div className="rounded bg-[#0B0F17] border border-white/8 p-2.5">
                  <div className="text-[10px] uppercase tracking-wider text-slate-400">Risk Distance</div>
                  <div className="mt-1 font-semibold text-white">
                    {rr.riskPoints !== null && rr.riskPoints > 0 ? `${rr.riskPoints.toFixed(2)} pts` : '—'}
                  </div>
                </div>
                <div className="rounded bg-[#0B0F17] border border-white/8 p-2.5">
                  <div className="text-[10px] uppercase tracking-wider text-slate-400">TP1 Reward &amp; RR</div>
                  <div className={`mt-1 font-semibold ${getRrTextClass(rr.tp1Rr)}`}>
                    {getRrColorEmoji(rr.tp1Rr)} {formatRrRatio(rr.tp1Rr)}
                  </div>
                  <div className="text-[10px] text-slate-400 mt-0.5">
                    {rr.tp1RewardPoints !== null ? `${rr.tp1RewardPoints.toFixed(2)} pts` : '—'}
                  </div>
                </div>
                <div className="rounded bg-[#0B0F17] border border-white/8 p-2.5">
                  <div className="text-[10px] uppercase tracking-wider text-slate-400">TP2 Reward &amp; RR</div>
                  <div className={`mt-1 font-semibold ${getRrTextClass(rr.tp2Rr)}`}>
                    {getRrColorEmoji(rr.tp2Rr)} {formatRrRatio(rr.tp2Rr)}
                  </div>
                  <div className="text-[10px] text-slate-400 mt-0.5">
                    {rr.tp2RewardPoints !== null ? `${rr.tp2RewardPoints.toFixed(2)} pts` : '—'}
                  </div>
                </div>
                <div className="rounded bg-[#0B0F17] border border-white/8 p-2.5">
                  <div className="text-[10px] uppercase tracking-wider text-slate-400">TP3 Reward &amp; RR</div>
                  <div className={`mt-1 font-semibold ${getRrTextClass(rr.tp3Rr)}`}>
                    {getRrColorEmoji(rr.tp3Rr)} {formatRrRatio(rr.tp3Rr)}
                  </div>
                  <div className="text-[10px] text-slate-400 mt-0.5">
                    {rr.tp3RewardPoints !== null ? `${rr.tp3RewardPoints.toFixed(2)} pts` : '—'}
                  </div>
                </div>
                <div className="rounded bg-[#0B0F17] border border-white/8 p-2.5 col-span-2 sm:col-span-1">
                  <div className="text-[10px] uppercase tracking-wider text-slate-400">Planned vs Achieved</div>
                  <div className="mt-1 font-semibold text-white">
                    {formatRrRatio(rr.plannedRr)} /{' '}
                    <span className={typeof achRr === 'number' && achRr > 0 ? 'text-emerald-400' : typeof achRr === 'number' && achRr < 0 ? 'text-rose-400' : 'text-slate-400'}>
                      {formatAchievedRr(achRr)}
                    </span>
                  </div>
                  <div className="text-[10px] text-slate-500 mt-0.5">
                    {rr.realizedRr !== null && rr.transactionCostPoints
                      ? `Net ${formatAchievedRr(rr.realizedRr)} (cost ${rr.transactionCostPoints}p)`
                      : 'Price-distance RR only'}
                  </div>
                </div>
              </div>
              <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-[10px] text-slate-400">
                <span>🟢 ≥ 1:3</span>
                <span>🔵 1:2 to &lt; 1:3</span>
                <span>🟡 1:1 to &lt; 1:2</span>
                <span>🔴 &lt; 1:1</span>
                <span className="text-slate-500">· Price-distance ratio, not monetary profit.</span>
              </div>
            </div>
          );
        })()}

        {/* Key metrics inline bar */}
        <div className="pt-4 border-t border-white/8 flex flex-wrap items-center gap-x-5 gap-y-2 text-xs text-slate-300 font-mono tabular-nums">
          <span>
            R:R Ratio:{' '}
            <strong className="text-white">
              {typeof signal.rrRatio === 'number' && Number.isFinite(signal.rrRatio) ? `1:${signal.rrRatio.toFixed(2)}` : '—'}
            </strong>
          </span>
          <span>
            RSI 14: <strong className="text-white">{typeof signal.rsi14 === 'number' ? signal.rsi14.toFixed(1) : '—'}</strong>
          </span>
          <span>
            ATR 14: <strong className="text-white">{typeof signal.atr === 'number' ? fmtPrice(signal.atr) : '—'}</strong>
          </span>
          <span>
            Invalidation:{' '}
            <strong className="text-rose-300">{fmtPrice(signal.invalidationLevel)}</strong>
          </span>
          {signal.expiresAt && (
            <span className="inline-flex items-center gap-1 text-slate-400">
              <Clock className="w-3.5 h-3.5" />
              Expires {new Date(signal.expiresAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
            </span>
          )}
        </div>

        {/* Multi-Timeframe Alignment (H1 -> M15 -> M5) */}
        {signal.multiTimeframeAlignment && (
          <div className="pt-4 border-t border-white/8 space-y-2">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-xs font-semibold uppercase tracking-wider text-slate-300">
                Multi-Timeframe Alignment (Completed Candles)
              </span>
              <span className="text-xs font-mono font-semibold text-[#D4A853]">
                {signal.multiTimeframeAlignment.alignedLabel}
              </span>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5 text-xs">
              <div className="rounded bg-[#0B0F17] border border-white/8 px-3 py-2">
                <div className="text-[10px] uppercase tracking-wider text-slate-400">H1 · Primary Bias</div>
                <div className={`font-mono font-semibold mt-0.5 ${signal.multiTimeframeAlignment.h1Bias === 'BULLISH' ? 'text-emerald-400' : signal.multiTimeframeAlignment.h1Bias === 'BEARISH' ? 'text-rose-400' : 'text-amber-300'}`}>
                  {signal.multiTimeframeAlignment.h1Bias}
                </div>
              </div>
              <div className="rounded bg-[#0B0F17] border border-white/8 px-3 py-2">
                <div className="text-[10px] uppercase tracking-wider text-slate-400">M15 · Structure &amp; Setup</div>
                <div className={`font-mono font-semibold mt-0.5 ${signal.multiTimeframeAlignment.m15Setup === 'BULLISH' ? 'text-emerald-400' : signal.multiTimeframeAlignment.m15Setup === 'BEARISH' ? 'text-rose-400' : 'text-amber-300'}`}>
                  {signal.multiTimeframeAlignment.m15Setup.replace(/_/g, ' ')}
                </div>
              </div>
              <div className="rounded bg-[#0B0F17] border border-white/8 px-3 py-2">
                <div className="text-[10px] uppercase tracking-wider text-slate-400">M5 · Entry Confirmation</div>
                <div className={`font-mono font-semibold mt-0.5 ${signal.multiTimeframeAlignment.m5Entry === 'BULLISH' ? 'text-emerald-400' : signal.multiTimeframeAlignment.m5Entry === 'BEARISH' ? 'text-rose-400' : 'text-amber-300'}`}>
                  {signal.multiTimeframeAlignment.m5Entry}
                </div>
              </div>
            </div>
          </div>
        )}

        {/* Signal rationale */}
        <div className="pt-4 border-t border-white/8 space-y-2">
          <div className="text-xs font-semibold uppercase tracking-wider text-[#D4A853]">
            Signal Explanation &amp; Confluence
          </div>
          <p className="text-sm leading-relaxed text-slate-200">{signal.rationale}</p>
          <div className="grid grid-cols-1 md:grid-cols-3 gap-3 pt-2 text-xs text-slate-400">
            <div>
              <span className="text-slate-300 font-medium">EMAs: </span>
              {signal.emaSummary}
            </div>
            <div>
              <span className="text-slate-300 font-medium">Stochastic: </span>
              {signal.stochSummary}
            </div>
            <div>
              <span className="text-slate-300 font-medium">SMC: </span>
              {signal.smcSummary}
            </div>
          </div>
          {signal.invalidationReason && (
            <p className="text-xs text-rose-300/90 pt-1">
              <span className="font-semibold">Invalidation rule: </span>
              {signal.invalidationReason}
            </p>
          )}
        </div>

        {/* Confidence breakdown */}
        <div className="pt-4 border-t border-white/8 space-y-2.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="text-xs font-semibold uppercase tracking-wider text-slate-300">
              Confirmation Score Breakdown ({signal.confidenceScore}/100)
            </span>
            <span className="text-[11px] text-slate-400">
              {signal.aiVerdict.source === 'GEMINI_AI' ? 'Verified with Gemini AI' : 'Rule-based confirmation engine'}
            </span>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-x-6 gap-y-2">
            {signal.confidenceBreakdown.map((item) => (
              <div key={item.label} className="space-y-1">
                <div className="flex items-center justify-between text-xs gap-2">
                  <span className={item.passed ? 'text-slate-200' : 'text-slate-400'}>{item.label}</span>
                  <span className="font-mono tabular-nums text-slate-300 shrink-0">
                    {item.points}/{item.maxPoints}
                  </span>
                </div>
                <div className="h-1.5 w-full bg-white/8 rounded overflow-hidden">
                  <div
                    className={item.passed ? 'h-full bg-emerald-400' : 'h-full bg-slate-600'}
                    style={{ width: `${Math.min(100, Math.round((item.points / Math.max(1, item.maxPoints)) * 100))}%` }}
                  />
                </div>
                <p className="text-[11px] text-slate-500">{item.detail}</p>
              </div>
            ))}
          </div>
          <p className="text-[11px] text-slate-400 pt-1">{signal.confidenceDisclaimer}</p>
        </div>

        {/* Beginner-friendly HOW TO TAKE THIS TRADE */}
        <div className="pt-4 border-t border-white/8 space-y-3">
          <button
            type="button"
            onClick={() => setGuideOpen((v) => !v)}
            className="w-full min-h-[44px] flex items-center justify-between text-left px-3 py-2 rounded bg-white/[0.03] hover:bg-white/[0.06] border border-white/10 transition-colors"
          >
            <span className="inline-flex items-center gap-2 text-sm font-semibold text-[#D4A853]">
              <BookOpen className="w-4 h-4 shrink-0" />
              HOW TO TAKE THIS TRADE (10 Beginner Steps)
            </span>
            {guideOpen ? <ChevronUp className="w-4 h-4 text-slate-400" /> : <ChevronDown className="w-4 h-4 text-slate-400" />}
          </button>

          {guideOpen && (
            <div className="space-y-4 pt-1">
              <div className="flex items-start gap-2 text-xs text-amber-200/95 bg-amber-500/10 border border-amber-500/25 rounded px-3 py-2.5">
                <ShieldAlert className="w-4 h-4 shrink-0 mt-0.5 text-amber-300" />
                <span>{signal.howToTakeTrade.chasingWarning}</span>
              </div>

              <ol className="space-y-2.5">
                {signal.howToTakeTrade.steps.map((step) => (
                  <li key={step.stepNumber} className="flex gap-3 text-sm leading-relaxed">
                    <span className="font-mono tabular-nums text-xs font-bold text-[#D4A853] w-6 shrink-0 pt-0.5">
                      {String(step.stepNumber).padStart(2, '0')}
                    </span>
                    <div className="min-w-0">
                      <span className="font-semibold text-white">{step.title}: </span>
                      <span className="text-slate-300">{step.content}</span>
                    </div>
                  </li>
                ))}
              </ol>

              {/* Interactive client-side lot size calculator */}
              <div className="pt-3 border-t border-white/8">
                <button
                  type="button"
                  onClick={() => setCalcOpen((v) => !v)}
                  className="min-h-[44px] inline-flex items-center gap-2 text-xs font-semibold text-slate-200 hover:text-white transition-colors"
                >
                  <Calculator className="w-4 h-4 text-[#D4A853]" />
                  {calcOpen ? 'Hide Manual Lot-Size Calculator' : 'Open Manual Lot-Size Calculator (Your MT5 Balance)'}
                </button>

                {calcOpen && (
                  <div className="mt-3 p-4 rounded bg-[#0B0F17] border border-white/10 space-y-3">
                    <p className="text-xs text-slate-400">
                      Calculated only inside your browser. We never connect to or store your MT5 account details.
                    </p>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      <label className="block space-y-1">
                        <span className="text-xs text-slate-300">Your MT5 Balance (USD)</span>
                        <input
                          type="number"
                          min="10"
                          step="10"
                          value={accountBalanceInput}
                          onChange={(e) => setAccountBalanceInput(e.target.value)}
                          className="w-full min-h-[44px] px-3 rounded bg-[#0E131D] border border-white/15 text-sm font-mono tabular-nums text-white focus:outline-none focus:border-[#D4A853]"
                        />
                      </label>
                      <label className="block space-y-1">
                        <span className="text-xs text-slate-300">Risk per Trade (%)</span>
                        <input
                          type="number"
                          min="0.1"
                          max="10"
                          step="0.1"
                          value={riskPctInput}
                          onChange={(e) => setRiskPctInput(e.target.value)}
                          className="w-full min-h-[44px] px-3 rounded bg-[#0E131D] border border-white/15 text-sm font-mono tabular-nums text-white focus:outline-none focus:border-[#D4A853]"
                        />
                      </label>
                    </div>
                    <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 pt-2 border-t border-white/8 text-xs font-mono tabular-nums">
                      <div>
                        <div className="text-slate-400">Max Risk</div>
                        <div className="text-white font-semibold mt-0.5">
                          {riskUsd !== null ? `$${riskUsd.toFixed(2)}` : '—'}
                        </div>
                      </div>
                      <div>
                        <div className="text-slate-400">SL Distance</div>
                        <div className="text-white font-semibold mt-0.5">
                          {typeof stopDistPrice === 'number' ? `$${stopDistPrice.toFixed(2)}` : '—'}
                        </div>
                      </div>
                      <div>
                        <div className="text-slate-400">Contract Size</div>
                        <div className="text-white font-semibold mt-0.5">{contractSize} oz</div>
                      </div>
                      <div>
                        <div className="text-[#D4A853]">Suggested Lot</div>
                        <div className="text-[#D4A853] font-bold text-sm mt-0.5">
                          {computedLots !== null ? `${computedLots.toFixed(2)} lots` : 'Unavailable'}
                        </div>
                      </div>
                    </div>
                    {exactLotRaw !== null && exactLotRaw < 0.01 && (
                      <p className="text-xs text-amber-300">
                        Exact formula gives {exactLotRaw.toFixed(4)} lots, which is below the 0.01 minimum lot. Do not over-risk—consider skipping or lowering SL distance on a demo test first.
                      </p>
                    )}
                    <p className="text-[11px] text-slate-500 font-mono">
                      Formula: {signal.howToTakeTrade.lotSizeFormula.formulaText}
                    </p>
                  </div>
                )}
              </div>

              {/* Plain-English Glossary */}
              <div className="pt-2 border-t border-white/8">
                <button
                  type="button"
                  onClick={() => setGlossaryOpen((v) => !v)}
                  className="min-h-[44px] inline-flex items-center gap-2 text-xs font-medium text-slate-300 hover:text-white transition-colors"
                >
                  <Info className="w-4 h-4 text-slate-400" />
                  {glossaryOpen ? 'Hide Trading Terms Glossary' : 'View Trading Terms Glossary'}
                </button>
                {glossaryOpen && (
                  <dl className="mt-2 grid grid-cols-1 sm:grid-cols-2 gap-x-6 gap-y-2.5 text-xs">
                    {signal.howToTakeTrade.glossary.map((g) => (
                      <div key={g.term}>
                        <dt className="font-semibold text-slate-200">{g.term}</dt>
                        <dd className="text-slate-400 mt-0.5">{g.meaning}</dd>
                      </div>
                    ))}
                  </dl>
                )}
              </div>
            </div>
          )}
        </div>
      </div>
    </article>
  );
}

export function SignalsDashboardView({
  mode,
  activeMode,
  monitoring,
  latestActiveSignal,
  activeSignals,
  analysis,
  performance,
  livePrice,
  onNavigate,
  onRefresh,
  isRefreshing,
  selectedSignalId = null,
}: SignalsDashboardViewProps) {
  const effectiveMode: StrategyMode = activeMode ?? analysis?.activeMode ?? 'BALANCED';
  const feedState = monitoring?.feedState ?? (monitoring?.feedConnected ? 'LIVE' : 'OFFLINE');
  const feedIsLive = feedState === 'LIVE';
  const feedIsClosedOrCached = feedState === 'MARKET_CLOSED' || feedState === 'CACHED';
  const displayPrice =
    feedIsLive
      ? livePrice ?? monitoring?.lastTickPrice ?? analysis?.marketOverview.currentPrice ?? null
      : monitoring?.lastTickPrice ?? analysis?.marketOverview.currentPrice ?? livePrice ?? null;
  const lastUpdateIso = monitoring?.lastTickAt ?? monitoring?.lastCandleAt ?? monitoring?.lastCheckedAt ?? null;
  const lastUpdateLabel = lastUpdateIso
    ? new Date(lastUpdateIso).toLocaleString(undefined, {
        month: 'short',
        day: 'numeric',
        hour: '2-digit',
        minute: '2-digit',
        second: '2-digit',
      })
    : 'No update yet';
  const bannerHeadline =
    feedState === 'LIVE'
      ? 'TickerAll Live Price Monitoring Active'
      : feedState === 'MARKET_CLOSED'
        ? 'TickerAll Connected — Market Closed / Holiday'
        : feedState === 'CACHED'
          ? 'TickerAll Connected — Cached Quote (Signals Paused)'
          : feedState === 'STALE'
            ? 'TickerAll Feed Stale — Reconnecting'
            : 'TickerAll Feed Offline — TP/SL Monitoring Paused';
  const bannerStyle =
    feedIsLive
      ? 'border-emerald-500/25 bg-[#0E131D] text-slate-300'
      : feedIsClosedOrCached
        ? 'border-sky-500/30 bg-sky-500/10 text-sky-100'
        : 'border-amber-500/35 bg-amber-500/10 text-amber-200';
  const iconColor = feedIsLive ? 'text-emerald-400' : feedIsClosedOrCached ? 'text-sky-400' : 'text-amber-400';

  return (
    <div className="space-y-6">
      {/* Page Header */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2.5">
            <h1 className="text-xl sm:text-2xl font-semibold text-white tracking-tight">
              {mode === 'dashboard' ? 'Trading Signals Dashboard' : 'Live Trading Signals'}
            </h1>
            <span className="px-2.5 py-0.5 rounded text-[11px] font-mono font-semibold border border-[#D4A853]/40 bg-[#D4A853]/12 text-[#E5B85C]">
              {effectiveMode} MODE
            </span>
          </div>
          <p className="text-xs sm:text-sm text-slate-400 mt-1">
            Centralized AI-powered XAUUSD signals for manual MT5 execution. All subscribers receive identical levels simultaneously.
          </p>
        </div>
        <button
          type="button"
          onClick={onRefresh}
          disabled={isRefreshing}
          className="min-h-[44px] px-4 py-2 rounded border border-white/15 bg-[#0E131D] hover:bg-white/[0.06] text-xs font-medium text-slate-200 transition-colors disabled:opacity-50 whitespace-nowrap shrink-0"
        >
          {isRefreshing ? 'Refreshing...' : 'Refresh Signals'}
        </button>
      </div>

      {/* Monitoring Status Notice */}
      <div
        className={`flex flex-wrap items-center justify-between gap-3 px-4 py-3 rounded-lg border text-xs ${bannerStyle}`}
      >
        <div className="flex items-start sm:items-center gap-2.5 min-w-0">
          <Radio className={`w-4 h-4 shrink-0 mt-0.5 sm:mt-0 ${iconColor}`} />
          <div className="min-w-0">
            <span className="font-semibold text-white">{bannerHeadline}</span>
            <span className="text-slate-400 hidden sm:inline"> · </span>
            <span className="block sm:inline text-slate-300">
              {monitoring?.statusMessage ?? 'Signals-Only mode: automated broker order execution is permanently disabled.'}
            </span>
          </div>
        </div>
        <div className="font-mono tabular-nums text-xs text-slate-300 shrink-0 text-right">
          <div>
            {feedIsLive ? 'Live' : 'Last'}: <strong className="text-white">{fmtPrice(displayPrice)}</strong>
          </div>
          <div className="text-[11px] text-slate-400 mt-0.5">
            Updated: {lastUpdateLabel}
          </div>
        </div>
      </div>

      {/* Dashboard summary metrics (Dashboard mode only) */}
      {mode === 'dashboard' && (
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4">
          <div className="bg-[#0E131D] border border-white/10 rounded-lg p-4">
            <div className="text-[11px] uppercase tracking-wider text-slate-400">Market Bias</div>
            <div
              className={`mt-1.5 text-lg font-semibold ${
                analysis?.marketOverview.marketBias === 'BULLISH'
                  ? 'text-emerald-400'
                  : analysis?.marketOverview.marketBias === 'BEARISH'
                    ? 'text-rose-400'
                    : 'text-slate-200'
              }`}
            >
              {analysis?.marketOverview.marketBias ?? 'UNAVAILABLE'}
            </div>
            <div className="text-xs text-slate-400 mt-1">
              {analysis?.marketOverview.marketCondition?.replace(/_/g, ' ') ?? 'Waiting for data'}
            </div>
          </div>

          <div className="bg-[#0E131D] border border-white/10 rounded-lg p-4">
            <div className="text-[11px] uppercase tracking-wider text-slate-400">Active Signals</div>
            <div className="mt-1.5 text-lg font-mono font-semibold tabular-nums text-white">
              {activeSignals.filter((s) => s.direction !== 'WAIT').length}
            </div>
            <div className="text-xs text-slate-400 mt-1">
              Central feed · Identical to all users
            </div>
          </div>

          <div className="bg-[#0E131D] border border-white/10 rounded-lg p-4">
            <div className="text-[11px] uppercase tracking-wider text-slate-400">Published Win Rate</div>
            <div className="mt-1.5 text-lg font-mono font-semibold tabular-nums text-[#D4A853]">
              {performance && (performance.winningSignals + performance.losingSignals) > 0
                ? `${performance.winRatePct.toFixed(1)}%`
                : 'No closed data'}
            </div>
            <div className="text-xs text-slate-400 mt-1 font-mono tabular-nums">
              {performance ? `${performance.winningSignals}W · ${performance.losingSignals}L` : '—'}
            </div>
          </div>

          <div className="bg-[#0E131D] border border-white/10 rounded-lg p-4">
            <div className="text-[11px] uppercase tracking-wider text-slate-400">Avg Risk : Reward</div>
            <div className="mt-1.5 text-lg font-mono font-semibold tabular-nums text-white">
              {performance && performance.averageRr > 0 ? `1:${performance.averageRr.toFixed(2)}` : '—'}
            </div>
            <div className="text-xs text-slate-400 mt-1">
              Manual MT5 execution only
            </div>
          </div>
        </div>
      )}

      {/* Main Signal Card or WAIT Verdict */}
      {latestActiveSignal ? (
        <SignalCard
          signal={latestActiveSignal}
          livePrice={displayPrice}
          defaultExpanded={mode === 'signals'}
          highlighted={Boolean(selectedSignalId && latestActiveSignal.id === selectedSignalId)}
        />
      ) : (
        <div className="bg-[#0E131D] border border-amber-400/35 rounded-lg p-6 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <div className="flex flex-wrap items-center gap-2">
                <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded text-xs font-bold tracking-wide bg-amber-400 text-[#0B0F17]">
                  <Minus className="w-3.5 h-3.5" />
                  WAIT · NO ACTIVE BUY/SELL SIGNAL
                </span>
                <span className="px-2 py-0.5 rounded text-[11px] font-mono font-semibold border border-[#D4A853]/40 bg-[#D4A853]/12 text-[#E5B85C]">
                  {effectiveMode} MODE
                </span>
              </div>
              <h2 className="mt-3 text-lg font-semibold text-white">
                {analysis?.finalVerdict.headline ?? 'Waiting for confirmed setup'}
              </h2>
            </div>
            {analysis && (
              <div className="font-mono tabular-nums text-left sm:text-right">
                <div className="text-[11px] uppercase tracking-wider text-slate-400">Confidence</div>
                <div className="text-lg font-semibold text-amber-300">
                  {analysis.confidenceLevel ?? 'No valid signal'}
                </div>
                <div className="text-xs text-slate-400">
                  {analysis.tradeSetupAnalysis.confidenceScore}/100
                </div>
              </div>
            )}
          </div>
          <p className="text-sm text-slate-300 leading-relaxed">
            {analysis?.finalVerdict.whatToWaitFor ??
              (effectiveMode === 'STRICT'
                ? 'STRICT MODE requires full H1 bias, M15 SMC structure setup, M5 entry confirmation, EMA 9/21/50/200 alignment, Stochastic, and RSI 14 agreement on completed candles.'
                : effectiveMode === 'BALANCED'
                  ? 'BALANCED MODE requires valid SMC structure and Stochastic confirmation on completed candles. EMA 9/21 act as supporting indicators only and never block a valid setup.'
                  : 'EASY MODE requires valid SMC structure and Stochastic confirmation on completed candles (never Stochastic alone). EMA 9/21 are excluded from entry qualification.')}
          </p>
          {analysis?.multiTimeframeAlignment && (
            <div className="space-y-3 pt-2 border-t border-white/8">
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs">
                <div className="rounded bg-[#0B0F17] border border-white/8 p-3 space-y-1">
                  <div className="text-[10px] uppercase tracking-wider text-slate-400">H1 · Primary Bias</div>
                  <div className={`font-mono font-bold ${analysis.multiTimeframeAlignment.h1Bias === 'BULLISH' ? 'text-emerald-400' : analysis.multiTimeframeAlignment.h1Bias === 'BEARISH' ? 'text-rose-400' : 'text-amber-300'}`}>
                    {analysis.multiTimeframeAlignment.h1Bias}
                  </div>
                  <p className="text-[11px] text-slate-400">{analysis.multiTimeframeAlignment.h1Summary}</p>
                </div>
                <div className="rounded bg-[#0B0F17] border border-white/8 p-3 space-y-1">
                  <div className="text-[10px] uppercase tracking-wider text-slate-400">M15 · Structure &amp; Setup</div>
                  <div className={`font-mono font-bold ${analysis.multiTimeframeAlignment.m15Setup === 'BULLISH' ? 'text-emerald-400' : analysis.multiTimeframeAlignment.m15Setup === 'BEARISH' ? 'text-rose-400' : 'text-amber-300'}`}>
                    {analysis.multiTimeframeAlignment.m15Setup.replace(/_/g, ' ')}
                  </div>
                  <p className="text-[11px] text-slate-400">{analysis.multiTimeframeAlignment.m15Summary}</p>
                </div>
                <div className="rounded bg-[#0B0F17] border border-white/8 p-3 space-y-1">
                  <div className="text-[10px] uppercase tracking-wider text-slate-400">M5 · Entry Confirmation</div>
                  <div className={`font-mono font-bold ${analysis.multiTimeframeAlignment.m5Entry === 'BULLISH' ? 'text-emerald-400' : analysis.multiTimeframeAlignment.m5Entry === 'BEARISH' ? 'text-rose-400' : 'text-amber-300'}`}>
                    {analysis.multiTimeframeAlignment.m5Entry}
                  </div>
                  <p className="text-[11px] text-slate-400">{analysis.multiTimeframeAlignment.m5Summary}</p>
                </div>
              </div>
              {analysis.multiTimeframeAlignment.rejectionReasons.length > 0 && (
                <div className="rounded bg-amber-500/8 border border-amber-500/25 p-3 space-y-1 text-xs">
                  <div className="font-semibold text-amber-300 uppercase tracking-wider text-[10px]">
                    Reasons for WAIT / Rejection
                  </div>
                  <ul className="list-disc list-inside text-amber-100/90 space-y-0.5">
                    {analysis.multiTimeframeAlignment.rejectionReasons.map((r, idx) => (
                      <li key={idx}>{r}</li>
                    ))}
                  </ul>
                </div>
              )}
            </div>
          )}
          <div className="flex flex-wrap gap-3 pt-2">
            <button
              type="button"
              onClick={() => onNavigate('smc')}
              className="min-h-[44px] px-4 py-2 rounded bg-[#D4A853] hover:bg-[#E0B866] text-[#0B0F17] text-xs font-semibold transition-colors whitespace-nowrap shrink-0"
            >
              Open Full SMC Analysis
            </button>
            <button
              type="button"
              onClick={() => onNavigate('history')}
              className="min-h-[44px] px-4 py-2 rounded border border-white/15 bg-white/[0.03] hover:bg-white/[0.07] text-slate-200 text-xs font-medium transition-colors whitespace-nowrap shrink-0"
            >
              View Signal History
            </button>
          </div>
        </div>
      )}

      {/* Selected signal notice when deep-linked ID is no longer in active list */}
      {selectedSignalId &&
        !activeSignals.some((s) => s.id === selectedSignalId) &&
        latestActiveSignal?.id !== selectedSignalId && (
          <div className="flex flex-wrap items-center justify-between gap-2 px-4 py-3 rounded-lg border border-[#D4A853]/35 bg-[#D4A853]/10 text-xs text-slate-200">
            <span>
              Signal <span className="font-mono text-[#E5B85C]">{selectedSignalId}</span> is already closed or archived.
            </span>
            <button
              type="button"
              onClick={() => onNavigate('history')}
              className="min-h-[36px] px-3 rounded border border-[#D4A853]/40 text-[#E5B85C] font-semibold"
            >
              View in History
            </button>
          </div>
        )}

      {/* Additional Active Signals (if more than one) */}
      {activeSignals.length > 1 && (
        <section className="space-y-4">
          <h2 className="text-sm font-semibold uppercase tracking-wider text-slate-300">
            Other Active Central Signals ({activeSignals.length - 1})
          </h2>
          <div className="space-y-4">
            {activeSignals
              .filter((s) => s.id !== latestActiveSignal?.id)
              .map((sig) => (
                <SignalCard
                  key={sig.id}
                  signal={sig}
                  livePrice={displayPrice}
                  defaultExpanded={false}
                  highlighted={Boolean(selectedSignalId && sig.id === selectedSignalId)}
                />
              ))}
          </div>
        </section>
      )}

      {/* Beginner-friendly Signal Status Guide */}
      <section className="bg-[#0E131D] border border-white/10 rounded-lg p-4 sm:p-5 space-y-3">
        <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-[#D4A853]">
          <Info className="w-4 h-4" />
          Signal Status Guide
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3 text-xs">
          <div>
            <span className="font-mono font-semibold text-[#D4A853]">ACTIVE / ENTRY</span>
            <p className="text-slate-400 mt-0.5">Live monitored setup. Enter manually only inside the entry zone.</p>
          </div>
          <div>
            <span className="font-mono font-semibold text-sky-300">PENDING</span>
            <p className="text-slate-400 mt-0.5">Detected setup awaiting final confirmation before entry.</p>
          </div>
          <div>
            <span className="font-mono font-semibold text-emerald-400">COMPLETED (TP)</span>
            <p className="text-slate-400 mt-0.5">Take Profit 1, 2, or 3 reached on verified TickerAll price.</p>
          </div>
          <div>
            <span className="font-mono font-semibold text-rose-400">INVALIDATED / SL</span>
            <p className="text-slate-400 mt-0.5">Setup invalidated, cancelled, or Stop Loss hit. Do not enter.</p>
          </div>
          <div>
            <span className="font-mono font-semibold text-amber-300">NEEDS REVIEW</span>
            <p className="text-slate-400 mt-0.5">Fast price jump spanned SL and TP; held for admin check.</p>
          </div>
        </div>
      </section>

      {/* Quick Navigation Links (Dashboard mode) */}
      {mode === 'dashboard' && (
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 sm:gap-4">
          <button
            type="button"
            onClick={() => onNavigate('smc')}
            className="min-h-[44px] text-left p-4 rounded-lg bg-[#0E131D] border border-white/10 hover:border-[#D4A853]/40 transition-colors"
          >
            <div className="flex items-center gap-2 text-sm font-semibold text-white">
              <Target className="w-4 h-4 text-[#D4A853]" />
              9-Section SMC Analysis
            </div>
            <p className="mt-1 text-xs text-slate-400">
              Order Blocks, FVGs, liquidity pools, EMA 9/21/50/200, RSI 14, and final verdict.
            </p>
          </button>

          <button
            type="button"
            onClick={() => onNavigate('performance')}
            className="min-h-[44px] text-left p-4 rounded-lg bg-[#0E131D] border border-white/10 hover:border-[#D4A853]/40 transition-colors"
          >
            <div className="flex items-center gap-2 text-sm font-semibold text-white">
              <CheckCircle2 className="w-4 h-4 text-emerald-400" />
              Verified Performance
            </div>
            <p className="mt-1 text-xs text-slate-400">
              Transparent TP1/TP2/TP3, SL, expired, and cancelled counts without double counting.
            </p>
          </button>

          <button
            type="button"
            onClick={() => onNavigate('account')}
            className="min-h-[44px] text-left p-4 rounded-lg bg-[#0E131D] border border-white/10 hover:border-[#D4A853]/40 transition-colors"
          >
            <div className="flex items-center gap-2 text-sm font-semibold text-white">
              <ShieldAlert className="w-4 h-4 text-sky-400" />
              Manual Execution Only
            </div>
            <p className="mt-1 text-xs text-slate-400">
              No broker passwords required. Review your subscription plan and renewal status.
            </p>
          </button>
        </div>
      )}
    </div>
  );
}
