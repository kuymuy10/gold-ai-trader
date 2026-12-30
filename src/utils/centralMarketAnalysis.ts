import type {
  CentralAtrAnalysis,
  CentralEmaDetail,
  CentralEmaTimeframeAnalysis,
  CentralFvgItem,
  CentralLiquidityPoolItem,
  CentralMarketAnalysisSnapshot,
  CentralOrderBlockItem,
  CentralRsiAnalysis,
  ConfidenceBreakdownItem,
  DaySessionLevels,
  EmaStochasticProConfig,
  EmaStochasticProSnapshot,
  HowToTakeTradeGuide,
  M15Candle,
  MultiTimeframeAlignment,
  SessionPhase,
  SignalAction,
  SignalConfidenceLevel,
  SmcAnalysis,
  StrategyMode,
  StrategySettings,
  SymbolSpecification,
  TradeSignal,
} from '../types/connectivity.ts';
import { DEFAULT_SYMBOL_SPEC, roundToDigits } from './dynamicSpread.ts';
import {
  calculateEMA,
  calculateStochastic,
  filterClosedCandles,
  mergeEmaProConfig,
} from './emaStochasticPro.ts';
import { getLusakaClock, round2 } from './strategyEngine.ts';

/**
 * Wilder's RSI computed strictly from closed candle closes.
 * Returns nulls when there are fewer than `period + 1` closed bars so data is never fabricated.
 */
export function calculateRSI(
  candles: M15Candle[],
  period = 14
): { series: Array<number | null>; current: number | null; previous: number | null } {
  const n = candles.length;
  const series: Array<number | null> = new Array(n).fill(null);
  if (n < period + 1 || period < 2) {
    return { series, current: null, previous: null };
  }

  let gainSum = 0;
  let lossSum = 0;
  for (let i = 1; i <= period; i += 1) {
    const delta = candles[i].close - candles[i - 1].close;
    if (delta > 0) gainSum += delta;
    else lossSum += Math.abs(delta);
  }
  let avgGain = gainSum / period;
  let avgLoss = lossSum / period;
  series[period] = avgLoss === 0 ? 100 : round2(100 - 100 / (1 + avgGain / avgLoss));

  for (let i = period + 1; i < n; i += 1) {
    const delta = candles[i].close - candles[i - 1].close;
    const gain = delta > 0 ? delta : 0;
    const loss = delta < 0 ? Math.abs(delta) : 0;
    avgGain = (avgGain * (period - 1) + gain) / period;
    avgLoss = (avgLoss * (period - 1) + loss) / period;
    series[i] = avgLoss === 0 ? 100 : round2(100 - 100 / (1 + avgGain / avgLoss));
  }

  return {
    series,
    current: series[n - 1],
    previous: n >= 2 ? series[n - 2] : null,
  };
}

function classifyRsi(
  candles: M15Candle[],
  period = 14
): CentralRsiAnalysis {
  const closed = filterClosedCandles(candles);
  const res = calculateRSI(closed, period);
  if (res.current === null) {
    return {
      period: 14,
      available: false,
      value: null,
      prevValue: null,
      condition: 'UNAVAILABLE',
      momentum: 'UNAVAILABLE',
      plainSummary: `RSI 14 is unavailable (needs at least ${period + 1} closed candles, currently ${closed.length}).`,
    };
  }

  const v = res.current;
  const p = res.previous;
  let condition: CentralRsiAnalysis['condition'] = 'NEUTRAL';
  if (v >= 70) condition = 'OVERBOUGHT';
  else if (v <= 30) condition = 'OVERSOLD';
  else if (v >= 55) condition = 'BULLISH_MOMENTUM';
  else if (v <= 45) condition = 'BEARISH_MOMENTUM';

  let momentum: CentralRsiAnalysis['momentum'] = 'FLAT';
  if (p !== null) {
    if (v - p >= 0.8) momentum = 'RISING';
    else if (p - v >= 0.8) momentum = 'FALLING';
  }

  const conditionText =
    condition === 'OVERBOUGHT'
      ? 'overbought (>=70), meaning buyers may be stretched'
      : condition === 'OVERSOLD'
        ? 'oversold (<=30), meaning sellers may be stretched'
        : condition === 'BULLISH_MOMENTUM'
          ? 'bullish momentum zone (55–69)'
          : condition === 'BEARISH_MOMENTUM'
            ? 'bearish momentum zone (31–45)'
            : 'neutral zone (46–54)';

  return {
    period: 14,
    available: true,
    value: v,
    prevValue: p,
    condition,
    momentum,
    plainSummary: `RSI(14) is ${v.toFixed(1)} (${conditionText}) with ${momentum.toLowerCase()} slope.`,
  };
}

function classifyAtr(
  atrValue: number | null,
  referencePrice: number | null,
  slMultiplier: number,
  timeframe: 'M15' | 'M5'
): CentralAtrAnalysis {
  if (atrValue === null || !Number.isFinite(atrValue) || atrValue <= 0) {
    return {
      period: 14,
      available: false,
      value: null,
      pips: null,
      volatilityLabel: 'UNAVAILABLE',
      recommendedSlDistance: null,
      plainSummary: `${timeframe} ATR(14) is unavailable until enough closed candles are collected.`,
    };
  }
  const pips = Math.round(atrValue * 10);
  const px = referencePrice && referencePrice > 0 ? referencePrice : 2600;
  const pct = (atrValue / px) * 100;
  let volatilityLabel: CentralAtrAnalysis['volatilityLabel'] = 'NORMAL';
  if (atrValue < 0.6 || pct < 0.025) volatilityLabel = 'LOW';
  else if (atrValue > Math.max(8, px * 0.0025)) volatilityLabel = 'EXTREME';
  else if (atrValue > Math.max(4.5, px * 0.0014)) volatilityLabel = 'HIGH';

  const slDist = round2(Math.max(atrValue * slMultiplier, 0.8));
  return {
    period: 14,
    available: true,
    value: round2(atrValue),
    pips,
    volatilityLabel,
    recommendedSlDistance: slDist,
    plainSummary: `${timeframe} ATR(14) is $${atrValue.toFixed(2)} (~${pips} pips) — ${volatilityLabel.toLowerCase()} volatility. At ${slMultiplier}x ATR, a volatility-based Stop Loss buffer is roughly $${slDist.toFixed(2)} (~${Math.round(slDist * 10)} pips).`,
  };
}

