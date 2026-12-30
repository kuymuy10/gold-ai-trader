import type { SignalAction } from '../types/connectivity.ts';

export type RrBandColor = 'GREEN' | 'BLUE' | 'YELLOW' | 'RED' | 'NONE';

export interface MinimumRrConfig {
  minTp1Rr: number;
  minTp2Rr: number;
  minTp3Rr: number;
  enforceMinimumRr: boolean;
  /** Optional reliable per-trade round-trip cost expressed in price points (never fabricated). */
  transactionCostPoints?: number | null;
}

export const DEFAULT_MIN_RR_CONFIG: MinimumRrConfig = {
  minTp1Rr: 1,
  minTp2Rr: 2,
  minTp3Rr: 3,
  enforceMinimumRr: true,
  transactionCostPoints: null,
};

export interface SignalRiskRewardBreakdown {
  /** Absolute price distance between entry price and Stop Loss (always >= 0, never monetary profit). */
  riskPoints: number | null;
  tp1RewardPoints: number | null;
  tp2RewardPoints: number | null;
  tp3RewardPoints: number | null;
  tp1Rr: number | null;
  tp2Rr: number | null;
  tp3Rr: number | null;
  /** Highest planned target RR (TP3 if set, else TP2, else TP1). */
  plannedRr: number | null;
  /** Achieved RR calculated from actual entry and exit price distances (before transaction costs). */
  achievedRr: number | null;
  /** Realized RR after deducting reliable transaction cost points (equals achievedRr if no cost data). */
  realizedRr: number | null;
  /** Transaction cost in price points used in realizedRr calculation, if provided. */
  transactionCostPoints: number | null;
  /** Color tier for planned RR / individual target RR. */
  plannedColor: RrBandColor;
  /** True if planned RR metrics meet configured minimums (when valid targets exist). */
  meetsMinimumRr: boolean;
  /** Detailed validation notes if targets are invalid, divide-by-zero guarded, or below minimum RR. */
  validationNotes: string[];
}

function isPositiveFinite(v: unknown): v is number {
  return typeof v === 'number' && Number.isFinite(v) && v > 0;
}

function roundRr(v: number): number {
  return Math.round(v * 100) / 100;
}

/**
 * Formats an RR multiple into clean ratio text: e.g. 1 -> "1:1", 2 -> "1:2", 1.5 -> "1:1.5", 2.25 -> "1:2.25".
 */
export function formatRrRatio(rr: number | null | undefined): string {
  if (typeof rr !== 'number' || !Number.isFinite(rr)) return '—';
  const rounded = roundRr(rr);
  if (Math.abs(rounded - Math.round(rounded)) < 0.005) {
    return `1:${Math.round(rounded)}`;
  }
  const fixed = rounded.toFixed(2).replace(/0$/, '');
  return `1:${fixed}`;
}

/**
 * Formats a signed achieved/realized RR ratio (e.g. +2.00R, -1.00R, 0.00R).
 */
export function formatAchievedRr(rr: number | null | undefined): string {
  if (typeof rr !== 'number' || !Number.isFinite(rr)) return '—';
  const rounded = roundRr(rr);
  const sign = rounded > 0 ? '+' : '';
  if (Math.abs(rounded - Math.round(rounded)) < 0.005) {
    return `${sign}${Math.round(rounded)}R`;
  }
  return `${sign}${rounded.toFixed(2).replace(/0$/, '')}R`;
}

/**
 * Exact RR color indicators:
 * - GREEN: >= 1:3
 * - BLUE: >= 1:2 and < 1:3
 * - YELLOW: >= 1:1 and < 1:2
 * - RED: < 1:1
 */
export function getRrBandColor(rr: number | null | undefined): RrBandColor {
  if (typeof rr !== 'number' || !Number.isFinite(rr)) return 'NONE';
  if (rr >= 3) return 'GREEN';
  if (rr >= 2) return 'BLUE';
  if (rr >= 1) return 'YELLOW';
  return 'RED';
}

