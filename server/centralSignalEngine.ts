import type {
  CentralMarketAnalysisSnapshot,
  CentralMonitoringState,
  CentralNotificationRecord,
  CentralNotificationType,
  CentralPerformanceBucket,
  CentralPerformanceStats,
  CentralSignalConfig,
  CentralSignalRecord,
  CentralSignalStatus,
  DaySessionLevels,
  M15Candle,
  ModePerformanceSummary,
  SessionPhase,
  SignalDeliveryEventKey,
  StrategyMode,
  StrategySettings,
  SymbolSpecification,
} from '../src/types/connectivity.ts';
import {
  appendSignalAudit,
  createEmptyChannelDeliveryState,
  enqueueSignalDeliveryEvent,
} from './signalDispatcher.ts';
import {
  buildComprehensiveMarketAnalysis,
  buildConfidenceBreakdown,
  buildHowToTakeTradeGuide,
  calculateRSI,
  classifySignalConfidence,
} from '../src/utils/centralMarketAnalysis.ts';
import { DEFAULT_SYMBOL_SPEC, roundToDigits } from '../src/utils/dynamicSpread.ts';
import {
  evaluateEmaStochasticProSignal,
  filterClosedCandles,
  mergeEmaProConfig,
} from '../src/utils/emaStochasticPro.ts';
import { getLusakaClock, round2 } from '../src/utils/strategyEngine.ts';
import {
  calculateSignalRiskReward,
  DEFAULT_MIN_RR_CONFIG,
  formatRrRatio,
  normalizeMinRrConfig,
} from '../src/utils/riskReward.ts';
import { reviewTradeWithGeminiApprover } from './geminiApprover.ts';

export interface CentralSignalStoreSlice {
  centralSignals: CentralSignalRecord[];
  centralNotifications: CentralNotificationRecord[];
  centralSignalConfig: CentralSignalConfig;
  lastCentralAnalysis: CentralMarketAnalysisSnapshot | null;
}

const MAX_CENTRAL_SIGNALS = 2000;
const MAX_CENTRAL_NOTIFICATIONS = 250;

export function createCentralNotification(params: {
  type: CentralNotificationType;
  signalId: string | null;
  instrument: string;
  title: string;
  message: string;
  severity: CentralNotificationRecord['severity'];
  nowMs?: number;
}): CentralNotificationRecord {
  const nowMs = params.nowMs ?? Date.now();
  const clk = getLusakaClock(nowMs);
  return {
    id: `cnotif-${nowMs}-${Math.random().toString(36).slice(2, 7)}`,
    type: params.type,
    signalId: params.signalId,
    instrument: params.instrument,
    title: params.title,
    message: params.message,
    timestamp: new Date(nowMs).toISOString(),
    lusakaTime: clk.timeLusaka,
    severity: params.severity,
  };
}

export interface SignalTransitionEvent {
  signal: CentralSignalRecord;
  eventKey: SignalDeliveryEventKey;
  note: string;
}

export function isSignalOpenForMonitoring(sig: CentralSignalRecord): boolean {
  if (!sig.published) return false;
  if (sig.direction !== 'BUY' && sig.direction !== 'SELL') return false;
  return (
    sig.status === 'PENDING' ||
    sig.status === 'NEW' ||
    sig.status === 'ACTIVE' ||
    sig.status === 'ENTRY_REACHED' ||
    sig.status === 'TP1_HIT' ||
    sig.status === 'TP2_HIT'
  );
}

/**
 * Transitions central signal statuses strictly using confirmed live TickerAll prices.
 * NEVER fabricates TP/SL hits when feed is offline or unavailable.
 */
