import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import type { CentralSignalRecord, M15Candle } from '../src/types/connectivity.ts';
import { DEFAULT_STRATEGY_SETTINGS, getLusakaClock } from '../src/utils/strategyEngine.ts';
import { mergeEmaProConfig } from '../src/utils/emaStochasticPro.ts';
import { DEFAULT_SYMBOL_SPEC } from '../src/utils/dynamicSpread.ts';
import { createDefaultCentralSignalConfig, createFreshDayLevels, getTelegramChannelStore } from '../server/businessStore.ts';
import {
  escapeTelegramHtml,
  formatTelegramSignalMessage,
  publishTelegramSignalEvent,
  resolveTelegramChannelCredentials,
  runFullTelegramConnectionTest,
  TELEGRAM_CONNECTION_TEST_MESSAGE,
} from '../server/telegramChannelPublisher.ts';
import {
  applySignalCorrection,
  enqueueSignalDeliveryEvent,
  processSignalDeliveryQueues,
  triggerRetryFailedTelegramQueue,
} from '../server/signalDispatcher.ts';
import {
  evaluateCentralSignalOnce,
  monitorCentralSignalsWithLivePrice,
} from '../server/centralSignalEngine.ts';

function makeSignal(overrides: Partial<CentralSignalRecord> = {}): CentralSignalRecord {
  return {
    id: 'sig-gold-001',
    setupKey: 'XAUUSD:BUY:1797760800000',
    instrument: 'XAUUSD',
    direction: 'BUY',
    currentPriceAtCreation: 2650.0,
    lastMonitoredPrice: 2650.0,
    lastMonitoredAt: '2026-12-28T10:00:00.000Z',
    entryPrice: 2650.0,
    entryZoneMin: 2648.5,
    entryZoneMax: 2651.5,
    stopLoss: 2640.0,
    tp1: 2660.0,
    tp2: 2670.0,
    tp3: 2680.0,
    rrRatio: 3.0,
    timeframe: 'M5 / M15 / H1',
    generatedAt: '2026-12-28T10:00:00.000Z',
    lusakaDate: '2026-12-28',
    lusakaTime: '12:00',
    expiresAt: '2026-12-28T14:00:00.000Z',
    confidenceScore: 82,
    confidenceBreakdown: [],
    confidenceDisclaimer: 'Confirmation count only.',
    marketTrend: 'BULLISH',
    status: 'ACTIVE',
    statusHistory: [],
    rationale: 'Bullish BOS with <script>alert(1)</script> FVG confluence.',
    invalidationLevel: 2640.0,
    invalidationReason: 'Close below $2640.00 invalidates setup.',
    emaSummary: 'EMA 9 > 21 > 50 > 200 bullish alignment',
    stochSummary: 'Oversold bullish cross',
    rsi14: 54.2,
    atr: 5.1,
    smcSummary: 'BOS + SSL sweep + bullish FVG',
    aiVerdict: {
      decision: 'APPROVED',
      confidencePct: 82,
      summary: 'Strong bullish confluence.',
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
    closedOutcome: null,
    achievedR: null,
    ...overrides,
  };
}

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
  endAtUtcMs: number
): M15Candle[] {
  const out: M15Candle[] = [];
  const baseMs = endAtUtcMs - count * stepMs;
  let px = startPrice;
  for (let i = 0; i < count; i += 1) {
    const wave = Math.sin(i / 4) * 0.6;
    const o = px;
    const c = o + 0.55 + wave * 0.25;
    out.push(makeCandle(i, o, Math.max(o, c) + 1.1, Math.min(o, c) - 1.1, c, stepMs, baseMs));
    px = c;
  }
  return out;
}