export function getRrColorEmoji(rr: number | null | undefined): string {
  const c = getRrBandColor(rr);
  if (c === 'GREEN') return '🟢';
  if (c === 'BLUE') return '🔵';
  if (c === 'YELLOW') return '🟡';
  if (c === 'RED') return '🔴';
  return '⚪';
}

export function getRrBadgeClasses(rr: number | null | undefined): string {
  const c = getRrBandColor(rr);
  if (c === 'GREEN') return 'border-emerald-500/45 bg-emerald-500/15 text-emerald-300';
  if (c === 'BLUE') return 'border-sky-500/45 bg-sky-500/15 text-sky-300';
  if (c === 'YELLOW') return 'border-amber-400/45 bg-amber-400/15 text-amber-300';
  if (c === 'RED') return 'border-rose-500/45 bg-rose-500/15 text-rose-300';
  return 'border-white/10 bg-white/[0.03] text-slate-400';
}

export function getRrTextClass(rr: number | null | undefined): string {
  const c = getRrBandColor(rr);
  if (c === 'GREEN') return 'text-emerald-400';
  if (c === 'BLUE') return 'text-sky-400';
  if (c === 'YELLOW') return 'text-amber-300';
  if (c === 'RED') return 'text-rose-400';
  return 'text-slate-400';
}

/**
 * Calculates directional achieved RR from actual entry and exit prices.
 * Returns null if entry/exit/risk are missing or invalid (never divides by zero).
 */
export function calculateAchievedRr(params: {
  direction: SignalAction;
  entryPrice: number | null | undefined;
  stopLoss: number | null | undefined;
  exitPrice: number | null | undefined;
  transactionCostPoints?: number | null;
}): { achievedRr: number | null; realizedRr: number | null } {
  const { direction, entryPrice, stopLoss, exitPrice, transactionCostPoints } = params;
  if (direction !== 'BUY' && direction !== 'SELL') {
    return { achievedRr: null, realizedRr: null };
  }
  if (!isPositiveFinite(entryPrice) || !isPositiveFinite(stopLoss) || !isPositiveFinite(exitPrice)) {
    return { achievedRr: null, realizedRr: null };
  }
  const risk = Math.abs(entryPrice - stopLoss);
  if (risk <= 1e-9) {
    return { achievedRr: null, realizedRr: null };
  }
  const rawMove = direction === 'BUY' ? exitPrice - entryPrice : entryPrice - exitPrice;
  const achievedRr = roundRr(rawMove / risk);
  const cost =
    typeof transactionCostPoints === 'number' && Number.isFinite(transactionCostPoints) && transactionCostPoints > 0
      ? transactionCostPoints
      : 0;
  const realizedRr = roundRr((rawMove - cost) / risk);
  return { achievedRr, realizedRr };
}

/**
 * Calculates full Risk, TP1/TP2/TP3 Reward, RR ratios, color tier, and minimum-RR validation
 * for any BUY or SELL signal. Strictly prevents divide-by-zero and never returns fabricated values.
 */