function analyzeDetailedEmas(
  rawCandles: M15Candle[],
  timeframe: 'H1' | 'M15' | 'M5',
  cfg: EmaStochasticProConfig,
  smcTrend: SmcAnalysis['trendStructure'] | null
): CentralEmaTimeframeAnalysis {
  const closed = filterClosedCandles(rawCandles);
  const n = closed.length;
  const roles: Record<string, string> = {
    [cfg.emaFast]: 'Fast momentum & entry timing',
    [cfg.emaMid]: 'Short-term trend confirmation',
    [cfg.emaIntermediate]: 'Medium-term trend direction',
    [cfg.emaMajor]: 'Long-term institutional trend direction',
  };
  const periods = [cfg.emaFast, cfg.emaMid, cfg.emaIntermediate, cfg.emaMajor];
  const lastClose = n > 0 ? closed[n - 1].close : null;

  if (n < 5) {
    return {
      timeframe,
      barsCount: n,
      available: false,
      emas: periods.map((p) => ({
        period: p,
        value: null,
        priceRelation: 'UNAVAILABLE',
        slope: 'UNAVAILABLE',
        role: roles[p] ?? `EMA ${p}`,
      })),
      alignment: 'UNAVAILABLE',
      recentCrossover: 'NONE',
      smcAgreement: 'UNAVAILABLE',
      summary: `${timeframe} EMA data unavailable (${n} closed bars collected).`,
    };
  }

  const closes = closed.map((c) => c.close);
  const seriesMap = periods.map((p) => calculateEMA(closes, p));

  const emas: CentralEmaDetail[] = periods.map((p, idx) => {
    const s = seriesMap[idx];
    const curr = s[n - 1];
    const prev = s[Math.max(0, n - 4)];
    if (curr === null || lastClose === null) {
      return {
        period: p,
        value: null,
        priceRelation: 'UNAVAILABLE',
        slope: 'UNAVAILABLE',
        role: roles[p] ?? `EMA ${p}`,
      };
    }
    const diffPx = lastClose - curr;
    const priceRelation: CentralEmaDetail['priceRelation'] =
      Math.abs(diffPx) <= 0.15 ? 'AT_EMA' : diffPx > 0 ? 'ABOVE' : 'BELOW';
    let slope: CentralEmaDetail['slope'] = 'FLAT';
    if (prev !== null) {
      const delta = curr - prev;
      if (delta >= 0.1) slope = 'RISING';
      else if (delta <= -0.1) slope = 'FALLING';
    }
    return {
      period: p,
      value: curr,
      priceRelation,
      slope,
      role: roles[p] ?? `EMA ${p}`,
    };
  });

  const [e9, e21, e50, e200] = emas.map((e) => e.value);
  const s9 = seriesMap[0];
  const s21 = seriesMap[1];
  const s50 = seriesMap[2];

  let recentCrossover: CentralEmaTimeframeAnalysis['recentCrossover'] = 'NONE';
  for (let i = n - 1; i >= Math.max(1, n - 6); i -= 1) {
    const a0 = s9[i - 1];
    const b0 = s21[i - 1];
    const a1 = s9[i];
    const b1 = s21[i];
    if (a0 !== null && b0 !== null && a1 !== null && b1 !== null) {
      if (a0 <= b0 && a1 > b1) {
        recentCrossover = 'BULLISH_9_21';
        break;
      }
      if (a0 >= b0 && a1 < b1) {
        recentCrossover = 'BEARISH_9_21';
        break;
      }
    }
    const c0 = s21[i - 1];
    const d0 = s50[i - 1];
    const c1 = s21[i];
    const d1 = s50[i];
    if (c0 !== null && d0 !== null && c1 !== null && d1 !== null) {
      if (c0 <= d0 && c1 > d1) {
        recentCrossover = 'BULLISH_21_50';
        break;
      }
      if (c0 >= d0 && c1 < d1) {
        recentCrossover = 'BEARISH_21_50';
        break;
      }
    }
  }

  let alignment: CentralEmaTimeframeAnalysis['alignment'] = 'MIXED';
  if (e9 === null || e21 === null || e50 === null) {
    alignment = 'UNAVAILABLE';
  } else {
    const spread = Math.max(e9, e21, e50) - Math.min(e9, e21, e50);
    if (spread < 0.45) {
      alignment = 'CHOPPY';
    } else if (e200 !== null) {
      if (e9 > e21 && e21 > e50 && e50 > e200) alignment = 'BULLISH_ALIGNED';
      else if (e9 < e21 && e21 < e50 && e50 < e200) alignment = 'BEARISH_ALIGNED';
    } else if (e9 > e21 && e21 > e50) {
      alignment = 'BULLISH_ALIGNED';
    } else if (e9 < e21 && e21 < e50) {
      alignment = 'BEARISH_ALIGNED';
    }
  }

  let smcAgreement: CentralEmaTimeframeAnalysis['smcAgreement'] = 'NEUTRAL';
  if (!smcTrend || alignment === 'UNAVAILABLE') {
    smcAgreement = 'UNAVAILABLE';
  } else if (
    (alignment === 'BULLISH_ALIGNED' && smcTrend === 'BULLISH') ||
    (alignment === 'BEARISH_ALIGNED' && smcTrend === 'BEARISH')
  ) {
    smcAgreement = 'AGREES';
  } else if (
    (alignment === 'BULLISH_ALIGNED' && smcTrend === 'BEARISH') ||
    (alignment === 'BEARISH_ALIGNED' && smcTrend === 'BULLISH')
  ) {
    smcAgreement = 'DISAGREES';
  }

  const labelMap: Record<CentralEmaTimeframeAnalysis['alignment'], string> = {
    BULLISH_ALIGNED: 'Full bullish EMA stacking (9 > 21 > 50 > 200)',
    BEARISH_ALIGNED: 'Full bearish EMA stacking (9 < 21 < 50 < 200)',
    MIXED: 'Mixed EMA positions (EMAs disagree — lower conviction)',
    CHOPPY: 'EMAs compressed together (choppy/sideways market)',
    UNAVAILABLE: 'Insufficient closed bars for full EMA alignment',
  };

  return {
    timeframe,
    barsCount: n,
    available: e9 !== null && e21 !== null && e50 !== null,
    emas,
    alignment,
    recentCrossover,
    smcAgreement,
    summary: `${timeframe}: ${labelMap[alignment]}${e200 === null && e50 !== null ? ' (EMA 200 still warming up)' : ''}.`,
  };
}

function classifyOrderBlocks(
  candles: M15Candle[],
  smc: SmcAnalysis
): { bullishObs: CentralOrderBlockItem[]; bearishObs: CentralOrderBlockItem[] } {
  const closed = filterClosedCandles(candles);

  const mapOb = (
    ob: SmcAnalysis['activeBullishObs'][number],
    dir: 'BULLISH' | 'BEARISH'
  ): CentralOrderBlockItem => {
    let status: CentralOrderBlockItem['status'];
    if (ob.status === 'FRESH' || ob.status === 'MITIGATED' || ob.status === 'INVALIDATED') {
      status = ob.status;
    } else {
      const later = closed.filter((c) => c.openTimeMs > ob.openTimeMs);
      const invalidated = later.some((c) => (dir === 'BULLISH' ? c.close < ob.low : c.close > ob.high));
      const touched =
        !invalidated &&
        (ob.mitigated || later.some((c) => c.low <= ob.high && c.high >= ob.low));
      status = invalidated ? 'INVALIDATED' : touched ? 'MITIGATED' : 'FRESH';
    }
    return {
      direction: dir,
      high: ob.high,
      low: ob.low,
      timeLusaka: ob.timeLusaka,
      openTimeMs: ob.openTimeMs,
      status,
      note:
        status === 'FRESH'
          ? 'Untested zone — price has not revisited yet.'
          : status === 'MITIGATED'
            ? 'Price revisited this zone without breaking invalidation close.'
            : 'Invalidated by candle close beyond zone boundary.',
    };
  };

  const bullList = smc.allBullishObs ?? smc.activeBullishObs;
  const bearList = smc.allBearishObs ?? smc.activeBearishObs;
  return {
    bullishObs: bullList.map((ob) => mapOb(ob, 'BULLISH')),
    bearishObs: bearList.map((ob) => mapOb(ob, 'BEARISH')),
  };
}

function classifyFvgs(
  candles: M15Candle[],
  smc: SmcAnalysis
): { bullishFvgs: CentralFvgItem[]; bearishFvgs: CentralFvgItem[] } {
  const closed = filterClosedCandles(candles);

  const mapFvg = (
    fvg: SmcAnalysis['activeBullishFvgs'][number],
    dir: 'BULLISH' | 'BEARISH'
  ): CentralFvgItem => {
    const span = Math.max(0.01, fvg.top - fvg.bottom);
    const later = closed.filter((c) => c.openTimeMs > fvg.openTimeMs);
    let maxFill = typeof fvg.fillPct === 'number' ? fvg.fillPct / 100 : 0;
    for (const c of later) {
      if (dir === 'BULLISH' && c.low < fvg.top) {
        const depth = Math.min(fvg.top - c.low, span);
        maxFill = Math.max(maxFill, depth / span);
      } else if (dir === 'BEARISH' && c.high > fvg.bottom) {
        const depth = Math.min(c.high - fvg.bottom, span);
        maxFill = Math.max(maxFill, depth / span);
      }
    }
    const fillPct = Math.round(Math.min(1, Math.max(0, maxFill)) * 100);
    const status: CentralFvgItem['status'] =
      fvg.status ?? (fillPct >= 95 ? 'FILLED' : fillPct >= 10 ? 'PARTIALLY_FILLED' : 'OPEN');
    return {
      direction: dir,
      top: fvg.top,
      bottom: fvg.bottom,
      timeLusaka: fvg.timeLusaka,
      openTimeMs: fvg.openTimeMs,
      status,
      fillPct,
    };
  };

  const bullList = smc.allBullishFvgs ?? smc.activeBullishFvgs;
  const bearList = smc.allBearishFvgs ?? smc.activeBearishFvgs;
  return {
    bullishFvgs: bullList.map((f) => mapFvg(f, 'BULLISH')),
    bearishFvgs: bearList.map((f) => mapFvg(f, 'BEARISH')),
  };
}