describe('Telegram-Only Signal Formatting & Connection Test', () => {
  it('escapes HTML safely in dynamic fields', () => {
    assert.equal(escapeTelegramHtml('<b>x & y</b>'), '&lt;b&gt;x &amp; y&lt;/b&gt;');
  });

  it('includes every required strategy & metadata field on CREATED signal messages', () => {
    const sig = makeSignal({
      aiVerdict: {
        decision: 'APPROVED',
        confidencePct: 82,
        summary: 'Setup <safe & sound>',
        source: 'GEMINI_AI',
        ruleAudit: [],
      },
    });
    const text = formatTelegramSignalMessage(sig, 'CREATED');
    assert.match(text, /BUY SIGNAL \(XAUUSD\)/);
    assert.match(text, /sig-gold-001/);
    assert.match(text, /Timeframe: M5 \/ M15 \/ H1/);
    assert.match(text, /Status: <b>ACTIVE<\/b>/);
    assert.match(text, /Entry Zone:.*\$2648\.50 – \$2651\.50/);
    assert.match(text, /Stop Loss:.*\$2640\.00/);
    assert.match(text, /Take Profit 1:.*\$2660\.00/);
    assert.match(text, /Take Profit 2:.*\$2670\.00/);
    assert.match(text, /Take Profit 3:.*\$2680\.00/);
    assert.match(text, /EMAs \(9\/21\/50\/200\):/);
    assert.match(text, /RSI 14: 54\.2/);
    assert.match(text, /SMC \(BOS\/CHoCH\/Sweep\/FVG\):/);
    assert.match(text, /AI Confirmation:/);
    assert.match(text, /CAT/);
    assert.match(text, /UTC/);
    assert.match(text, /&lt;safe &amp; sound&gt;/);
    assert.ok(!text.includes('<safe'));
  });

  it('formats TP, SL, INVALIDATED, and CANCELLED updates referencing original signal ID', () => {
    const sig = makeSignal({ status: 'TP1_HIT', lastMonitoredPrice: 2660.5 });
    const tpText = formatTelegramSignalMessage(sig, 'TP1_HIT', 'TP1 reached');
    assert.match(tpText, /TP1 HIT/);
    assert.match(tpText, /Ref Signal ID: <code>sig-gold-001<\/code>/);

    const slText = formatTelegramSignalMessage(makeSignal({ status: 'STOP_LOSS_HIT' }), 'STOP_LOSS_HIT', 'SL hit');
    assert.match(slText, /STOP LOSS HIT/);
    assert.match(slText, /sig-gold-001/);

    const invText = formatTelegramSignalMessage(makeSignal({ status: 'INVALIDATED' }), 'INVALIDATED', 'Structure broken');
    assert.match(invText, /SIGNAL INVALIDATED/);
    assert.match(invText, /Do not enter/i);

    const cancelText = formatTelegramSignalMessage(makeSignal({ status: 'CANCELLED' }), 'CANCELLED', 'News spike');
    assert.match(cancelText, /SIGNAL CANCELLED/);
    assert.match(cancelText, /Do not enter this setup/i);
  });

  it('handles Telegram success, unconfigured, disabled, and redacts bot token on errors', async () => {
    const sig = makeSignal();

    const uncfg = await publishTelegramSignalEvent({
      signal: sig,
      eventKey: 'CREATED',
      forceCredentials: { botToken: '', channelId: '', enabled: true },
    });
    assert.equal(uncfg.status, 'UNCONFIGURED');

    const disabled = await publishTelegramSignalEvent({
      signal: sig,
      eventKey: 'CREATED',
      forceCredentials: { botToken: 'secret-tok', channelId: '@chan', enabled: false },
    });
    assert.equal(disabled.status, 'DISABLED');

    const okRes = await publishTelegramSignalEvent({
      signal: sig,
      eventKey: 'CREATED',
      forceCredentials: { botToken: '123:SECRET_TOKEN', channelId: '@goldchan', enabled: true },
      fetchFn: (async () =>
        new Response(JSON.stringify({ ok: true, result: { message_id: 77 } }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        })) as typeof fetch,
    });
    assert.equal(okRes.ok, true);
    assert.equal(okRes.status, 'SENT');
    assert.equal(okRes.messageId, '77');

    const failRes = await publishTelegramSignalEvent({
      signal: sig,
      eventKey: 'CREATED',
      forceCredentials: { botToken: '123:SECRET_TOKEN', channelId: '@goldchan', enabled: true },
      fetchFn: (async () => {
        throw new Error('Failed GET https://api.telegram.org/bot123:SECRET_TOKEN/sendMessage');
      }) as typeof fetch,
    });
    assert.equal(failRes.ok, false);
    assert.equal(failRes.status, 'FAILED');
    assert.ok(failRes.error && !failRes.error.includes('SECRET_TOKEN'));
    assert.match(failRes.error!, /REDACTED_BOT_TOKEN/);
  });

  it('keeps TELEGRAM_CHANNEL_ENABLED=true active after connection tests unless admin explicitly disables it', () => {
    const stored = getTelegramChannelStore();
    const prev = { ...stored };
    const prevEnv = process.env.TELEGRAM_CHANNEL_ENABLED;
    try {
      process.env.TELEGRAM_CHANNEL_ENABLED = 'true';
      stored.enabled = false;
      stored.enabledExplicit = undefined;
      stored.lastTestStatus = 'OK';
      assert.equal(resolveTelegramChannelCredentials().enabled, true);

      stored.enabledExplicit = true;
      stored.enabled = false;
      assert.equal(resolveTelegramChannelCredentials().enabled, false);
    } finally {
      Object.assign(stored, prev);
      if (prevEnv === undefined) delete process.env.TELEGRAM_CHANNEL_ENABLED;
      else process.env.TELEGRAM_CHANNEL_ENABLED = prevEnv;
    }
  });

  it('verifies full Telegram connection test strictly requires confirmed message_id and sends exact text', async () => {
    const missing = await runFullTelegramConnectionTest(fetch, { botToken: '', channelId: '' });
    assert.equal(missing.ok, false);
    assert.equal(missing.messageDelivered, false);

    let sentText = '';
    const noMsgId = await runFullTelegramConnectionTest(
      (async (url, init) => {
        const u = String(url);
        if (u.endsWith('/getMe')) {
          return new Response(JSON.stringify({ ok: true, result: { username: 'GoldBot' } }), { status: 200 });
        }
        if (u.endsWith('/getChat')) {
          return new Response(JSON.stringify({ ok: true, result: { title: 'Gold AI Private' } }), { status: 200 });
        }
        const body = JSON.parse(String(init?.body ?? '{}')) as { text?: string };
        sentText = body.text ?? '';
        return new Response(JSON.stringify({ ok: true, result: {} }), { status: 200 });
      }) as typeof fetch,
      { botToken: '123:TOK', channelId: '-100123456' }
    );
    assert.equal(noMsgId.ok, false);
    assert.equal(noMsgId.messageDelivered, false);
    assert.equal(sentText, TELEGRAM_CONNECTION_TEST_MESSAGE);

    const confirmed = await runFullTelegramConnectionTest(
      (async (url) => {
        const u = String(url);
        if (u.endsWith('/getMe')) {
          return new Response(JSON.stringify({ ok: true, result: { username: 'GoldBot' } }), { status: 200 });
        }
        if (u.endsWith('/getChat')) {
          return new Response(JSON.stringify({ ok: true, result: { title: 'Gold AI Private' } }), { status: 200 });
        }
        return new Response(JSON.stringify({ ok: true, result: { message_id: 405 } }), { status: 200 });
      }) as typeof fetch,
      { botToken: '123:TOK', channelId: '-100123456' }
    );
    assert.equal(confirmed.ok, true);
    assert.equal(confirmed.messageDelivered, true);
    assert.equal(confirmed.messageId, '405');
    assert.equal(
      TELEGRAM_CONNECTION_TEST_MESSAGE,
      'GOLD AI TRADER\n\nTELEGRAM CONNECTION SUCCESSFUL!\n\nYour automated signal distribution system is connected and ready for testing.'
    );
  });
});

