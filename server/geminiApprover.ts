import { GoogleGenAI, ThinkingLevel, Type } from '@google/genai';
import type {
  AiApprovalDecision,
  AiTradeApproval,
  DaySessionLevels,
  EmaStochasticProSnapshot,
  M15Candle,
  SessionPhase,
  StrategySettings,
  TradeSignal,
  UsdNewsEvent,
} from '../src/types/connectivity.ts';
import { mergeEmaProConfig } from '../src/utils/emaStochasticPro.ts';
import { round2 } from '../src/utils/strategyEngine.ts';

export const GEMINI_APPROVER_MODEL = 'gemini-4-hydrogen';

let cachedClientKey = '';
let cachedClient: GoogleGenAI | null = null;

function getGeminiClient(): GoogleGenAI | null {
  const apiKey = process.env.GEMINI_API_KEY?.trim() || '';
  if (!apiKey || apiKey === 'MY_GEMINI_API_KEY') {
    return null;
  }
  if (!cachedClient || cachedClientKey !== apiKey) {
    cachedClientKey = apiKey;
    cachedClient = new GoogleGenAI({
      apiKey,
      httpOptions: {
        headers: {
          'User-Agent': 'aistudio-build',
        },
      },
    });
  }
  return cachedClient;
}

export interface ReviewTradeWithGeminiParams {
  executionContext: 'AUTO' | 'MANUAL' | 'PRECHECK';
  lusakaDate: string;
  lusakaTime: string;
  lusakaWeekday: string;
  isWeekend: boolean;
  phase: SessionPhase;
  symbol: string;
  proposedSide: 'BUY' | 'SELL' | 'WAIT';
  entry: number | null;
  stop: number | null;
  tp1: number | null;
  tp2: number | null;
  tp3?: number | null;
  lots: number;
  accountBalance: number;
  settings: StrategySettings;
  levels: DaySessionLevels;
  emaPro?: EmaStochasticProSnapshot | null;
  activeSignal: TradeSignal;
  newsStatus: {
    clear: boolean;
    blockingEvent: UsdNewsEvent | null;
    minutesUntil: number | null;
  };
  currentCandle: M15Candle | null;
  recentClosedCandles: M15Candle[];
  dailyPnlPct: number;
  dailyGuardHit: boolean;
  openPositionsCount?: number;
  lastTickAtMs?: number | null;
  notes?: string;
}

export interface ReviewTradeResult {
  ok: boolean;
  errorCode?: 'MISSING_API_KEY' | 'UPSTREAM_ERROR' | 'INVALID_RESPONSE';
  approval: AiTradeApproval;
}

const EMA_PRO_SYSTEM_INSTRUCTION = `You are the Independent Senior Risk & Execution Approver AI for GOLD AI TRADER running the EMA STOCHASTIC PRO XAUUSD algorithmic desk (single-price TickerAPI feed & user MT5 broker bridge across XM, Exness, Weltrade, and other MT5 brokers).
Evaluate the trade candidate objectively using measurable evidence across all criteria:
1. Strict H1 + M15 Trend Agreement: H1 (EMA21/50/200) and M15 (EMA9/21/50/200) MUST strictly agree in direction; counter-trend setups or H1/M15 conflicts MUST be REJECTED
2. M5 Macro & Entry Timing: M5 EMA50/200 aligns with trend direction and price pulls back cleanly to M15/M5 EMA21
3. EMA 9/21/50/200 alignment (reject compressed/choppy higher-timeframe EMAs)
4. Strict Stochastic (14,3,3) Oversold/Overbought Filter: BUY requires recent cross from oversold (<=20, escaping before mid-range chop); SELL requires recent cross from overbought (>=80); reject setups originating inside the 20-50 choppy band
5. Non-repainting M15 SMC confirmation (Liquidity Sweep, BOS, CHoCH, Order Block, FVG) AND SMC dealing-range discipline (do not buy deep premium >68% or sell deep discount <32%)
6. Confirmation candle strength on closed M5 candle (>=35% body or >=45% rejection wick)
7. ATR(14) & volatility filter (avoid dead market or extreme spike bars)
8. Liquid session window (08:00-22:00 CAT) & high-impact USD news clearance
9. ATR-anchored Stop-Loss distance suitability
10. 2-Target Reward-to-Risk model: TP1 = 1:1.5 (50% partial close + SL to Breakeven), TP2 = 1:2.5 (final exit), no TP3
11. Existing open positions & daily/session risk limits

Return decision as ONE of:
- APPROVED (when confidence >= configured threshold and measurable evidence confirms aligned H1+M15 Continuation with strict Stochastic & SMC evidence)
- REJECTED (H1/M15 conflict, counter-trend, Stochastic inside 20-50 chop, choppy higher-TF EMAs, deep chasing, poor R:R, stale feed data, or risk breach)
- WAITING FOR CONFIRMATION (setup developing but awaiting stronger candle close, EMA21 pullback, or oversold/overbought Stoch crossover)

Never invent prices or certainty. Base confidencePct (0-100) strictly on evidence passed.`;