export function monitorCentralSignalsWithLivePrice(params: {
  signals: CentralSignalRecord[];
  notifications: CentralNotificationRecord[];
  livePrice: number | null;
  feedConnected: boolean;
  instrument?: string;
  nowMs?: number;
}): {
  changed: boolean;
  emittedNotifications: CentralNotificationRecord[];
  transitionEvents: SignalTransitionEvent[];
} {
  const { signals, notifications, livePrice, feedConnected, nowMs = Date.now() } = params;
  const clk = getLusakaClock(nowMs);
  const nowIso = new Date(nowMs).toISOString();
  const emitted: CentralNotificationRecord[] = [];
  const transitionEvents: SignalTransitionEvent[] = [];
  let changed = false;

  const hasValidFeed =
    feedConnected &&
    typeof livePrice === 'number' &&
    Number.isFinite(livePrice) &&
    livePrice > 0;

  for (const sig of signals) {
    if (!isSignalOpenForMonitoring(sig)) continue;
    if (
      params.instrument &&
      sig.instrument.toUpperCase() !== params.instrument.toUpperCase() &&
      !(sig.instrument.toUpperCase().includes('XAU') && params.instrument.toUpperCase().includes('XAU'))
    ) {
      continue;
    }

    const pushStatus = (
      nextStatus: CentralSignalStatus,
      price: number | null,
      note: string,
      notifType?: CentralNotificationType,
      notifTitle?: string,
      severity: CentralNotificationRecord['severity'] = 'INFO'
    ) => {
      if (sig.status === nextStatus) return;
      sig.status = nextStatus;
      sig.statusHistory.push({
        status: nextStatus,
        timestamp: nowIso,
        lusakaTime: clk.timeLusaka,
        price,
        note,
      });
      changed = true;
      if (notifType && notifTitle) {
        const n = createCentralNotification({
          type: notifType,
          signalId: sig.id,
          instrument: sig.instrument,
          title: notifTitle,
          message: note,
          severity,
          nowMs,
        });
        notifications.unshift(n);
        emitted.push(n);
        const eventKeyMap: Partial<Record<CentralSignalStatus, SignalDeliveryEventKey>> = {
          ENTRY_REACHED: 'ENTRY_REACHED',
          TP1_HIT: 'TP1_HIT',
          TP2_HIT: 'TP2_HIT',
          TP3_HIT: 'TP3_HIT',
          STOP_LOSS_HIT: 'STOP_LOSS_HIT',
          INVALIDATED: 'INVALIDATED',
          EXPIRED: 'EXPIRED',
          CANCELLED: 'CANCELLED',
          REVIEW_REQUIRED: 'REVIEW_REQUIRED',
        };
        const evtKey = eventKeyMap[nextStatus];
        if (evtKey) {
          transitionEvents.push({ signal: sig, eventKey: evtKey, note });
        }
      }
    };

    // Expiry check applies to un-entered NEW/ACTIVE signals regardless of price tick
    if (
      (sig.status === 'NEW' || sig.status === 'ACTIVE') &&
      sig.expiresAt
    ) {
      const expMs = Date.parse(sig.expiresAt);
      if (Number.isFinite(expMs) && nowMs > expMs) {
        sig.closedOutcome = 'EXPIRED';
        sig.completedAt = nowIso;
        sig.achievedR = 0;
        pushStatus(
          'EXPIRED',
          hasValidFeed ? livePrice : null,
          `${sig.direction} ${sig.instrument} signal expired without reaching entry zone.`,
          'EXPIRED',
          `${sig.instrument} Signal Expired`,
          'WARNING'
        );
        continue;
      }
    }

    // Do NOT simulate or infer TP/SL hits when TickerAll price feed is offline
    if (!hasValidFeed || livePrice === null) continue;

    const prevMonitoredPrice = sig.lastMonitoredPrice;
    sig.lastMonitoredPrice = round2(livePrice);
    sig.lastMonitoredAt = nowIso;

    const isBuy = sig.direction === 'BUY';
    const zoneMin = sig.entryZoneMin ?? sig.entryPrice;
    const zoneMax = sig.entryZoneMax ?? sig.entryPrice;
    const stopDist =
      sig.entryPrice !== null && sig.stopLoss !== null
        ? Math.max(0.01, Math.abs(sig.entryPrice - sig.stopLoss))
        : null;

    if (sig.status === 'NEW') {
      pushStatus(
        'ACTIVE',
        livePrice,
        `${sig.direction} ${sig.instrument} is now actively monitored via TickerAll live feed.`
      );
    }

    // Entry zone reached
    if (
      sig.status === 'ACTIVE' &&
      zoneMin !== null &&
      zoneMax !== null &&
      livePrice >= zoneMin &&
      livePrice <= zoneMax
    ) {
      if (!sig.entryReachedAt) sig.entryReachedAt = nowIso;
      if (typeof sig.entryFilledPrice !== 'number' || !Number.isFinite(sig.entryFilledPrice)) {
        sig.entryFilledPrice = round2(livePrice);
      }
      sig.riskReward = calculateSignalRiskReward({
        direction: sig.direction,
        entryPrice: sig.entryPrice,
        stopLoss: sig.stopLoss,
        tp1: sig.tp1,
        tp2: sig.tp2,
        tp3: sig.tp3,
        actualEntryPrice: sig.entryFilledPrice,
        actualExitPrice: sig.exitPrice ?? null,
        transactionCostPoints: sig.riskReward?.transactionCostPoints ?? null,
      });
      pushStatus(
        'ENTRY_REACHED',
        livePrice,
        `${sig.instrument} entered the recommended ${sig.direction} entry zone ($${zoneMin.toFixed(2)}–$${zoneMax.toFixed(2)}) at $${livePrice.toFixed(2)}.`,
        'ENTRY_REACHED',
        `${sig.instrument} Entry Zone Reached`,
        'INFO'
      );
      continue;
    }

    // Check Stop Loss hit (and guard against extreme/ambiguous price jumps spanning SL & TP)
    const slHit =
      sig.stopLoss !== null &&
      (isBuy ? livePrice <= sig.stopLoss : livePrice >= sig.stopLoss);

    const tpCrossedSameJump =
      typeof prevMonitoredPrice === 'number' &&
      Number.isFinite(prevMonitoredPrice) &&
      sig.stopLoss !== null &&
      sig.tp1 !== null &&
      !sig.tp1HitAt &&
      ((isBuy &&
        ((prevMonitoredPrice >= sig.tp1 && livePrice <= sig.stopLoss) ||
          (prevMonitoredPrice <= sig.stopLoss && livePrice >= sig.tp1))) ||
        (!isBuy &&
          ((prevMonitoredPrice <= sig.tp1 && livePrice >= sig.stopLoss) ||
            (prevMonitoredPrice >= sig.stopLoss && livePrice <= sig.tp1))));

    if (tpCrossedSameJump) {
      sig.reviewReason = `Ambiguous price jump from $${prevMonitoredPrice.toFixed(2)} to $${livePrice.toFixed(2)} spanned both SL and TP1. Flagged for admin review.`;
      appendSignalAudit(sig, {
        actor: 'System',
        action: 'REVIEW_FLAGGED',
        reason: sig.reviewReason,
      }, nowMs);
      pushStatus(
        'REVIEW_REQUIRED',
        livePrice,
        sig.reviewReason,
        'REVIEW_REQUIRED',
        `${sig.instrument} Signal Needs Review`,
        'WARNING'
      );
      continue;
    }

    if (slHit) {
      const actualEntry = sig.entryFilledPrice ?? sig.entryPrice;
      const slAtBreakeven =
        sig.entryPrice !== null &&
        sig.stopLoss !== null &&
        Math.abs(sig.stopLoss - sig.entryPrice) <= 0.15;
      sig.exitPrice = round2(livePrice);
      const rrSnap = calculateSignalRiskReward({
        direction: sig.direction,
        entryPrice: sig.entryPrice,
        stopLoss: sig.stopLoss,
        tp1: sig.tp1,
        tp2: sig.tp2,
        tp3: sig.tp3,
        actualEntryPrice: actualEntry,
        actualExitPrice: sig.exitPrice,
        transactionCostPoints: sig.riskReward?.transactionCostPoints ?? null,
      });
      sig.riskReward = rrSnap;
      if (sig.tp2HitAt) {
        sig.closedOutcome = 'WIN_TP2';
        sig.achievedR = rrSnap.achievedRr ?? sig.achievedR;
      } else if (sig.tp1HitAt) {
        sig.closedOutcome = 'WIN_TP1';
        sig.achievedR = rrSnap.achievedRr ?? sig.achievedR;
      } else if (slAtBreakeven) {
        sig.closedOutcome = 'BREAKEVEN';
        sig.achievedR = 0;
        sig.riskReward.achievedRr = 0;
        if (!sig.riskReward.transactionCostPoints) {
          sig.riskReward.realizedRr = 0;
        }
      } else {
        sig.closedOutcome = 'LOSS_SL';
        sig.achievedR = rrSnap.achievedRr ?? -1;
      }
      sig.slHitAt = nowIso;
      sig.completedAt = nowIso;
      pushStatus(
        'STOP_LOSS_HIT',
        livePrice,
        sig.tp1HitAt
          ? `${sig.instrument} reversed to Stop Loss ($${sig.stopLoss?.toFixed(2)}) after TP1/TP2 had already been reached.`
          : slAtBreakeven
            ? `${sig.instrument} stopped out at breakeven ($${sig.stopLoss?.toFixed(2)}).`
            : `${sig.instrument} hit Stop Loss ($${sig.stopLoss?.toFixed(2)}) at $${livePrice.toFixed(2)}. Signal closed as a loss.`,
        'STOP_LOSS_HIT',
        `${sig.instrument} Stop Loss Hit`,
        sig.tp1HitAt ? 'WARNING' : 'CRITICAL'
      );
      continue;
    }

    // Check TP targets in order
    if (
      sig.tp3 !== null &&
      !sig.tp3HitAt &&
      (isBuy ? livePrice >= sig.tp3 : livePrice <= sig.tp3)
    ) {
      if (!sig.tp1HitAt) sig.tp1HitAt = nowIso;
      if (!sig.tp2HitAt) sig.tp2HitAt = nowIso;
      sig.tp3HitAt = nowIso;
      sig.closedOutcome = 'WIN_TP3';
      sig.completedAt = nowIso;
      sig.exitPrice = round2(livePrice);
      const rrSnap = calculateSignalRiskReward({
        direction: sig.direction,
        entryPrice: sig.entryPrice,
        stopLoss: sig.stopLoss,
        tp1: sig.tp1,
        tp2: sig.tp2,
        tp3: sig.tp3,
        actualEntryPrice: sig.entryFilledPrice ?? sig.entryPrice,
        actualExitPrice: sig.exitPrice,
        transactionCostPoints: sig.riskReward?.transactionCostPoints ?? null,
      });
      sig.riskReward = rrSnap;
      sig.achievedR =
        rrSnap.achievedRr ??
        (stopDist && sig.entryPrice !== null
          ? round2(Math.abs(sig.tp3 - sig.entryPrice) / stopDist)
          : sig.rrRatio);
      pushStatus(
        'TP3_HIT',
        livePrice,
        `${sig.instrument} reached Take Profit 3 ($${sig.tp3.toFixed(2)}) at $${livePrice.toFixed(2)}. STATUS: COMPLETED.`,
        'TP3_HIT',
        `${sig.instrument} TP3 Hit`,
        'SUCCESS'
      );
      continue;
    }

    if (
      sig.tp2 !== null &&
      !sig.tp2HitAt &&
      (isBuy ? livePrice >= sig.tp2 : livePrice <= sig.tp2)
    ) {
      if (!sig.tp1HitAt) sig.tp1HitAt = nowIso;
      sig.tp2HitAt = nowIso;
      sig.closedOutcome = sig.tp3 !== null ? 'OPEN' : 'WIN_TP2';
      if (sig.tp3 === null) sig.exitPrice = round2(livePrice);
      const rrSnap = calculateSignalRiskReward({
        direction: sig.direction,
        entryPrice: sig.entryPrice,
        stopLoss: sig.stopLoss,
        tp1: sig.tp1,
        tp2: sig.tp2,
        tp3: sig.tp3,
        actualEntryPrice: sig.entryFilledPrice ?? sig.entryPrice,
        actualExitPrice: round2(livePrice),
        transactionCostPoints: sig.riskReward?.transactionCostPoints ?? null,
      });
      sig.riskReward = rrSnap;
      sig.achievedR =
        rrSnap.achievedRr ??
        (stopDist && sig.entryPrice !== null
          ? round2(Math.abs(sig.tp2 - sig.entryPrice) / stopDist)
          : sig.rrRatio);
      pushStatus(
        'TP2_HIT',
        livePrice,
        `${sig.instrument} reached Take Profit 2 ($${sig.tp2.toFixed(2)}) at $${livePrice.toFixed(2)}.${sig.tp3 ? ' Monitoring for TP3.' : ''}`,
        'TP2_HIT',
        `${sig.instrument} TP2 Hit`,
        'SUCCESS'
      );
      continue;
    }

    if (
      sig.tp1 !== null &&
      !sig.tp1HitAt &&
      (isBuy ? livePrice >= sig.tp1 : livePrice <= sig.tp1)
    ) {
      sig.tp1HitAt = nowIso;
      sig.closedOutcome = 'OPEN';
      const rrSnap = calculateSignalRiskReward({
        direction: sig.direction,
        entryPrice: sig.entryPrice,
        stopLoss: sig.stopLoss,
        tp1: sig.tp1,
        tp2: sig.tp2,
        tp3: sig.tp3,
        actualEntryPrice: sig.entryFilledPrice ?? sig.entryPrice,
        actualExitPrice: round2(livePrice),
        transactionCostPoints: sig.riskReward?.transactionCostPoints ?? null,
      });
      sig.riskReward = rrSnap;
      sig.achievedR =
        rrSnap.achievedRr ??
        (stopDist && sig.entryPrice !== null
          ? round2(Math.abs(sig.tp1 - sig.entryPrice) / stopDist)
          : 1);
      pushStatus(
        'TP1_HIT',
        livePrice,
        `${sig.instrument} reached Take Profit 1 ($${sig.tp1.toFixed(2)}) at $${livePrice.toFixed(2)}. Consider partial close & moving SL to breakeven.`,
        'TP1_HIT',
        `${sig.instrument} TP1 Hit`,
        'SUCCESS'
      );
    }
  }

  if (notifications.length > MAX_CENTRAL_NOTIFICATIONS) {
    notifications.length = MAX_CENTRAL_NOTIFICATIONS;
  }
  return { changed, emittedNotifications: emitted, transitionEvents };
}