describe('Telegram-Only Queues, Retry, Audit & Duplicate Prevention', () => {
  it('enqueues idempotently, retries with exponential backoff, transitions to FAILED, and bulk retries', async () => {
    const sig = makeSignal();
    const t0 = Date.parse('2026-12-28T12:00:00.000Z');
    assert.deepEqual(enqueueSignalDeliveryEvent(sig, 'CREATED', undefined, t0), { telegramQueued: true });
    assert.deepEqual(enqueueSignalDeliveryEvent(sig, 'CREATED', undefined, t0), { telegramQueued: false });

    const res1 = await processSignalDeliveryQueues({
      signalsOverride: [sig],
      nowMs: t0,
      skipPersist: true,
      telegramSender: async () => ({ ok: false, status: 'FAILED', messageId: null, error: '502 Bad Gateway' }),
    });
    assert.equal(res1.processedTelegram, 1);
    assert.equal(res1.failed, 1);
    assert.equal(sig.telegramDelivery?.status, 'RETRYING');

    let nextTime = Date.parse(sig.telegramDelivery!.nextRetryAt!);
    for (let i = 2; i <= 5; i++) {
      await processSignalDeliveryQueues({
        signalsOverride: [sig],
        nowMs: nextTime,
        skipPersist: true,
        telegramSender: async () => ({ ok: false, status: 'FAILED', messageId: null, error: 'Still down' }),
      });
      nextTime = sig.telegramDelivery?.nextRetryAt
        ? Date.parse(sig.telegramDelivery.nextRetryAt)
        : nextTime + 60_000;
    }
    assert.equal(sig.telegramDelivery?.status, 'FAILED');
    assert.equal(sig.telegramDelivery?.attempts, 5);

    // Admin clicks Retry Failed Messages -> succeeds cleanly
    const requeued = triggerRetryFailedTelegramQueue([sig], 'Admin', nextTime);
    assert.equal(requeued, 1);
    const resRetry = await processSignalDeliveryQueues({
      signalsOverride: [sig],
      nowMs: nextTime,
      skipPersist: true,
      telegramSender: async () => ({ ok: true, status: 'SENT', messageId: '999', error: null }),
    });
    assert.equal(resRetry.sent, 1);
    assert.equal(sig.telegramDelivery?.status, 'SENT');
    assert.equal(sig.telegramDelivery?.messageId, '999');
  });

  it('records immutable before/after audit log and queues CORRECTED event for Telegram', () => {
    const sig = makeSignal({ entryPrice: 2650, stopLoss: 2640, tp3: 2680, rrRatio: 3 });
    applySignalCorrection(
      sig,
      { stopLoss: 2645, tp3: 2675 },
      'Tightened SL after broker spread normalization',
      'AdminTest',
      Date.parse('2026-12-28T12:15:00.000Z')
    );

    assert.equal(sig.stopLoss, 2645);
    assert.equal(sig.rrRatio, 5);
    assert.equal(sig.auditLog![0].before?.stopLoss, 2640);
    assert.equal(sig.auditLog![0].after?.stopLoss, 2645);
    assert.ok(sig.telegramDelivery?.pendingEvents.some((e) => e.eventKey === 'CORRECTED'));
  });
});