const APPROVAL_RESPONSE_SCHEMA = {
  type: Type.OBJECT,
  properties: {
    decision: {
      type: Type.STRING,
      description: 'Must be one of: APPROVED, REJECTED, WAITING FOR CONFIRMATION',
    },
    approved: {
      type: Type.BOOLEAN,
      description: 'True ONLY when decision is APPROVED.',
    },
    confidencePct: {
      type: Type.INTEGER,
      description: 'Measurable evidence confidence score from 0 to 100.',
    },
    summary: {
      type: Type.STRING,
      description: 'Plain-English 1-2 sentence explanation citing specific technical & risk evidence.',
    },
    ruleAudit: {
      type: Type.ARRAY,
      items: { type: Type.STRING },
      description: '5 to 8 concise audit bullets covering Setup Type, Trend/EMA, Stoch, SMC, Volatility, SL/R:R, and Risk Controls.',
    },
  },
  required: ['decision', 'approved', 'confidencePct', 'summary', 'ruleAudit'],
};

export function enforceHardRiskChecks(params: ReviewTradeWithGeminiParams): {
  hardStatus: AiApprovalDecision | null;
  reason: string | null;
} {
  const cfg = mergeEmaProConfig(params.settings.emaPro);
  const maxTradesPerDay = params.settings.maxTradesPerDay || 10;

  if (params.isWeekend) {
    return { hardStatus: 'REJECTED', reason: 'Market closed (Weekend)' };
  }
  if (!params.newsStatus.clear) {
    return {
      hardStatus: 'REJECTED',
      reason: `High-impact USD news blackout: ${params.newsStatus.blockingEvent?.title ?? 'News window'}`,
    };
  }
  if (params.dailyGuardHit) {
    return {
      hardStatus: 'REJECTED',
      reason: `Daily loss limit (${params.settings.dailyGuardPct}%) hit — AI cannot override hard risk controls`,
    };
  }
  if (params.levels.consecutiveLossesToday >= (params.settings.maxConsecutiveLosses || 3)) {
    return {
      hardStatus: 'REJECTED',
      reason: `Trading paused after ${params.levels.consecutiveLossesToday} consecutive losses`,
    };
  }
  if (params.levels.totalTradesToday >= maxTradesPerDay) {
    return {
      hardStatus: 'REJECTED',
      reason: `Max daily trades (${maxTradesPerDay}) reached`,
    };
  }
  if (params.accountBalance <= 0) {
    return {
      hardStatus: 'REJECTED',
      reason: 'Account equity/balance unavailable — trade blocked',
    };
  }
  if (params.proposedSide === 'WAIT' || params.entry === null || params.stop === null) {
    return {
      hardStatus: 'WAITING FOR CONFIRMATION',
      reason: 'No valid confirmed entry & stop loss candidate yet',
    };
  }
  if (
    params.lastTickAtMs &&
    Date.now() - params.lastTickAtMs > 180_000 &&
    params.executionContext === 'AUTO'
  ) {
    return {
      hardStatus: 'REJECTED',
      reason: 'Market feed data is stale (>3 minutes since last tick) — signal rejected',
    };
  }
  if ((params.openPositionsCount ?? 0) >= cfg.maxSimultaneousPositions) {
    return {
      hardStatus: 'REJECTED',
      reason: `Max simultaneous positions (${cfg.maxSimultaneousPositions}) reached`,
    };
  }
  const slDist = Math.abs(params.entry - params.stop);
  const tp2Dist = params.tp2 !== null ? Math.abs(params.tp2 - params.entry) : 0;
  const actualRr = slDist > 0 ? tp2Dist / slDist : 0;
  if (actualRr < cfg.minRewardRisk - 0.05) {
    return {
      hardStatus: 'REJECTED',
      reason: `Reward-to-risk (${actualRr.toFixed(2)}:1) is below configured minimum (${cfg.minRewardRisk}:1)`,
    };
  }
  if (params.emaPro && params.emaPro.marketCondition === 'LOW_DATA') {
    return {
      hardStatus: 'WAITING FOR CONFIRMATION',
      reason: 'Insufficient closed higher-timeframe candles (waiting for EMA-200 warmup)',
    };
  }
  return { hardStatus: null, reason: null };
}