/**
 * Evaluates the single central strategy engine once for all subscribers.
 * Never depends on individual subscriber balance or broker account.
 */
export async function evaluateCentralSignalOnce(params: {
  slice: CentralSignalStoreSlice;
  h1Candles: M15Candle[];
  m15Candles: M15Candle[];
  m5Candles: M15Candle[];
  m1Candles?: M15Candle[];
  levels: DaySessionLevels;
  phase: SessionPhase;
  latestPrice: number | null;
  feedConnected: boolean;
  isWeekend: boolean;
  dataSourceLabel: string;
  symbolSpec?: SymbolSpecification | null;
  useGeminiAi?: boolean;
  nowMs?: number;
}): Promise<{
  analysis: CentralMarketAnalysisSnapshot;
  createdSignal: CentralSignalRecord | null;
  emittedNotification: CentralNotificationRecord | null;
  changed: boolean;
}> {
  const {
    slice,
    h1Candles,
    m15Candles,
    m5Candles,
    m1Candles = [],
    levels,
    phase,
    latestPrice,
    feedConnected,
    isWeekend,
    dataSourceLabel,
    symbolSpec = DEFAULT_SYMBOL_SPEC,
    useGeminiAi = true,
    nowMs = Date.now(),
  } = params;

  const config = slice.centralSignalConfig;
  const activeMode: StrategyMode =
    config.activeMode === 'STRICT' || config.activeMode === 'BALANCED' || config.activeMode === 'EASY'
      ? config.activeMode
      : 'BALANCED';
  const settings: StrategySettings = config.strategySettings;
  const cfg = mergeEmaProConfig(settings.emaPro);
  const instrument = config.instruments[0] || cfg.xauusdSymbol || 'XAUUSD';
  const clk = getLusakaClock(nowMs);
  const nowIso = new Date(nowMs).toISOString();

  // Reference $1000 solely inside the strategy engine so risk-guard checks never fail on missing user balance.
  // Published central signals DO NOT use or depend on any subscriber balance.
  const centralEval = evaluateEmaStochasticProSignal({
    h1Candles,
    m15Candles,
    m5Candles,
    m1Candles,
    settings,
    levels,
    phase,
    latestPrice,
    symbolSpec,
    accountEquity: 1000,
    openPositionsCount: 0,
    dailyPnlPct: 0,
    isWeekend,
    feedConnected,
    nowMs,
    strategyMode: activeMode,
  });

  const closedM5 = filterClosedCandles(m5Candles);
  const closedM15 = filterClosedCandles(m15Candles);
  const rsiM15 = calculateRSI(closedM15, 14).current;
  const lastM5Ts = closedM5.length > 0 ? closedM5[closedM5.length - 1].openTimeMs : Math.floor(nowMs / 300_000) * 300_000;

  let aiDecision: CentralSignalRecord['aiVerdict'] = {
    decision: 'NOT_RUN',
    confidencePct: 0,
    summary: centralEval.signal.reason,
    source: 'DETERMINISTIC_ENGINE',
    ruleAudit: [],
  };

  let finalAction = centralEval.signal.action;

  // Call existing Google Gemini AI approver ONLY on actionable candidate setups (never waste quota on WAIT)
  if (
    config.enabled &&
    useGeminiAi &&
    settings.aiApproverEnabled !== false &&
    (finalAction === 'BUY' || finalAction === 'SELL')
  ) {
    try {
      const aiRes = await reviewTradeWithGeminiApprover({
        executionContext: 'PRECHECK',
        lusakaDate: clk.dateLusaka,
        lusakaTime: clk.timeLusaka,
        lusakaWeekday: clk.weekday,
        isWeekend,
        phase,
        symbol: instrument,
        proposedSide: finalAction,
        entry: centralEval.signal.entry,
        stop: centralEval.signal.stop,
        tp1: centralEval.signal.tp1,
        tp2: centralEval.signal.tp2 ?? centralEval.signal.target,
        tp3: centralEval.signal.tp3 ?? null,
        lots: 0.01,
        accountBalance: 1000,
        settings,
        levels,
        emaPro: centralEval.analysis,
        activeSignal: centralEval.signal,
        newsStatus: { clear: true, blockingEvent: null, minutesUntil: null },
        currentCandle: closedM5[closedM5.length - 1] ?? null,
        recentClosedCandles: closedM5.slice(-8).reverse(),
        dailyPnlPct: 0,
        dailyGuardHit: false,
        openPositionsCount: 0,
        lastTickAtMs: feedConnected ? nowMs : null,
        notes: 'Central Signals-Only verification (manual subscriber execution)',
      });
      aiDecision = {
        decision: aiRes.approval.status === 'ERROR' ? 'NOT_RUN' : aiRes.approval.status,
        confidencePct: aiRes.approval.confidencePct,
        summary: aiRes.approval.summary,
        source: aiRes.ok && aiRes.approval.status !== 'ERROR' ? 'GEMINI_AI' : 'DETERMINISTIC_ENGINE',
        ruleAudit: aiRes.approval.ruleAudit,
      };
      if (aiRes.ok && aiRes.approval.status === 'REJECTED') {
        finalAction = 'WAIT';
      } else if (aiRes.ok && aiRes.approval.status === 'WAITING FOR CONFIRMATION') {
        finalAction = 'WAIT';
      }
    } catch {
      aiDecision = {
        decision: 'NOT_RUN',
        confidencePct: 0,
        summary: 'AI confirmation unavailable — falling back to deterministic multi-indicator rules.',
        source: 'DETERMINISTIC_ENGINE',
        ruleAudit: [],
      };
    }
  }

  const analysis = buildComprehensiveMarketAnalysis({
    instrument,
    h1Candles,
    m15Candles,
    m5Candles,
    emaAnalysis: centralEval.analysis,
    signal: { ...centralEval.signal, action: finalAction },
    settings,
    levels,
    phase,
    latestPrice,
    feedConnected,
    isWeekend,
    dataSourceLabel,
    symbolSpec,
    activeMode,
    aiVerdictOverride:
      aiDecision.source === 'GEMINI_AI'
        ? {
            action: finalAction,
            summary: aiDecision.summary,
            source: 'GEMINI_AI',
            confirmationsSufficient: finalAction === 'BUY' || finalAction === 'SELL',
          }
        : null,
    nowMs,
  });

  slice.lastCentralAnalysis = analysis;

  if (!config.enabled || !feedConnected || (finalAction !== 'BUY' && finalAction !== 'SELL')) {
    return { analysis, createdSignal: null, emittedNotification: null, changed: true };
  }

  // Deduplication: unique setup key per instrument + direction + candle open bucket
  const setupKey = `${instrument.toUpperCase()}:${finalAction}:${lastM5Ts}`;
  const alreadyExists = slice.centralSignals.some(
    (s) =>
      s.setupKey === setupKey ||
      (isSignalOpenForMonitoring(s) &&
        s.instrument.toUpperCase() === instrument.toUpperCase() &&
        s.direction === finalAction &&
        Math.abs(Date.parse(s.generatedAt) - nowMs) < 15 * 60_000)
  );
  if (alreadyExists) {
    return { analysis, createdSignal: null, emittedNotification: null, changed: false };
  }

  const spec = symbolSpec ?? DEFAULT_SYMBOL_SPEC;
  const minRrConfig = normalizeMinRrConfig(config.minRrConfig, DEFAULT_MIN_RR_CONFIG);
  const entryPrice = centralEval.signal.entry;
  const stopLoss = centralEval.signal.stop;
  let tp1 = centralEval.signal.tp1;
  let tp2 = centralEval.signal.tp2;
  let tp3 = centralEval.signal.tp3 ?? null;

  // Build realistic targets prioritized around configured minimum RR ratios (default 1:1 / 1:2 / 1:3)
  // without artificially stretching targets past real structural barriers.
  if (entryPrice !== null && stopLoss !== null) {
    const slDist = Math.abs(entryPrice - stopLoss);
    if (slDist > 0.01) {
      const sign = finalAction === 'BUY' ? 1 : -1;
      const defaultTp1 = roundToDigits(entryPrice + sign * slDist * minRrConfig.minTp1Rr, spec.digits);
      const defaultTp2 = roundToDigits(entryPrice + sign * slDist * minRrConfig.minTp2Rr, spec.digits);
      const defaultTp3 = roundToDigits(entryPrice + sign * slDist * minRrConfig.minTp3Rr, spec.digits);

      const pools = analysis.liquidityAnalysis.potentialTargets
        .filter((t) => (finalAction === 'BUY' ? t.side === 'ABOVE' && t.price > entryPrice : t.side === 'BELOW' && t.price < entryPrice))
        .sort((a, b) => (finalAction === 'BUY' ? a.price - b.price : b.price - a.price));

      // Use realistic liquidity targets when they align cleanly with minimum RR; never stretch past a closer structural ceiling
      const nearCeiling = pools.find((p) => Math.abs(p.price - entryPrice) >= slDist * 0.5);
      const midPool = pools.find((p) => Math.abs(p.price - entryPrice) >= slDist * minRrConfig.minTp2Rr);
      const farPool = pools.find((p) => Math.abs(p.price - entryPrice) >= slDist * minRrConfig.minTp3Rr);

      tp1 = defaultTp1;
      if (midPool && Math.abs(midPool.price - entryPrice) <= slDist * (minRrConfig.minTp2Rr + 1.0)) {
        tp2 = roundToDigits(midPool.price, spec.digits);
      } else {
        tp2 = defaultTp2;
      }

      const tp2Dist = Math.abs(tp2 - entryPrice);
      if (
        farPool &&
        Math.abs(farPool.price - entryPrice) > tp2Dist + slDist * 0.25 &&
        Math.abs(farPool.price - entryPrice) <= slDist * (minRrConfig.minTp3Rr + 2.0)
      ) {
        tp3 = roundToDigits(farPool.price, spec.digits);
      } else if (pools.length > 0) {
        const furthestPool = pools[pools.length - 1];
        const furthestDist = Math.abs(furthestPool.price - entryPrice);
        // Never artificially stretch past the furthest confirmed structural ceiling when it's strictly beyond TP2 yet closer than TP3
        if (furthestDist > tp2Dist + 1e-6 && furthestDist < slDist * minRrConfig.minTp3Rr) {
          tp3 = roundToDigits(furthestPool.price, spec.digits);
        } else {
          tp3 = defaultTp3;
        }
      } else {
        tp3 = defaultTp3;
      }

      // If structure offers a hard closer ceiling below minimum TP1, surface realistic TP1
      if (nearCeiling && Math.abs(nearCeiling.price - entryPrice) < slDist * minRrConfig.minTp1Rr) {
        tp1 = roundToDigits(nearCeiling.price, spec.digits);
      }
    }
  }

  const riskReward = calculateSignalRiskReward({
    direction: finalAction,
    entryPrice,
    stopLoss,
    tp1,
    tp2,
    tp3,
    minRrConfig,
  });

  if (minRrConfig.enforceMinimumRr && !riskReward.meetsMinimumRr) {
    analysis.finalVerdict.action = 'WAIT';
    analysis.finalVerdict.confirmationsSufficient = false;
    analysis.finalVerdict.headline = `WAIT — Below minimum RR requirement (${formatRrRatio(minRrConfig.minTp1Rr)} / ${formatRrRatio(minRrConfig.minTp2Rr)} / ${formatRrRatio(minRrConfig.minTp3Rr)})`;
    analysis.finalVerdict.whatToWaitFor = riskReward.validationNotes.join(' ') || 'Wait for a setup where market structure supports the configured minimum Risk-to-Reward ratios.';
    if (analysis.multiTimeframeAlignment) {
      analysis.multiTimeframeAlignment.rejectionReasons.push(...riskReward.validationNotes);
    }
    return { analysis, createdSignal: null, emittedNotification: null, changed: true };
  }

  const zoneHalf = Math.max(0.5, round2((centralEval.analysis.m5.atr ?? 1.2) * 0.45));
  const entryZoneMin = entryPrice !== null ? roundToDigits(entryPrice - zoneHalf, spec.digits) : null;
  const entryZoneMax = entryPrice !== null ? roundToDigits(entryPrice + zoneHalf, spec.digits) : null;

  const conf = buildConfidenceBreakdown({
    emaAnalysis: centralEval.analysis,
    rsiM15: analysis.momentumAndVolatility.rsi14M15,
    signal: { ...centralEval.signal, action: finalAction, tp1, tp2, tp3, rrRatio: riskReward.plannedRr ?? centralEval.signal.rrRatio },
    targetDirection: finalAction,
    cfg,
  });

  const expiresAt = new Date(
    nowMs + Math.max(5, config.signalExpiryMinutes || cfg.signalExpiryMinutes || 15) * 60_000
  ).toISOString();

  const published = config.autoPublish;
  const guide = buildHowToTakeTradeGuide({
    instrument,
    direction: finalAction,
    entryPrice,
    entryZoneMin,
    entryZoneMax,
    stopLoss,
    tp1,
    tp2,
    tp3,
    rrRatio: riskReward.plannedRr,
    timeframe: config.defaultTimeframe || 'M5 / M15 / H1',
    rationale: centralEval.signal.reason,
    invalidationLevel: stopLoss,
    digits: spec.digits,
    contractSize: spec.contractSize,
  });

  const confidenceLevel = classifySignalConfidence({
    action: finalAction,
    strategyMode: activeMode,
    score: conf.score,
    smcConfirmed: centralEval.analysis.smc.bullishSetupPresent || centralEval.analysis.smc.bearishSetupPresent || Boolean(centralEval.analysis.m15Smc?.bullishSetupPresent || centralEval.analysis.m15Smc?.bearishSetupPresent),
    stochConfirmed: centralEval.analysis.m5.stochCross !== 'NONE',
    emaAligned:
      (finalAction === 'BUY' && analysis.emaAnalysis.h1.alignment === 'BULLISH_ALIGNED' && analysis.emaAnalysis.m15.alignment === 'BULLISH_ALIGNED') ||
      (finalAction === 'SELL' && analysis.emaAnalysis.h1.alignment === 'BEARISH_ALIGNED' && analysis.emaAnalysis.m15.alignment === 'BEARISH_ALIGNED'),
  });

  const newSig: CentralSignalRecord = {
    id: `csig-${nowMs}-${Math.random().toString(36).slice(2, 7)}`,
    setupKey,
    instrument,
    direction: finalAction,
    strategyMode: activeMode,
    confidenceLevel,
    currentPriceAtCreation: latestPrice !== null ? roundToDigits(latestPrice, spec.digits) : entryPrice,
    lastMonitoredPrice: latestPrice !== null ? roundToDigits(latestPrice, spec.digits) : entryPrice,
    lastMonitoredAt: latestPrice !== null ? nowIso : null,
    entryPrice,
    entryZoneMin,
    entryZoneMax,
    stopLoss,
    tp1,
    tp2,
    tp3,
    rrRatio: riskReward.plannedRr,
    riskReward,
    entryFilledPrice: null,
    exitPrice: null,
    timeframe: activeMode === 'EASY' || activeMode === 'BALANCED' ? 'M5' : (config.defaultTimeframe || 'M5 / M15 / H1'),
    generatedAt: nowIso,
    lusakaDate: clk.dateLusaka,
    lusakaTime: clk.timeLusaka,
    expiresAt,
    confidenceScore: conf.score,
    confidenceBreakdown: conf.items,
    confidenceDisclaimer:
      'Confidence classification reflects verified strategy confirmations only — NOT a guaranteed win probability.',
    marketTrend: centralEval.analysis.overallTrend,
    status: 'NEW',
    statusHistory: [
      {
        status: 'NEW',
        timestamp: nowIso,
        lusakaTime: clk.timeLusaka,
        price: entryPrice,
        note: `Central ${finalAction} signal generated in ${activeMode} mode${aiDecision.source === 'GEMINI_AI' ? ' + Gemini AI' : ''}. Risk ${riskReward.riskPoints?.toFixed(2) ?? '—'} pts · Planned RR TP1 ${formatRrRatio(riskReward.tp1Rr)} / TP2 ${formatRrRatio(riskReward.tp2Rr)} / TP3 ${formatRrRatio(riskReward.tp3Rr)}.`,
      },
    ],
    rationale:
      aiDecision.source === 'GEMINI_AI'
        ? `${aiDecision.summary}`
        : centralEval.signal.reason,
    invalidationLevel: stopLoss,
    invalidationReason: stopLoss !== null ? `Setup invalidated if ${instrument} hits $${stopLoss.toFixed(spec.digits)}.` : null,
    emaSummary: centralEval.signal.emaSummary || analysis.emaAnalysis.plainSummary,
    stochSummary: centralEval.signal.stochSummary || analysis.momentumAndVolatility.stochasticM5.note,
    rsi14: rsiM15,
    atr: centralEval.analysis.m15.atr ?? centralEval.analysis.m5.atr,
    smcSummary: centralEval.signal.smcSummary || analysis.marketStructure.plainSummary,
    aiVerdict: aiDecision,
    howToTakeTrade: guide,
    source: 'AI_STRATEGY',
    published,
    entryReachedAt: null,
    completedAt: null,
    tp1HitAt: null,
    tp2HitAt: null,
    tp3HitAt: null,
    slHitAt: null,
    closedOutcome: 'OPEN',
    achievedR: null,
    reviewReason: null,
    multiTimeframeAlignment: analysis.multiTimeframeAlignment,
    telegramDelivery: createEmptyChannelDeliveryState(),
    auditLog: [],
  };

  appendSignalAudit(newSig, {
    actor: 'System',
    action: published ? 'PUBLISHED' : 'CREATED',
    reason: published
      ? 'Signal automatically generated and published by central strategy engine.'
      : 'Signal generated as draft (auto-publish disabled).',
  }, nowMs);

  slice.centralSignals.unshift(newSig);
  if (slice.centralSignals.length > MAX_CENTRAL_SIGNALS) {
    slice.centralSignals.length = MAX_CENTRAL_SIGNALS;
  }

  let emittedNotification: CentralNotificationRecord | null = null;
  if (published) {
    enqueueSignalDeliveryEvent(newSig, 'CREATED', newSig.rationale, nowMs);
    emittedNotification = createCentralNotification({
      type: finalAction === 'BUY' ? 'NEW_BUY' : 'NEW_SELL',
      signalId: newSig.id,
      instrument: newSig.instrument,
      title: `New ${finalAction} Signal: ${newSig.instrument}`,
      message: `${finalAction} ${newSig.instrument} · Entry $${entryPrice?.toFixed(2) ?? '—'} (Zone $${entryZoneMin?.toFixed(2) ?? '—'}–$${entryZoneMax?.toFixed(2) ?? '—'}) · SL $${stopLoss?.toFixed(2) ?? '—'} · TP1 $${tp1?.toFixed(2) ?? '—'} · TP2 $${tp2?.toFixed(2) ?? '—'} · TP3 $${tp3?.toFixed(2) ?? '—'} · Confirmations ${conf.score}/100`,
      severity: finalAction === 'BUY' ? 'SUCCESS' : 'WARNING',
      nowMs,
    });
    slice.centralNotifications.unshift(emittedNotification);
    if (slice.centralNotifications.length > MAX_CENTRAL_NOTIFICATIONS) {
      slice.centralNotifications.length = MAX_CENTRAL_NOTIFICATIONS;
    }
  }

  return { analysis, createdSignal: newSig, emittedNotification, changed: true };
}

