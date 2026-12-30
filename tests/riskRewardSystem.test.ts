import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import type { CentralSignalRecord } from '../src/types/connectivity.ts';
import {
  DEFAULT_MIN_RR_CONFIG,
  calculateAchievedRr,
  calculateSignalRiskReward,
  formatAchievedRr,
  formatRrRatio,
  getRrBandColor,
  normalizeMinRrConfig,
} from '../src/utils/riskReward.ts';
import { getMinRrConfig, setMinRrConfig } from '../server/businessStore.ts';
import { applySignalCorrection } from '../server/signalDispatcher.ts';
import { computeCentralPerformanceStats } from '../server/centralSignalEngine.ts';
import {
  buildScheduledReport,
  formatTelegramPerformanceReport,
} from '../server/performanceReports.ts';
import { formatTelegramSignalMessage } from '../server/telegramChannelPublisher.ts';

function makeSignal(overrides: Partial<CentralSignalRecord> = {}): CentralSignalRecord {
  const entry = overrides.entryPrice ?? 4350;
  const sl = overrides.stopLoss ?? 4345;
  const tp1 = overrides.tp1 ?? 4355;
  const tp2 = overrides.tp2 ?? 4360;
  const tp3 = overrides.tp3 ?? 4365;
  return {
    id: 'sig-rr-001',
    setupKey: 'XAUUSD:BUY:1798538400000',
    instrument: 'XAUUSD',
    direction: 'BUY',
    currentPriceAtCreation: entry,
    strategyMode: 'BALANCED',
    timeframe: 'M5',
    entryPrice: entry,
    entryZoneMin: entry - 0.5,
    entryZoneMax: entry + 0.5,
    stopLoss: sl,
    tp1,
    tp2,
    tp3,
    rrRatio: 3,
    generatedAt: '2026-12-29T10:00:00.000Z',
    lusakaDate: '2026-12-29',
    lusakaTime: '12:00',
    expiresAt: '2026-12-29T14:00:00.000Z',
    confidenceScore: 80,
    confidenceBreakdown: [],
    confidenceDisclaimer: 'Confirmation count only.',
    marketTrend: 'BULLISH',
    status: 'NEW',
    statusHistory: [],
    rationale: 'Test setup',
    invalidationLevel: sl,
    invalidationReason: null,
    emaSummary: 'EMA 9 > 21 bullish',
    stochSummary: 'Oversold cross',
    rsi14: 55,
    atr: 3.5,
    smcSummary: 'BOS + FVG',
    aiVerdict: {
      decision: 'APPROVED',
      confidencePct: 80,
      summary: 'Test setup approved.',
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
        stopDistancePrice: 5,
        contractSize: 100,
        formulaText: 'risk / (SL * 100)',
        estimatedLot: 0.01,
      },
      glossary: [],
    },
    source: 'AI_STRATEGY',
    published: true,
    lastMonitoredPrice: entry,
    lastMonitoredAt: '2026-12-29T10:00:00.000Z',
    tp1HitAt: null,
    tp2HitAt: null,
    tp3HitAt: null,
    slHitAt: null,
    closedOutcome: null,
    achievedR: null,
    ...overrides,
  };
}