export async function reviewTradeWithGeminiApprover(
  params: ReviewTradeWithGeminiParams
): Promise<ReviewTradeResult> {
  const nowIso = new Date().toISOString();
  const id = `ai-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
  const cfg = mergeEmaProConfig(params.settings.emaPro);
  const threshold = cfg.aiConfidenceThreshold;

  const slDistancePips =
    params.entry !== null && params.stop !== null
      ? round2(Math.abs(params.entry - params.stop) * 10)
      : null;

  // Hard non-overridable risk gate first
  const hardCheck = enforceHardRiskChecks(params);
  if (hardCheck.hardStatus) {
    return {
      ok: true,
      approval: {
        id,
        model: GEMINI_APPROVER_MODEL,
        timestamp: nowIso,
        lusakaTime: params.lusakaTime,
        side: params.proposedSide,
        symbol: params.symbol,
        entry: params.entry,
        stop: params.stop,
        tp1: params.tp1,
        tp2: params.tp2,
        tp3: params.tp3 ?? null,
        slDistancePips,
        status: hardCheck.hardStatus,
        approved: false,
        confidencePct: 0,
        summary: `${hardCheck.hardStatus}: ${hardCheck.reason}`,
        ruleAudit: [
          `Hard Risk Gate: ${hardCheck.reason}`,
          'Policy: AI cannot override risk, news, or missing-candle controls',
        ],
        errorMessage: null,
      },
    };
  }

  const client = getGeminiClient();
  if (!client) {
    return {
      ok: false,
      errorCode: 'MISSING_API_KEY',
      approval: {
        id,
        model: GEMINI_APPROVER_MODEL,
        timestamp: nowIso,
        lusakaTime: params.lusakaTime,
        side: params.proposedSide,
        symbol: params.symbol,
        entry: params.entry,
        stop: params.stop,
        tp1: params.tp1,
        tp2: params.tp2,
        tp3: params.tp3 ?? null,
        slDistancePips,
        status: 'ERROR',
        approved: false,
        confidencePct: 0,
        summary:
          'Gemini AI Trade Approver is unavailable because GEMINI_API_KEY is not configured in server secrets. Trade blocked (fail-closed).',
        ruleAudit: [
          'Gate Status: GEMINI_API_KEY missing in server environment',
          'Fail-Closed Policy: No trade executed without Gemini AI approval',
        ],
        errorMessage:
          'GEMINI_API_KEY is not configured on the server. Add GEMINI_API_KEY in AI Studio Secrets or disable Gemini AI Approver in Settings.',
      },
    };
  }

  const promptPayload = {
    strategyModule: 'EMA_STOCHASTIC_PRO',
    setupType: params.activeSignal.setupType ?? params.emaPro?.activeSetupType ?? null,
    setupLabel: params.activeSignal.setupLabel ?? null,
    executionContext: params.executionContext,
    confidenceThreshold: threshold,
    clock: {
      lusakaDate: params.lusakaDate,
      lusakaTime: params.lusakaTime,
      lusakaWeekday: params.lusakaWeekday,
      isWeekend: params.isWeekend,
      phase: params.phase,
    },
    news: {
      clear: params.newsStatus.clear,
      clearanceMinutes: params.settings.newsClearanceMins,
      blockingEvent: params.newsStatus.blockingEvent,
      minutesUntil: params.newsStatus.minutesUntil,
      newsFeedStatus: params.emaPro?.newsFeedStatus ?? 'CALENDAR_CONFIGURED',
    },
    accountAndLimits: {
      accountEquityUsd: params.accountBalance,
      riskPercent: params.settings.riskPercent,
      maxRiskPercent: cfg.maxRiskPercent,
      proposedLots: params.lots,
      openPositionsCount: params.openPositionsCount ?? 0,
      maxSimultaneousPositions: cfg.maxSimultaneousPositions,
      tradesToday: params.levels.totalTradesToday,
      maxTradesPerDay: params.settings.maxTradesPerDay || 10,
      consecutiveLossesToday: params.levels.consecutiveLossesToday,
      maxConsecutiveLosses: params.settings.maxConsecutiveLosses,
      dailyPnlPct: params.dailyPnlPct,
      dailyGuardHit: params.dailyGuardHit,
    },
    proposedOrder: {
      symbol: params.symbol,
      side: params.proposedSide,
      entry: params.entry,
      stop: params.stop,
      tp1: params.tp1,
      tp2: params.tp2,
      tp3: params.tp3 ?? null,
      slDistancePips,
      notes: params.notes || '',
    },
    emaStochasticProEvaluation: {
      overallTrend: params.emaPro?.overallTrend,
      marketCondition: params.emaPro?.marketCondition,
      activeSetupType: params.emaPro?.activeSetupType ?? null,
      h1: params.emaPro?.h1,
      m15: params.emaPro?.m15,
      m5: params.emaPro?.m5,
      m1: params.emaPro?.m1,
      stochNote: params.emaPro?.stochNote ?? null,
      m5Smc: params.emaPro?.smc,
      m15Smc: params.emaPro?.m15Smc ?? null,
      pullbackToEma: params.emaPro?.pullbackToEma,
      confirmationCandle: params.emaPro?.confirmationCandle,
      atrPips: params.emaPro?.atrPips,
      engineSignalReason: params.activeSignal.reason,
      engineConditions: params.activeSignal.conditions,
    },
    currentCandle: params.currentCandle,
    recentClosedCandlesNewestFirst: params.recentClosedCandles.slice(0, 8),
  };

  try {
    const response = await client.models.generateContent({
      model: GEMINI_APPROVER_MODEL,
      contents: `Evaluate this XAUUSD EMA STOCHASTIC PRO trade candidate and return APPROVED, REJECTED, or WAITING FOR CONFIRMATION:\n${JSON.stringify(promptPayload, null, 2)}`,
      config: {
        systemInstruction: EMA_PRO_SYSTEM_INSTRUCTION,
        responseMimeType: 'application/json',
        responseSchema: APPROVAL_RESPONSE_SCHEMA,
        thinkingConfig: {
          thinkingLevel: ThinkingLevel.MEDIUM,
        },
        abortSignal: AbortSignal.timeout(25_000),
      },
    });

    const rawText = (response.text?.trim() || '')
      .replace(/^```(?:json)?\s*/i, '')
      .replace(/\s*```$/i, '')
      .trim();
    if (!rawText) {
      return {
        ok: false,
        errorCode: 'INVALID_RESPONSE',
        approval: {
          id,
          model: GEMINI_APPROVER_MODEL,
          timestamp: nowIso,
          lusakaTime: params.lusakaTime,
          side: params.proposedSide,
          symbol: params.symbol,
          entry: params.entry,
          stop: params.stop,
          tp1: params.tp1,
          tp2: params.tp2,
          tp3: params.tp3 ?? null,
          slDistancePips,
          status: 'ERROR',
          approved: false,
          confidencePct: 0,
          summary: 'Gemini AI Approver returned an empty response. Trade blocked (fail-closed).',
          ruleAudit: ['AI Response Error: Empty model output'],
          errorMessage: 'Empty response from Gemini AI Approver.',
        },
      };
    }

    const parsed = JSON.parse(rawText) as {
      decision?: unknown;
      approved?: unknown;
      confidencePct?: unknown;
      summary?: unknown;
      ruleAudit?: unknown;
    };

    const confidencePct =
      typeof parsed.confidencePct === 'number' && Number.isFinite(parsed.confidencePct)
        ? Math.max(0, Math.min(100, Math.round(parsed.confidencePct)))
        : 0;

    const rawDec = String(parsed.decision ?? '').toUpperCase().trim();
    let decision: AiApprovalDecision =
      rawDec === 'WAITING FOR CONFIRMATION'
        ? 'WAITING FOR CONFIRMATION'
        : rawDec === 'APPROVED' || parsed.approved === true
          ? 'APPROVED'
          : 'REJECTED';

    // Threshold enforcement
    if (decision === 'APPROVED' && confidencePct < threshold) {
      decision = 'WAITING FOR CONFIRMATION';
    }
    const approved = decision === 'APPROVED' && params.proposedSide !== 'WAIT';

    const summary =
      typeof parsed.summary === 'string' && parsed.summary.trim()
        ? parsed.summary.trim()
        : approved
          ? `Approved (${confidencePct}/100) — exceeds ${threshold}/100 threshold.`
          : `${decision} (${confidencePct}/100 vs ${threshold}/100 threshold).`;

    const ruleAudit = Array.isArray(parsed.ruleAudit)
      ? parsed.ruleAudit
          .filter((item): item is string => typeof item === 'string' && item.trim().length > 0)
          .slice(0, 8)
      : [];

    if (decision === 'WAITING FOR CONFIRMATION' && confidencePct < threshold && rawDec === 'APPROVED') {
      ruleAudit.unshift(`Confidence ${confidencePct}/100 below configured threshold ${threshold}/100`);
    }

    return {
      ok: true,
      approval: {
        id,
        model: GEMINI_APPROVER_MODEL,
        timestamp: nowIso,
        lusakaTime: params.lusakaTime,
        side: params.proposedSide,
        symbol: params.symbol,
        entry: params.entry,
        stop: params.stop,
        tp1: params.tp1,
        tp2: params.tp2,
        tp3: params.tp3 ?? null,
        slDistancePips,
        status: decision,
        approved,
        confidencePct,
        summary,
        ruleAudit,
        errorMessage: null,
      },
    };
  } catch (err) {
    const errMsg = err instanceof Error ? err.message : 'Unknown Gemini API error';
    return {
      ok: false,
      errorCode: 'UPSTREAM_ERROR',
      approval: {
        id,
        model: GEMINI_APPROVER_MODEL,
        timestamp: nowIso,
        lusakaTime: params.lusakaTime,
        side: params.proposedSide,
        symbol: params.symbol,
        entry: params.entry,
        stop: params.stop,
        tp1: params.tp1,
        tp2: params.tp2,
        tp3: params.tp3 ?? null,
        slDistancePips,
        status: 'ERROR',
        approved: false,
        confidencePct: 0,
        summary: `Gemini AI Approver request failed (${errMsg}). Trade blocked (fail-closed).`,
        ruleAudit: [`Upstream Gemini Error: ${errMsg}`],
        errorMessage: errMsg,
      },
    };
  }
}