export function buildMultiTimeframeAlignment(params: {
  emaAnalysis: EmaStochasticProSnapshot;
  emaH1: CentralEmaTimeframeAnalysis;
  emaM15: CentralEmaTimeframeAnalysis;
  smc: SmcAnalysis;
  signal: TradeSignal;
  disagreeingFactors: string[];
  feedConnected: boolean;
}): MultiTimeframeAlignment {
  const { emaAnalysis, emaH1, emaM15, smc, signal, disagreeingFactors, feedConnected } = params;

  const h1Bias: MultiTimeframeAlignment['h1Bias'] = !emaH1.available
    ? 'UNAVAILABLE'
    : emaAnalysis.h1.emaBias === 'BULLISH'
      ? 'BULLISH'
      : emaAnalysis.h1.emaBias === 'BEARISH'
        ? 'BEARISH'
        : emaAnalysis.h1.emaBias === 'CHOP'
          ? 'CHOP'
          : 'SIDEWAYS';
  const h1Confirmed = h1Bias === 'BULLISH' || h1Bias === 'BEARISH';

  const m15EmaDir = !emaM15.available
    ? 'UNAVAILABLE'
    : emaAnalysis.m15.emaBias === 'BULLISH'
      ? 'BULLISH'
      : emaAnalysis.m15.emaBias === 'BEARISH'
        ? 'BEARISH'
        : 'NEUTRAL';
  const m15BullSmc = smc.bullishSetupPresent && smc.trendStructure !== 'BEARISH';
  const m15BearSmc = smc.bearishSetupPresent && smc.trendStructure !== 'BULLISH';

  let m15Setup: MultiTimeframeAlignment['m15Setup'] = 'NO_SETUP';
  if (!emaM15.available) {
    m15Setup = 'UNAVAILABLE';
  } else if (
    (h1Bias === 'BULLISH' && (m15EmaDir === 'BEARISH' || smc.trendStructure === 'BEARISH')) ||
    (h1Bias === 'BEARISH' && (m15EmaDir === 'BULLISH' || smc.trendStructure === 'BULLISH'))
  ) {
    m15Setup = 'CONFLICT';
  } else if (m15EmaDir === 'BULLISH' && m15BullSmc) {
    m15Setup = 'BULLISH';
  } else if (m15EmaDir === 'BEARISH' && m15BearSmc) {
    m15Setup = 'BEARISH';
  }
  const m15Confirmed = m15Setup === 'BULLISH' || m15Setup === 'BEARISH';

  const m5BullCandle = emaAnalysis.confirmationCandle === 'BULLISH_CLOSE';
  const m5BearCandle = emaAnalysis.confirmationCandle === 'BEARISH_CLOSE';
  let m5Entry: MultiTimeframeAlignment['m5Entry'] = 'WAITING';
  if (emaAnalysis.m5.barsCount < 30) {
    m5Entry = 'UNAVAILABLE';
  } else if (signal.action === 'BUY') {
    m5Entry = 'BULLISH';
  } else if (signal.action === 'SELL') {
    m5Entry = 'BEARISH';
  } else if (m15Setup === 'BULLISH' && emaAnalysis.pullbackToEma !== 'NONE' && m5BullCandle && emaAnalysis.m5.stochCross === 'BULLISH_CROSS') {
    m5Entry = 'BULLISH';
  } else if (m15Setup === 'BEARISH' && emaAnalysis.pullbackToEma !== 'NONE' && m5BearCandle && emaAnalysis.m5.stochCross === 'BEARISH_CROSS') {
    m5Entry = 'BEARISH';
  }
  const m5Confirmed = signal.action === 'BUY' || signal.action === 'SELL';

  const rejectionReasons: string[] = [];
  if (!feedConnected) rejectionReasons.push('Live TickerAll price feed is disconnected.');
  if (h1Bias === 'UNAVAILABLE' || m15Setup === 'UNAVAILABLE' || m5Entry === 'UNAVAILABLE') {
    rejectionReasons.push('Insufficient completed H1/M15/M5 candles for non-repainting validation.');
  }
  if (m15Setup === 'CONFLICT') {
    rejectionReasons.push(`H1 (${h1Bias}) and M15 (${m15EmaDir} / SMC ${smc.trendStructure}) conflict — WAIT.`);
  } else if (h1Bias === 'CHOP' || h1Bias === 'SIDEWAYS') {
    rejectionReasons.push(`H1 primary bias is ${h1Bias} — waiting for clear directional trend.`);
  }
  if (h1Confirmed && m15Setup === 'NO_SETUP') {
    if (m15EmaDir === h1Bias && !m15BullSmc && !m15BearSmc) {
      rejectionReasons.push('Isolated EMA crossover ignored — M15 SMC confirmation (BOS/CHoCH/sweep/zone) is required.');
    } else {
      rejectionReasons.push(`M15 has not confirmed a valid ${h1Bias} setup on completed candles yet.`);
    }
  }
  if (h1Confirmed && m15Confirmed && m15Setup === h1Bias && !m5Confirmed) {
    rejectionReasons.push(
      `M15 confirms ${m15Setup} setup, waiting for M5 entry confirmation (${emaAnalysis.pullbackToEma === 'NONE' ? 'EMA21 pullback missing' : `pullback ${emaAnalysis.pullbackToEma}`}, close: ${emaAnalysis.confirmationCandle}, Stoch: ${emaAnalysis.m5.stochCross}).`
    );
  }
  if (signal.blockReason && !rejectionReasons.some((r) => r.includes(signal.blockReason!))) {
    rejectionReasons.push(signal.blockReason);
  }
  for (const d of disagreeingFactors) {
    if (!rejectionReasons.includes(d)) rejectionReasons.push(d);
  }

  let overallAlignment: MultiTimeframeAlignment['overallAlignment'] = 'WAIT_INCOMPLETE';
  let alignedLabel = 'WAIT — Incomplete alignment';
  if (signal.action === 'BUY' && h1Bias === 'BULLISH' && m15Setup === 'BULLISH') {
    overallAlignment = 'ALIGNED_BULLISH';
    alignedLabel = 'H1 + M15 + M5 Aligned BULLISH';
  } else if (signal.action === 'SELL' && h1Bias === 'BEARISH' && m15Setup === 'BEARISH') {
    overallAlignment = 'ALIGNED_BEARISH';
    alignedLabel = 'H1 + M15 + M5 Aligned BEARISH';
  } else if (m15Setup === 'CONFLICT') {
    overallAlignment = 'H1_M15_CONFLICT';
    alignedLabel = 'WAIT — H1 & M15 Conflict';
  } else if (h1Confirmed && m15Confirmed && m15Setup === h1Bias && !m5Confirmed) {
    overallAlignment = 'WAITING_M5_ENTRY';
    alignedLabel = `WAIT — M15 ${m15Setup}, Awaiting M5 Entry`;
  }

  return {
    h1Bias,
    h1Confirmed,
    h1Summary: `H1 Primary Bias: ${h1Bias} (EMA 21/50/200 slope: ${emaAnalysis.h1.ema50Slope ?? 'FLAT'})`,
    m15Setup,
    m15Confirmed,
    m15Summary: `M15 Setup: ${m15Setup.replace(/_/g, ' ')} · SMC ${smc.trendStructure}${smc.lastBos ? ` (${smc.lastBos.type})` : ''}${smc.lastSweep ? ` · ${smc.lastSweep.label}` : ''}`,
    m5Entry,
    m5Confirmed,
    m5Summary: `M5 Entry: ${m5Entry} · Pullback ${emaAnalysis.pullbackToEma} · Close ${emaAnalysis.confirmationCandle} · Stoch ${emaAnalysis.m5.stochCross}`,
    overallAlignment,
    alignedLabel,
    rejectionReasons: signal.action === 'BUY' || signal.action === 'SELL' ? [] : rejectionReasons,
    completedCandlesOnly: true,
  };
}

