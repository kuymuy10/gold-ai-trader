import assert from 'node:assert/strict';
import {
  computeCentralPerformanceStats,
  createCentralNotification,
  monitorCentralSignalsWithLivePrice,
} from '../server/centralSignalEngine.ts';
import {
  buildComprehensiveMarketAnalysis,
  buildHowToTakeTradeGuide,
  calculateRSI,
} from '../src/utils/centralMarketAnalysis.ts';
import { evaluateEmaStochasticProSignal } from '../src/utils/emaStochasticPro.ts';
import { createFreshDayLevels } from '../server/businessStore.ts';
import { DEFAULT_STRATEGY_SETTINGS } from '../src/utils/strategyEngine.ts';
import type {
  CentralNotificationRecord,
  CentralSignalRecord,
  M15Candle,
} from '../src/types/connectivity.ts';

function makeCandles(count: number, startPrice = 2700, step = 0.5): M15Candle[] {
  const baseMs = Date.UTC(2026, 11, 20, 8, 0, 0);
  const out: M15Candle[] = [];
  let price = startPrice;
  for (let i = 0; i < count; i += 1) {
    const open = price;
    const close = price + step;
    out.push({
      openTimeMs: baseMs + i * 15 * 60_000,
      openTimeLusaka: `10:${String(i % 60).padStart(2, '0')}`,
      closeTimeLusaka: `10:${String((i + 15) % 60).padStart(2, '0')}`,
      open,
      high: Math.max(open, close) + 0.8,
      low: Math.min(open, close) - 0.8,
      close,
      ticksCount: 100,
      closed: true,
      source: 'tickerall',
    });
    price = close;
  }
  return out;
}

function makeSampleSignal(overrides: Partial<CentralSignalRecord> = {}): CentralSignalRecord {
  const baseIso = '2026-12-20T10:00:00.000Z';
  return {
    id: 'csig-1',
    setupKey: 'XAUUSD:BUY:1797760800000',
    instrument: 'XAUUSD',
    direction: 'BUY',
    currentPriceAtCreation: 2700,
    lastMonitoredPrice: 2700,
    lastMonitoredAt: baseIso,
    entryPrice: 2700,
    entryZoneMin: 2699,
    entryZoneMax: 2701,
    stopLoss: 2695,
    tp1: 2705,
    tp2: 2710,
    tp3: 2715,
    rrRatio: 3,
    timeframe: 'M5 / M15 / H1',
    generatedAt: baseIso,
    lusakaDate: '2026-12-20',
    lusakaTime: '12:00:00',
    expiresAt: '2026-12-20T10:15:00.000Z',
    confidenceScore: 80,
    confidenceBreakdown: [],
    confidenceDisclaimer: 'Not a guarantee of future performance.',
    marketTrend: 'BULLISH',
    status: 'NEW',
    statusHistory: [
      { status: 'NEW', timestamp: baseIso, lusakaTime: '12:00:00', price: 2700, note: 'Published' },
    ],
    rationale: 'Test central BUY setup',
    invalidationLevel: 2695,
    invalidationReason: 'Close below SL',
    emaSummary: 'Aligned bullish',
    stochSummary: 'Bullish cross',
    rsi14: 58,
    atr: 3.5,
    smcSummary: 'BOS + OB',
    aiVerdict: {
      decision: 'APPROVED',
      confidencePct: 80,
      summary: 'Confirmed',
      source: 'DETERMINISTIC_ENGINE',
      ruleAudit: [],
    },
    howToTakeTrade: buildHowToTakeTradeGuide({
      instrument: 'XAUUSD',
      direction: 'BUY',
      entryPrice: 2700,
      entryZoneMin: 2699,
      entryZoneMax: 2701,
      stopLoss: 2695,
      tp1: 2705,
      tp2: 2710,
      tp3: 2715,
      rrRatio: 3,
      timeframe: 'M5 / M15 / H1',
      rationale: 'Test central BUY setup',
      invalidationLevel: 2695,
      contractSize: 100,
    }),
    source: 'AI_STRATEGY',
    published: true,
    tp1HitAt: null,
    tp2HitAt: null,
    tp3HitAt: null,
    slHitAt: null,
    closedOutcome: 'OPEN',
    achievedR: null,
    ...overrides,
  };
}