/**
 * Transparent, non-double-counted performance statistics derived strictly from real central signal records.
 * Each closed signal is counted ONCE using its final/highest confirmed outcome.
 */
export function getSignalPlannedRr(s: CentralSignalRecord): number | null {
  if (typeof s.riskReward?.plannedRr === 'number' && Number.isFinite(s.riskReward.plannedRr) && s.riskReward.plannedRr > 0) {
    return s.riskReward.plannedRr;
  }
  const calc = calculateSignalRiskReward({
    direction: s.direction,
    entryPrice: s.entryPrice,
    stopLoss: s.stopLoss,
    tp1: s.tp1,
    tp2: s.tp2,
    tp3: s.tp3,
  });
  if (calc.plannedRr !== null && calc.plannedRr > 0) return calc.plannedRr;
  if (typeof s.rrRatio === 'number' && Number.isFinite(s.rrRatio) && s.rrRatio > 0) return s.rrRatio;
  return null;
}

export function getSignalAchievedRr(s: CentralSignalRecord): { achieved: number | null; realized: number | null } {
  if (typeof s.riskReward?.achievedRr === 'number' && Number.isFinite(s.riskReward.achievedRr)) {
    return {
      achieved: s.riskReward.achievedRr,
      realized:
        typeof s.riskReward.realizedRr === 'number' && Number.isFinite(s.riskReward.realizedRr)
          ? s.riskReward.realizedRr
          : s.riskReward.achievedRr,
    };
  }
  if (typeof s.achievedR === 'number' && Number.isFinite(s.achievedR)) {
    return { achieved: s.achievedR, realized: s.achievedR };
  }
  if (typeof s.exitPrice === 'number' && Number.isFinite(s.exitPrice)) {
    const calc = calculateSignalRiskReward({
      direction: s.direction,
      entryPrice: s.entryPrice,
      stopLoss: s.stopLoss,
      tp1: s.tp1,
      tp2: s.tp2,
      tp3: s.tp3,
      actualEntryPrice: s.entryFilledPrice ?? s.entryPrice,
      actualExitPrice: s.exitPrice,
    });
    return { achieved: calc.achievedRr, realized: calc.realizedRr };
  }
  return { achieved: null, realized: null };
}