function buildStructureSequenceLabel(smc: SmcAnalysis): string {
  const highs = smc.swingHighs.slice(-2);
  const lows = smc.swingLows.slice(-2);
  const parts: string[] = [];
  if (highs.length === 2) {
    parts.push(highs[1].price > highs[0].price ? 'HH (Higher High)' : 'LH (Lower High)');
  }
  if (lows.length === 2) {
    parts.push(lows[1].price > lows[0].price ? 'HL (Higher Low)' : 'LL (Lower Low)');
  }
  return parts.length > 0 ? parts.join(' · ') : 'Insufficient swing points yet';
}

export function buildConfidenceBreakdown(params: {
  emaAnalysis: EmaStochasticProSnapshot;
  rsiM15: CentralRsiAnalysis;
  signal: TradeSignal;
  targetDirection: SignalAction;
  cfg: EmaStochasticProConfig;
}): { score: number; items: ConfidenceBreakdownItem[] } {
  const { emaAnalysis, rsiM15, signal, targetDirection, cfg } = params;
  const smc = emaAnalysis.m15Smc ?? emaAnalysis.smc;
  const isBull =
    targetDirection === 'BUY' ||
    (targetDirection === 'WAIT' && emaAnalysis.overallTrend === 'BULLISH');
  const isBear =
    targetDirection === 'SELL' ||
    (targetDirection === 'WAIT' && emaAnalysis.overallTrend === 'BEARISH');

  const h1Ok = isBull
    ? emaAnalysis.h1.emaBias === 'BULLISH'
    : isBear
      ? emaAnalysis.h1.emaBias === 'BEARISH'
      : false;
  const m15Ok = isBull
    ? emaAnalysis.m15.emaBias === 'BULLISH'
    : isBear
      ? emaAnalysis.m15.emaBias === 'BEARISH'
      : false;
  const smcOk = isBull
    ? smc.bullishSetupPresent && smc.trendStructure === 'BULLISH'
    : isBear
      ? smc.bearishSetupPresent && smc.trendStructure === 'BEARISH'
      : false;
  const liqOk = isBull
    ? smc.lastSweep?.direction === 'BULLISH' || smc.priceZone === 'DISCOUNT'
    : isBear
      ? smc.lastSweep?.direction === 'BEARISH' || smc.priceZone === 'PREMIUM'
      : false;
  const stochOk =
    (isBull && (emaAnalysis.m5.stochCross === 'BULLISH_CROSS' || emaAnalysis.m5.stochZone === 'OVERSOLD')) ||
    (isBear && (emaAnalysis.m5.stochCross === 'BEARISH_CROSS' || emaAnalysis.m5.stochZone === 'OVERBOUGHT'));
  const rsiOk =
    rsiM15.available &&
    rsiM15.value !== null &&
    ((isBull && rsiM15.value >= 45 && rsiM15.value <= 70) ||
      (isBear && rsiM15.value <= 55 && rsiM15.value >= 30));
  const entryOk =
    emaAnalysis.pullbackToEma !== 'NONE' &&
    ((isBull && emaAnalysis.confirmationCandle === 'BULLISH_CLOSE') ||
      (isBear && emaAnalysis.confirmationCandle === 'BEARISH_CLOSE'));
  const rrOk =
    signal.rrRatio >= cfg.minRewardRisk &&
    emaAnalysis.marketCondition === 'TRENDING';

  const items: ConfidenceBreakdownItem[] = [
    {
      label: 'EMA Alignment (H1 + M15)',
      passed: h1Ok && m15Ok,
      points: (h1Ok ? 10 : 0) + (m15Ok ? 10 : 0),
      maxPoints: 20,
      detail: `H1: ${emaAnalysis.h1.emaBias} · M15: ${emaAnalysis.m15.emaBias}`,
    },
    {
      label: 'SMC Market Structure',
      passed: smcOk,
      points: smcOk ? 20 : smc.trendStructure === 'RANGING' ? 0 : isBull && smc.bullishSetupPresent ? 10 : isBear && smc.bearishSetupPresent ? 10 : 0,
      maxPoints: 20,
      detail: `Structure: ${smc.trendStructure}${smc.lastBos ? ` (${smc.lastBos.type})` : ''}`,
    },
    {
      label: 'Liquidity & Zone Quality',
      passed: liqOk,
      points: liqOk ? 15 : 0,
      maxPoints: 15,
      detail: `Zone: ${smc.priceZone}${smc.lastSweep ? ` · ${smc.lastSweep.label}` : ''}`,
    },
    {
      label: 'Entry Pullback & Candle Close',
      passed: entryOk,
      points: entryOk ? 15 : emaAnalysis.pullbackToEma !== 'NONE' ? 7 : 0,
      maxPoints: 15,
      detail: `Pullback: ${emaAnalysis.pullbackToEma} · Close: ${emaAnalysis.confirmationCandle}`,
    },
    {
      label: 'Stochastic (14,3,3) Confirmation',
      passed: stochOk,
      points: stochOk ? 10 : 0,
      maxPoints: 10,
      detail: emaAnalysis.stochNote || `K:${emaAnalysis.m5.stochK ?? '—'} D:${emaAnalysis.m5.stochD ?? '—'}`,
    },
    {
      label: 'RSI (14) Momentum Check',
      passed: rsiOk,
      points: rsiOk ? 10 : 0,
      maxPoints: 10,
      detail: rsiM15.available && rsiM15.value !== null ? `M15 RSI(14): ${rsiM15.value.toFixed(1)}` : 'RSI(14) unavailable',
    },
    {
      label: 'Volatility & Reward-to-Risk',
      passed: rrOk,
      points: rrOk ? 10 : emaAnalysis.marketCondition === 'TRENDING' ? 5 : 0,
      maxPoints: 10,
      detail: `Condition: ${emaAnalysis.marketCondition} · Target R:R 1:${signal.rrRatio}`,
    },
  ];

  const score = Math.min(
    100,
    Math.max(0, items.reduce((acc, item) => acc + item.points, 0))
  );
  return { score, items };
}

