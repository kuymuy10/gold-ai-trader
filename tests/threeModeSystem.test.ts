import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import type { CentralSignalRecord, M15Candle, ScheduledPerformanceReport } from '../src/types/connectivity.ts';
import { DEFAULT_STRATEGY_SETTINGS, getLusakaClock } from '../src/utils/strategyEngine.ts';
import { evaluateEmaStochasticProSignal, mergeEmaProConfig } from '../src/utils/emaStochasticPro.ts';
import { classifySignalConfidence } from '../src/utils/centralMarketAnalysis.ts';
import { DEFAULT_SYMBOL_SPEC } from '../src/utils/dynamicSpread.ts';
import {
  createDefaultCentralSignalConfig,
  createFreshDayLevels,
  getActiveStrategyMode,
  getCentralStoreSlice,
  getStrategyModeHistory,
  setActiveStrategyMode,
} from '../server/businessStore.ts';
import { computeCentralPerformanceStats } from '../server/centralSignalEngine.ts';
import { formatTelegramSignalMessage } from '../server/telegramChannelPublisher.ts';
import {
  buildScheduledReport,
  checkAndRunScheduledReports,
  formatTelegramPerformanceReport,
  getPreviousMonthRangeLusaka,
  getPreviousWeekRangeLusaka,
} from '../server/performanceReports.ts';

function makeCandle(
  idx: number,
  open: number,
  high: number,
  low: number,
  close: number,
  stepMs: number,
  baseMs: number
): M15Candle {
  const openTimeMs = baseMs + idx * stepMs;
  const clkOpen = getLusakaClock(openTimeMs);
  const clkClose = getLusakaClock(openTimeMs + stepMs);
  return {
    openTimeMs,
    openTimeLusaka: clkOpen.timeLusaka,
    closeTimeLusaka: clkClose.timeLusaka,
    open: Number(open.toFixed(2)),
    high: Number(high.toFixed(2)),
    low: Number(low.toFixed(2)),
    close: Number(close.toFixed(2)),
    ticksCount: 40,
    closed: true,
    source: 'tickerall',
  };
}

function buildTrendSeries(
  count: number,
  stepMs: number,
  startPrice: number,
  endAtUtcMs: number,
  slopePerBar = 0.55
): M15Candle[] {
  const out: M15Candle[] = [];
  const baseMs = endAtUtcMs - count * stepMs;
  let px = startPrice;
  for (let i = 0; i < count; i += 1) {
    const wave = Math.sin(i / 4) * 0.6;
    const o = px;
    const c = o + slopePerBar + wave * 0.25;
    out.push(makeCandle(i, o, Math.max(o, c) + 1.1, Math.min(o, c) - 1.1, c, stepMs, baseMs));
    px = c;
  }
  return out;
}

/**
 * Builds an M5 series with a clear bullish SMC displacement (break above swing high)
 * followed by a deep pullback into oversold Stochastic and bullish reversal candle.
 * When paired with a BEARISH H1/M15 trend, STRICT must reject (EMA disagreement),
 * whereas BALANCED and EASY are evaluated purely on SMC + Stochastic (not blocked by EMAs).
 */