describe('Automatic Risk-to-Reward Calculation System', () => {
  it('computes exact BUY example: Entry 4350, SL 4345, TP1 4355, TP2 4360, TP3 4365', () => {
    const rr = calculateSignalRiskReward({
      direction: 'BUY',
      entryPrice: 4350,
      stopLoss: 4345,
      tp1: 4355,
      tp2: 4360,
      tp3: 4365,
    });
    assert.equal(rr.riskPoints, 5);
    assert.equal(rr.tp1RewardPoints, 5);
    assert.equal(rr.tp2RewardPoints, 10);
    assert.equal(rr.tp3RewardPoints, 15);
    assert.equal(rr.tp1Rr, 1);
    assert.equal(rr.tp2Rr, 2);
    assert.equal(rr.tp3Rr, 3);
    assert.equal(rr.plannedRr, 3);
    assert.equal(formatRrRatio(rr.tp1Rr), '1:1');
    assert.equal(formatRrRatio(rr.tp2Rr), '1:2');
    assert.equal(formatRrRatio(rr.tp3Rr), '1:3');
    assert.equal(rr.plannedColor, 'GREEN');
    assert.equal(rr.meetsMinimumRr, true);
    assert.equal(rr.validationNotes.length, 0);
  });

  it('computes SELL RR accurately and flags invalid SL/TP direction', () => {
    const validSell = calculateSignalRiskReward({
      direction: 'SELL',
      entryPrice: 2650,
      stopLoss: 2655,
      tp1: 2645,
      tp2: 2640,
      tp3: 2635,
    });
    assert.equal(validSell.riskPoints, 5);
    assert.equal(validSell.tp1Rr, 1);
    assert.equal(validSell.tp2Rr, 2);
    assert.equal(validSell.tp3Rr, 3);
    assert.equal(validSell.meetsMinimumRr, true);

    const invalidSell = calculateSignalRiskReward({
      direction: 'SELL',
      entryPrice: 2650,
      stopLoss: 2645, // Wrong side for SELL
      tp1: 2655, // Wrong side for SELL
      tp2: 2640,
      tp3: 2635,
    });
    assert.equal(invalidSell.meetsMinimumRr, false);
    assert.ok(invalidSell.validationNotes.some((n) => /Invalid SELL Stop Loss/i.test(n)));
    assert.ok(invalidSell.validationNotes.some((n) => /Invalid SELL TP1/i.test(n)));
  });

  it('prevents divide-by-zero when Entry equals Stop Loss', () => {
    const zeroRisk = calculateSignalRiskReward({
      direction: 'BUY',
      entryPrice: 2650,
      stopLoss: 2650,
      tp1: 2655,
      tp2: 2660,
      tp3: 2665,
    });
    assert.equal(zeroRisk.riskPoints, 0);
    assert.equal(zeroRisk.tp1Rr, null);
    assert.equal(zeroRisk.tp2Rr, null);
    assert.equal(zeroRisk.tp3Rr, null);
    assert.equal(zeroRisk.plannedRr, null);
    assert.equal(zeroRisk.achievedRr, null);
    assert.equal(zeroRisk.meetsMinimumRr, false);

    const ach = calculateAchievedRr({
      direction: 'BUY',
      entryPrice: 2650,
      stopLoss: 2650,
      exitPrice: 2660,
    });
    assert.equal(ach.achievedRr, null);
    assert.equal(ach.realizedRr, null);
  });

  it('applies exact RR color bands', () => {
    assert.equal(getRrBandColor(3), 'GREEN');
    assert.equal(getRrBandColor(4.5), 'GREEN');
    assert.equal(getRrBandColor(2), 'BLUE');
    assert.equal(getRrBandColor(2.99), 'BLUE');
    assert.equal(getRrBandColor(1), 'YELLOW');
    assert.equal(getRrBandColor(1.99), 'YELLOW');
    assert.equal(getRrBandColor(0.99), 'RED');
    assert.equal(getRrBandColor(-1), 'RED');
    assert.equal(getRrBandColor(null), 'NONE');
  });

  it('flags setups below configured minimum RR without stretching targets', () => {
    const rr = calculateSignalRiskReward({
      direction: 'BUY',
      entryPrice: 4350,
      stopLoss: 4345, // risk = 5
      tp1: 4354, // 0.8R
      tp2: 4358, // 1.6R
      tp3: 4362, // 2.4R
      minRrConfig: DEFAULT_MIN_RR_CONFIG,
    });
    assert.equal(rr.tp1Rr, 0.8);
    assert.equal(rr.tp2Rr, 1.6);
    assert.equal(rr.tp3Rr, 2.4);
    assert.equal(rr.meetsMinimumRr, false);
    assert.equal(rr.validationNotes.length, 3);
  });

  it('computes achieved RR and net realized RR with optional transaction costs', () => {
    const withoutCost = calculateAchievedRr({
      direction: 'BUY',
      entryPrice: 4350.5, // actual fill
      stopLoss: 4345, // risk = 5.5
      exitPrice: 4361.5, // +11 pts
      transactionCostPoints: null,
    });
    assert.equal(withoutCost.achievedRr, 2);
    assert.equal(withoutCost.realizedRr, 2);
    assert.equal(formatAchievedRr(withoutCost.achievedRr), '+2R');

    const withCost = calculateAchievedRr({
      direction: 'BUY',
      entryPrice: 4350,
      stopLoss: 4345, // risk = 5
      exitPrice: 4360, // +10 pts (+2R)
      transactionCostPoints: 0.5, // -0.1R
    });
    assert.equal(withCost.achievedRr, 2);
    assert.equal(withCost.realizedRr, 1.9);
  });

  it('recalculates riskReward and rrRatio when a signal is corrected', () => {
    const sig = makeSignal({ entryPrice: 4350, stopLoss: 4345, tp1: 4355, tp2: 4360, tp3: 4365 });
    applySignalCorrection(
      sig,
      { stopLoss: 4340, tp1: 4360, tp2: 4370, tp3: 4380 }, // risk = 10, RR = 1/2/3
      'Tightened structure update',
      'Admin Test'
    );
    assert.equal(sig.riskReward?.riskPoints, 10);
    assert.equal(sig.riskReward?.tp1Rr, 1);
    assert.equal(sig.riskReward?.tp2Rr, 2);
    assert.equal(sig.riskReward?.tp3Rr, 3);
    assert.equal(sig.rrRatio, 3);
  });

  it('persists and clamps admin minimum RR settings safely', () => {
    const before = getMinRrConfig();
    try {
      const normalized = normalizeMinRrConfig({
        minTp1Rr: 0.1, // clamped to 0.25
        minTp2Rr: 2.5,
        minTp3Rr: 99, // clamped to 20
        enforceMinimumRr: false,
        transactionCostPoints: 0.35,
      });
      assert.equal(normalized.minTp1Rr, 0.25);
      assert.equal(normalized.minTp2Rr, 2.5);
      assert.equal(normalized.minTp3Rr, 20);
      assert.equal(normalized.enforceMinimumRr, false);
      assert.equal(normalized.transactionCostPoints, 0.35);

      const saved = setMinRrConfig({ minTp1Rr: 1.2, minTp2Rr: 2.2, minTp3Rr: 3.5, enforceMinimumRr: true, transactionCostPoints: null });
      assert.equal(saved.minTp1Rr, 1.2);
      assert.equal(getMinRrConfig().minTp3Rr, 3.5);
      assert.equal(getMinRrConfig().transactionCostPoints, null);

      const ordered = normalizeMinRrConfig({ minTp1Rr: 3, minTp2Rr: 2, minTp3Rr: 1 });
      assert.equal(ordered.minTp1Rr, 3);
      assert.equal(ordered.minTp2Rr, 3);
      assert.equal(ordered.minTp3Rr, 3);
    } finally {
      setMinRrConfig(before);
    }
  });

  it('formats Telegram CREATED signal with exact emoji RR display', () => {
    const sig = makeSignal({
      id: 'SIG-RR-4350',
      strategyMode: 'STRICT',
      timeframe: 'M5 / M15 / H1',
      entryPrice: 4350,
      stopLoss: 4345,
      tp1: 4355,
      tp2: 4360,
      tp3: 4365,
    });
    const text = formatTelegramSignalMessage(sig, 'CREATED');
    assert.equal(
      text,
      [
        'GOLD AI TRADER',
        '',
        '🟢 BUY XAUUSD',
        '',
        '📍 ENTRY: 4350.00',
        '🛑 SL: 4345.00',
        '',
        '🎯 TP1: 4355.00 | RR 1:1',
        '🎯 TP2: 4360.00 | RR 1:2',
        '🎯 TP3: 4365.00 | RR 1:3',
        '',
        '⚖️ RISK: 5.00 points',
        '',
        'MODE: STRICT',
        'TIMEFRAME: M5 / M15 / H1',
        'SIGNAL ID: SIG-RR-4350',
        '',
        'STATUS: 🟢 ACTIVE',
      ].join('\n')
    );
  });

  it('aggregates TP hit %, avg planned RR, avg achieved RR, and avg realized RR in stats and reports', () => {
    const s1 = makeSignal({
      id: 's1',
      status: 'TP3_HIT',
      closedOutcome: 'WIN_TP3',
      tp1HitAt: '2026-12-29T10:10:00Z',
      tp2HitAt: '2026-12-29T10:20:00Z',
      tp3HitAt: '2026-12-29T10:30:00Z',
      exitPrice: 4365,
      achievedR: 3,
      riskReward: calculateSignalRiskReward({
        direction: 'BUY',
        entryPrice: 4350,
        stopLoss: 4345,
        tp1: 4355,
        tp2: 4360,
        tp3: 4365,
        actualExitPrice: 4365,
        transactionCostPoints: 0.5,
      }),
    });
    const s2 = makeSignal({
      id: 's2',
      status: 'STOP_LOSS_HIT',
      closedOutcome: 'LOSS_SL',
      slHitAt: '2026-12-29T11:00:00Z',
      exitPrice: 4345,
      achievedR: -1,
      riskReward: calculateSignalRiskReward({
        direction: 'BUY',
        entryPrice: 4350,
        stopLoss: 4345,
        tp1: 4355,
        tp2: 4360,
        tp3: 4365,
        actualExitPrice: 4345,
        transactionCostPoints: 0.5,
      }),
    });

    const stats = computeCentralPerformanceStats([s1, s2]);
    assert.equal(stats.winRatePct, 50);
    assert.equal(stats.tp1HitPct, 50);
    assert.equal(stats.tp2HitPct, 50);
    assert.equal(stats.tp3HitPct, 50);
    assert.equal(stats.averagePlannedRr, 3);
    assert.equal(stats.averageAchievedRr, 1); // (3 + -1) / 2
    assert.equal(stats.averageRealizedRr, 0.9); // (2.9 + -1.1) / 2

    const report = buildScheduledReport({
      period: 'DAILY',
      signals: [s1, s2],
      startDateLusaka: '2026-12-29',
      endDateLusaka: '2026-12-29',
      periodKey: 'DAILY:2026-12-29',
      periodLabel: '2026-12-29',
    });
    assert.equal(report.tp1HitPct, 50);
    assert.equal(report.tp2HitPct, 50);
    assert.equal(report.tp3HitPct, 50);
    assert.equal(report.averagePlannedRr, 3);
    assert.equal(report.averageAchievedRr, 1);
    assert.equal(report.averageRealizedRr, 0.9);

    const tgReport = formatTelegramPerformanceReport(report);
    assert.match(tgReport, /TP1 HITS: 1 \(50\.0%\)/);
    assert.match(tgReport, /TP2 HITS: 1 \(50\.0%\)/);
    assert.match(tgReport, /TP3 HITS: 1 \(50\.0%\)/);
    assert.match(tgReport, /AVG PLANNED RR: 1:3\.00/);
    assert.match(tgReport, /AVG ACHIEVED RR: \+1\.00R/);
    assert.match(tgReport, /AVG REALIZED RR: \+0\.90R/);
  });
});