describe('End-to-End Strategy Evaluation -> Telegram Lifecycle Pipeline', () => {
  it('runs real central strategy evaluation without fabricating signals when offline and prevents duplicates', async () => {
    const endMs = Date.UTC(2026, 10, 16, 13, 0, 0);
    const h1 = buildTrendSeries(220, 60 * 60_000, 2550, endMs);
    const m15 = buildTrendSeries(220, 15 * 60_000, 2600, endMs);
    const tailBaseMs = endMs - 221 * 5 * 60_000;
    const m5Base = buildTrendSeries(215, 5 * 60_000, 2620, tailBaseMs + 215 * 5 * 60_000);
    const lastBasePx = m5Base[m5Base.length - 1].close;
    const m5 = [...m5Base];
    let cur = lastBasePx;
    [-2.5, -3.5, -4.5, -3.8, -1.8, +1.5].forEach((off, idx) => {
      const next = lastBasePx + off;
      m5.push(makeCandle(215 + idx, cur, Math.max(cur, next) + 1.2, Math.min(cur, next) - 1.2, next, 5 * 60_000, tailBaseMs));
      cur = next;
    });

    const config = createDefaultCentralSignalConfig();
    config.strategySettings = {
      ...DEFAULT_STRATEGY_SETTINGS,
      strategyMode: 'EMA_STOCHASTIC_PRO',
      emaPro: mergeEmaProConfig({ allowBuy: true, allowSell: true }),
    };
    const slice = {
      centralSignals: [] as CentralSignalRecord[],
      centralNotifications: [] as any[],
      centralSignalConfig: config,
      lastCentralAnalysis: null,
    };

    // Offline TickerAll feed must NEVER create a signal
    const offlineRes = await evaluateCentralSignalOnce({
      slice,
      h1Candles: h1,
      m15Candles: m15,
      m5Candles: m5,
      m1Candles: [],
      levels: createFreshDayLevels('2026-11-16'),
      phase: 'LONDON_SESSION',
      latestPrice: cur,
      feedConnected: false,
      isWeekend: false,
      dataSourceLabel: 'TickerAll Offline',
      symbolSpec: DEFAULT_SYMBOL_SPEC,
      useGeminiAi: false,
      nowMs: endMs,
    });
    assert.equal(offlineRes.createdSignal, null);

    // Live evaluation runs full EMA 9/21/50/200 + Stoch + RSI + SMC engine cleanly
    const liveRes1 = await evaluateCentralSignalOnce({
      slice,
      h1Candles: h1,
      m15Candles: m15,
      m5Candles: m5,
      m1Candles: [],
      levels: createFreshDayLevels('2026-11-16'),
      phase: 'LONDON_SESSION',
      latestPrice: cur,
      feedConnected: true,
      isWeekend: false,
      dataSourceLabel: 'TickerAll Live',
      symbolSpec: DEFAULT_SYMBOL_SPEC,
      useGeminiAi: false,
      nowMs: endMs,
    });
    assert.ok(liveRes1.analysis.emaAnalysis.h1.available);
    assert.ok(liveRes1.analysis.momentumAndVolatility.rsi14M15.available);

    if (liveRes1.createdSignal) {
      // Second evaluation on exact same candle bar must NOT duplicate signal
      const liveRes2 = await evaluateCentralSignalOnce({
        slice,
        h1Candles: h1,
        m15Candles: m15,
        m5Candles: m5,
        m1Candles: [],
        levels: createFreshDayLevels('2026-11-16'),
        phase: 'LONDON_SESSION',
        latestPrice: cur,
        feedConnected: true,
        isWeekend: false,
        dataSourceLabel: 'TickerAll Live',
        symbolSpec: DEFAULT_SYMBOL_SPEC,
        useGeminiAi: false,
        nowMs: endMs + 10_000,
      });
      assert.equal(liveRes2.createdSignal, null);
      assert.equal(slice.centralSignals.length, 1);
    }
  });

  it('publishes CREATED -> ENTRY_REACHED -> TP1 -> TP2 -> TP3 to mocked Telegram API without duplicates', async () => {
    const sig = makeSignal({ status: 'NEW', lastMonitoredPrice: 2650, tp1: 2660, tp2: 2670, tp3: 2680, stopLoss: 2640 });
    const notifications: any[] = [];
    const sentMessages: string[] = [];
    let msgSeq = 100;

    const mockTgSend: typeof publishTelegramSignalEvent = async (params) => {
      const text = formatTelegramSignalMessage(params.signal, params.eventKey, params.note);
      sentMessages.push(text);
      msgSeq += 1;
      return { ok: true, status: 'SENT', messageId: String(msgSeq), error: null };
    };

    const t0 = Date.parse('2026-12-28T12:00:00.000Z');
    enqueueSignalDeliveryEvent(sig, 'CREATED', sig.rationale, t0);
    await processSignalDeliveryQueues({ signalsOverride: [sig], nowMs: t0, skipPersist: true, telegramSender: mockTgSend });
    assert.equal(sentMessages.length, 1);
    assert.match(sentMessages[0], /BUY SIGNAL \(XAUUSD\)/);

    // Step through real TickerAll price monitoring transitions
    const priceSteps = [2650.5, 2660.2, 2670.4, 2680.6];
    for (let i = 0; i < priceSteps.length; i++) {
      const stepTime = t0 + (i + 1) * 60_000;
      const mon = monitorCentralSignalsWithLivePrice({
        signals: [sig],
        notifications,
        livePrice: priceSteps[i],
        feedConnected: true,
        nowMs: stepTime,
      });
      for (const evt of mon.transitionEvents) {
        enqueueSignalDeliveryEvent(evt.signal, evt.eventKey, evt.note, stepTime);
      }
      await processSignalDeliveryQueues({ signalsOverride: [sig], nowMs: stepTime, skipPersist: true, telegramSender: mockTgSend });
    }

    assert.equal(sig.status, 'TP3_HIT');
    assert.equal(sentMessages.length, 5); // CREATED + ENTRY + TP1 + TP2 + TP3
    assert.match(sentMessages[1], /ENTRY ZONE REACHED/);
    assert.match(sentMessages[2], /TP1 HIT/);
    assert.match(sentMessages[3], /TP2 HIT/);
    assert.match(sentMessages[4], /TP3 HIT/);
  });

  it('flags ambiguous SL+TP1 same-tick jump as REVIEW_REQUIRED and ignores offline feed', () => {
    const sig = makeSignal({ status: 'ENTRY_REACHED', lastMonitoredPrice: 2665, tp1HitAt: null });
    const notifications: any[] = [];
    const res = monitorCentralSignalsWithLivePrice({
      signals: [sig],
      notifications,
      livePrice: 2635,
      feedConnected: true,
      nowMs: Date.parse('2026-12-28T12:05:00.000Z'),
    });
    assert.equal(sig.status, 'REVIEW_REQUIRED');
    assert.equal(sig.closedOutcome, null);
    assert.ok(res.transitionEvents.some((e) => e.eventKey === 'REVIEW_REQUIRED'));

    const offlineSig = makeSignal({ status: 'ENTRY_REACHED', lastMonitoredPrice: 2650 });
    const offRes = monitorCentralSignalsWithLivePrice({
      signals: [offlineSig],
      notifications: [],
      livePrice: 2630,
      feedConnected: false,
      nowMs: Date.parse('2026-12-28T12:05:00.000Z'),
    });
    assert.equal(offlineSig.status, 'ENTRY_REACHED');
    assert.equal(offRes.transitionEvents.length, 0);
  });
});