let passed = 0;
let failed = 0;

function test(name: string, fn: () => void) {
  try {
    fn();
    passed += 1;
    console.log(`PASS: ${name}`);
  } catch (err) {
    failed += 1;
    console.error(`FAIL: ${name}`);
    console.error(err);
  }
}

test('1. calculateRSI returns null when insufficient candles exist (no invented RSI)', () => {
  const short = makeCandles(10);
  const res = calculateRSI(short, 14);
  assert.equal(res.current, null);

  const enough = makeCandles(40, 2700, 1.0);
  const res2 = calculateRSI(enough, 14);
  assert.ok(typeof res2.current === 'number' && res2.current >= 0 && res2.current <= 100);
});

test('2. buildComprehensiveMarketAnalysis marks dataAvailable=false when candles insufficient', () => {
  const levels = createFreshDayLevels('2026-12-20');
  const shortM15 = makeCandles(5);
  const evalRes = evaluateEmaStochasticProSignal({
    settings: DEFAULT_STRATEGY_SETTINGS,
    levels,
    phase: 'LONDON_SESSION',
    accountEquity: 1000,
    m15Candles: shortM15,
    m5Candles: [],
    h1Candles: [],
    m1Candles: [],
    latestPrice: null,
    spreadPips: null,
    hasTwoSidedQuote: false,
    nowMs: Date.UTC(2026, 11, 20, 10, 0, 0),
  });
  const snap = buildComprehensiveMarketAnalysis({
    instrument: 'XAUUSD',
    h1Candles: [],
    m15Candles: shortM15,
    m5Candles: [],
    emaAnalysis: evalRes.analysis,
    signal: evalRes.signal,
    settings: DEFAULT_STRATEGY_SETTINGS,
    levels,
    phase: 'LONDON_SESSION',
    latestPrice: null,
    feedConnected: false,
    isWeekend: false,
    dataSourceLabel: 'TickerAll',
  });
  assert.equal(snap.dataAvailable, false);
  assert.equal(snap.emaAnalysis.h1.available, false);
  assert.equal(snap.marketStructure.available, false);
  assert.equal(snap.finalVerdict.action, 'WAIT');
});

test('3. monitorCentralSignalsWithLivePrice does NOT mark TP/SL hit when feed is offline', () => {
  const signals = [makeSampleSignal()];
  const notifications: CentralNotificationRecord[] = [];
  const res = monitorCentralSignalsWithLivePrice({
    signals,
    notifications,
    livePrice: 2720, // well above TP3
    feedConnected: false,
    nowMs: Date.parse('2026-12-20T10:02:00.000Z'),
  });
  assert.equal(res.changed, false);
  assert.equal(res.emittedNotifications.length, 0);
  assert.equal(signals[0].status, 'NEW');
  assert.equal(notifications.length, 0);
});

test('4. Live price transitions update ENTRY_REACHED -> TP1 -> TP2 -> TP3 and emit central notifications', () => {
  const signals = [makeSampleSignal()];
  const notifications: CentralNotificationRecord[] = [];

  monitorCentralSignalsWithLivePrice({
    signals,
    notifications,
    livePrice: 2700,
    feedConnected: true,
    nowMs: Date.parse('2026-12-20T10:01:00.000Z'),
  });
  assert.equal(signals[0].status, 'ENTRY_REACHED');

  monitorCentralSignalsWithLivePrice({
    signals,
    notifications,
    livePrice: 2706,
    feedConnected: true,
    nowMs: Date.parse('2026-12-20T10:03:00.000Z'),
  });
  assert.equal(signals[0].status, 'TP1_HIT');

  monitorCentralSignalsWithLivePrice({
    signals,
    notifications,
    livePrice: 2711,
    feedConnected: true,
    nowMs: Date.parse('2026-12-20T10:05:00.000Z'),
  });
  assert.equal(signals[0].status, 'TP2_HIT');

  monitorCentralSignalsWithLivePrice({
    signals,
    notifications,
    livePrice: 2716,
    feedConnected: true,
    nowMs: Date.parse('2026-12-20T10:07:00.000Z'),
  });
  assert.equal(signals[0].status, 'TP3_HIT');
  assert.equal(signals[0].closedOutcome, 'WIN_TP3');
  assert.ok(notifications.some((n) => n.type === 'ENTRY_REACHED'));
  assert.ok(notifications.some((n) => n.type === 'TP1_HIT'));
  assert.ok(notifications.some((n) => n.type === 'TP2_HIT'));
  assert.ok(notifications.some((n) => n.type === 'TP3_HIT'));
});