export function buildHowToTakeTradeGuide(params: {
  instrument: string;
  direction: SignalAction;
  entryPrice: number | null;
  entryZoneMin: number | null;
  entryZoneMax: number | null;
  stopLoss: number | null;
  tp1: number | null;
  tp2: number | null;
  tp3: number | null;
  rrRatio: number | null;
  timeframe: string;
  rationale: string;
  invalidationLevel: number | null;
  digits?: number;
  contractSize?: number;
}): HowToTakeTradeGuide {
  const digits = params.digits ?? 2;
  const contractSize = params.contractSize ?? 100;
  const fmt = (v: number | null) => (v !== null && Number.isFinite(v) ? `$${v.toFixed(digits)}` : 'N/A');
  const stopDist =
    params.entryPrice !== null && params.stopLoss !== null
      ? Math.abs(params.entryPrice - params.stopLoss)
      : null;

  const exampleBalance = 100;
  const exampleRiskPct = 1;
  const exampleRiskUsd = (exampleBalance * exampleRiskPct) / 100;
  const estimatedLot =
    stopDist && stopDist > 0.1
      ? Math.max(0.01, Math.floor((exampleRiskUsd / (stopDist * contractSize)) * 100) / 100)
      : null;

  const isActionable = params.direction === 'BUY' || params.direction === 'SELL';
  const dirWord = params.direction === 'BUY' ? 'BUY (Long — betting price will go UP)' : params.direction === 'SELL' ? 'SELL (Short — betting price will go DOWN)' : 'WAIT (No trade right now)';

  const tpText = [
    params.tp1 !== null ? `TP1: ${fmt(params.tp1)}` : null,
    params.tp2 !== null ? `TP2: ${fmt(params.tp2)}` : null,
    params.tp3 !== null ? `TP3: ${fmt(params.tp3)}` : null,
  ]
    .filter(Boolean)
    .join(' · ') || 'No active take-profit targets yet.';

  const steps = isActionable
    ? [
        {
          stepNumber: 1,
          title: 'What this signal means',
          content: `Our central strategy detected a ${params.direction} setup on ${params.instrument} (${params.timeframe}) where trend, indicators, and Smart Money Concepts align. Remember: this platform is SIGNALS ONLY — no order is placed automatically.`,
        },
        {
          stepNumber: 2,
          title: 'Should I BUY or SELL?',
          content: `Action: ${dirWord}. Do NOT open the opposite direction against this setup.`,
        },
        {
          stepNumber: 3,
          title: 'Entry price & entry zone',
          content: `Recommended entry is ${fmt(params.entryPrice)}. Acceptable entry zone is ${fmt(params.entryZoneMin)} to ${fmt(params.entryZoneMax)}. Only enter if the live price on your MT5 chart is inside this zone.`,
        },
        {
          stepNumber: 4,
          title: 'Where to place Stop Loss (SL)',
          content: `Set Stop Loss exactly at ${fmt(params.stopLoss)}${stopDist !== null ? ` (~$${stopDist.toFixed(digits)} / ${Math.round(stopDist * 10)} pips risk)` : ''}. Never open a trade without a Stop Loss — it protects your account if the market reverses.`,
        },
        {
          stepNumber: 5,
          title: 'Where to place Take Profit (TP)',
          content: `${tpText}. Planned Risk-to-Reward is ${params.rrRatio ? `1:${params.rrRatio.toFixed(2)}` : 'N/A'}. You can target TP1 for safer profits or split partials across TP1/TP2/TP3.`,
        },
        {
          stepNumber: 6,
          title: 'How to open manually in MT5',
          content: `1) Open your MT5 app. 2) Tap ${params.instrument} → New Order. 3) Select "Market Execution" (or Limit/Stop if waiting). 4) Enter your calculated lot size. 5) Type Stop Loss (${fmt(params.stopLoss)}) and Take Profit (${fmt(params.tp1 ?? params.tp2)}). 6) Double-check direction and tap ${params.direction}.`,
        },
        {
          stepNumber: 7,
          title: 'How to calculate your lot size',
          content: `Formula: Lot Size = (Account Balance × Risk %) ÷ (Stop Distance × ${contractSize}). Example on $${exampleBalance} risking ${exampleRiskPct}% ($${exampleRiskUsd.toFixed(2)}): ${estimatedLot !== null ? `use ${estimatedLot.toFixed(2)} lots` : 'use the calculator below'}. If the minimum 0.01 lot risks more than 2% of your balance, skip the trade or use a smaller Cent account.`,
        },
        {
          stepNumber: 8,
          title: 'What if price has left the entry zone?',
          content: `Do NOT chase it. If price moved past ${params.direction === 'BUY' ? fmt(params.entryZoneMax) : fmt(params.entryZoneMin)}, either wait patiently for a pullback back into the entry zone or skip this signal and wait for the next setup.`,
        },
        {
          stepNumber: 9,
          title: 'When to avoid entering',
          content: `Skip the trade if: (a) the signal status is EXPIRED or CANCELLED, (b) price already closed beyond invalidation (${fmt(params.invalidationLevel)}), (c) your broker spread is abnormally wide, or (d) high-impact USD news (NFP/CPI/FOMC) is minutes away.`,
        },
        {
          stepNumber: 10,
          title: 'How to manage the trade after entry',
          content: `Once ${fmt(params.tp1)} (TP1) is reached, take partial profits (e.g., close 50%) and move your Stop Loss to your entry price (breakeven) to make the remaining trade risk-free. Let the rest aim for ${fmt(params.tp2)}${params.tp3 ? ` / ${fmt(params.tp3)}` : ''}.`,
        },
      ]
    : [
        {
          stepNumber: 1,
          title: 'What WAIT means',
          content: 'Not all strategy confirmations agree right now. Staying out protects your capital from low-quality setups.',
        },
        {
          stepNumber: 2,
          title: 'Should I BUY or SELL?',
          content: 'Neither. Wait patiently until the central engine publishes a confirmed BUY or SELL signal.',
        },
        {
          stepNumber: 3,
          title: 'Current Entry Zone',
          content: 'No active entry zone while market status is WAIT.',
        },
        {
          stepNumber: 4,
          title: 'Stop Loss Guidance',
          content: 'No SL needed right now — do not force an unconfirmed entry.',
        },
        {
          stepNumber: 5,
          title: 'Take Profit Guidance',
          content: 'No TP targets active while waiting for structure + EMA + indicator alignment.',
        },
        {
          stepNumber: 6,
          title: 'Manual MT5 Check',
          content: 'Use this quiet time to review the SMC Analysis page and check your broker spread and margin.',
        },
        {
          stepNumber: 7,
          title: 'Lot Size Preparation',
          content: `When a signal arrives, calculate your lot size using: (Account Balance × Risk %) ÷ (SL Distance × ${contractSize}). Risk 0.5%–1% per trade.`,
        },
        {
          stepNumber: 8,
          title: 'If price spikes suddenly',
          content: 'Never chase sudden candles. Let structure confirm a clean pullback after volatility settles.',
        },
        {
          stepNumber: 9,
          title: 'When to avoid trading',
          content: 'Avoid trading during choppy/sideways EMAs, H1 vs M15 disagreement, high-impact USD news, or stale/offline price feeds.',
        },
        {
          stepNumber: 10,
          title: 'Stay Alert',
          content: 'Enable Notifications in this app so you see immediately when a verified BUY or SELL setup is published.',
        },
      ];

  return {
    steps,
    chasingWarning:
      'IMPORTANT: Never chase a missed entry or trade an EXPIRED / CANCELLED signal. Missing one trade costs nothing — chasing a late entry ruins Risk-to-Reward.',
    lotSizeFormula: {
      exampleBalance,
      exampleRiskPct,
      exampleRiskUsd,
      stopDistancePrice: stopDist !== null ? round2(stopDist) : null,
      contractSize,
      formulaText: `Lots = (Balance × Risk%) ÷ (SL Distance × ${contractSize})`,
      estimatedLot,
    },
    glossary: [
      { term: 'Entry Zone', meaning: 'The acceptable price range where the setup stays valid without hurting Risk-to-Reward.' },
      { term: 'Stop Loss (SL)', meaning: 'Automatic exit order on MT5 that caps your maximum loss if the market moves against you.' },
      { term: 'Take Profit (TP)', meaning: 'Target price where MT5 closes your trade (or partial lot) to lock in profit.' },
      { term: 'Risk-to-Reward (R:R)', meaning: 'How much you aim to gain compared to what you risk. 1:2 means risking $10 to aim for $20.' },
      { term: 'BOS (Break of Structure)', meaning: 'Price closes beyond a prior swing high/low in the same direction, confirming trend continuation.' },
      { term: 'CHoCH (Change of Character)', meaning: 'First candle close breaking the opposite swing, warning that the trend may be shifting.' },
      { term: 'Order Block (OB)', meaning: 'The last opposite candle before a strong move where institutional orders likely entered.' },
      { term: 'FVG (Fair Value Gap)', meaning: 'A 3-candle price imbalance that price often returns to fill before continuing.' },
      { term: 'Liquidity Sweep (BSL/SSL)', meaning: 'Price spikes above old highs (Buy-Side Liquidity) or below old lows (Sell-Side Liquidity) then rejects back inside.' },
      { term: 'EMA 9 / 21 / 50 / 200', meaning: 'Moving averages tracking fast (9), short-term (21), medium-term (50), and long-term (200) price trend.' },
      { term: 'RSI 14', meaning: 'Momentum indicator from 0 to 100. Above 70 = overbought; below 30 = oversold.' },
      { term: 'ATR 14', meaning: 'Average True Range measuring how much Gold moves per candle — used to place safe Stop Loss distances.' },
    ],
  };
}

export function classifySignalConfidence(params: {
  action: SignalAction;
  strategyMode: StrategyMode;
  score: number;
  smcConfirmed: boolean;
  stochConfirmed: boolean;
  emaAligned: boolean;
}): SignalConfidenceLevel {
  if (params.action === 'WAIT') {
    if (params.smcConfirmed && params.stochConfirmed) return 'Developing setup';
    if (params.score >= 45) return 'Developing setup';
    return 'No valid signal';
  }
  if (params.strategyMode === 'STRICT') {
    return params.score >= 75 && params.smcConfirmed && params.stochConfirmed && params.emaAligned
      ? 'High confidence'
      : 'Moderate confidence';
  }
  if (params.strategyMode === 'BALANCED') {
    if (params.score >= 75 && params.smcConfirmed && params.stochConfirmed && params.emaAligned) {
      return 'High confidence';
    }
    if (params.smcConfirmed && params.stochConfirmed) {
      return 'Moderate confidence';
    }
    return 'Developing setup';
  }
  // EASY mode: excludes EMA from confidence gate
  if (params.score >= 75 && params.smcConfirmed && params.stochConfirmed) {
    return 'High confidence';
  }
  if (params.smcConfirmed && params.stochConfirmed) {
    return 'Moderate confidence';
  }
  return 'Developing setup';
}