export function computeModePerformanceSummary(
  signals: CentralSignalRecord[],
  mode: StrategyMode
): ModePerformanceSummary {
  const rows = signals.filter(
    (s) =>
      s.published &&
      (s.direction === 'BUY' || s.direction === 'SELL') &&
      (s.strategyMode ?? 'STRICT') === mode
  );
  let winningSignals = 0;
  let losingSignals = 0;
  let breakevenSignals = 0;
  let pendingSignals = 0;
  let expiredSignals = 0;
  let cancelledSignals = 0;
  let tp1Hits = 0;
  let tp2Hits = 0;
  let tp3Hits = 0;
  let slHits = 0;
  const plannedRrs: number[] = [];
  const achievedRrs: number[] = [];
  const realizedRrs: number[] = [];

  for (const s of rows) {
    if (s.tp1HitAt) tp1Hits += 1;
    if (s.tp2HitAt) tp2Hits += 1;
    if (s.tp3HitAt) tp3Hits += 1;
    if (s.slHitAt) slHits += 1;

    const pRr = getSignalPlannedRr(s);
    if (pRr !== null) plannedRrs.push(pRr);

    let isCompleted = false;
    if (s.status === 'CANCELLED' || s.closedOutcome === 'CANCELLED') {
      cancelledSignals += 1;
    } else if (s.status === 'EXPIRED' || s.closedOutcome === 'EXPIRED') {
      expiredSignals += 1;
    } else if (s.closedOutcome === 'BREAKEVEN') {
      breakevenSignals += 1;
      isCompleted = true;
    } else if (
      s.tp3HitAt ||
      s.closedOutcome === 'WIN_TP3' ||
      s.tp2HitAt ||
      s.closedOutcome === 'WIN_TP2' ||
      s.tp1HitAt ||
      s.closedOutcome === 'WIN_TP1'
    ) {
      winningSignals += 1;
      isCompleted = true;
    } else if (s.status === 'STOP_LOSS_HIT' || s.closedOutcome === 'LOSS_SL') {
      losingSignals += 1;
      isCompleted = true;
    } else {
      pendingSignals += 1;
    }

    if (isCompleted) {
      const a = getSignalAchievedRr(s);
      if (a.achieved !== null) achievedRrs.push(a.achieved);
      if (a.realized !== null) realizedRrs.push(a.realized);
    }
  }

  const completedSignals = winningSignals + losingSignals + breakevenSignals;
  const decisive = winningSignals + losingSignals;
  const avg = (arr: number[]) => (arr.length > 0 ? round2(arr.reduce((a, b) => a + b, 0) / arr.length) : 0);
  const pctHit = (count: number) => (completedSignals > 0 ? round2((count / completedSignals) * 100) : 0);

  return {
    mode,
    totalSignals: rows.length,
    completedSignals,
    winningSignals,
    losingSignals,
    breakevenSignals,
    pendingSignals,
    expiredSignals,
    cancelledSignals,
    tp1Hits,
    tp2Hits,
    tp3Hits,
    slHits,
    tp1HitPct: pctHit(tp1Hits),
    tp2HitPct: pctHit(tp2Hits),
    tp3HitPct: pctHit(tp3Hits),
    averagePlannedRr: avg(plannedRrs),
    averageAchievedRr: avg(achievedRrs),
    averageRealizedRr: avg(realizedRrs),
    winRatePct: completedSignals > 0 ? round2((winningSignals / completedSignals) * 100) : 0,
    decisiveWinRatePct: decisive > 0 ? round2((winningSignals / decisive) * 100) : 0,
  };
}