function buildSmcBullPullbackOnBearHtf(endAtUtcMs: number): {
  h1: M15Candle[];
  m15: M15Candle[];
  m5: M15Candle[];
  lastClose: number;
} {
  const h1 = buildTrendSeries(220, 60 * 60_000, 2750, endAtUtcMs, -0.5);
  const m15 = buildTrendSeries(220, 15 * 60_000, 2680, endAtUtcMs, -0.35);

  const step = 5 * 60_000;
  const totalBars = 225;
  const baseMs = endAtUtcMs - totalBars * step;
  const m5: M15Candle[] = [];
  let px = 2620;
  // Downtrending base so EMA 9 < 21 < 50 < 200 on M5 as well
  for (let i = 0; i < 200; i += 1) {
    const o = px;
    const c = o - 0.15 + Math.sin(i / 5) * 0.35;
    m5.push(makeCandle(i, o, Math.max(o, c) + 0.8, Math.min(o, c) - 0.8, c, step, baseMs));
    px = c;
  }
  // Create a clear bullish BOS impulse (sweep low then rally above recent highs)
  const impulseOffsets = [-2.0, -3.0, +2.0, +3.5, +4.0, +3.0, +2.5, +2.0];
  impulseOffsets.forEach((d, k) => {
    const o = px;
    const c = o + d;
    m5.push(makeCandle(200 + k, o, Math.max(o, c) + 0.9, Math.min(o, c) - 0.9, c, step, baseMs));
    px = c;
  });
  // Pull back gently into FVG / discount area so Stochastic drops into oversold
  const pullOffsets = [-1.4, -1.8, -1.6, -1.5, -1.2, -1.0, -1.1, -0.8, -0.9, -0.6, -0.5, -0.4, -0.2];
  pullOffsets.forEach((d, k) => {
    const o = px;
    const c = o + d;
    m5.push(makeCandle(208 + k, o, Math.max(o, c) + 0.6, Math.min(o, c) - 0.6, c, step, baseMs));
    px = c;
  });
  // Final bullish confirmation candles
  const confirmOffsets = [+0.4, +0.9, +1.5, +1.8];
  confirmOffsets.forEach((d, k) => {
    const o = px;
    const c = o + d;
    m5.push(makeCandle(221 + k, o, Math.max(o, c) + 0.7, Math.min(o, c) - 0.5, c, step, baseMs));
    px = c;
  });

  return { h1, m15, m5, lastClose: px };
}

function makeClosedSignal(overrides: Partial<CentralSignalRecord> = {}): CentralSignalRecord {
  return {
    id: `sig-${Math.random().toString(36).slice(2, 8)}`,
    setupKey: `XAUUSD:BUY:${Math.random()}`,
    instrument: 'XAUUSD',
    direction: 'BUY',
    strategyMode: 'BALANCED',
    confidenceLevel: 'High confidence',
    currentPriceAtCreation: 2650,
    lastMonitoredPrice: 2670,
    lastMonitoredAt: '2026-12-28T10:30:00.000Z',
    entryPrice: 2650,
    entryZoneMin: 2648.5,
    entryZoneMax: 2651.5,
    stopLoss: 2640,
    tp1: 2660,
    tp2: 2670,
    tp3: 2680,
    rrRatio: 3.0,
    timeframe: 'M5',
    generatedAt: '2026-12-28T10:00:00.000Z',
    lusakaDate: '2026-12-28',
    lusakaTime: '12:00',
    expiresAt: '2026-12-28T14:00:00.000Z',
    confidenceScore: 80,
    confidenceBreakdown: [],
    confidenceDisclaimer: 'Confirmation count only.',
    marketTrend: 'BULLISH',
    status: 'TP3_HIT',
    statusHistory: [],
    rationale: 'SMC + Stochastic setup.',
    invalidationLevel: 2640,
    invalidationReason: 'Close below SL invalidates.',
    emaSummary: 'Supporting context',
    stochSummary: 'Oversold bullish cross',
    rsi14: 55,
    atr: 4.5,
    smcSummary: 'Bullish BOS + FVG',
    aiVerdict: {
      decision: 'APPROVED',
      confidencePct: 80,
      summary: 'Valid setup.',
      source: 'DETERMINISTIC_ENGINE',
      ruleAudit: [],
    },
    howToTakeTrade: {
      steps: [],
      chasingWarning: 'Do not chase.',
      lotSizeFormula: {
        exampleBalance: 500,
        exampleRiskPct: 1,
        exampleRiskUsd: 5,
        stopDistancePrice: 10,
        contractSize: 100,
        formulaText: 'risk / (SL * 100)',
        estimatedLot: 0.01,
      },
      glossary: [],
    },
    source: 'AI_STRATEGY',
    published: true,
    tp1HitAt: '2026-12-28T10:15:00.000Z',
    tp2HitAt: '2026-12-28T10:25:00.000Z',
    tp3HitAt: '2026-12-28T10:35:00.000Z',
    slHitAt: null,
    closedOutcome: 'WIN_TP3',
    achievedR: 3.0,
    ...overrides,
  };
}