export function calculateSignalRiskReward(params: {
  direction: SignalAction;
  entryPrice: number | null | undefined;
  stopLoss: number | null | undefined;
  tp1: number | null | undefined;
  tp2: number | null | undefined;
  tp3: number | null | undefined;
  actualEntryPrice?: number | null;
  actualExitPrice?: number | null;
  transactionCostPoints?: number | null;
  minRrConfig?: Partial<MinimumRrConfig> | null;
}): SignalRiskRewardBreakdown {
  const {
    direction,
    entryPrice,
    stopLoss,
    tp1,
    tp2,
    tp3,
    actualEntryPrice,
    actualExitPrice,
    transactionCostPoints,
    minRrConfig,
  } = params;

  const minCfg: MinimumRrConfig = {
    minTp1Rr:
      typeof minRrConfig?.minTp1Rr === 'number' && Number.isFinite(minRrConfig.minTp1Rr) && minRrConfig.minTp1Rr > 0
        ? roundRr(minRrConfig.minTp1Rr)
        : DEFAULT_MIN_RR_CONFIG.minTp1Rr,
    minTp2Rr:
      typeof minRrConfig?.minTp2Rr === 'number' && Number.isFinite(minRrConfig.minTp2Rr) && minRrConfig.minTp2Rr > 0
        ? roundRr(minRrConfig.minTp2Rr)
        : DEFAULT_MIN_RR_CONFIG.minTp2Rr,
    minTp3Rr:
      typeof minRrConfig?.minTp3Rr === 'number' && Number.isFinite(minRrConfig.minTp3Rr) && minRrConfig.minTp3Rr > 0
        ? roundRr(minRrConfig.minTp3Rr)
        : DEFAULT_MIN_RR_CONFIG.minTp3Rr,
    enforceMinimumRr:
      typeof minRrConfig?.enforceMinimumRr === 'boolean'
        ? minRrConfig.enforceMinimumRr
        : DEFAULT_MIN_RR_CONFIG.enforceMinimumRr,
    transactionCostPoints:
      typeof transactionCostPoints === 'number' && Number.isFinite(transactionCostPoints) && transactionCostPoints >= 0
        ? roundRr(transactionCostPoints)
        : typeof minRrConfig?.transactionCostPoints === 'number' &&
            Number.isFinite(minRrConfig.transactionCostPoints) &&
            minRrConfig.transactionCostPoints >= 0
          ? roundRr(minRrConfig.transactionCostPoints)
          : null,
  };

  const validationNotes: string[] = [];

  if (direction !== 'BUY' && direction !== 'SELL') {
    return {
      riskPoints: null,
      tp1RewardPoints: null,
      tp2RewardPoints: null,
      tp3RewardPoints: null,
      tp1Rr: null,
      tp2Rr: null,
      tp3Rr: null,
      plannedRr: null,
      achievedRr: null,
      realizedRr: null,
      transactionCostPoints: minCfg.transactionCostPoints ?? null,
      plannedColor: 'NONE',
      meetsMinimumRr: false,
      validationNotes: ['No actionable BUY/SELL direction.'],
    };
  }

  if (!isPositiveFinite(entryPrice) || !isPositiveFinite(stopLoss)) {
    return {
      riskPoints: null,
      tp1RewardPoints: null,
      tp2RewardPoints: null,
      tp3RewardPoints: null,
      tp1Rr: null,
      tp2Rr: null,
      tp3Rr: null,
      plannedRr: null,
      achievedRr: null,
      realizedRr: null,
      transactionCostPoints: minCfg.transactionCostPoints ?? null,
      plannedColor: 'NONE',
      meetsMinimumRr: false,
      validationNotes: ['Entry price and Stop Loss must be positive numbers.'],
    };
  }

  const riskRaw = Math.abs(entryPrice - stopLoss);
  if (riskRaw <= 1e-9) {
    return {
      riskPoints: 0,
      tp1RewardPoints: null,
      tp2RewardPoints: null,
      tp3RewardPoints: null,
      tp1Rr: null,
      tp2Rr: null,
      tp3Rr: null,
      plannedRr: null,
      achievedRr: null,
      realizedRr: null,
      transactionCostPoints: minCfg.transactionCostPoints ?? null,
      plannedColor: 'RED',
      meetsMinimumRr: false,
      validationNotes: ['Risk distance is zero (Entry equals Stop Loss). Cannot compute RR.'],
    };
  }

  // Validate SL orientation
  if (direction === 'BUY' && stopLoss >= entryPrice) {
    validationNotes.push('Invalid BUY Stop Loss: SL must be below Entry.');
  } else if (direction === 'SELL' && stopLoss <= entryPrice) {
    validationNotes.push('Invalid SELL Stop Loss: SL must be above Entry.');
  }

  const calcTarget = (label: string, tp: number | null | undefined) => {
    if (!isPositiveFinite(tp)) return { reward: null, rr: null };
    if (direction === 'BUY' && tp <= entryPrice) {
      validationNotes.push(`Invalid BUY ${label}: target must be above Entry.`);
    } else if (direction === 'SELL' && tp >= entryPrice) {
      validationNotes.push(`Invalid SELL ${label}: target must be below Entry.`);
    }
    const rewardRaw = Math.abs(tp - entryPrice);
    return {
      reward: roundRr(rewardRaw),
      rr: roundRr(rewardRaw / riskRaw),
    };
  };

  const t1 = calcTarget('TP1', tp1);
  const t2 = calcTarget('TP2', tp2);
  const t3 = calcTarget('TP3', tp3);

  const plannedRr = t3.rr ?? t2.rr ?? t1.rr ?? null;

  let meetsMinimumRr = validationNotes.length === 0;
  if (t1.rr !== null && t1.rr + 1e-6 < minCfg.minTp1Rr) {
    meetsMinimumRr = false;
    validationNotes.push(`TP1 RR ${formatRrRatio(t1.rr)} is below minimum ${formatRrRatio(minCfg.minTp1Rr)}.`);
  }
  if (t2.rr !== null && t2.rr + 1e-6 < minCfg.minTp2Rr) {
    meetsMinimumRr = false;
    validationNotes.push(`TP2 RR ${formatRrRatio(t2.rr)} is below minimum ${formatRrRatio(minCfg.minTp2Rr)}.`);
  }
  if (t3.rr !== null && t3.rr + 1e-6 < minCfg.minTp3Rr) {
    meetsMinimumRr = false;
    validationNotes.push(`TP3 RR ${formatRrRatio(t3.rr)} is below minimum ${formatRrRatio(minCfg.minTp3Rr)}.`);
  }
  if (t1.rr === null && t2.rr === null && t3.rr === null) {
    meetsMinimumRr = false;
    validationNotes.push('No take-profit targets available to calculate RR.');
  }

  const effEntry = isPositiveFinite(actualEntryPrice) ? actualEntryPrice : entryPrice;
  const ach = calculateAchievedRr({
    direction,
    entryPrice: effEntry,
    stopLoss,
    exitPrice: actualExitPrice,
    transactionCostPoints: minCfg.transactionCostPoints,
  });

  return {
    riskPoints: roundRr(riskRaw),
    tp1RewardPoints: t1.reward,
    tp2RewardPoints: t2.reward,
    tp3RewardPoints: t3.reward,
    tp1Rr: t1.rr,
    tp2Rr: t2.rr,
    tp3Rr: t3.rr,
    plannedRr,
    achievedRr: ach.achievedRr,
    realizedRr: ach.realizedRr,
    transactionCostPoints: minCfg.transactionCostPoints ?? null,
    plannedColor: getRrBandColor(plannedRr),
    meetsMinimumRr,
    validationNotes,
  };
}