export function computeCentralPerformanceStats(
  signals: CentralSignalRecord[]
): CentralPerformanceStats {
  const published = signals.filter((s) => s.published);
  const actionable = published.filter((s) => s.direction === 'BUY' || s.direction === 'SELL');

  let winningSignals = 0;
  let losingSignals = 0;
  let breakevenSignals = 0;
  let expiredSignals = 0;
  let cancelledSignals = 0;
  let activeOrPendingSignals = 0;
  let tp1Hits = 0;
  let tp2Hits = 0;
  let tp3Hits = 0;
  let slHits = 0;
  let highestTp1OnlyWins = 0;
  let highestTp2OnlyWins = 0;
  let highestTp3Wins = 0;
  const plannedRrValues: number[] = [];
  const achievedRrValues: number[] = [];
  const realizedRrValues: number[] = [];

  const instrumentMap = new Map<string, CentralSignalRecord[]>();
  const timeframeMap = new Map<string, CentralSignalRecord[]>();

  for (const s of actionable) {
    if (s.tp1HitAt) tp1Hits += 1;
    if (s.tp2HitAt) tp2Hits += 1;
    if (s.tp3HitAt) tp3Hits += 1;
    if (s.slHitAt) slHits += 1;
    const pRr = getSignalPlannedRr(s);
    if (pRr !== null) plannedRrValues.push(pRr);

    let isCompleted = false;
    if (s.status === 'CANCELLED' || s.closedOutcome === 'CANCELLED') {
      cancelledSignals += 1;
    } else if (s.status === 'EXPIRED' || s.closedOutcome === 'EXPIRED') {
      expiredSignals += 1;
    } else if (s.closedOutcome === 'BREAKEVEN') {
      breakevenSignals += 1;
      isCompleted = true;
    } else if (s.tp3HitAt || s.closedOutcome === 'WIN_TP3') {
      winningSignals += 1;
      highestTp3Wins += 1;
      isCompleted = true;
    } else if (s.tp2HitAt || s.closedOutcome === 'WIN_TP2') {
      winningSignals += 1;
      highestTp2OnlyWins += 1;
      isCompleted = true;
    } else if (s.tp1HitAt || s.closedOutcome === 'WIN_TP1') {
      winningSignals += 1;
      highestTp1OnlyWins += 1;
      isCompleted = true;
    } else if (s.status === 'STOP_LOSS_HIT' || s.closedOutcome === 'LOSS_SL') {
      losingSignals += 1;
      isCompleted = true;
    } else {
      activeOrPendingSignals += 1;
    }

    if (isCompleted) {
      const a = getSignalAchievedRr(s);
      if (a.achieved !== null) achievedRrValues.push(a.achieved);
      if (a.realized !== null) realizedRrValues.push(a.realized);
    }

    const instKey = s.instrument || 'XAUUSD';
    instrumentMap.set(instKey, [...(instrumentMap.get(instKey) ?? []), s]);
    const tfKey = s.timeframe || 'M5 / M15 / H1';
    timeframeMap.set(tfKey, [...(timeframeMap.get(tfKey) ?? []), s]);
  }

  const toBuckets = (map: Map<string, CentralSignalRecord[]>): CentralPerformanceBucket[] =>
    Array.from(map.entries()).map(([key, rows]) => {
      let wins = 0;
      let losses = 0;
      let breakevens = 0;
      let expired = 0;
      let cancelled = 0;
      let active = 0;
      const rrs: number[] = [];
      for (const r of rows) {
        const p = getSignalPlannedRr(r);
        if (p !== null) rrs.push(p);
        if (r.status === 'CANCELLED' || r.closedOutcome === 'CANCELLED') cancelled += 1;
        else if (r.status === 'EXPIRED' || r.closedOutcome === 'EXPIRED') expired += 1;
        else if (r.closedOutcome === 'BREAKEVEN') breakevens += 1;
        else if (r.tp1HitAt || r.tp2HitAt || r.tp3HitAt || r.closedOutcome === 'WIN_TP1' || r.closedOutcome === 'WIN_TP2' || r.closedOutcome === 'WIN_TP3') wins += 1;
        else if (r.status === 'STOP_LOSS_HIT' || r.closedOutcome === 'LOSS_SL') losses += 1;
        else active += 1;
      }
      const completed = wins + losses + breakevens;
      return {
        key,
        total: rows.length,
        wins,
        losses,
        expired,
        cancelled,
        active,
        winRatePct: completed > 0 ? round2((wins / completed) * 100) : 0,
        avgRr: rrs.length > 0 ? round2(rrs.reduce((a, b) => a + b, 0) / rrs.length) : 0,
      };
    });

  const completedSignals = winningSignals + losingSignals + breakevenSignals;
  const decisiveTotal = winningSignals + losingSignals;
  const avg = (arr: number[]) => (arr.length > 0 ? round2(arr.reduce((a, b) => a + b, 0) / arr.length) : 0);
  const pctHit = (count: number) => (completedSignals > 0 ? round2((count / completedSignals) * 100) : 0);
  const avgPlanned = avg(plannedRrValues);

  return {
    totalPublishedSignals: published.length,
    actionableSignals: actionable.length,
    completedSignals,
    winningSignals,
    losingSignals,
    breakevenSignals,
    expiredSignals,
    cancelledSignals,
    activeOrPendingSignals,
    tp1Hits,
    tp2Hits,
    tp3Hits,
    slHits,
    tp1HitPct: pctHit(tp1Hits),
    tp2HitPct: pctHit(tp2Hits),
    tp3HitPct: pctHit(tp3Hits),
    highestTp1OnlyWins,
    highestTp2OnlyWins,
    highestTp3Wins,
    winRatePct: completedSignals > 0 ? round2((winningSignals / completedSignals) * 100) : 0,
    decisiveWinRatePct: decisiveTotal > 0 ? round2((winningSignals / decisiveTotal) * 100) : 0,
    averageRr: avgPlanned,
    averagePlannedRr: avgPlanned,
    averageAchievedRr: avg(achievedRrValues),
    averageRealizedRr: avg(realizedRrValues),
    byInstrument: toBuckets(instrumentMap),
    byTimeframe: toBuckets(timeframeMap),
    byMode: {
      STRICT: computeModePerformanceSummary(signals, 'STRICT'),
      BALANCED: computeModePerformanceSummary(signals, 'BALANCED'),
      EASY: computeModePerformanceSummary(signals, 'EASY'),
    },
    methodologyNote:
      'Win rate = Winning completed signals ÷ Total completed signals (Wins + Losses + Breakeven) × 100. Decisive win rate excludes breakeven. Pending, expired, and cancelled signals are excluded from completed wins/losses. Planned and achieved RR are calculated strictly from verified price distances (never monetary account returns).',
  };
}