describe('Three-Mode Strategy Configuration & Persistence', () => {
  it('defaults initial active strategy mode to BALANCED', () => {
    const cfg = createDefaultCentralSignalConfig();
    assert.equal(cfg.activeMode, 'BALANCED');
  });

  it('persists admin mode switches with immutable audit log and preserves historical signal modes', () => {
    const slice = getCentralStoreSlice();
    const prevMode = slice.centralSignalConfig.activeMode;
    const prevHistoryLen = slice.strategyModeHistory.length;
    const prevSignals = [...slice.centralSignals];

    const historicalSig = makeClosedSignal({ id: 'hist-strict-1', strategyMode: 'STRICT' });
    slice.centralSignals.push(historicalSig);

    try {
      // Ensure starting point is BALANCED
      if (getActiveStrategyMode() !== 'BALANCED') {
        setActiveStrategyMode({ newMode: 'BALANCED', changedBy: 'TestInit', nowMs: Date.UTC(2026, 11, 20, 8, 0, 0) });
      }
      const noOp = setActiveStrategyMode({ newMode: 'BALANCED', changedBy: 'Admin', nowMs: Date.UTC(2026, 11, 20, 8, 5, 0) });
      assert.equal(noOp.changed, false);

      const sw1 = setActiveStrategyMode({
        newMode: 'EASY',
        changedBy: 'Primary Admin',
        changedByEmail: 'admin@example.com',
        nowMs: Date.UTC(2026, 11, 20, 9, 0, 0),
      });
      assert.equal(sw1.changed, true);
      assert.equal(getActiveStrategyMode(), 'EASY');
      assert.ok(sw1.record);
      assert.equal(sw1.record!.previousMode, 'BALANCED');
      assert.equal(sw1.record!.newMode, 'EASY');
      assert.equal(sw1.record!.changedBy, 'Primary Admin');
      assert.equal(getStrategyModeHistory()[0].id, sw1.record!.id);

      // Historical signal keeps its original STRICT label
      const found = slice.centralSignals.find((s) => s.id === 'hist-strict-1');
      assert.equal(found?.strategyMode, 'STRICT');
    } finally {
      slice.centralSignalConfig.activeMode = prevMode;
      slice.strategyModeHistory.length = prevHistoryLen;
      slice.centralSignals.length = 0;
      slice.centralSignals.push(...prevSignals);
    }
  });
});

