import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import type {
  CentralEmaTimeframeAnalysis,
  CentralSignalRecord,
  EmaStochasticProSnapshot,
  M15Candle,
  SmcAnalysis,
  TradeSignal,
} from '../src/types/connectivity.ts';
import { analyzeSmc } from '../src/utils/emaStochasticPro.ts';
import { buildMultiTimeframeAlignment } from '../src/utils/centralMarketAnalysis.ts';
import { formatTelegramSignalMessage } from '../server/telegramChannelPublisher.ts';

function makeCandle(
  idx: number,
  open: number,
  high: number,
  low: number,
  close: number,
  closed = true
): M15Candle {
  const openTimeMs = 1_760_000_000_000 + idx * 15 * 60_000;
  const hh = String(Math.floor(idx / 4) % 24).padStart(2, '0');
  const mm = String((idx % 4) * 15).padStart(2, '0');
  return {
    openTimeMs,
    openTimeLusaka: `${hh}:${mm}`,
    closeTimeLusaka: `${hh}:${mm}`,
    open,
    high,
    low,
    close,
    ticksCount: 100,
    closed,
    source: 'tickerall',
  };
}

function makeEmaTf(
  timeframe: 'H1' | 'M15',
  available: boolean,
  alignment: CentralEmaTimeframeAnalysis['alignment']
): CentralEmaTimeframeAnalysis {
  return {
    timeframe,
    barsCount: available ? 80 : 0,
    available,
    emas: [],
    alignment,
    recentCrossover: 'NONE',
    smcAgreement: 'NEUTRAL',
    summary: `${timeframe} ${alignment}`,
  };
}

function makeEmaSnapshot(overrides: Partial<{
  h1Bias: EmaStochasticProSnapshot['h1']['emaBias'];
  m15Bias: EmaStochasticProSnapshot['m15']['emaBias'];
  m5Bars: number;
  pullbackToEma: EmaStochasticProSnapshot['pullbackToEma'];
  confirmationCandle: EmaStochasticProSnapshot['confirmationCandle'];
  m5StochCross: EmaStochasticProSnapshot['m5']['stochCross'];
}>): EmaStochasticProSnapshot {
  const tfBase = (
    timeframe: 'H1' | 'M15' | 'M5' | 'M1',
    barsCount: number,
    emaBias: EmaStochasticProSnapshot['h1']['emaBias'],
    stochCross: EmaStochasticProSnapshot['m5']['stochCross'] = 'NONE'
  ): EmaStochasticProSnapshot['h1'] => ({
    timeframe,
    barsCount,
    lastClose: 2650,
    ema9: 2651,
    ema21: 2650,
    ema50: 2648,
    ema200: 2640,
    emaBias,
    isCompressedOrChoppy: false,
    stochK: 45,
    stochD: 40,
    stochCross,
    stochZone: 'NEUTRAL',
    atr: 4.5,
  });

  return {
    h1: tfBase('H1', 80, overrides.h1Bias ?? 'BULLISH'),
    m15: tfBase('M15', 80, overrides.m15Bias ?? 'BULLISH'),
    m5: tfBase('M5', overrides.m5Bars ?? 80, overrides.m15Bias ?? 'BULLISH', overrides.m5StochCross ?? 'NONE'),
    m1: tfBase('M1', 80, overrides.m15Bias ?? 'BULLISH'),
    smc: makeSmc({}),
    overallTrend: overrides.h1Bias === 'BEARISH' ? 'BEARISH' : 'BULLISH',
    marketCondition: 'TRENDING',
    spreadPips: 15,
    spreadAllowed: true,
    atrPips: 45,
    pullbackToEma: overrides.pullbackToEma ?? 'NONE',
    confirmationCandle: overrides.confirmationCandle ?? 'NONE',
    signalExpiresAt: null,
    newsFeedStatus: 'NEWS_DATA_UNAVAILABLE',
  };
}

function makeSmc(overrides: Partial<SmcAnalysis>): SmcAnalysis {
  return {
    trendStructure: 'BULLISH',
    lastBos: null,
    lastChoch: null,
    lastSweep: null,
    equalHighs: [],
    equalLows: [],
    swingHighs: [],
    swingLows: [],
    activeBullishObs: [],
    activeBearishObs: [],
    allBullishObs: [],
    allBearishObs: [],
    activeBullishFvgs: [],
    activeBearishFvgs: [],
    allBullishFvgs: [],
    allBearishFvgs: [],
    dealingRangeHigh: 2660,
    dealingRangeLow: 2640,
    equilibriumPrice: 2650,
    priceZone: 'DISCOUNT',
    bullishSetupPresent: false,
    bearishSetupPresent: false,
    evidenceSummary: [],
    ...overrides,
  };
}