/**
 * Sanitizes administrator-provided minimum RR configuration safely.
 */
export function normalizeMinRrConfig(
  raw: Partial<MinimumRrConfig> | null | undefined,
  fallback: MinimumRrConfig = DEFAULT_MIN_RR_CONFIG
): MinimumRrConfig {
  const clamp = (val: unknown, fb: number) => {
    const n = Number(val);
    if (!Number.isFinite(n) || n <= 0) return fb;
    return Math.max(0.25, Math.min(20, roundRr(n)));
  };
  const costRaw = raw?.transactionCostPoints;
  const transactionCostPoints =
    costRaw === null
      ? null
      : typeof costRaw === 'number' && Number.isFinite(costRaw) && costRaw >= 0
        ? Math.min(50, roundRr(costRaw))
        : fallback.transactionCostPoints ?? null;
  const minTp1Rr = clamp(raw?.minTp1Rr, fallback.minTp1Rr);
  const minTp2Rr = Math.max(minTp1Rr, clamp(raw?.minTp2Rr, fallback.minTp2Rr));
  const minTp3Rr = Math.max(minTp2Rr, clamp(raw?.minTp3Rr, fallback.minTp3Rr));
  return {
    minTp1Rr,
    minTp2Rr,
    minTp3Rr,
    enforceMinimumRr:
      typeof raw?.enforceMinimumRr === 'boolean' ? raw.enforceMinimumRr : fallback.enforceMinimumRr,
    transactionCostPoints,
  };
}