describe('Three-Mode Entry Qualification Rules', () => {
  it('enforces distinct EMA rules in STRICT vs BALANCED vs EASY while never allowing Stochastic alone', () => {
    const endMs = Date.UTC(2026, 10, 16, 13, 0, 0); // Monday 15:00 CAT
    const { h1, m15, m5, lastClose } = buildSmcBullPullbackOnBearHtf(endMs);
    const settings = {
      ...DEFAULT_STRATEGY_SETTINGS,
      strategyMode: 'EMA_STOCHASTIC_PRO' as const,
      emaPro: mergeEmaProConfig({ allowBuy: true, allowSell: true }),
    };

    const strictRes = evaluateEmaStochasticProSignal({
      h1Candles: h1,
      m15Candles: m15,
      m5Candles: m5,
      settings,
      levels: createFreshDayLevels('2026-11-16'),
      phase: 'LONDON_SESSION',
      latestPrice: lastClose,
      feedConnected: true,
      isWeekend: false,
      symbolSpec: DEFAULT_SYMBOL_SPEC,
      accountEquity: 1000,
      nowMs: endMs,
      strategyMode: 'STRICT',
    });

    // STRICT must never allow a counter-trend BUY against bearish H1/M15 EMAs
    assert.notEqual(strictRes.signal.action, 'BUY');

    const balancedRes = evaluateEmaStochasticProSignal({
      h1Candles: h1,
      m15Candles: m15,
      m5Candles: m5,
      settings,
      levels: createFreshDayLevels('2026-11-16'),
      phase: 'LONDON_SESSION',
      latestPrice: lastClose,
      feedConnected: true,
      isWeekend: false,
      symbolSpec: DEFAULT_SYMBOL_SPEC,
      accountEquity: 1000,
      nowMs: endMs,
      strategyMode: 'BALANCED',
    });

    const easyRes = evaluateEmaStochasticProSignal({
      h1Candles: h1,
      m15Candles: m15,
      m5Candles: m5,
      settings,
      levels: createFreshDayLevels('2026-11-16'),
      phase: 'LONDON_SESSION',
      latestPrice: lastClose,
      feedConnected: true,
      isWeekend: false,
      symbolSpec: DEFAULT_SYMBOL_SPEC,
      accountEquity: 1000,
      nowMs: endMs,
      strategyMode: 'EASY',
    });

    // BALANCED & EASY reasons must never reject solely for EMA alignment
    if (balancedRes.signal.action === 'WAIT') {
      assert.ok(!/EMA 9\/21\/50\/200 alignment|MTF trend disagreement/i.test(balancedRes.signal.reason || ''));
    }
    if (easyRes.signal.action === 'WAIT') {
      assert.ok(
        !/EMA 9\/21\/50\/200 alignment|MTF trend disagreement/i.test(easyRes.signal.reason || '') &&
          /SMC and Stochastic|EASY/i.test(easyRes.signal.reason || '')
      );
    }

    // Stochastic alone with flat/zero-SMC candles MUST return WAIT even in EASY mode
    const flatBaseMs = endMs - 60 * 5 * 60_000;
    const flatM5: M15Candle[] = [];
    for (let i = 0; i < 60; i += 1) {
      const drop = i >= 45 && i < 57 ? -0.2 : i >= 57 ? 0.3 : 0;
      const o = 2650 + (i >= 45 ? (i - 45) * drop : 0);
      flatM5.push(makeCandle(i, o, o + 0.05, o - 0.05, o + drop, 5 * 60_000, flatBaseMs));
    }
    const flatEasy = evaluateEmaStochasticProSignal({
      h1Candles: h1,
      m15Candles: m15,
      m5Candles: flatM5,
      settings,
      levels: createFreshDayLevels('2026-11-16'),
      phase: 'LONDON_SESSION',
      latestPrice: flatM5[flatM5.length - 1].close,
      feedConnected: true,
      isWeekend: false,
      symbolSpec: DEFAULT_SYMBOL_SPEC,
      accountEquity: 1000,
      nowMs: endMs,
      strategyMode: 'EASY',
    });
    assert.equal(flatEasy.signal.action, 'WAIT');
  });

  it('classifies confidence levels accurately across valid and WAIT states', () => {
    assert.equal(
      classifySignalConfidence({
        action: 'WAIT',
        strategyMode: 'BALANCED',
        score: 30,
        smcConfirmed: false,
        stochConfirmed: false,
        emaAligned: false,
      }),
      'No valid signal'
    );
    assert.equal(
      classifySignalConfidence({
        action: 'WAIT',
        strategyMode: 'BALANCED',
        score: 55,
        smcConfirmed: true,
        stochConfirmed: true,
        emaAligned: false,
      }),
      'Developing setup'
    );
    assert.equal(
      classifySignalConfidence({
        action: 'BUY',
        strategyMode: 'BALANCED',
        score: 82,
        smcConfirmed: true,
        stochConfirmed: true,
        emaAligned: true,
      }),
      'High confidence'
    );
    assert.equal(
      classifySignalConfidence({
        action: 'BUY',
        strategyMode: 'BALANCED',
        score: 70,
        smcConfirmed: true,
        stochConfirmed: true,
        emaAligned: false,
      }),
      'Moderate confidence'
    );
    assert.equal(
      classifySignalConfidence({
        action: 'BUY',
        strategyMode: 'EASY',
        score: 80,
        smcConfirmed: true,
        stochConfirmed: true,
        emaAligned: false,
      }),
      'High confidence'
    );
  });
});

describe('Clean Telegram Signal Format', () => {
  it('prints exact simple format with mode label and no SMC/EMA explanations', () => {
    const sig = makeClosedSignal({
      id: 'SIG-123',
      strategyMode: 'EASY',
      direction: 'SELL',
      instrument: 'XAUUSD',
      entryPrice: 2655.4,
      stopLoss: 2662.1,
      tp1: 2648.0,
      tp2: 2641.0,
      tp3: 2634.0,
      timeframe: 'M5',
    });
    const msg = formatTelegramSignalMessage(sig, 'CREATED');
    assert.equal(
      msg,
      [
        'GOLD AI TRADER',
        '',
        '🔴 SELL XAUUSD',
        '',
        '📍 ENTRY: 2655.40',
        '🛑 SL: 2662.10',
        '',
        '🎯 TP1: 2648.00 | RR 1:1.1',
        '🎯 TP2: 2641.00 | RR 1:2.15',
        '🎯 TP3: 2634.00 | RR 1:3.19',
        '',
        '⚖️ RISK: 6.70 points',
        '',
        'MODE: EASY',
        'TIMEFRAME: M5',
        'SIGNAL ID: SIG-123',
        '',
        'STATUS: 🟢 ACTIVE',
      ].join('\n')
    );
  });
});