test('5. Live price expiry marks EXPIRED only when signal never reached entry before expiry', () => {
  const signals = [makeSampleSignal()];
  const notifications: CentralNotificationRecord[] = [];
  monitorCentralSignalsWithLivePrice({
    signals,
    notifications,
    livePrice: 2703, // never touched zone 2699-2701
    feedConnected: true,
    nowMs: Date.parse('2026-12-20T10:20:00.000Z'), // past expiry 10:15
  });
  assert.equal(signals[0].status, 'EXPIRED');
  assert.equal(signals[0].closedOutcome, 'EXPIRED');
});

test('6. computeCentralPerformanceStats distinguishes outcomes with zero double counting', () => {
  const sTp3 = makeSampleSignal({
    id: 's-tp3',
    status: 'TP3_HIT',
    tp1HitAt: '2026-12-20T10:02:00.000Z',
    tp2HitAt: '2026-12-20T10:03:00.000Z',
    tp3HitAt: '2026-12-20T10:04:00.000Z',
    closedOutcome: 'WIN_TP3',
  });
  const sTp1 = makeSampleSignal({
    id: 's-tp1',
    status: 'TP1_HIT',
    tp1HitAt: '2026-12-20T10:02:00.000Z',
    closedOutcome: 'WIN_TP1',
  });
  const sSl = makeSampleSignal({
    id: 's-sl',
    status: 'STOP_LOSS_HIT',
    slHitAt: '2026-12-20T10:05:00.000Z',
    closedOutcome: 'LOSS_SL',
  });
  const sExp = makeSampleSignal({
    id: 's-exp',
    status: 'EXPIRED',
    closedOutcome: 'EXPIRED',
  });
  const sCanc = makeSampleSignal({
    id: 's-canc',
    status: 'CANCELLED',
    closedOutcome: 'CANCELLED',
  });

  const stats = computeCentralPerformanceStats([sTp3, sTp1, sSl, sExp, sCanc]);
  assert.equal(stats.totalPublishedSignals, 5);
  assert.equal(stats.winningSignals, 2); // sTp3 + sTp1 (NOT double counted!)
  assert.equal(stats.losingSignals, 1);
  assert.equal(stats.highestTp3Wins, 1);
  assert.equal(stats.highestTp1OnlyWins, 1);
  assert.equal(stats.expiredSignals, 1);
  assert.equal(stats.cancelledSignals, 1);
  assert.equal(Number(stats.winRatePct.toFixed(1)), 66.7);
});

test('7. Central notification helper builds uniform broadcast payloads', () => {
  const notif = createCentralNotification({
    type: 'ADMIN_ANNOUNCEMENT',
    signalId: null,
    instrument: 'XAUUSD',
    title: 'Session Notice',
    message: 'London session news window active',
    severity: 'INFO',
  });
  assert.equal(notif.type, 'ADMIN_ANNOUNCEMENT');
  assert.equal(notif.instrument, 'XAUUSD');
  assert.ok(notif.id.length > 0);
});

console.log(`\nCentral Signal Engine Tests Summary: ${passed} passed, ${failed} failed`);
if (failed > 0) process.exit(1);