export function buildComprehensiveMarketAnalysis(params: {
  instrument: string;
  h1Candles: M15Candle[];
  m15Candles: M15Candle[];
  m5Candles: M15Candle[];
  emaAnalysis: EmaStochasticProSnapshot;
  signal: TradeSignal;
  settings: StrategySettings;
  levels: DaySessionLevels;
  phase: SessionPhase;
  latestPrice: number | null;
  feedConnected: boolean;
  isWeekend: boolean;
  dataSourceLabel: string;
  symbolSpec?: SymbolSpecification | null;
  activeMode?: StrategyMode;
  aiVerdictOverride?: {
    action?: SignalAction;
    summary: string;
    source: 'GEMINI_AI' | 'DETERMINISTIC_ENGINE';
    confirmationsSufficient: boolean;
  } | null;
  nowMs?: number;
}): CentralMarketAnalysisSnapshot {
  const {
    instrument,
    h1Candles,
    m15Candles,
    m5Candles,
    emaAnalysis,
    signal,
    settings,
    phase,
    latestPrice,
    feedConnected,
    isWeekend,
    dataSourceLabel,
    aiVerdictOverride,
    nowMs = Date.now(),
  } = params;

  const cfg = mergeEmaProConfig(settings.emaPro);
  const spec = params.symbolSpec ?? DEFAULT_SYMBOL_SPEC;
  const clk = getLusakaClock(nowMs);
  const closedM15 = filterClosedCandles(m15Candles);
  const closedM5 = filterClosedCandles(m5Candles);
  const closedH1 = filterClosedCandles(h1Candles);
  const smcSource = closedM15.length >= 30 ? closedM15 : closedM5;
  const smcTimeframe: 'M15' | 'M5' | 'NONE' =
    closedM15.length >= 30 ? 'M15' : closedM5.length >= 30 ? 'M5' : 'NONE';
  const smc = smcTimeframe === 'M15' ? (emaAnalysis.m15Smc ?? emaAnalysis.smc) : emaAnalysis.smc;
  const dataAvailable = closedM5.length >= 20 || closedM15.length >= 20;

  const currentPrice =
    typeof latestPrice === 'number' && Number.isFinite(latestPrice) && latestPrice > 0
      ? roundToDigits(latestPrice, spec.digits)
      : closedM5.length > 0
        ? closedM5[closedM5.length - 1].close
        : closedM15.length > 0
          ? closedM15[closedM15.length - 1].close
          : null;

  // Direction over recent closed bars
  let recentDirection: CentralMarketAnalysisSnapshot['marketOverview']['recentDirection'] = 'UNAVAILABLE';
  const dirBars = closedM5.length >= 6 ? closedM5.slice(-6) : closedM15.slice(-6);
  if (dirBars.length >= 3) {
    const delta = dirBars[dirBars.length - 1].close - dirBars[0].close;
    if (delta > 0.35) recentDirection = 'UP';
    else if (delta < -0.35) recentDirection = 'DOWN';
    else recentDirection = 'SIDEWAYS';
  }

  const rsiM15 = classifyRsi(closedM15, 14);
  const rsiM5 = classifyRsi(closedM5, 14);
  const atrM15 = classifyAtr(emaAnalysis.m15.atr, currentPrice, cfg.atrSlMultiplier, 'M15');
  const atrM5 = classifyAtr(emaAnalysis.m5.atr, currentPrice, cfg.atrSlMultiplier, 'M5');
  const m5Stoch = calculateStochastic(
    closedM5,
    cfg.stochK,
    cfg.stochD,
    cfg.stochSlowing,
    cfg.stochOverbought,
    cfg.stochOversold
  );

  const emaH1 = analyzeDetailedEmas(closedH1, 'H1', cfg, smc.trendStructure);
  const emaM15 = analyzeDetailedEmas(closedM15, 'M15', cfg, smc.trendStructure);
  const emaM5 = analyzeDetailedEmas(closedM5, 'M5', cfg, smc.trendStructure);

  let crossTimeframeAgreement: CentralMarketAnalysisSnapshot['emaAnalysis']['crossTimeframeAgreement'] = 'UNAVAILABLE';
  if (emaH1.available && emaM15.available) {
    if (emaH1.alignment === 'CHOPPY' || emaM15.alignment === 'CHOPPY') {
      crossTimeframeAgreement = 'CHOPPY';
    } else if (emaH1.alignment === 'BULLISH_ALIGNED' && emaM15.alignment === 'BULLISH_ALIGNED') {
      crossTimeframeAgreement = 'ALIGNED_BULLISH';
    } else if (emaH1.alignment === 'BEARISH_ALIGNED' && emaM15.alignment === 'BEARISH_ALIGNED') {
      crossTimeframeAgreement = 'ALIGNED_BEARISH';
    } else {
      crossTimeframeAgreement = 'CONFLICTING';
    }
  }

  // Liquidity Pools from real swings & EQH/EQL
  const buySidePools: CentralLiquidityPoolItem[] = [];
  const sellSidePools: CentralLiquidityPoolItem[] = [];
  for (const sh of smc.swingHighs.slice(-4)) {
    const swept = smc.lastSweep?.direction === 'BEARISH' && Math.abs(smc.lastSweep.sweptLevel - sh.price) < 0.3;
    buySidePools.push({
      type: 'BSL',
      price: sh.price,
      status: swept ? 'SWEPT' : 'ACTIVE',
      timeLusaka: sh.timeLusaka,
      note: swept ? 'Swept with bearish rejection close.' : 'Resting buy-side stops above swing high.',
    });
  }
  for (const eqh of smc.equalHighs) {
    buySidePools.push({
      type: 'EQH',
      price: eqh,
      status: 'ACTIVE',
      timeLusaka: null,
      note: 'Equal Highs liquidity pool — strong magnet for price.',
    });
  }
  for (const sl of smc.swingLows.slice(-4)) {
    const swept = smc.lastSweep?.direction === 'BULLISH' && Math.abs(smc.lastSweep.sweptLevel - sl.price) < 0.3;
    sellSidePools.push({
      type: 'SSL',
      price: sl.price,
      status: swept ? 'SWEPT' : 'ACTIVE',
      timeLusaka: sl.timeLusaka,
      note: swept ? 'Swept with bullish rejection close.' : 'Resting sell-side stops below swing low.',
    });
  }
  for (const eql of smc.equalLows) {
    sellSidePools.push({
      type: 'EQL',
      price: eql,
      status: 'ACTIVE',
      timeLusaka: null,
      note: 'Equal Lows liquidity pool — strong magnet for price.',
    });
  }

  const potentialTargets: Array<{ label: string; price: number; side: 'ABOVE' | 'BELOW' }> = [];
  if (currentPrice !== null) {
    const above = buySidePools
      .filter((p) => p.price > currentPrice)
      .sort((a, b) => a.price - b.price)[0];
    const below = sellSidePools
      .filter((p) => p.price < currentPrice)
      .sort((a, b) => b.price - a.price)[0];
    if (above) potentialTargets.push({ label: `${above.type} Pool`, price: above.price, side: 'ABOVE' });
    if (below) potentialTargets.push({ label: `${below.type} Pool`, price: below.price, side: 'BELOW' });
  }

  const obs = classifyOrderBlocks(smcSource, smc);
  const fvgs = classifyFvgs(smcSource, smc);

  const recentConfirmedEvents: Array<NonNullable<SmcAnalysis['lastBos']> & { confirmationLabel: 'CONFIRMED' }> = [];
  if (smc.lastBos) recentConfirmedEvents.push({ ...smc.lastBos, confirmationLabel: 'CONFIRMED' });
  if (smc.lastChoch) recentConfirmedEvents.push({ ...smc.lastChoch, confirmationLabel: 'CONFIRMED' });
  recentConfirmedEvents.sort((a, b) => b.openTimeMs - a.openTimeMs);

  const bullishCase: string[] = [];
  const bearishCase: string[] = [];
  const agreeingFactors: string[] = [];
  const disagreeingFactors: string[] = [];

  if (emaH1.alignment === 'BULLISH_ALIGNED') bullishCase.push('H1 EMAs (9/21/50/200) are bullishly aligned.');
  if (emaH1.alignment === 'BEARISH_ALIGNED') bearishCase.push('H1 EMAs (9/21/50/200) are bearishly aligned.');
  if (emaM15.alignment === 'BULLISH_ALIGNED') bullishCase.push('M15 EMAs confirm bullish momentum.');
  if (emaM15.alignment === 'BEARISH_ALIGNED') bearishCase.push('M15 EMAs confirm bearish momentum.');
  if (smc.trendStructure === 'BULLISH') bullishCase.push(`${smcTimeframe} SMC structure is BULLISH (${smc.lastBos?.type ?? 'higher highs/lows'}).`);
  if (smc.trendStructure === 'BEARISH') bearishCase.push(`${smcTimeframe} SMC structure is BEARISH (${smc.lastBos?.type ?? 'lower highs/lows'}).`);
  if (smc.lastSweep?.direction === 'BULLISH') bullishCase.push(`Recent bullish sweep: ${smc.lastSweep.label}.`);
  if (smc.lastSweep?.direction === 'BEARISH') bearishCase.push(`Recent bearish sweep: ${smc.lastSweep.label}.`);
  if (obs.bullishObs.some((o) => o.status === 'FRESH')) bullishCase.push('Fresh bullish Order Block support below price.');
  if (obs.bearishObs.some((o) => o.status === 'FRESH')) bearishCase.push('Fresh bearish Order Block resistance above price.');
  if (rsiM15.condition === 'BULLISH_MOMENTUM' || rsiM15.condition === 'OVERSOLD') {
    bullishCase.push(`M15 RSI(14) at ${rsiM15.value?.toFixed(1)} supports upside.`);
  }
  if (rsiM15.condition === 'BEARISH_MOMENTUM' || rsiM15.condition === 'OVERBOUGHT') {
    bearishCase.push(`M15 RSI(14) at ${rsiM15.value?.toFixed(1)} supports downside.`);
  }

  if (crossTimeframeAgreement === 'ALIGNED_BULLISH' || crossTimeframeAgreement === 'ALIGNED_BEARISH') {
    agreeingFactors.push('H1 & M15 EMA alignment agree.');
  } else if (crossTimeframeAgreement === 'CONFLICTING') {
    disagreeingFactors.push('H1 and M15 EMAs disagree on direction.');
  } else if (crossTimeframeAgreement === 'CHOPPY') {
    disagreeingFactors.push('EMAs are compressed in sideways chop.');
  }
  if (emaM15.smcAgreement === 'AGREES') agreeingFactors.push('M15 EMAs agree with SMC market structure.');
  if (emaM15.smcAgreement === 'DISAGREES') disagreeingFactors.push('M15 EMAs disagree with SMC market structure.');
  if (smc.priceZone === 'PREMIUM' && emaH1.alignment === 'BULLISH_ALIGNED') {
    disagreeingFactors.push('Price is in SMC Premium (>50% of range) — risky for chasing buys.');
  }
  if (smc.priceZone === 'DISCOUNT' && emaH1.alignment === 'BEARISH_ALIGNED') {
    disagreeingFactors.push('Price is in SMC Discount (<50% of range) — risky for chasing sells.');
  }
  if (!feedConnected) disagreeingFactors.push('Live TickerAll feed is currently disconnected.');

  const conf = buildConfidenceBreakdown({
    emaAnalysis,
    rsiM15,
    signal,
    targetDirection: signal.action,
    cfg,
  });

  const entryPrice = signal.entry;
  const zoneHalf = Math.max(0.5, round2((emaAnalysis.m5.atr ?? 1.2) * 0.45));
  const entryZoneMin = entryPrice !== null && signal.action !== 'WAIT' ? roundToDigits(entryPrice - zoneHalf, spec.digits) : null;
  const entryZoneMax = entryPrice !== null && signal.action !== 'WAIT' ? roundToDigits(entryPrice + zoneHalf, spec.digits) : null;
  const invalidationLevel =
    signal.stop !== null
      ? signal.stop
      : emaH1.alignment === 'BULLISH_ALIGNED'
        ? smc.swingLows[smc.swingLows.length - 1]?.price ?? null
        : emaH1.alignment === 'BEARISH_ALIGNED'
          ? smc.swingHighs[smc.swingHighs.length - 1]?.price ?? null
          : null;

  const spreadPts = emaAnalysis.spreadEvaluation?.spreadPoints ?? null;
  const spreadLabel =
    spreadPts !== null && spreadPts > 0
      ? `${spreadPts} pts (${emaAnalysis.spreadEvaluation?.classification ?? 'NORMAL'})`
      : 'Single-price TickerAll feed';

  const marketBias: CentralMarketAnalysisSnapshot['marketOverview']['marketBias'] =
    !dataAvailable
      ? 'UNAVAILABLE'
      : emaAnalysis.overallTrend === 'BULLISH'
        ? 'BULLISH'
        : emaAnalysis.overallTrend === 'BEARISH'
          ? 'BEARISH'
          : 'NEUTRAL';

  const finalAction: SignalAction = aiVerdictOverride?.action ?? signal.action;
  const confirmationsSufficient =
    aiVerdictOverride?.confirmationsSufficient ?? (signal.action === 'BUY' || signal.action === 'SELL');

  const liquidityTargetText =
    potentialTargets.length > 0
      ? potentialTargets.map((t) => `${t.label} ${t.side} @ $${t.price.toFixed(spec.digits)}`).join(' · ')
      : 'No confirmed liquidity target available yet.';

  const multiTimeframeAlignment = buildMultiTimeframeAlignment({
    emaAnalysis,
    emaH1,
    emaM15,
    smc,
    signal: { ...signal, action: finalAction },
    disagreeingFactors,
    feedConnected,
  });

  const whatToWaitFor =
    confirmationsSufficient
      ? `Setup is confirmed. Only enter inside ${entryZoneMin !== null ? `$${entryZoneMin.toFixed(spec.digits)}–$${entryZoneMax?.toFixed(spec.digits)}` : 'the entry zone'} and respect the Stop Loss.`
      : multiTimeframeAlignment.rejectionReasons[0] ||
        disagreeingFactors[0] ||
        signal.blockReason ||
        'Wait for H1 + M15 EMAs, SMC structure, and M5 entry confirmation on closed candles.';

  return {
    generatedAt: new Date(nowMs).toISOString(),
    lusakaTime: clk.timeLusaka,
    instrument,
    dataAvailable,
    feedConnected,
    dataSourceLabel,
    unavailableReason: dataAvailable
      ? null
      : 'Insufficient closed TickerAll candles to compute full SMC & indicator structure yet.',
    marketOverview: {
      currentPrice,
      recentDirection,
      marketBias,
      htfTrend: dataAvailable ? emaAnalysis.h1.emaBias === 'BULLISH' ? 'BULLISH' : emaAnalysis.h1.emaBias === 'BEARISH' ? 'BEARISH' : 'SIDEWAYS' : 'UNAVAILABLE',
      ltfTrend: dataAvailable ? emaAnalysis.m15.emaBias === 'BULLISH' ? 'BULLISH' : emaAnalysis.m15.emaBias === 'BEARISH' ? 'BEARISH' : 'SIDEWAYS' : 'UNAVAILABLE',
      marketCondition: emaAnalysis.marketCondition,
      volatilityLabel: atrM5.volatilityLabel !== 'UNAVAILABLE' ? atrM5.volatilityLabel : atrM15.volatilityLabel,
      spreadPoints: spreadPts,
      spreadLabel,
      sessionPhase: phase,
      isWeekend,
    },
    marketStructure: {
      available: smcTimeframe !== 'NONE' && (smc.swingHighs.length > 0 || smc.swingLows.length > 0),
      timeframeUsed: smcTimeframe,
      trendStructure: smcTimeframe !== 'NONE' ? smc.trendStructure : 'UNAVAILABLE',
      sequenceLabel: buildStructureSequenceLabel(smc),
      swingHighs: smc.swingHighs,
      swingLows: smc.swingLows,
      lastBos: smc.lastBos,
      lastChoch: smc.lastChoch,
      recentConfirmedEvents,
      plainSummary:
        smcTimeframe === 'NONE'
          ? 'Not enough closed bars yet for non-repainting structure confirmation.'
          : `${smcTimeframe} confirmed structure is ${smc.trendStructure}. ${smc.lastBos ? `Last Break of Structure: ${smc.lastBos.type} @ $${smc.lastBos.price.toFixed(2)}.` : 'No recent BOS.'} ${smc.lastChoch ? `Last Change of Character: ${smc.lastChoch.type} @ $${smc.lastChoch.price.toFixed(2)}.` : ''}`.trim(),
    },
    liquidityAnalysis: {
      available: buySidePools.length > 0 || sellSidePools.length > 0 || smc.lastSweep !== null,
      buySidePools,
      sellSidePools,
      equalHighs: smc.equalHighs,
      equalLows: smc.equalLows,
      lastSweep: smc.lastSweep,
      potentialTargets,
      plainSummary: smc.lastSweep
        ? `Confirmed sweep: ${smc.lastSweep.label}. ${liquidityTargetText}`
        : `No fresh sweep in last 10 closed bars. ${liquidityTargetText}`,
    },
    orderBlockAnalysis: {
      available: obs.bullishObs.length > 0 || obs.bearishObs.length > 0,
      bullishObs: obs.bullishObs,
      bearishObs: obs.bearishObs,
      plainSummary: (() => {
        const all = [...obs.bullishObs, ...obs.bearishObs];
        if (all.length === 0) return 'No active Order Blocks currently detected on closed candles.';
        const fresh = all.filter((o) => o.status === 'FRESH').length;
        const mit = all.filter((o) => o.status === 'MITIGATED').length;
        const inv = all.filter((o) => o.status === 'INVALIDATED').length;
        return `Tracking ${all.length} Order Block(s): ${fresh} fresh, ${mit} mitigated, ${inv} invalidated (isolated OBs never trigger signals).`;
      })(),
    },
    fvgAnalysis: {
      available: fvgs.bullishFvgs.length > 0 || fvgs.bearishFvgs.length > 0,
      bullishFvgs: fvgs.bullishFvgs,
      bearishFvgs: fvgs.bearishFvgs,
      plainSummary: (() => {
        const all = [...fvgs.bullishFvgs, ...fvgs.bearishFvgs];
        if (all.length === 0) return 'No active Fair Value Gaps currently open.';
        const open = all.filter((f) => f.status === 'OPEN').length;
        const part = all.filter((f) => f.status === 'PARTIALLY_FILLED').length;
        const filled = all.filter((f) => f.status === 'FILLED').length;
        return `Tracking ${all.length} FVG zone(s): ${open} open, ${part} partially filled, ${filled} filled (mitigated).`;
      })(),
    },
    emaAnalysis: {
      h1: emaH1,
      m15: emaM15,
      m5: emaM5,
      crossTimeframeAgreement,
      plainSummary:
        crossTimeframeAgreement === 'ALIGNED_BULLISH'
          ? 'H1 and M15 EMAs are fully aligned upward. EMA crossover alone still does NOT trigger a signal without SMC & momentum.'
          : crossTimeframeAgreement === 'ALIGNED_BEARISH'
            ? 'H1 and M15 EMAs are fully aligned downward. EMA crossover alone still does NOT trigger a signal without SMC & momentum.'
            : crossTimeframeAgreement === 'CONFLICTING'
              ? 'Higher and lower timeframe EMAs disagree — this lowers trade quality and favours waiting.'
              : crossTimeframeAgreement === 'CHOPPY'
                ? 'EMAs are tightly squeezed together (sideways market) — avoid entering during chop.'
                : 'Warming up closed candles for full EMA 9/21/50/200 evaluation.',
    },
    momentumAndVolatility: {
      rsi14M15: rsiM15,
      rsi14M5: rsiM5,
      atrM15,
      atrM5,
      stochasticM5: {
        k: m5Stoch.k,
        d: m5Stoch.d,
        zone: m5Stoch.zone,
        cross: m5Stoch.cross,
        note: emaAnalysis.stochNote || 'Calculating Stochastic (14,3,3)...',
      },
    },
    tradeSetupAnalysis: {
      bullishCase: bullishCase.length > 0 ? bullishCase : ['No strong bullish confirmation factors currently active.'],
      bearishCase: bearishCase.length > 0 ? bearishCase : ['No strong bearish confirmation factors currently active.'],
      agreeingFactors,
      disagreeingFactors,
      invalidationLevel,
      invalidationReason:
        invalidationLevel !== null
          ? `A closed candle beyond $${invalidationLevel.toFixed(spec.digits)} invalidates this setup.`
          : 'No active invalidation level while market is waiting.',
      recommendedDirection: finalAction,
      entryPrice: signal.action !== 'WAIT' ? entryPrice : null,
      entryZoneMin,
      entryZoneMax,
      stopLoss: signal.stop,
      tp1: signal.tp1,
      tp2: signal.tp2,
      tp3: signal.tp3 ?? null,
      rrRatio: signal.action !== 'WAIT' ? signal.rrRatio : null,
      confidenceScore: conf.score,
      confidenceBreakdown: conf.items,
      priceZone: smc.priceZone,
      dealingRangeHigh: smc.dealingRangeHigh,
      dealingRangeLow: smc.dealingRangeLow,
      equilibriumPrice: smc.equilibriumPrice,
      disclaimer:
        'Confidence score measures strategy rule confirmations only. It is NOT a guaranteed win probability.',
    },
    finalVerdict: {
      action: finalAction,
      headline:
        finalAction === 'BUY'
          ? `BUY Setup Confirmed (${conf.score}/100 confirmations)`
          : finalAction === 'SELL'
            ? `SELL Setup Confirmed (${conf.score}/100 confirmations)`
            : multiTimeframeAlignment.alignedLabel,
      currentDirection:
        marketBias === 'UNAVAILABLE'
          ? 'Unavailable (warming up candles)'
          : `${marketBias} (H1: ${multiTimeframeAlignment.h1Bias}, M15: ${multiTimeframeAlignment.m15Setup.replace(/_/g, ' ')}, M5: ${multiTimeframeAlignment.m5Entry})`,
      actionToTake:
        aiVerdictOverride?.summary ||
        (finalAction === 'BUY'
          ? `Look for a manual BUY inside the entry zone with SL at $${signal.stop?.toFixed(spec.digits) ?? '—'}.`
          : finalAction === 'SELL'
            ? `Look for a manual SELL inside the entry zone with SL at $${signal.stop?.toFixed(spec.digits) ?? '—'}.`
            : 'Do not enter a trade right now. Protect your capital and wait for full H1 + M15 + M5 alignment.'),
      liquidityTarget: liquidityTargetText,
      structureSummary: `${smc.trendStructure}${smc.lastBos ? ` · Last BOS: ${smc.lastBos.type} @ $${smc.lastBos.price.toFixed(2)}` : ''}`,
      emaSummary: `H1 ${emaH1.alignment.replace('_', ' ')} / M15 ${emaM15.alignment.replace('_', ' ')}`,
      rsiSummary: rsiM15.available && rsiM15.value !== null ? `M15 RSI(14): ${rsiM15.value.toFixed(1)} (${rsiM15.condition})` : 'RSI(14) unavailable',
      confirmationsSufficient,
      whatToWaitFor,
      source: aiVerdictOverride?.source ?? 'DETERMINISTIC_ENGINE',
      updatedAt: new Date(nowMs).toISOString(),
    },
    multiTimeframeAlignment,
    activeMode: params.activeMode ?? 'BALANCED',
    confidenceLevel: classifySignalConfidence({
      action: finalAction,
      strategyMode: params.activeMode ?? 'BALANCED',
      score: conf.score,
      smcConfirmed: smc.bullishSetupPresent || smc.bearishSetupPresent,
      stochConfirmed: emaAnalysis.m5.stochCross !== 'NONE',
      emaAligned:
        (finalAction === 'BUY' && emaH1.alignment === 'BULLISH_ALIGNED' && emaM15.alignment === 'BULLISH_ALIGNED') ||
        (finalAction === 'SELL' && emaH1.alignment === 'BEARISH_ALIGNED' && emaM15.alignment === 'BEARISH_ALIGNED') ||
        (finalAction === 'WAIT' && emaH1.alignment !== 'UNAVAILABLE' && emaH1.alignment === emaM15.alignment),
    }),
  };
}