describe('Performance Metrics & Zambia-Timezone Scheduled Reports', () => {
  it('computes winRatePct = wins / (wins + losses + breakevens) * 100 and excludes pending/expired/cancelled', () => {
    const signals: CentralSignalRecord[] = [
      makeClosedSignal({ id: 'w1', strategyMode: 'BALANCED', closedOutcome: 'WIN_TP3', status: 'TP3_HIT', tp1HitAt: '2026-12-28T10:00Z', tp2HitAt: '2026-12-28T10:05Z', tp3HitAt: '2026-12-28T10:10Z' }),
      makeClosedSignal({ id: 'w2', strategyMode: 'STRICT', closedOutcome: 'WIN_TP1', status: 'TP1_HIT', tp1HitAt: '2026-12-28T10:00Z', tp2HitAt: null, tp3HitAt: null }),
      makeClosedSignal({ id: 'l1', strategyMode: 'EASY', closedOutcome: 'LOSS_SL', status: 'STOP_LOSS_HIT', tp1HitAt: null, tp2HitAt: null, tp3HitAt: null, slHitAt: '2026-12-28T10:20Z' }),
      makeClosedSignal({ id: 'be1', strategyMode: 'BALANCED', closedOutcome: 'BREAKEVEN', status: 'STOP_LOSS_HIT', tp1HitAt: null, tp2HitAt: null, tp3HitAt: null, slHitAt: '2026-12-28T10:25Z' }),
      makeClosedSignal({ id: 'p1', strategyMode: 'EASY', closedOutcome: null, status: 'ACTIVE', tp1HitAt: null, tp2HitAt: null, tp3HitAt: null }),
      makeClosedSignal({ id: 'ex1', strategyMode: 'STRICT', closedOutcome: null, status: 'EXPIRED', tp1HitAt: null, tp2HitAt: null, tp3HitAt: null }),
      makeClosedSignal({ id: 'c1', strategyMode: 'BALANCED', closedOutcome: null, status: 'CANCELLED', tp1HitAt: null, tp2HitAt: null, tp3HitAt: null }),
    ];

    const stats = computeCentralPerformanceStats(signals);
    assert.equal(stats.winningSignals, 2);
    assert.equal(stats.losingSignals, 1);
    assert.equal(stats.breakevenSignals, 1);
    assert.equal(stats.completedSignals, 4);
    assert.equal(stats.winRatePct, 50); // 2 / 4 * 100
    assert.equal(stats.decisiveWinRatePct, 66.67); // 2 / 3 * 100
    assert.equal(stats.byMode?.STRICT.winningSignals, 1);
    assert.equal(stats.byMode?.BALANCED.winningSignals, 1);
    assert.equal(stats.byMode?.BALANCED.breakevenSignals, 1);
    assert.equal(stats.byMode?.EASY.losingSignals, 1);
  });

  it('triggers daily (23:55 CAT), weekly (Mon 08:00 CAT), and monthly (1st 08:00 CAT) reports once without duplicates', async () => {
    const reports: ScheduledPerformanceReport[] = [];
    const sentTexts: string[] = [];
    const mockSend = async (text: string) => {
      sentTexts.push(text);
      return { ok: true, messageId: String(sentTexts.length), error: null };
    };

    // Signals spanning Nov 2026, Dec 2026, and Jan 1 2027
    const signals: CentralSignalRecord[] = [
      makeClosedSignal({ id: 'nov-1', lusakaDate: '2026-11-15', strategyMode: 'STRICT', closedOutcome: 'LOSS_SL', status: 'STOP_LOSS_HIT', tp1HitAt: null, tp2HitAt: null, tp3HitAt: null, slHitAt: '2026-11-15T10:00Z' }),
      makeClosedSignal({ id: 'dec-1', lusakaDate: '2026-12-28', strategyMode: 'BALANCED', closedOutcome: 'WIN_TP2', status: 'TP2_HIT', tp3HitAt: null }),
      makeClosedSignal({ id: 'dec-2', lusakaDate: '2026-12-30', strategyMode: 'EASY', closedOutcome: 'WIN_TP3', status: 'TP3_HIT' }),
    ];

    // 1) Before 23:55 CAT (21:50 UTC = 23:50 CAT) -> no daily report yet
    const beforeDaily = await checkAndRunScheduledReports({
      signals,
      reports,
      nowMs: Date.UTC(2026, 11, 30, 21, 50, 0),
      sendTelegram: mockSend,
    });
    assert.equal(beforeDaily.generated.length, 0);

    // 2) At 23:55 CAT (21:55 UTC) -> daily report generated & sent
    const atDaily = await checkAndRunScheduledReports({
      signals,
      reports,
      nowMs: Date.UTC(2026, 11, 30, 21, 55, 0),
      sendTelegram: mockSend,
    });
    assert.equal(atDaily.generated.length, 1);
    assert.equal(atDaily.generated[0].period, 'DAILY');
    assert.match(sentTexts[0], /DAILY PERFORMANCE REPORT/);
    assert.match(sentTexts[0], /MODE PERFORMANCE:/);
    assert.match(sentTexts[0], /STRICT:/);
    assert.match(sentTexts[0], /BALANCED:/);
    assert.match(sentTexts[0], /EASY:/);

    // Duplicate call 2 min later -> zero new reports
    const dupDaily = await checkAndRunScheduledReports({
      signals,
      reports,
      nowMs: Date.UTC(2026, 11, 30, 21, 57, 0),
      sendTelegram: mockSend,
    });
    assert.equal(dupDaily.generated.length, 0);

    // 3) Verify weekly range math (Monday 2027-01-04 -> previous Mon 2026-12-28 to Sun 2027-01-03)
    const prevWeek = getPreviousWeekRangeLusaka('2027-01-04');
    assert.equal(prevWeek.startDate, '2026-12-28');
    assert.equal(prevWeek.endDate, '2027-01-03');

    const atWeekly = await checkAndRunScheduledReports({
      signals,
      reports,
      nowMs: Date.UTC(2027, 0, 4, 6, 0, 0), // Mon 08:00 CAT
      sendTelegram: mockSend,
    });
    assert.ok(atWeekly.generated.some((r) => r.period === 'WEEKLY'));

    // 4) Monthly report on 1st of month at 08:00 CAT (2027-01-01 06:00 UTC) with MoM comparison
    const prevMonth = getPreviousMonthRangeLusaka('2027-01-01');
    assert.equal(prevMonth.startDate, '2026-12-01');
    assert.equal(prevMonth.endDate, '2026-12-31');

    const atMonthly = await checkAndRunScheduledReports({
      signals,
      reports,
      nowMs: Date.UTC(2027, 0, 1, 6, 0, 0), // Fri Jan 1 2027 08:00 CAT
      sendTelegram: mockSend,
    });
    const monthlyRpt = atMonthly.generated.find((r) => r.period === 'MONTHLY');
    assert.ok(monthlyRpt);
    assert.equal(monthlyRpt!.totalSignals, 2);
    assert.equal(monthlyRpt!.winRatePct, 100);
    assert.ok(monthlyRpt!.previousMonthComparison);
    assert.equal(monthlyRpt!.previousMonthComparison!.previousWinRatePct, 0);
    assert.equal(monthlyRpt!.previousMonthComparison!.winRateDeltaPct, 100);

    const monthlyText = formatTelegramPerformanceReport(monthlyRpt!);
    assert.match(monthlyText, /MONTHLY PERFORMANCE REPORT/);
    assert.match(monthlyText, /PREVIOUS MONTH \(November 2026\):/);

    // Manual snapshot formatting smoke check
    const adHoc = buildScheduledReport({
      period: 'DAILY',
      signals,
      startDateLusaka: '2026-12-30',
      endDateLusaka: '2026-12-30',
      periodKey: 'CHECK',
      periodLabel: '2026-12-30',
    });
    assert.equal(adHoc.winningSignals, 1);
  });
});