function makeSignal(action: TradeSignal['action'], blockReason?: string): TradeSignal {
  return {
    id: 'sig-test-mtf',
    timestamp: '2026-12-28T12:00:00.000Z',
    lusakaTime: '14:00',
    strategy: 'LONDON_SESSION',
    strategyModule: 'EMA_STOCHASTIC_PRO',
    action,
    symbol: 'XAUUSD',
    entry: action === 'WAIT' ? null : 2650,
    stop: action === 'WAIT' ? null : 2642,
    tp1: action === 'WAIT' ? null : 2662,
    tp2: action === 'WAIT' ? null : 2670,
    tp3: null,
    target: action === 'WAIT' ? null : 2670,
    rrRatio: action === 'WAIT' ? 0 : 2.5,
    netRrRatio: action === 'WAIT' ? 0 : 2.5,
    riskDollars: 10,
    suggestedLots: 0.01,
    reason: '',
    blockReason: blockReason ?? null,
    smcSummary: '',
    emaSummary: '',
    stochSummary: '',
    conditions: [],
  };
}

describe('Multi-Timeframe Analysis Optimization', () => {
  it('distinguishes FRESH, MITIGATED, and INVALIDATED order blocks strictly on closed candles', () => {
    const candles: M15Candle[] = [];
    // Build baseline range & swing high around bar 5 (high=2610)
    const lows  = [2600, 2601, 2602, 2601, 2602, 2603, 2602, 2601, 2600, 2599, 2601, 2602];
    const highs = [2604, 2605, 2606, 2607, 2608, 2610, 2608, 2606, 2605, 2604, 2605, 2606];
    for (let i = 0; i < lows.length; i += 1) {
      candles.push(makeCandle(i, lows[i] + 1, highs[i], lows[i], highs[i] - 1));
    }
    // Bar 12: bearish candle before bullish BOS (becomes bullish OB: low=2602, high=2606)
    candles.push(makeCandle(12, 2605.5, 2606, 2602, 2602.5));
    // Bar 13: displacement bullish close breaking above swing high 2610
    candles.push(makeCandle(13, 2603, 2614, 2603, 2613));
    // Padding bars staying strictly above OB high (2606) so OB stays FRESH
    for (let i = 14; i < 32; i += 1) {
      candles.push(makeCandle(i, 2612, 2615, 2610, 2614));
    }
    // Unclosed candle trying to invalidate the OB should be ignored completely
    const unclosedTest = [...candles, makeCandle(32, 2610, 2610, 2590, 2591, false)];
    const freshResult = analyzeSmc(unclosedTest, 80, 2, 2.0);
    assert.ok(freshResult.allBullishObs && freshResult.allBullishObs.length > 0, 'Expected at least one bullish OB');
    assert.equal(freshResult.allBullishObs[0].status, 'FRESH');
    assert.equal(freshResult.allBullishObs[0].mitigated, false);

    // Closed candle tapping into OB (low=2605 <= high=2606, close=2609 >= low=2602) -> MITIGATED
    const mitigatedCandles = [...candles, makeCandle(32, 2611, 2611, 2605, 2609, true)];
    const mitigatedResult = analyzeSmc(mitigatedCandles, 80, 2, 2.0);
    assert.ok(mitigatedResult.allBullishObs && mitigatedResult.allBullishObs.length > 0);
    assert.equal(mitigatedResult.allBullishObs[0].status, 'MITIGATED');
    assert.equal(mitigatedResult.allBullishObs[0].mitigated, true);
    assert.ok(mitigatedResult.activeBullishObs.length > 0, 'Mitigated OB should remain in active list');

    // Closed candle closing below OB low (2602) -> INVALIDATED
    const invalidatedCandles = [...candles, makeCandle(32, 2607, 2607, 2598, 2599, true)];
    const invalidatedResult = analyzeSmc(invalidatedCandles, 80, 2, 2.0);
    assert.ok(invalidatedResult.allBullishObs && invalidatedResult.allBullishObs.length > 0);
    assert.equal(invalidatedResult.allBullishObs[0].status, 'INVALIDATED');
    assert.equal(invalidatedResult.activeBullishObs.length, 0, 'Invalidated OB must be excluded from activeBullishObs');
  });

  it('classifies FVGs as OPEN, PARTIALLY_FILLED, and FILLED on closed candles only', () => {
    const base: M15Candle[] = [];
    for (let i = 0; i < 20; i += 1) {
      base.push(makeCandle(i, 2600, 2602, 2598, 2600));
    }
    // Create a clean bullish FVG: c0.high = 2602, c2.low = 2612 (10-dollar gap: [2602, 2612])
    base.push(makeCandle(20, 2600, 2602, 2599, 2601));
    base.push(makeCandle(21, 2601, 2614, 2601, 2613));
    base.push(makeCandle(22, 2613, 2616, 2612, 2615));
    for (let i = 23; i < 31; i += 1) {
      base.push(makeCandle(i, 2615, 2618, 2614, 2616));
    }

    // Add unclosed candle filling the gap completely — must be ignored
    const openRes = analyzeSmc([...base, makeCandle(31, 2615, 2615, 2600, 2601, false)], 80, 2, 2.0);
    const openFvg = openRes.allBullishFvgs?.find((f) => f.bottom === 2602 && f.top === 2612);
    assert.ok(openFvg, 'Expected bullish FVG [2602, 2612]');
    assert.equal(openFvg.status, 'OPEN');
    assert.equal(openFvg.fillPct, 0);
    assert.equal(openFvg.mitigated, false);

    // Closed candle dipping halfway (low=2607 -> 50% fill) -> PARTIALLY_FILLED
    const partialRes = analyzeSmc([...base, makeCandle(31, 2615, 2615, 2607, 2613, true)], 80, 2, 2.0);
    const partialFvg = partialRes.allBullishFvgs?.find((f) => f.bottom === 2602 && f.top === 2612);
    assert.ok(partialFvg);
    assert.equal(partialFvg.status, 'PARTIALLY_FILLED');
    assert.equal(partialFvg.fillPct, 50);
    assert.equal(partialFvg.mitigated, true);
    assert.ok(partialRes.activeBullishFvgs.some((f) => f.bottom === 2602 && f.top === 2612));

    // Closed candle sweeping through full gap (low=2601 -> 100% fill) -> FILLED
    const filledRes = analyzeSmc([...base, makeCandle(31, 2615, 2615, 2601, 2602, true)], 80, 2, 2.0);
    const filledFvg = filledRes.allBullishFvgs?.find((f) => f.bottom === 2602 && f.top === 2612);
    assert.ok(filledFvg);
    assert.equal(filledFvg.status, 'FILLED');
    assert.equal(filledFvg.fillPct, 100);
    assert.ok(!filledRes.activeBullishFvgs.some((f) => f.bottom === 2602 && f.top === 2612));
  });

  it('rejects H1/M15 conflict with WAIT status and explicit reason', () => {
    const mtf = buildMultiTimeframeAlignment({
      emaAnalysis: makeEmaSnapshot({ h1Bias: 'BULLISH', m15Bias: 'BEARISH' }),
      emaH1: makeEmaTf('H1', true, 'BULLISH_ALIGNED'),
      emaM15: makeEmaTf('M15', true, 'BEARISH_ALIGNED'),
      smc: makeSmc({ trendStructure: 'BEARISH', bearishSetupPresent: true }),
      signal: makeSignal('WAIT'),
      disagreeingFactors: [],
      feedConnected: true,
    });
    assert.equal(mtf.overallAlignment, 'H1_M15_CONFLICT');
    assert.equal(mtf.m15Setup, 'CONFLICT');
    assert.equal(mtf.completedCandlesOnly, true);
    assert.ok(mtf.rejectionReasons.some((r) => r.toLowerCase().includes('conflict')));
  });

  it('ignores isolated EMA crossover when M15 SMC confirmation is absent', () => {
    const mtf = buildMultiTimeframeAlignment({
      emaAnalysis: makeEmaSnapshot({ h1Bias: 'BULLISH', m15Bias: 'BULLISH' }),
      emaH1: makeEmaTf('H1', true, 'BULLISH_ALIGNED'),
      emaM15: makeEmaTf('M15', true, 'BULLISH_ALIGNED'),
      smc: makeSmc({ trendStructure: 'RANGING', bullishSetupPresent: false, bearishSetupPresent: false }),
      signal: makeSignal('WAIT'),
      disagreeingFactors: [],
      feedConnected: true,
    });
    assert.equal(mtf.m15Setup, 'NO_SETUP');
    assert.ok(
      mtf.rejectionReasons.some((r) => r.toLowerCase().includes('isolated ema crossover')),
      `Expected isolated EMA crossover rejection reason, got: ${mtf.rejectionReasons.join(' | ')}`
    );
  });

  it('returns WAITING_M5_ENTRY when H1 and M15 align but M5 has no confirmation', () => {
    const mtf = buildMultiTimeframeAlignment({
      emaAnalysis: makeEmaSnapshot({
        h1Bias: 'BULLISH',
        m15Bias: 'BULLISH',
        pullbackToEma: 'NONE',
        confirmationCandle: 'NONE',
        m5StochCross: 'NONE',
      }),
      emaH1: makeEmaTf('H1', true, 'BULLISH_ALIGNED'),
      emaM15: makeEmaTf('M15', true, 'BULLISH_ALIGNED'),
      smc: makeSmc({ trendStructure: 'BULLISH', bullishSetupPresent: true }),
      signal: makeSignal('WAIT'),
      disagreeingFactors: [],
      feedConnected: true,
    });
    assert.equal(mtf.overallAlignment, 'WAITING_M5_ENTRY');
    assert.equal(mtf.h1Confirmed, true);
    assert.equal(mtf.m15Confirmed, true);
    assert.equal(mtf.m5Confirmed, false);
    assert.ok(mtf.rejectionReasons.some((r) => r.toLowerCase().includes('m5 entry confirmation')));
  });

  it('returns ALIGNED_BULLISH when H1, M15, and M5 all confirm a BUY signal', () => {
    const mtf = buildMultiTimeframeAlignment({
      emaAnalysis: makeEmaSnapshot({
        h1Bias: 'BULLISH',
        m15Bias: 'BULLISH',
        pullbackToEma: 'EMA_21',
        confirmationCandle: 'BULLISH_CLOSE',
        m5StochCross: 'BULLISH_CROSS',
      }),
      emaH1: makeEmaTf('H1', true, 'BULLISH_ALIGNED'),
      emaM15: makeEmaTf('M15', true, 'BULLISH_ALIGNED'),
      smc: makeSmc({ trendStructure: 'BULLISH', bullishSetupPresent: true }),
      signal: makeSignal('BUY'),
      disagreeingFactors: [],
      feedConnected: true,
    });
    assert.equal(mtf.overallAlignment, 'ALIGNED_BULLISH');
    assert.equal(mtf.h1Confirmed, true);
    assert.equal(mtf.m15Confirmed, true);
    assert.equal(mtf.m5Confirmed, true);
  });

  it('formats clean simple Telegram CREATED messages without verbose MTF commentary or HTML tags', () => {
    const sig: CentralSignalRecord = {
      id: 'sig-mtf-001',
      setupKey: 'XAUUSD:BUY:1760000000000',
      instrument: 'XAUUSD',
      direction: 'BUY',
      strategyMode: 'STRICT',
      currentPriceAtCreation: 2650,
      lastMonitoredPrice: 2650,
      lastMonitoredAt: '2026-12-28T12:00:00.000Z',
      entryPrice: 2650,
      entryZoneMin: 2648.5,
      entryZoneMax: 2651.5,
      stopLoss: 2640,
      tp1: 2665,
      tp2: 2675,
      tp3: 2685,
      rrRatio: 2.5,
      timeframe: 'M5 / M15 / H1',
      generatedAt: '2026-12-28T12:00:00.000Z',
      lusakaDate: '2026-12-28',
      lusakaTime: '14:00',
      expiresAt: '2026-12-28T16:00:00.000Z',
      confidenceScore: 84,
      confidenceBreakdown: [],
      confidenceDisclaimer: 'Confirmations only.',
      marketTrend: 'BULLISH',
      status: 'NEW',
      statusHistory: [],
      rationale: 'Aligned MTF bullish entry.',
      invalidationLevel: 2640,
      invalidationReason: 'Close below $2640.00',
      emaSummary: '9 > 21 > 50 > 200',
      stochSummary: 'Bullish cross',
      rsi14: 58,
      atr: 4.8,
      smcSummary: 'BOS + Fresh OB',
      aiVerdict: {
        decision: 'APPROVED',
        confidencePct: 84,
        summary: 'Approved.',
        source: 'GEMINI_AI',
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
      tp1HitAt: null,
      tp2HitAt: null,
      tp3HitAt: null,
      slHitAt: null,
      closedOutcome: 'OPEN',
      achievedR: null,
      multiTimeframeAlignment: {
        h1Bias: 'BULLISH',
        h1Confirmed: true,
        h1Summary: 'H1 bullish',
        m15Setup: 'BULLISH',
        m15Confirmed: true,
        m15Summary: 'M15 bullish BOS',
        m5Entry: 'BULLISH',
        m5Confirmed: true,
        m5Summary: 'M5 bullish close <test>',
        overallAlignment: 'ALIGNED_BULLISH',
        alignedLabel: 'H1 + M15 + M5 Aligned BULLISH',
        rejectionReasons: [],
        completedCandlesOnly: true,
      },
    };
    const msg = formatTelegramSignalMessage(sig, 'CREATED');
    assert.ok(msg.includes('MODE: STRICT'));
    assert.ok(msg.includes('TIMEFRAME: M5 / M15 / H1'));
    assert.ok(msg.includes('TP3: 2685.00'));
    assert.ok(msg.includes('STATUS: 🟢 ACTIVE'));
    assert.ok(!msg.includes('<test>'));
    assert.ok(!msg.includes('<b>'));
  });
});
