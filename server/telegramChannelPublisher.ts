import type {
  CentralSignalRecord,
  SignalDeliveryEventKey,
  TelegramChannelPublicConfig,
} from '../src/types/connectivity.ts';
import { formatLusakaTimestamp, formatUtcTimestamp } from '../src/utils/timeFormat.ts';
import {
  decryptSecret,
  encryptSecret,
  getTelegramChannelStore,
  saveStoreNow,
} from './businessStore.ts';

type FetchLike = typeof fetch;

const TELEGRAM_API_BASE = 'https://api.telegram.org';

export interface ResolvedTelegramChannelCredentials {
  botToken: string;
  botTokenSource: 'ADMIN' | 'ENV' | 'NONE';
  channelId: string;
  channelSource: 'ADMIN' | 'ENV' | 'NONE';
  enabled: boolean;
}

export function escapeTelegramHtml(raw: string | null | undefined): string {
  return String(raw ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

function scrubBotToken(text: string, token: string): string {
  if (!token) return text;
  return text.split(token).join('[REDACTED_BOT_TOKEN]');
}

export function resolveTelegramChannelCredentials(): ResolvedTelegramChannelCredentials {
  const stored = getTelegramChannelStore();
  const decrypted = stored.botTokenEnc ? decryptSecret(stored.botTokenEnc) : '';
  const envToken = process.env.TELEGRAM_BOT_TOKEN?.trim() || '';

  const botToken = decrypted || envToken;
  const botTokenSource: 'ADMIN' | 'ENV' | 'NONE' = decrypted ? 'ADMIN' : envToken ? 'ENV' : 'NONE';

  const storedChannel = stored.channelId?.trim() || '';
  const envChannel = process.env.TELEGRAM_CHANNEL_ID?.trim() || '';
  const channelId = storedChannel || envChannel;
  const channelSource: 'ADMIN' | 'ENV' | 'NONE' = storedChannel ? 'ADMIN' : envChannel ? 'ENV' : 'NONE';

  const envEnabledRaw = process.env.TELEGRAM_CHANNEL_ENABLED?.trim().toLowerCase();
  const envEnabled = envEnabledRaw === 'true' || envEnabledRaw === '1';
  const enabled =
    stored.enabledExplicit === true
      ? stored.enabled
      : stored.enabled || envEnabled;

  return { botToken, botTokenSource, channelId, channelSource, enabled };
}

export function getTelegramChannelPublicStatus(): TelegramChannelPublicConfig {
  const stored = getTelegramChannelStore();
  const resolved = resolveTelegramChannelCredentials();
  const hasBotToken = Boolean(resolved.botToken);
  const hasChannelId = Boolean(resolved.channelId);

  const setupChecklist: string[] = [];
  if (!hasBotToken) setupChecklist.push('Create a bot with @BotFather and save TELEGRAM_BOT_TOKEN.');
  if (!hasChannelId) setupChecklist.push('Create a dedicated Telegram signals channel and set TELEGRAM_CHANNEL_ID (e.g. @yourchannel or -100...).');
  if (hasBotToken && hasChannelId && stored.lastTestStatus !== 'OK') {
    setupChecklist.push('Add the bot as an Administrator with "Post Messages" permission, then run Test Connection.');
  }
  if (!resolved.enabled && hasBotToken && hasChannelId) {
    setupChecklist.push('Enable automatic channel publishing when ready.');
  }

  let connectionStatus: TelegramChannelPublicConfig['connectionStatus'] = 'UNCONFIGURED';
  if (hasBotToken && hasChannelId) {
    if (stored.lastTestStatus === 'OK') connectionStatus = 'CONNECTED';
    else if (stored.lastTestStatus === 'ERROR' || stored.lastError) connectionStatus = 'ERROR';
    else connectionStatus = 'DISCONNECTED';
  }

  return {
    hasBotToken,
    botTokenLast4: hasBotToken
      ? stored.botTokenLast4 || resolved.botToken.slice(-4)
      : '',
    botTokenSource: resolved.botTokenSource,
    channelId: resolved.channelId,
    channelSource: resolved.channelSource,
    enabled: resolved.enabled,
    connectionStatus,
    botUsername: stored.botUsername,
    channelTitle: stored.channelTitle,
    lastPublishedAt: stored.lastPublishedAt,
    lastError: stored.lastError,
    lastTestAt: stored.lastTestAt,
    lastTestStatus: stored.lastTestStatus,
    setupChecklist,
  };
}

export function updateTelegramChannelConfig(patch: {
  botToken?: string;
  clearBotToken?: boolean;
  channelId?: string;
  enabled?: boolean;
}): TelegramChannelPublicConfig {
  const stored = getTelegramChannelStore();
  if (patch.clearBotToken) {
    stored.botTokenEnc = '';
    stored.botTokenLast4 = '';
    stored.botUsername = null;
    stored.lastTestStatus = null;
  } else if (typeof patch.botToken === 'string' && patch.botToken.trim()) {
    const clean = patch.botToken.trim();
    stored.botTokenEnc = encryptSecret(clean);
    stored.botTokenLast4 = clean.slice(-4);
    stored.lastTestStatus = null;
    stored.lastError = null;
  }
  if (typeof patch.channelId === 'string') {
    const cleanChannel = patch.channelId.trim();
    if (cleanChannel !== stored.channelId) {
      stored.channelTitle = null;
      stored.lastTestStatus = null;
    }
    stored.channelId = cleanChannel;
  }
  if (typeof patch.enabled === 'boolean') {
    stored.enabled = patch.enabled;
    stored.enabledExplicit = true;
  }
  saveStoreNow();
  return getTelegramChannelPublicStatus();
}

function fmtPrice(v: number | null | undefined, digits = 2): string {
  if (typeof v !== 'number' || !Number.isFinite(v)) return '—';
  return `$${v.toFixed(digits)}`;
}

export function formatTelegramSignalMessage(
  signal: CentralSignalRecord,
  eventKey: SignalDeliveryEventKey,
  note?: string
): string {
  const safeId = escapeTelegramHtml(signal.id);
  const safeInst = escapeTelegramHtml(signal.instrument);
  const safeDir = escapeTelegramHtml(signal.direction);
  const safeTf = escapeTelegramHtml(signal.timeframe);
  const safeStatus = escapeTelegramHtml(signal.status.replace(/_/g, ' '));
  const safeEma = escapeTelegramHtml(signal.emaSummary || 'Unavailable');
  const safeStoch = escapeTelegramHtml(signal.stochSummary || 'Unavailable');
  const safeSmc = escapeTelegramHtml(signal.smcSummary || 'Unavailable');
  const safeAi = escapeTelegramHtml(signal.aiVerdict?.summary || signal.rationale || 'Unavailable');
  const catTime = escapeTelegramHtml(formatLusakaTimestamp(signal.generatedAt));
  const utcTime = escapeTelegramHtml(formatUtcTimestamp(signal.generatedAt));
  const riskFooter =
    '<i>Signals-Only Platform: Execute manually on your own MT5 broker account. Trading involves risk of loss; always size your position conservatively.</i>';

  if (eventKey !== 'CREATED') {
    const headerMap: Record<SignalDeliveryEventKey, string> = {
      CREATED: 'NEW SIGNAL',
      ENTRY_REACHED: 'ENTRY ZONE REACHED',
      TP1_HIT: 'TP1 HIT',
      TP2_HIT: 'TP2 HIT',
      TP3_HIT: 'TP3 HIT',
      STOP_LOSS_HIT: 'STOP LOSS HIT',
      INVALIDATED: 'SIGNAL INVALIDATED',
      CANCELLED: 'SIGNAL CANCELLED',
      EXPIRED: 'SIGNAL EXPIRED',
      REVIEW_REQUIRED: 'REVIEW REQUIRED',
      CORRECTED: 'SIGNAL UPDATED / CORRECTED',
    };
    const nowIso = new Date().toISOString();
    const lines = [
      `<b>${escapeTelegramHtml(headerMap[eventKey])} — ${safeInst} ${safeDir}</b>`,
      `Ref Signal ID: <code>${safeId}</code>`,
      `Status: <b>${safeStatus}</b>`,
      '',
      `Entry Zone: ${fmtPrice(signal.entryZoneMin)} – ${fmtPrice(signal.entryZoneMax)}`,
      `Stop Loss: ${fmtPrice(signal.stopLoss)}`,
      `TP1: ${fmtPrice(signal.tp1)} | TP2: ${fmtPrice(signal.tp2)} | TP3: ${fmtPrice(signal.tp3)}`,
    ];
    if (typeof signal.lastMonitoredPrice === 'number' && Number.isFinite(signal.lastMonitoredPrice)) {
      lines.push(`Monitored Price: ${fmtPrice(signal.lastMonitoredPrice)}`);
    }
    if (note) {
      lines.push('', `Update: ${escapeTelegramHtml(note)}`);
    }
    if (eventKey === 'TP1_HIT') {
      lines.push('', '<i>Guidance: Consider taking partial profit and moving Stop Loss to breakeven.</i>');
    } else if (eventKey === 'CANCELLED' || eventKey === 'INVALIDATED' || eventKey === 'EXPIRED') {
      lines.push('', '<i>Guidance: Do not enter this setup. Wait for the next confirmed signal.</i>');
    }
    lines.push(
      '',
      `Updated: ${escapeTelegramHtml(formatLusakaTimestamp(nowIso))} | ${escapeTelegramHtml(formatUtcTimestamp(nowIso))}`,
      riskFooter
    );
    return lines.join('\n');
  }

  const lines = [
    `<b>GOLD AI TRADER — ${safeDir} SIGNAL (${safeInst})</b>`,
    `Signal ID: <code>${safeId}</code>`,
    `Timeframe: ${safeTf}`,
    `Status: <b>${safeStatus}</b>`,
    '',
    `<b>Entry Price:</b> ${fmtPrice(signal.entryPrice)}`,
    `<b>Entry Zone:</b> ${fmtPrice(signal.entryZoneMin)} – ${fmtPrice(signal.entryZoneMax)}`,
    `<b>Stop Loss:</b> ${fmtPrice(signal.stopLoss)}`,
    `<b>Take Profit 1:</b> ${fmtPrice(signal.tp1)}`,
    `<b>Take Profit 2:</b> ${fmtPrice(signal.tp2)}`,
    `<b>Take Profit 3:</b> ${fmtPrice(signal.tp3)}`,
    `<b>R:R Ratio:</b> ${typeof signal.rrRatio === 'number' ? `1:${signal.rrRatio.toFixed(2)}` : '—'} | <b>Confirmations:</b> ${signal.confidenceScore}/100`,
    '',
    `<b>Strategy Breakdown</b>`,
    `• EMAs (9/21/50/200): ${safeEma}`,
    `• RSI 14: ${typeof signal.rsi14 === 'number' ? signal.rsi14.toFixed(1) : '—'} | Stochastic: ${safeStoch}`,
    `• SMC (BOS/CHoCH/Sweep/FVG): ${safeSmc}`,
    `• AI Confirmation: ${safeAi}`,
  ];
  if (signal.multiTimeframeAlignment) {
    const mtf = signal.multiTimeframeAlignment;
    lines.push(
      `• Timeframe Alignment: H1 ${escapeTelegramHtml(mtf.h1Bias)} / M15 ${escapeTelegramHtml(mtf.m15Setup.replace(/_/g, ' '))} / M5 ${escapeTelegramHtml(mtf.m5Entry)}`
    );
  }
  if (signal.invalidationReason) {
    lines.push('', `<b>Invalidation:</b> ${escapeTelegramHtml(signal.invalidationReason)}`);
  }
  lines.push('', `Published: ${catTime} | ${utcTime}`, riskFooter);
  return lines.join('\n');
}

async function callTelegramBotApi<T>(
  botToken: string,
  method: string,
  body?: Record<string, unknown>,
  fetchFn: FetchLike = fetch
): Promise<{ ok: boolean; result?: T; description?: string; errorCode?: number }> {
  const url = `${TELEGRAM_API_BASE}/bot${botToken}/${method}`;
  try {
    const res = await fetchFn(url, {
      method: body ? 'POST' : 'GET',
      headers: body ? { 'Content-Type': 'application/json' } : undefined,
      body: body ? JSON.stringify(body) : undefined,
      signal: AbortSignal.timeout(12_000),
    });
    const json = (await res.json().catch(() => ({}))) as {
      ok?: boolean;
      result?: T;
      description?: string;
      error_code?: number;
    };
    if (!res.ok || !json.ok) {
      return {
        ok: false,
        description: scrubBotToken(
          json.description || `Telegram API HTTP ${res.status}`,
          botToken
        ),
        errorCode: json.error_code ?? res.status,
      };
    }
    return { ok: true, result: json.result };
  } catch (err) {
    return {
      ok: false,
      description: scrubBotToken(
        err instanceof Error ? err.message : 'Telegram request failed',
        botToken
      ),
    };
  }
}

export async function testTelegramBotConnection(fetchFn: FetchLike = fetch): Promise<{
  ok: boolean;
  botUsername: string | null;
  channelTitle: string | null;
  error: string | null;
}> {
  const stored = getTelegramChannelStore();
  const resolved = resolveTelegramChannelCredentials();
  const nowIso = new Date().toISOString();

  if (!resolved.botToken || !resolved.channelId) {
    const err = 'Bot Token and Channel ID are both required before testing.';
    stored.lastTestAt = nowIso;
    stored.lastTestStatus = 'ERROR';
    stored.lastError = err;
    saveStoreNow();
    return { ok: false, botUsername: null, channelTitle: null, error: err };
  }

  const meRes = await callTelegramBotApi<{ username?: string }>(
    resolved.botToken,
    'getMe',
    undefined,
    fetchFn
  );
  if (!meRes.ok) {
    stored.lastTestAt = nowIso;
    stored.lastTestStatus = 'ERROR';
    stored.lastError = meRes.description || 'Failed to verify Bot Token.';
    saveStoreNow();
    return { ok: false, botUsername: null, channelTitle: null, error: stored.lastError };
  }

  const chatRes = await callTelegramBotApi<{ title?: string; username?: string }>(
    resolved.botToken,
    'getChat',
    { chat_id: resolved.channelId },
    fetchFn
  );
  if (!chatRes.ok) {
    stored.botUsername = meRes.result?.username || null;
    stored.lastTestAt = nowIso;
    stored.lastTestStatus = 'ERROR';
    stored.lastError = chatRes.description || 'Bot cannot access the specified channel.';
    saveStoreNow();
    return { ok: false, botUsername: stored.botUsername, channelTitle: null, error: stored.lastError };
  }

  stored.botUsername = meRes.result?.username || null;
  stored.channelTitle = chatRes.result?.title || chatRes.result?.username || resolved.channelId;
  stored.lastTestAt = nowIso;
  stored.lastTestStatus = 'OK';
  stored.lastError = null;
  saveStoreNow();
  return { ok: true, botUsername: stored.botUsername, channelTitle: stored.channelTitle, error: null };
}

export const TELEGRAM_CONNECTION_TEST_MESSAGE = [
  'GOLD AI TRADER',
  '',
  'TELEGRAM CONNECTION SUCCESSFUL!',
  '',
  'Your automated signal distribution system is connected and ready for testing.',
].join('\n');

export interface TelegramFullTestResult {
  ok: boolean;
  botTokenConfigured: boolean;
  channelIdConfigured: boolean;
  botVerified: boolean;
  channelAccessible: boolean;
  messageDelivered: boolean;
  botUsername: string | null;
  channelTitle: string | null;
  messageId: string | null;
  deliveredAt: string | null;
  error: string | null;
}

export async function sendTelegramTestMessage(fetchFn: FetchLike = fetch): Promise<{
  ok: boolean;
  messageId: string | null;
  deliveredAt: string | null;
  error: string | null;
}> {
  const stored = getTelegramChannelStore();
  const resolved = resolveTelegramChannelCredentials();
  const nowIso = new Date().toISOString();
  if (!resolved.botToken || !resolved.channelId) {
    return {
      ok: false,
      messageId: null,
      deliveredAt: null,
      error: 'Bot Token and Channel ID must be configured first.',
    };
  }

  const res = await callTelegramBotApi<{ message_id?: number }>(
    resolved.botToken,
    'sendMessage',
    {
      chat_id: resolved.channelId,
      text: TELEGRAM_CONNECTION_TEST_MESSAGE,
      disable_web_page_preview: true,
    },
    fetchFn
  );
  const confirmedMessageId =
    res.ok && typeof res.result?.message_id === 'number' && Number.isFinite(res.result.message_id)
      ? String(res.result.message_id)
      : null;

  if (!res.ok || !confirmedMessageId) {
    const errMsg = !res.ok
      ? res.description || 'Failed to post test message.'
      : 'Telegram did not confirm a message ID for the test message.';
    stored.lastTestAt = nowIso;
    stored.lastTestStatus = 'ERROR';
    stored.lastError = errMsg;
    saveStoreNow();
    return { ok: false, messageId: null, deliveredAt: null, error: errMsg };
  }
  stored.lastTestAt = nowIso;
  stored.lastTestStatus = 'OK';
  stored.lastError = null;
  saveStoreNow();
  return {
    ok: true,
    messageId: confirmedMessageId,
    deliveredAt: nowIso,
    error: null,
  };
}

/**
 * Performs the full end-to-end Telegram channel verification:
 * 1) Verifies Bot Token configured
 * 2) Verifies Channel ID configured
 * 3) Calls getMe to verify bot credentials
 * 4) Calls getChat to verify bot access to the target channel
 * 5) Sends the exact test message and confirms Telegram returns a valid message_id
 */
export async function runFullTelegramConnectionTest(
  fetchFn: FetchLike = fetch,
  forceCredentials?: { botToken: string; channelId: string }
): Promise<TelegramFullTestResult> {
  const stored = forceCredentials ? null : getTelegramChannelStore();
  const resolved = forceCredentials
    ? {
        botToken: forceCredentials.botToken.trim(),
        channelId: forceCredentials.channelId.trim(),
      }
    : resolveTelegramChannelCredentials();
  const nowIso = new Date().toISOString();

  const result: TelegramFullTestResult = {
    ok: false,
    botTokenConfigured: Boolean(resolved.botToken),
    channelIdConfigured: Boolean(resolved.channelId),
    botVerified: false,
    channelAccessible: false,
    messageDelivered: false,
    botUsername: null,
    channelTitle: null,
    messageId: null,
    deliveredAt: null,
    error: null,
  };

  if (!result.botTokenConfigured || !result.channelIdConfigured) {
    const missing: string[] = [];
    if (!result.botTokenConfigured) missing.push('TELEGRAM_BOT_TOKEN');
    if (!result.channelIdConfigured) missing.push('TELEGRAM_CHANNEL_ID');
    result.error = `Missing required Telegram configuration: ${missing.join(' and ')}.`;
    if (stored) {
      stored.lastTestAt = nowIso;
      stored.lastTestStatus = 'ERROR';
      stored.lastError = result.error;
      saveStoreNow();
    }
    return result;
  }

  const meRes = await callTelegramBotApi<{ username?: string }>(
    resolved.botToken,
    'getMe',
    undefined,
    fetchFn
  );
  if (!meRes.ok) {
    result.error = meRes.description || 'Telegram rejected the Bot Token (getMe failed).';
    if (stored) {
      stored.lastTestAt = nowIso;
      stored.lastTestStatus = 'ERROR';
      stored.lastError = result.error;
      saveStoreNow();
    }
    return result;
  }
  result.botVerified = true;
  result.botUsername = meRes.result?.username || null;

  const chatRes = await callTelegramBotApi<{ title?: string; username?: string }>(
    resolved.botToken,
    'getChat',
    { chat_id: resolved.channelId },
    fetchFn
  );
  if (!chatRes.ok) {
    result.error =
      chatRes.description || 'Bot cannot access the configured Telegram channel (getChat failed).';
    if (stored) {
      stored.botUsername = result.botUsername;
      stored.lastTestAt = nowIso;
      stored.lastTestStatus = 'ERROR';
      stored.lastError = result.error;
      saveStoreNow();
    }
    return result;
  }
  result.channelAccessible = true;
  result.channelTitle = chatRes.result?.title || chatRes.result?.username || resolved.channelId;

  const sendRes = await callTelegramBotApi<{ message_id?: number }>(
    resolved.botToken,
    'sendMessage',
    {
      chat_id: resolved.channelId,
      text: TELEGRAM_CONNECTION_TEST_MESSAGE,
      disable_web_page_preview: true,
    },
    fetchFn
  );
  const confirmedMessageId =
    sendRes.ok &&
    typeof sendRes.result?.message_id === 'number' &&
    Number.isFinite(sendRes.result.message_id)
      ? String(sendRes.result.message_id)
      : null;

  if (!sendRes.ok || !confirmedMessageId) {
    result.error = !sendRes.ok
      ? sendRes.description || 'Telegram failed to publish the test message to the channel.'
      : 'Telegram did not return a confirmed message ID for the test message.';
    if (stored) {
      stored.botUsername = result.botUsername;
      stored.channelTitle = result.channelTitle;
      stored.lastTestAt = nowIso;
      stored.lastTestStatus = 'ERROR';
      stored.lastError = result.error;
      saveStoreNow();
    }
    return result;
  }

  result.ok = true;
  result.messageDelivered = true;
  result.messageId = confirmedMessageId;
  result.deliveredAt = nowIso;

  if (stored) {
    stored.botUsername = result.botUsername;
    stored.channelTitle = result.channelTitle;
    stored.lastTestAt = nowIso;
    stored.lastTestStatus = 'OK';
    stored.lastError = null;
    saveStoreNow();
  }
  return result;
}

export async function publishTelegramSignalEvent(params: {
  signal: CentralSignalRecord;
  eventKey: SignalDeliveryEventKey;
  note?: string;
  fetchFn?: FetchLike;
  forceCredentials?: { botToken: string; channelId: string; enabled: boolean };
}): Promise<{
  ok: boolean;
  status: 'SENT' | 'FAILED' | 'DISABLED' | 'UNCONFIGURED';
  messageId: string | null;
  error: string | null;
}> {
  const resolved = params.forceCredentials
    ? {
        ...params.forceCredentials,
        botTokenSource: 'ENV' as const,
        channelSource: 'ENV' as const,
      }
    : resolveTelegramChannelCredentials();

  if (!resolved.botToken || !resolved.channelId) {
    return {
      ok: false,
      status: 'UNCONFIGURED',
      messageId: null,
      error: 'Telegram Bot Token or Channel ID not configured.',
    };
  }
  if (!resolved.enabled) {
    return {
      ok: false,
      status: 'DISABLED',
      messageId: null,
      error: 'Telegram channel publishing is disabled by administrator.',
    };
  }

  const text = formatTelegramSignalMessage(params.signal, params.eventKey, params.note);
  const res = await callTelegramBotApi<{ message_id?: number }>(
    resolved.botToken,
    'sendMessage',
    {
      chat_id: resolved.channelId,
      text,
      parse_mode: 'HTML',
      disable_web_page_preview: true,
    },
    params.fetchFn ?? fetch
  );

  const confirmedMessageId =
    res.ok &&
    typeof res.result?.message_id === 'number' &&
    Number.isFinite(res.result.message_id)
      ? String(res.result.message_id)
      : null;

  if (!res.ok || !confirmedMessageId) {
    const errMsg = !res.ok
      ? res.description || 'Telegram sendMessage failed.'
      : 'Telegram did not confirm a message ID for the signal message.';
    if (!params.forceCredentials) {
      const stored = getTelegramChannelStore();
      stored.lastError = errMsg;
      saveStoreNow();
    }
    return {
      ok: false,
      status: 'FAILED',
      messageId: null,
      error: errMsg,
    };
  }
  if (!params.forceCredentials) {
    const stored = getTelegramChannelStore();
    stored.lastPublishedAt = new Date().toISOString();
    stored.lastError = null;
    saveStoreNow();
  }
  return {
    ok: true,
    status: 'SENT',
    messageId: confirmedMessageId,
    error: null,
  };
}