export function buildMonitoringState(params: {
  feedConnected: boolean;
  livePrice: number | null;
  lastTickAt: string | null;
  sourceLabel: string;
  feedState?: 'LIVE' | 'CACHED' | 'STALE' | 'OFFLINE' | 'MARKET_CLOSED';
  cachedPrice?: number | null;
  wsConnected?: boolean;
  lastCandleAt?: string | null;
  lastCheckedAt?: string | null;
  lastError?: string | null;
  reconnectAttempts?: number;
  symbol?: string;
}): CentralMonitoringState {
  const {
    feedConnected,
    livePrice,
    lastTickAt,
    sourceLabel,
    cachedPrice = null,
    wsConnected = false,
    lastCandleAt = null,
    lastCheckedAt = null,
    lastError = null,
    reconnectAttempts = 0,
    symbol = 'GOLD',
  } = params;

  const hasValidLive =
    feedConnected &&
    typeof livePrice === 'number' &&
    Number.isFinite(livePrice) &&
    livePrice > 0;
  const effectiveCached =
    typeof cachedPrice === 'number' && Number.isFinite(cachedPrice) && cachedPrice > 0
      ? round2(cachedPrice)
      : typeof livePrice === 'number' && Number.isFinite(livePrice) && livePrice > 0
        ? round2(livePrice)
        : null;

  const resolvedState: NonNullable<CentralMonitoringState['feedState']> = hasValidLive
    ? 'LIVE'
    : params.feedState ?? (effectiveCached !== null ? 'STALE' : 'OFFLINE');

  const statusMessage =
    resolvedState === 'LIVE' && hasValidLive
      ? `Live TickerAll ${symbol} monitoring active ($${livePrice.toFixed(2)}).`
      : resolvedState === 'MARKET_CLOSED'
        ? `TickerAll connected (market closed / holiday). Showing last confirmed ${symbol} quote${effectiveCached !== null ? ` ($${effectiveCached.toFixed(2)})` : ''}; TP/SL monitoring and new signals paused until live ticks resume.`
        : resolvedState === 'CACHED'
          ? `TickerAll connected — no new tick yet. Showing last TickerAll ${symbol} quote${effectiveCached !== null ? ` ($${effectiveCached.toFixed(2)})` : ''}; new signals paused until live updates resume.`
          : resolvedState === 'STALE'
            ? `TickerAll quote is stale — reconnecting. Last known ${symbol} price${effectiveCached !== null ? ` ($${effectiveCached.toFixed(2)})` : ''}; TP/SL monitoring paused.`
            : 'Price monitoring temporarily unavailable — TickerAll live feed offline. TP/SL hits will NOT be marked until live ticks resume.';

  return {
    feedConnected: hasValidLive,
    monitoringAvailable: hasValidLive,
    lastTickPrice: hasValidLive ? round2(livePrice) : effectiveCached,
    lastTickAt,
    sourceLabel,
    statusMessage,
    feedState: resolvedState,
    wsConnected,
    lastCandleAt,
    lastCheckedAt,
    lastError,
    reconnectAttempts,
    symbol,
  };
}
