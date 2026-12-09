import type {
  DynamicSpreadEvaluation,
  NormalizedTick,
  StrategySettings,
  SymbolSpecification,
  TradeLogEntry,
  TradeOrderRecord,
  TradeSignal,
} from '../src/types/connectivity.ts';
import { roundToDigits } from '../src/utils/dynamicSpread.ts';
import { mergeEmaProConfig } from '../src/utils/emaStochasticPro.ts';
import { getLusakaClock, round2 } from '../src/utils/strategyEngine.ts';
import { inferSymbolDigits } from '../src/utils/telegramSignalParser.ts';
import {
  getXmDemoEnvConfig,
  isLiveExecutionAllowedByEnv,
  type StoredUser,
} from './businessStore.ts';

export const DEFAULT_TICKERALL_BASE_URL = 'https://api.tickerall.com';

const processedIdempotencyKeys = new Map<string, TradeOrderRecord>();

export function clearTickerAllIdempotencyCacheForTests(): void {
  processedIdempotencyKeys.clear();
}

export interface TickerAllExecutionOptions {
  baseUrl?: string;
  apiKey?: string;
  accountId?: string;
  broker?: 'mt5';
  server?: string;
  accountNumber?: string;
  password?: string;
  allowLiveExecution?: boolean;
  xmDemoOnlyAccount?: string;
  fetchFn?: typeof fetch;
  timeoutMs?: number;
  fetchBrokerSymbolSpec?: boolean;
  verifyOrderAgainstPositions?: boolean;
}

export interface TickerAllSessionResponse {
  accountId: string;
  isDemo: boolean;
  status: string;
  expiresAt?: string | null;
}

export interface TickerAllAccountSummary {
  id: string;
  broker: string;
  server: string;
  accountNumber: string | number;
  isDemo: boolean;
  name?: string;
  status: string;
  hot?: boolean;
  credentialRejectedAt?: string | null;
  expiresAt?: string | null;
}

export interface TickerAllBrokerPosition {
  ticket: number | string;
  symbol: string;
  side: 'BUY' | 'SELL';
  volume: number;
  entryPrice: number;
  stopLoss?: number | null;
  takeProfit?: number | null;
  currentPrice?: number | null;
  profit?: number;
  swap?: number;
  commission?: number;
  comment?: string | null;
  magic?: number | null;
  openTime?: string | null;
  brokerOpenTime?: string | null;
}

export interface TickerAllPendingOrder {
  ticket: number | string;
  symbol: string;
  side: 'BUY' | 'SELL';
  type?: string;
  volume: number;
  price?: number;
  stopLoss?: number | null;
  takeProfit?: number | null;
  comment?: string | null;
  timestamp?: string | null;
}

export interface TickerAllHistoryTrade {
  ticket: number | string;
  symbol: string;
  side: 'BUY' | 'SELL';
  volume: number;
  openPrice: number;
  closePrice: number;
  openTime?: string | null;
  closeTime?: string | null;
  profit: number;
  swap?: number;
  commission?: number;
  stopLoss?: number | null;
  takeProfit?: number | null;
  closeTicket?: number | string | null;
  complete?: boolean;
  comment?: string | null;
}

export interface TickerAllAccountSnapshot {
  id: string;
  broker: string;
  server: string;
  accountNumber: string | number;
  isDemo: boolean;
  status: string;
  account: {
    balance: number;
    equity: number;
    margin?: number | null;
    freeMargin?: number | null;
    marginLevel?: number | null;
    currency?: string;
    leverage?: number | null;
    accountType?: string;
    name?: string;
    isCent?: boolean;
    cent?: boolean;
    serverTimeOffsetSeconds?: number | null;
  };
  positions: TickerAllBrokerPosition[];
  orders: TickerAllPendingOrder[];
}

export interface TickerAllSymbolSpecResponse {
  name: string;
  volumeMin: number;
  volumeMax: number;
  volumeStep: number;
  digits: number;
  point: number;
  tickSize?: number;
  contractSize?: number;
  tickValue?: number;
  tickValueAccount?: number;
  stopLevel?: number;
  freezeLevel?: number;
  baseCurrency?: string;
  profitCurrency?: string;
  marginCurrency?: string;
}

export interface TickerAllSymbolQuoteResponse {
  symbol: string;
  bid: number;
  ask: number;
  timestamp?: string;
}

export interface TickerAllOrderResponse {
  ticket: number | string;
  symbol: string;
  side: 'BUY' | 'SELL';
  type: string;
  volume: number;
  price: number;
  stopLoss?: number | null;
  takeProfit?: number | null;
  comment?: string | null;
  status?: string;
  timestamp?: string;
}

export interface TickerAllModifyPositionResponse {
  ticket: number | string;
  symbol?: string;
  side?: 'BUY' | 'SELL';
  volume?: number;
  stopLoss?: number | null;
  takeProfit?: number | null;
  timestamp?: string;
}

export interface TickerAllClosePositionResponse {
  ticket: number | string;
  symbol?: string;
  side?: 'BUY' | 'SELL';
  volume: number;
  closed: boolean;
  timestamp?: string;
  closePrice?: number | null;
  dealTicket?: number | string | null;
  profit?: number;
  swap?: number;
  commission?: number;
  remainderTicket?: number | string | null;
}

export interface TickerAllCloseAllResultItem {
  ticket: number | string;
  symbol?: string;
  side?: 'BUY' | 'SELL';
  status: 'ok' | 'failed';
  closed?: boolean;
  closePrice?: number | null;
  dealTicket?: number | string | null;
  profit?: number;
  swap?: number;
  commission?: number;
  code?: string;
  reason?: string;
  outcome?: 'not_sent' | 'unknown' | string;
}

export interface TickerAllCloseAllResponse {
  results: TickerAllCloseAllResultItem[];
  summary: {
    requested: number;
    ok: number;
    failed: number;
  };
}

export class TickerAllApiError extends Error {
  status: number;
  code: string;
  details?: Record<string, unknown>;
  outcome?: 'not_sent' | 'unknown';
  retryAfterSeconds?: number | null;

  constructor(params: {
    message: string;
    status: number;
    code: string;
    details?: Record<string, unknown>;
    outcome?: 'not_sent' | 'unknown';
    retryAfterSeconds?: number | null;
  }) {
    super(params.message);
    this.name = 'TickerAllApiError';
    this.status = params.status;
    this.code = params.code;
    this.details = params.details;
    this.outcome = params.outcome;
    this.retryAfterSeconds = params.retryAfterSeconds ?? null;
  }
}

function isGoldLikeSymbol(symbol: string | null | undefined): boolean {
  const upper = (symbol || 'XAUUSD').toUpperCase();
  return upper.includes('XAU') || upper.includes('GOLD');
}

function resolveRuntimeConfig(opts?: TickerAllExecutionOptions) {
  const envCfg = getXmDemoEnvConfig();
  const baseUrl = (opts?.baseUrl ?? envCfg.baseUrl ?? DEFAULT_TICKERALL_BASE_URL)
    .trim()
    .replace(/\/+$/, '');
  const apiKey = (opts?.apiKey ?? envCfg.apiKey ?? '').trim();
  const server = (opts?.server ?? envCfg.server ?? '').trim();
  const accountNumber = (opts?.accountNumber ?? envCfg.accountNumber ?? '').trim();
  const password = opts?.password ?? envCfg.password ?? '';
  const accountId = (opts?.accountId ?? envCfg.accountId ?? '').trim();
  const allowLiveExecution =
    typeof opts?.allowLiveExecution === 'boolean'
      ? opts.allowLiveExecution
      : isLiveExecutionAllowedByEnv();
  const xmDemoOnlyAccount = (
    opts?.xmDemoOnlyAccount ??
    process.env.TICKERALL_XM_DEMO_ACCOUNT?.trim() ??
    ''
  ).trim();
  const fetchFn = opts?.fetchFn ?? fetch;
  const timeoutMs = typeof opts?.timeoutMs === 'number' && opts.timeoutMs > 0 ? opts.timeoutMs : 10_000;
  return {
    baseUrl,
    apiKey,
    server,
    accountNumber,
    password,
    accountId,
    allowLiveExecution,
    xmDemoOnlyAccount,
    fetchFn,
    timeoutMs,
  };
}

export function buildTickerAllOrderComment(signalId: string, prefix = 'GAIT'): string {
  const cleanPrefix = prefix.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 6) || 'GAIT';
  const cleanSignal = String(signalId || 'sig')
    .replace(/[^a-zA-Z0-9_-]/g, '')
    .trim();
  // FNV-1a 32-bit hash ensures uniqueness even when long signalId prefixes collide
  let hash = 2166136261;
  for (let i = 0; i < signalId.length; i += 1) {
    hash ^= signalId.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  const hashHex = (hash >>> 0).toString(36).slice(0, 7);
  const maxTail = Math.max(4, 31 - cleanPrefix.length - 1 - hashHex.length - 1);
  const tail = cleanSignal.slice(-maxTail);
  return `${cleanPrefix}-${hashHex}-${tail}`.slice(0, 31);
}

export function normalizeTickerAllVolume(
  rawVolume: number,
  spec?: { volumeMin?: number; volumeMax?: number; volumeStep?: number } | null
): number {
  const min = spec?.volumeMin && spec.volumeMin > 0 ? spec.volumeMin : 0.01;
  const max = spec?.volumeMax && spec.volumeMax >= min ? spec.volumeMax : 100;
  const step = spec?.volumeStep && spec.volumeStep > 0 ? spec.volumeStep : 0.01;
  const clamped = Math.max(min, Math.min(max, Number.isFinite(rawVolume) ? rawVolume : min));
  const steps = Math.round((clamped - min) / step);
  const stepped = min + steps * step;
  const finalVal = Math.max(min, Math.min(max, stepped));
  const decimals = step < 0.01 ? 3 : 2;
  return Number(finalVal.toFixed(decimals));
}

export function generateTickerAllIdempotencyKey(parts: string[]): string {
  const base = parts
    .map((p) => String(p || '').trim())
    .filter(Boolean)
    .join(':');
  return base.slice(0, 128) || `gait-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
}

function parseTickerAllErrorPayload(
  status: number,
  rawText: string,
  headers?: Headers
): {
  code: string;
  message: string;
  details?: Record<string, unknown>;
  outcome?: 'not_sent' | 'unknown';
  retryAfterSeconds: number | null;
} {
  let retryAfterSeconds: number | null = null;
  const retryHdr = headers?.get('retry-after');
  if (retryHdr) {
    const parsed = Number(retryHdr);
    if (Number.isFinite(parsed) && parsed >= 0) retryAfterSeconds = parsed;
  }

  try {
    const json = rawText ? (JSON.parse(rawText) as Record<string, unknown>) : {};
    if (json && typeof json.error === 'object' && json.error !== null) {
      const errObj = json.error as Record<string, unknown>;
      const code = typeof errObj.code === 'string' ? errObj.code : `HTTP_${status}`;
      const message =
        typeof errObj.message === 'string'
          ? errObj.message
          : typeof json.message === 'string'
            ? json.message
            : `TickerAll API HTTP ${status}`;
      const details =
        typeof errObj.details === 'object' && errObj.details !== null
          ? (errObj.details as Record<string, unknown>)
          : undefined;
      const outcomeRaw = errObj.outcome ?? json.outcome;
      const outcome =
        outcomeRaw === 'unknown' || outcomeRaw === 'not_sent' ? outcomeRaw : undefined;
      return { code, message, details, outcome, retryAfterSeconds };
    }
    const code =
      typeof json?.error === 'string'
        ? json.error
        : typeof json?.code === 'string'
          ? json.code
          : `HTTP_${status}`;
    const message =
      typeof json?.message === 'string'
        ? json.message
        : rawText.slice(0, 200) || `TickerAll API HTTP ${status}`;
    const details =
      typeof json?.details === 'object' && json.details !== null
        ? (json.details as Record<string, unknown>)
        : undefined;
    const outcome =
      json?.outcome === 'unknown' || json?.outcome === 'not_sent' ? json.outcome : undefined;
    return { code, message, details, outcome, retryAfterSeconds };
  } catch {
    return {
      code: `HTTP_${status}`,
      message: rawText.slice(0, 200) || `TickerAll API HTTP ${status}`,
      retryAfterSeconds,
    };
  }
}

async function tickerAllRequest<T>(params: {
  method: 'GET' | 'POST' | 'PATCH' | 'DELETE';
  path: string;
  body?: Record<string, unknown>;
  idempotencyKey?: string;
  stateChanging?: boolean;
  opts?: TickerAllExecutionOptions;
}): Promise<T> {
  const cfg = resolveRuntimeConfig(params.opts);
  if (!cfg.apiKey) {
    throw new TickerAllApiError({
      status: 401,
      code: 'TICKERALL_API_KEY_MISSING',
      message: 'TICKERALL_API_KEY is not configured in server environment.',
      outcome: 'not_sent',
    });
  }

  const headers: Record<string, string> = {
    Authorization: `Bearer ${cfg.apiKey}`,
    Accept: 'application/json',
  };
  if (params.body !== undefined) {
    headers['Content-Type'] = 'application/json';
  }
  if (params.idempotencyKey) {
    headers['Idempotency-Key'] = params.idempotencyKey;
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), cfg.timeoutMs);

  let response: Response;
  try {
    response = await cfg.fetchFn(`${cfg.baseUrl}${params.path}`, {
      method: params.method,
      headers,
      body: params.body !== undefined ? JSON.stringify(params.body) : undefined,
      signal: controller.signal,
    });
  } catch (err) {
    clearTimeout(timer);
    const isAbort = err instanceof Error && err.name === 'AbortError';
    const msg = isAbort
      ? `TickerAll request timed out after ${cfg.timeoutMs}ms`
      : err instanceof Error
        ? err.message
        : 'TickerAll network failure';
    throw new TickerAllApiError({
      status: isAbort ? 408 : 503,
      code: isAbort ? 'TIMEOUT' : 'NETWORK_ERROR',
      message: msg,
      outcome: params.stateChanging ? 'unknown' : 'not_sent',
    });
  } finally {
    clearTimeout(timer);
  }

  const rawText = await response.text();
  if (!response.ok) {
    const parsedErr = parseTickerAllErrorPayload(response.status, rawText, response.headers);
    const inferredOutcome =
      parsedErr.outcome ??
      (response.status === 409 && parsedErr.code === 'TRADE_UNCONFIRMED'
        ? 'unknown'
        : response.status === 503 || parsedErr.code === 'BROKER_ACCOUNT_NOT_HOT'
          ? 'not_sent'
          : undefined);
    throw new TickerAllApiError({
      status: response.status,
      code: parsedErr.code,
      message: parsedErr.message,
      details: parsedErr.details,
      outcome: inferredOutcome,
      retryAfterSeconds: parsedErr.retryAfterSeconds,
    });
  }

  if (!rawText.trim()) {
    return {} as T;
  }
  try {
    return JSON.parse(rawText) as T;
  } catch {
    throw new TickerAllApiError({
      status: response.status,
      code: 'INVALID_JSON_RESPONSE',
      message: `TickerAll returned invalid JSON from ${params.path}`,
      outcome: params.stateChanging ? 'unknown' : undefined,
    });
  }
}

export async function connectTickerAllSession(
  input?: {
    broker?: 'mt5';
    server?: string;
    account?: string | number;
    password?: string;
  },
  opts?: TickerAllExecutionOptions
): Promise<TickerAllSessionResponse> {
  const cfg = resolveRuntimeConfig(opts);
  const server = (input?.server ?? cfg.server).trim();
  const accountRaw = String(input?.account ?? cfg.accountNumber ?? '').trim();
  const password = input?.password ?? cfg.password ?? '';

  if (!server || !accountRaw || !password) {
    throw new TickerAllApiError({
      status: 400,
      code: 'XM_DEMO_CREDENTIALS_MISSING',
      message:
        'XM Demo server, MT5 account number, and MT5 investor/trade password are required to start a TickerAll session.',
      outcome: 'not_sent',
    });
  }

  const numericAccount = Number(accountRaw);
  if (!Number.isFinite(numericAccount) || numericAccount <= 0) {
    throw new TickerAllApiError({
      status: 400,
      code: 'INVALID_MT5_ACCOUNT_NUMBER',
      message: `Invalid numeric MT5 account number "${accountRaw}".`,
      outcome: 'not_sent',
    });
  }

  const session = await tickerAllRequest<TickerAllSessionResponse>({
    method: 'POST',
    path: '/v1/sessions',
    body: {
      broker: input?.broker ?? 'mt5',
      server,
      account: numericAccount,
      password,
    },
    opts,
  });

  if (!cfg.allowLiveExecution && session.isDemo === false) {
    // Safety Lock: immediately tear down live session if live trading is not enabled
    try {
      await disconnectTickerAllSession(session.accountId, opts);
    } catch {
      // Ignore cleanup errors
    }
    throw new TickerAllApiError({
      status: 403,
      code: 'DEMO_ONLY_SAFETY_LOCK',
      message:
        'Demo-Only Safety Lock blocked connection to a Live MT5 account. Phase 1 only permits XM Demo.',
      outcome: 'not_sent',
    });
  }

  return session;
}

export async function disconnectTickerAllSession(
  accountId: string,
  opts?: TickerAllExecutionOptions
): Promise<{ disconnected: boolean }> {
  if (!accountId?.trim()) {
    return { disconnected: false };
  }
  try {
    await tickerAllRequest<Record<string, unknown>>({
      method: 'DELETE',
      path: `/v1/sessions/${encodeURIComponent(accountId.trim())}`,
      opts,
    });
    return { disconnected: true };
  } catch (err) {
    if (err instanceof TickerAllApiError && err.status === 404) {
      return { disconnected: true };
    }
    throw err;
  }
}

export async function listTickerAllAccounts(
  opts?: TickerAllExecutionOptions
): Promise<TickerAllAccountSummary[]> {
  const raw = await tickerAllRequest<
    TickerAllAccountSummary[] | { accounts?: TickerAllAccountSummary[]; data?: TickerAllAccountSummary[] }
  >({
    method: 'GET',
    path: '/v1/accounts',
    opts,
  });
  if (Array.isArray(raw)) return raw;
  if (Array.isArray(raw?.accounts)) return raw.accounts;
  if (Array.isArray(raw?.data)) return raw.data;
  return [];
}

export async function getTickerAllAccountSnapshot(
  accountId: string,
  opts?: TickerAllExecutionOptions
): Promise<TickerAllAccountSnapshot> {
  return tickerAllRequest<TickerAllAccountSnapshot>({
    method: 'GET',
    path: `/v1/accounts/${encodeURIComponent(accountId.trim())}`,
    opts,
  });
}

export async function getTickerAllPositions(
  accountId: string,
  opts?: TickerAllExecutionOptions
): Promise<{ accountId: string; positions: TickerAllBrokerPosition[]; serverTimeOffsetSeconds?: number }> {
  const res = await tickerAllRequest<{
    accountId?: string;
    positions?: TickerAllBrokerPosition[];
    serverTimeOffsetSeconds?: number;
  }>({
    method: 'GET',
    path: `/v1/accounts/${encodeURIComponent(accountId.trim())}/positions`,
    opts,
  });
  return {
    accountId: res.accountId ?? accountId,
    positions: Array.isArray(res.positions) ? res.positions : [],
    serverTimeOffsetSeconds: res.serverTimeOffsetSeconds,
  };
}

export async function getTickerAllPendingOrders(
  accountId: string,
  opts?: TickerAllExecutionOptions
): Promise<{ accountId: string; orders: TickerAllPendingOrder[] }> {
  const res = await tickerAllRequest<{
    accountId?: string;
    orders?: TickerAllPendingOrder[];
  }>({
    method: 'GET',
    path: `/v1/accounts/${encodeURIComponent(accountId.trim())}/orders`,
    opts,
  });
  return {
    accountId: res.accountId ?? accountId,
    orders: Array.isArray(res.orders) ? res.orders : [],
  };
}

export async function getTickerAllHistory(
  accountId: string,
  query?: {
    limit?: number;
    cursor?: string;
    from?: string;
    to?: string;
    symbol?: string;
    side?: 'BUY' | 'SELL';
  },
  opts?: TickerAllExecutionOptions
): Promise<{
  trades: TickerAllHistoryTrade[];
  count: number;
  limit: number;
  hasMore: boolean;
  nextCursor?: string | null;
}> {
  const sp = new URLSearchParams();
  if (query?.limit) sp.set('limit', String(query.limit));
  if (query?.cursor) sp.set('cursor', query.cursor);
  if (query?.from) sp.set('from', query.from);
  if (query?.to) sp.set('to', query.to);
  if (query?.symbol) sp.set('symbol', query.symbol);
  if (query?.side) sp.set('side', query.side);
  const qs = sp.toString();
  const res = await tickerAllRequest<{
    trades?: TickerAllHistoryTrade[];
    count?: number;
    limit?: number;
    hasMore?: boolean;
    nextCursor?: string | null;
  }>({
    method: 'GET',
    path: `/v1/accounts/${encodeURIComponent(accountId.trim())}/history${qs ? `?${qs}` : ''}`,
    opts,
  });
  const trades = Array.isArray(res.trades) ? res.trades : [];
  return {
    trades,
    count: typeof res.count === 'number' ? res.count : trades.length,
    limit: typeof res.limit === 'number' ? res.limit : trades.length,
    hasMore: Boolean(res.hasMore),
    nextCursor: res.nextCursor ?? null,
  };
}

export async function getTickerAllSymbolSpec(
  accountId: string,
  symbol: string,
  opts?: TickerAllExecutionOptions
): Promise<TickerAllSymbolSpecResponse> {
  return tickerAllRequest<TickerAllSymbolSpecResponse>({
    method: 'GET',
    path: `/v1/accounts/${encodeURIComponent(accountId.trim())}/symbols/${encodeURIComponent(symbol)}/spec`,
    opts,
  });
}

export async function getTickerAllSymbolQuote(
  accountId: string,
  symbol: string,
  opts?: TickerAllExecutionOptions
): Promise<TickerAllSymbolQuoteResponse> {
  return tickerAllRequest<TickerAllSymbolQuoteResponse>({
    method: 'GET',
    path: `/v1/accounts/${encodeURIComponent(accountId.trim())}/symbols/${encodeURIComponent(symbol)}/quote`,
    opts,
  });
}

export async function placeTickerAllMarketOrder(
  accountId: string,
  payload: {
    symbol: string;
    side: 'BUY' | 'SELL';
    volume: number;
    stopLoss?: number | null;
    takeProfit?: number | null;
    comment?: string | null;
  },
  idempotencyKey: string,
  opts?: TickerAllExecutionOptions
): Promise<TickerAllOrderResponse> {
  const body: Record<string, unknown> = {
    type: 'market',
    symbol: payload.symbol,
    side: payload.side,
    volume: payload.volume,
  };
  if (typeof payload.stopLoss === 'number' && Number.isFinite(payload.stopLoss) && payload.stopLoss > 0) {
    body.stopLoss = payload.stopLoss;
  }
  if (
    typeof payload.takeProfit === 'number' &&
    Number.isFinite(payload.takeProfit) &&
    payload.takeProfit > 0
  ) {
    body.takeProfit = payload.takeProfit;
  }
  if (payload.comment && payload.comment.trim()) {
    body.comment = payload.comment.trim().slice(0, 31);
  }

  return tickerAllRequest<TickerAllOrderResponse>({
    method: 'POST',
    path: `/v1/accounts/${encodeURIComponent(accountId.trim())}/orders`,
    body,
    idempotencyKey,
    stateChanging: true,
    opts,
  });
}

export async function modifyTickerAllPosition(
  accountId: string,
  ticket: string | number,
  patch: {
    stopLoss?: number | null;
    takeProfit?: number | null;
  },
  idempotencyKey: string,
  opts?: TickerAllExecutionOptions
): Promise<TickerAllModifyPositionResponse> {
  const body: Record<string, unknown> = {};
  if (patch.stopLoss !== undefined) body.stopLoss = patch.stopLoss;
  if (patch.takeProfit !== undefined) body.takeProfit = patch.takeProfit;
  return tickerAllRequest<TickerAllModifyPositionResponse>({
    method: 'PATCH',
    path: `/v1/accounts/${encodeURIComponent(accountId.trim())}/positions/${encodeURIComponent(String(ticket))}`,
    body,
    idempotencyKey,
    stateChanging: true,
    opts,
  });
}

export async function closeTickerAllPosition(
  accountId: string,
  ticket: string | number,
  params: {
    volume?: number | null;
    idempotencyKey: string;
  },
  opts?: TickerAllExecutionOptions
): Promise<TickerAllClosePositionResponse> {
  const body: Record<string, unknown> | undefined =
    typeof params.volume === 'number' && Number.isFinite(params.volume) && params.volume > 0
      ? { volume: params.volume }
      : undefined;

  return tickerAllRequest<TickerAllClosePositionResponse>({
    method: 'DELETE',
    path: `/v1/accounts/${encodeURIComponent(accountId.trim())}/positions/${encodeURIComponent(String(ticket))}`,
    body,
    idempotencyKey: params.idempotencyKey,
    stateChanging: true,
    opts,
  });
}

export async function closeAllTickerAllPositions(
  accountId: string,
  idempotencyKey: string,
  filter?: { symbol?: string; side?: 'BUY' | 'SELL' },
  opts?: TickerAllExecutionOptions
): Promise<TickerAllCloseAllResponse> {
  const body: Record<string, unknown> = {};
  if (filter?.symbol) body.symbol = filter.symbol;
  if (filter?.side) body.side = filter.side;
  return tickerAllRequest<TickerAllCloseAllResponse>({
    method: 'POST',
    path: `/v1/accounts/${encodeURIComponent(accountId.trim())}/positions/close-all`,
    body: Object.keys(body).length > 0 ? body : undefined,
    idempotencyKey,
    stateChanging: true,
    opts,
  });
}

export interface TickerAllReconciliationResult {
  outcome: 'FOUND_OPEN' | 'FOUND_CLOSED' | 'PENDING_ORDER' | 'NOT_FOUND';
  position?: TickerAllBrokerPosition;
  trade?: TickerAllHistoryTrade;
  order?: TickerAllPendingOrder;
}

export async function reconcileTickerAllOrderExecution(params: {
  accountId: string;
  comment: string;
  symbol: string;
  side: 'BUY' | 'SELL';
  volume: number;
  ticketHint?: number | string | null;
  sinceMs?: number;
  opts?: TickerAllExecutionOptions;
}): Promise<TickerAllReconciliationResult> {
  const { accountId, comment, symbol, side, volume, ticketHint, sinceMs, opts } = params;

  try {
    const posRes = await getTickerAllPositions(accountId, opts);
    const matchedOpen = posRes.positions.find(
      (p) =>
        (ticketHint !== undefined && ticketHint !== null && String(p.ticket) === String(ticketHint)) ||
        (p.comment && p.comment.trim() === comment.trim())
    );
    if (matchedOpen) {
      return { outcome: 'FOUND_OPEN', position: matchedOpen };
    }
  } catch {
    // Continue probing orders/history
  }

  try {
    const ordRes = await getTickerAllPendingOrders(accountId, opts);
    const matchedOrd = ordRes.orders.find(
      (o) =>
        (ticketHint !== undefined && ticketHint !== null && String(o.ticket) === String(ticketHint)) ||
        (o.comment && o.comment.trim() === comment.trim())
    );
    if (matchedOrd) {
      return { outcome: 'PENDING_ORDER', order: matchedOrd };
    }
  } catch {
    // Continue probing history
  }

  try {
    const histRes = await getTickerAllHistory(accountId, { limit: 50, symbol, side }, opts);
    const minWindowMs = sinceMs ? sinceMs - 120_000 : 0;
    const matchedTrade = histRes.trades.find((t) => {
      if (ticketHint !== undefined && ticketHint !== null && String(t.ticket) === String(ticketHint)) {
        return true;
      }
      if (t.comment && t.comment.trim() === comment.trim()) {
        return true;
      }
      const sameSpec =
        t.symbol.toUpperCase() === symbol.toUpperCase() &&
        t.side === side &&
        Math.abs(t.volume - volume) < 0.005;
      if (!sameSpec) return false;
      if (!minWindowMs) return true;
      const openMs = t.openTime ? Date.parse(t.openTime) : NaN;
      return Number.isFinite(openMs) && openMs >= minWindowMs;
    });
    if (matchedTrade) {
      return { outcome: 'FOUND_CLOSED', trade: matchedTrade };
    }
  } catch {
    // Return NOT_FOUND below
  }

  return { outcome: 'NOT_FOUND' };
}

export async function ensureXmDemoAccountSession(params: {
  user?: StoredUser | null;
  forceReconnect?: boolean;
  opts?: TickerAllExecutionOptions;
}): Promise<
  | { ok: true; accountId: string; isDemo: boolean; server: string; accountNumber: string; expiresAt: string | null }
  | { ok: false; code: string; message: string }
> {
  const { user, forceReconnect = false, opts } = params;
  const cfg = resolveRuntimeConfig(opts);

  if (!cfg.apiKey) {
    return {
      ok: false,
      code: 'TICKERALL_API_KEY_MISSING',
      message: 'TICKERALL_API_KEY is missing in environment configuration.',
    };
  }

  if (!cfg.allowLiveExecution && user?.accountType === 'Live') {
    return {
      ok: false,
      code: 'DEMO_ONLY_SAFETY_LOCK',
      message:
        'Demo-Only Safety Lock active: Live trading is disabled in Phase 1 (XM Demo only).',
    };
  }

  const targetAccountNumber = (
    opts?.accountNumber ??
    (cfg.xmDemoOnlyAccount || user?.mt5Login || cfg.accountNumber)
  ).trim();
  const targetServer = (opts?.server ?? (cfg.server || user?.brokerServer || '')).trim();
  const candidateAccountId = (
    opts?.accountId ??
    user?.tickerAllAccountId ??
    cfg.accountId ??
    ''
  ).trim();

  if (
    cfg.xmDemoOnlyAccount &&
    !opts?.accountNumber &&
    !opts?.accountId &&
    user?.mt5Login?.trim() &&
    user.mt5Login.trim() !== cfg.xmDemoOnlyAccount
  ) {
    return {
      ok: false,
      code: 'XM_DEMO_ACCOUNT_MISMATCH',
      message: `Phase 1 Safety Lock: Only the configured XM Demo account (#${cfg.xmDemoOnlyAccount}) may execute via TickerAll.`,
    };
  }

  // Never enter reconnect loops if broker authentication already failed for these credentials
  if (user?.tickerAllLastAuthError && !forceReconnect) {
    return {
      ok: false,
      code: 'BROKER_AUTH_FAILED',
      message: user.tickerAllLastAuthError,
    };
  }

  if (!forceReconnect) {
    try {
      const accounts = await listTickerAllAccounts(opts);
      const matched = accounts.find((acc) => {
        if (candidateAccountId && acc.id === candidateAccountId) return true;
        if (targetAccountNumber && String(acc.accountNumber).trim() === targetAccountNumber) {
          if (!targetServer || !acc.server) return true;
          return acc.server.toLowerCase() === targetServer.toLowerCase();
        }
        return false;
      });

      if (matched) {
        if (!cfg.allowLiveExecution && matched.isDemo === false) {
          return {
            ok: false,
            code: 'DEMO_ONLY_SAFETY_LOCK',
            message: `Demo-Only Safety Lock rejected non-demo TickerAll account ${matched.id}.`,
          };
        }
        if (matched.credentialRejectedAt) {
          const authErr = `Broker credentials were rejected for MT5 #${matched.accountNumber}. Update credentials before reconnecting.`;
          if (user) user.tickerAllLastAuthError = authErr;
          return { ok: false, code: 'BROKER_AUTH_FAILED', message: authErr };
        }
        const isConnected =
          matched.hot === true ||
          String(matched.status || '').toLowerCase() === 'connected';
        if (isConnected) {
          if (user) {
            user.tickerAllAccountId = matched.id;
            user.tickerAllIsDemo = Boolean(matched.isDemo);
            user.tickerAllLastSessionExpiresAt = matched.expiresAt ?? null;
            user.tickerAllLastAuthError = null;
          }
          return {
            ok: true,
            accountId: matched.id,
            isDemo: Boolean(matched.isDemo),
            server: matched.server || targetServer,
            accountNumber: String(matched.accountNumber ?? targetAccountNumber),
            expiresAt: matched.expiresAt ?? null,
          };
        }
      } else if (candidateAccountId) {
        // Explicit accountId provided without matching /v1/accounts entry; probe snapshot directly
        try {
          const snap = await getTickerAllAccountSnapshot(candidateAccountId, opts);
          if (!cfg.allowLiveExecution && snap.isDemo === false) {
            return {
              ok: false,
              code: 'DEMO_ONLY_SAFETY_LOCK',
              message: `Demo-Only Safety Lock rejected non-demo TickerAll account ${snap.id}.`,
            };
          }
          if (user) {
            user.tickerAllAccountId = snap.id;
            user.tickerAllIsDemo = Boolean(snap.isDemo);
            user.tickerAllLastAuthError = null;
          }
          return {
            ok: true,
            accountId: snap.id,
            isDemo: Boolean(snap.isDemo),
            server: snap.server || targetServer,
            accountNumber: String(snap.accountNumber ?? targetAccountNumber),
            expiresAt: null,
          };
        } catch (err) {
          if (err instanceof TickerAllApiError && err.code === 'BROKER_AUTH_FAILED') {
            if (user) user.tickerAllLastAuthError = err.message;
            return { ok: false, code: err.code, message: err.message };
          }
          // Fall through to POST /v1/sessions when credentials exist
        }
      }
    } catch (err) {
      if (err instanceof TickerAllApiError && err.status === 401 && err.code !== 'BROKER_AUTH_FAILED') {
        return { ok: false, code: err.code, message: err.message };
      }
      // Fall through to POST /v1/sessions if listing failed transiently
    }
  }

  // Need to establish or refresh MT5 session via POST /v1/sessions
  if (!targetServer || !targetAccountNumber || !cfg.password) {
    return {
      ok: false,
      code: 'XM_DEMO_SESSION_NOT_CONFIGURED',
      message:
        'XM Demo TickerAll session is not active and TICKERALL_XM_DEMO_SERVER / TICKERALL_XM_DEMO_ACCOUNT / TICKERALL_XM_DEMO_PASSWORD are not fully configured.',
    };
  }

  try {
    const session = await connectTickerAllSession(
      {
        broker: 'mt5',
        server: targetServer,
        account: targetAccountNumber,
        password: cfg.password,
      },
      opts
    );
    if (user) {
      user.tickerAllAccountId = session.accountId;
      user.tickerAllIsDemo = session.isDemo;
      user.tickerAllLastSessionExpiresAt = session.expiresAt ?? null;
      user.tickerAllLastAuthError = null;
    }
    return {
      ok: true,
      accountId: session.accountId,
      isDemo: session.isDemo,
      server: targetServer,
      accountNumber: targetAccountNumber,
      expiresAt: session.expiresAt ?? null,
    };
  } catch (err) {
    if (err instanceof TickerAllApiError) {
      if (err.code === 'BROKER_AUTH_FAILED' && user) {
        user.tickerAllLastAuthError = err.message;
      }
      return { ok: false, code: err.code, message: err.message };
    }
    return {
      ok: false,
      code: 'SESSION_CONNECT_ERROR',
      message: err instanceof Error ? err.message : 'Failed to connect TickerAll MT5 session',
    };
  }
}

export interface ExecutionValidationResult {
  allowed: boolean;
  reason: string | null;
}

export function validateExecutionGate(params: {
  user: StoredUser;
  signal: TradeSignal;
  latestMarketPrice: number | null;
  latestTick?: NormalizedTick | null;
  symbolSpec?: SymbolSpecification;
  spreadEvaluation?: DynamicSpreadEvaluation | null;
  feedConnected: boolean;
  isWeekend: boolean;
  nowMs?: number;
  tickerAllOptions?: TickerAllExecutionOptions;
}): ExecutionValidationResult {
  const {
    user,
    signal,
    latestMarketPrice,
    latestTick,
    symbolSpec,
    feedConnected,
    isWeekend,
    nowMs = Date.now(),
    tickerAllOptions,
  } = params;
  const cfg = mergeEmaProConfig(user.settings.emaPro);
  const allowLiveByEnv =
    typeof tickerAllOptions?.allowLiveExecution === 'boolean'
      ? tickerAllOptions.allowLiveExecution
      : isLiveExecutionAllowedByEnv();
  const xmDemoOnly = (
    tickerAllOptions?.xmDemoOnlyAccount ??
    process.env.TICKERALL_XM_DEMO_ACCOUNT?.trim() ??
    ''
  ).trim();

  if (cfg.tradingMode === 'SIGNALS_ONLY') {
    return { allowed: false, reason: 'Trading mode is SIGNALS_ONLY (signals logged without placing orders)' };
  }
  if (cfg.tradingRunState !== 'RUNNING') {
    return { allowed: false, reason: `Trading halted: run state is ${cfg.tradingRunState}` };
  }
  if (isWeekend) {
    return { allowed: false, reason: 'Market closed (Weekend)' };
  }
  if (!feedConnected) {
    return { allowed: false, reason: 'TickerAll master feed disconnected — auto-execution blocked' };
  }
  if (!user.autoTradeEnabled) {
    return { allowed: false, reason: 'User auto-trade switch is disabled' };
  }
  if (!allowLiveByEnv && user.accountType === 'Live') {
    return {
      allowed: false,
      reason:
        'Demo-Only Safety Lock active: Live MT5 auto-execution is disabled in Phase 1 (XM Demo only)',
    };
  }
  if (cfg.demoOnlyMode && !cfg.liveTradingAuthorized && user.accountType === 'Live') {
    return {
      allowed: false,
      reason: 'Demo-Only Safety Lock active: Live MT5 auto-execution requires explicit Live Authorization',
    };
  }
  if (
    xmDemoOnly &&
    !tickerAllOptions?.accountNumber &&
    !tickerAllOptions?.accountId &&
    user.mt5Login?.trim() &&
    user.mt5Login.trim() !== xmDemoOnly
  ) {
    return {
      allowed: false,
      reason: `Phase 1 Demo Lock: Only XM Demo account #${xmDemoOnly} is authorized for TickerAll execution`,
    };
  }
  if (signal.action !== 'BUY' && signal.action !== 'SELL') {
    return { allowed: false, reason: 'No active BUY/SELL signal' };
  }
  if (signal.action === 'BUY' && !cfg.allowBuy) {
    return { allowed: false, reason: 'BUY direction disabled in strategy controls' };
  }
  if (signal.action === 'SELL' && !cfg.allowSell) {
    return { allowed: false, reason: 'SELL direction disabled in strategy controls' };
  }
  if (typeof user.equity !== 'number' || !Number.isFinite(user.equity) || user.equity <= 0) {
    return { allowed: false, reason: 'Account equity unavailable — refusing to place order' };
  }
  if (signal.expiresAt) {
    const expMs = Date.parse(signal.expiresAt);
    if (Number.isFinite(expMs) && nowMs > expMs) {
      return { allowed: false, reason: 'Signal expired before order dispatch' };
    }
  }

  const effectiveSymbol = signal.symbol || symbolSpec?.symbol || cfg.xauusdSymbol || 'XAUUSD';
  const isGold = isGoldLikeSymbol(effectiveSymbol);

  const digits = isGold
    ? symbolSpec?.digits ?? latestTick?.digits ?? 2
    : inferSymbolDigits(effectiveSymbol);
  const singleReferencePrice = isGold
    ? latestMarketPrice ?? (latestTick?.last && latestTick.last > 0 ? roundToDigits(latestTick.last, digits) : signal.entry)
    : signal.entry;

  if (
    isGold &&
    singleReferencePrice !== null &&
    signal.entry !== null &&
    Number.isFinite(singleReferencePrice)
  ) {
    const pointSize = symbolSpec?.pointSize ?? latestTick?.pointSize ?? 0.01;
    const maxDevPrice = cfg.maxEntryDeviationPips * Math.max(pointSize * 10, 0.01);
    if (Math.abs(singleReferencePrice - signal.entry) > maxDevPrice) {
      return {
        allowed: false,
        reason: `Current Gold price (${singleReferencePrice.toFixed(digits)}) moved beyond max deviation ($${maxDevPrice.toFixed(2)}) from $${signal.entry.toFixed(digits)}`,
      };
    }
  }
  if (
    signal.id &&
    (user.tradeLog ?? []).some((t) => t.status === 'OPEN' && t.signalId === signal.id)
  ) {
    return {
      allowed: false,
      reason: 'Duplicate signal ID: open position already active for this setup',
    };
  }
  if (!signal.suggestedLots || signal.suggestedLots < 0.01) {
    return { allowed: false, reason: 'Invalid calculated position volume' };
  }

  return { allowed: true, reason: null };
}

export async function executeTradeViaTickerAllAdapter(params: {
  user: StoredUser;
  signal: TradeSignal;
  latestMarketPrice: number | null;
  latestTick?: NormalizedTick | null;
  symbolSpec?: SymbolSpecification;
  spreadEvaluation?: DynamicSpreadEvaluation | null;
  feedConnected: boolean;
  isWeekend: boolean;
  nowMs?: number;
  tickerAllOptions?: TickerAllExecutionOptions;
}): Promise<TradeOrderRecord> {
  const {
    user,
    signal,
    latestMarketPrice,
    latestTick,
    symbolSpec,
    spreadEvaluation,
    feedConnected,
    isWeekend,
    nowMs = Date.now(),
    tickerAllOptions,
  } = params;
  const cfg = mergeEmaProConfig(user.settings.emaPro);
  const clk = getLusakaClock(nowMs);
  const requestedSymbol = (signal.symbol || '').trim();
  const isGold = isGoldLikeSymbol(requestedSymbol || symbolSpec?.symbol || cfg.xauusdSymbol);
  const symbol = isGold
    ? requestedSymbol || symbolSpec?.symbol || cfg.xauusdSymbol || 'XAUUSD'
    : requestedSymbol || 'EURUSD';
  const digits = isGold
    ? symbolSpec?.digits ?? latestTick?.digits ?? 2
    : inferSymbolDigits(symbol);
  const side: 'BUY' | 'SELL' = signal.action === 'SELL' ? 'SELL' : 'BUY';
  const idempotencyKey = generateTickerAllIdempotencyKey([user.id, signal.id]);
  const environment: 'DEMO' | 'LIVE' = user.accountType === 'Live' ? 'LIVE' : 'DEMO';

  // 1) Persistent + in-memory idempotency guard — NEVER resend an already recorded order
  const existingMem = processedIdempotencyKeys.get(idempotencyKey);
  if (existingMem) {
    return existingMem;
  }
  const existingPersisted = (user.tradeOrders ?? []).find(
    (o) =>
      o.idempotencyKey === idempotencyKey &&
      (o.status === 'FILLED' || o.status === 'UNCONFIRMED' || o.status === 'ACCEPTED')
  );
  if (existingPersisted) {
    processedIdempotencyKeys.set(idempotencyKey, existingPersisted);
    return existingPersisted;
  }

  const singleFillPrice = isGold
    ? latestMarketPrice ?? (latestTick?.last && latestTick.last > 0 ? latestTick.last : signal.entry)
    : signal.entry;
  const requestedEntry = roundToDigits(singleFillPrice ?? signal.entry ?? 0, digits);
  const stop = roundToDigits(signal.stop ?? requestedEntry, digits);
  const tp1 = signal.tp1 !== null ? roundToDigits(signal.tp1, digits) : null;
  const tp2 = signal.tp2 !== null ? roundToDigits(signal.tp2, digits) : null;
  const tp3 = signal.tp3 != null ? roundToDigits(signal.tp3, digits) : null;
  const brokerComment = buildTickerAllOrderComment(signal.id);

  // 2) Hard execution validation
  const gate = validateExecutionGate({
    user,
    signal,
    latestMarketPrice,
    latestTick,
    symbolSpec,
    spreadEvaluation,
    feedConnected,
    isWeekend,
    nowMs,
    tickerAllOptions,
  });

  if (!gate.allowed) {
    return {
      id: `ord-${nowMs}-${Math.random().toString(36).slice(2, 7)}`,
      signalId: signal.id,
      idempotencyKey,
      timestamp: new Date(nowMs).toISOString(),
      lusakaTime: clk.timeLusaka,
      symbol,
      side,
      requestedEntry,
      actualFillPrice: null,
      lots: signal.suggestedLots || 0,
      stop,
      tp1,
      tp2,
      tp3,
      status: 'REJECTED',
      brokerOrderId: null,
      environment,
      adapterUsed: 'NONE',
      errorMessage: gate.reason,
      brokerComment,
    };
  }

  // 3) Resolve & verify XM Demo TickerAll MT5 session
  const sessionRes = await ensureXmDemoAccountSession({
    user,
    opts: tickerAllOptions,
  });

  if (sessionRes.ok === false) {
    const isMissingCreds =
      sessionRes.code === 'TICKERALL_API_KEY_MISSING' ||
      sessionRes.code === 'XM_DEMO_SESSION_NOT_CONFIGURED' ||
      sessionRes.code === 'XM_DEMO_CREDENTIALS_MISSING';
    return {
      id: `ord-unavail-${nowMs}-${Math.random().toString(36).slice(2, 6)}`,
      signalId: signal.id,
      idempotencyKey,
      timestamp: new Date(nowMs).toISOString(),
      lusakaTime: clk.timeLusaka,
      symbol,
      side,
      requestedEntry,
      actualFillPrice: null,
      lots: signal.suggestedLots,
      stop,
      tp1,
      tp2,
      tp3,
      status: isMissingCreds ? 'EXECUTION_UNAVAILABLE' : 'REJECTED',
      brokerOrderId: null,
      environment,
      adapterUsed: isMissingCreds ? 'NONE' : 'TICKERALL_API',
      errorMessage: sessionRes.message,
      errorCode: sessionRes.code,
      brokerComment,
    };
  }

  let accountId = sessionRes.accountId;

  // 4) Optionally resolve broker symbol spec to normalize volume & digits
  let effectiveDigits = digits;
  let normalizedVolume = normalizeTickerAllVolume(signal.suggestedLots);
  if (tickerAllOptions?.fetchBrokerSymbolSpec) {
    try {
      const liveSpec = await getTickerAllSymbolSpec(accountId, symbol, tickerAllOptions);
      if (typeof liveSpec.digits === 'number' && liveSpec.digits > 0) {
        effectiveDigits = liveSpec.digits;
      }
      normalizedVolume = normalizeTickerAllVolume(signal.suggestedLots, liveSpec);
    } catch {
      // Fall back safely to local symbol spec normalization
    }
  }

  const brokerStopLoss = stop > 0 ? roundToDigits(stop, effectiveDigits) : null;
  const brokerTargetRaw = tp3 ?? tp2 ?? tp1;
  const brokerTakeProfit =
    brokerTargetRaw !== null && brokerTargetRaw > 0
      ? roundToDigits(brokerTargetRaw, effectiveDigits)
      : null;

  const submitOnce = (targetAccountId: string) =>
    placeTickerAllMarketOrder(
      targetAccountId,
      {
        symbol,
        side,
        volume: normalizedVolume,
        stopLoss: brokerStopLoss,
        takeProfit: brokerTakeProfit,
        comment: brokerComment,
      },
      idempotencyKey,
      tickerAllOptions
    );

  // 5) Dispatch order to TickerAll REST API with Idempotency-Key & safe error handling
  let orderResponse: TickerAllOrderResponse | null = null;
  let caughtErr: unknown = null;

  try {
    orderResponse = await submitOnce(accountId);
  } catch (err) {
    caughtErr = err;
    // Safe single reconnect ONLY when server confirms order was NOT SENT due to expired/non-hot session
    if (
      err instanceof TickerAllApiError &&
      err.code === 'BROKER_ACCOUNT_NOT_HOT' &&
      err.outcome !== 'unknown'
    ) {
      const recon = await ensureXmDemoAccountSession({
        user,
        forceReconnect: true,
        opts: tickerAllOptions,
      });
      if (recon.ok) {
        accountId = recon.accountId;
        try {
          orderResponse = await submitOnce(accountId);
          caughtErr = null;
        } catch (retryErr) {
          caughtErr = retryErr;
        }
      } else {
        caughtErr = new TickerAllApiError({
          status: 409,
          code: recon.code,
          message: recon.message,
          outcome: 'not_sent',
        });
      }
    }
  }

  // 6) Handle uncertain execution outcome (409 TRADE_UNCONFIRMED / timeout / network drop) WITHOUT blind retry
  if (caughtErr) {
    const apiErr =
      caughtErr instanceof TickerAllApiError
        ? caughtErr
        : new TickerAllApiError({
            status: 500,
            code: 'EXECUTION_ERROR',
            message: caughtErr instanceof Error ? caughtErr.message : 'TickerAll order failed',
            outcome: 'unknown',
          });

    const isUncertain =
      apiErr.code === 'TRADE_UNCONFIRMED' ||
      apiErr.code === 'TIMEOUT' ||
      apiErr.code === 'NETWORK_ERROR' ||
      apiErr.outcome === 'unknown';

    if (isUncertain) {
      const recon = await reconcileTickerAllOrderExecution({
        accountId,
        comment: brokerComment,
        symbol,
        side,
        volume: normalizedVolume,
        sinceMs: nowMs,
        opts: tickerAllOptions,
      });

      if (recon.outcome === 'FOUND_OPEN' && recon.position) {
        const fillPx = roundToDigits(
          recon.position.entryPrice > 0 ? recon.position.entryPrice : requestedEntry,
          effectiveDigits
        );
        const recoveredRec: TradeOrderRecord = {
          id: `ord-${nowMs}-${Math.random().toString(36).slice(2, 6)}`,
          signalId: signal.id,
          idempotencyKey,
          timestamp: new Date(nowMs).toISOString(),
          lusakaTime: clk.timeLusaka,
          symbol,
          side,
          requestedEntry,
          actualFillPrice: fillPx,
          lots: recon.position.volume || normalizedVolume,
          stop: brokerStopLoss ?? stop,
          tp1,
          tp2,
          tp3,
          status: 'FILLED',
          brokerOrderId: String(recon.position.ticket),
          environment,
          adapterUsed: 'TICKERALL_API',
          errorMessage: null,
          tickerAllAccountId: accountId,
          brokerTicket: recon.position.ticket,
          brokerComment,
          verifiedViaBrokerPositions: true,
        };
        processedIdempotencyKeys.set(idempotencyKey, recoveredRec);
        return recoveredRec;
      }

      if (recon.outcome === 'FOUND_CLOSED' && recon.trade) {
        const profitTotal = round2(
          (recon.trade.profit ?? 0) + (recon.trade.swap ?? 0) + (recon.trade.commission ?? 0)
        );
        const fillPx = roundToDigits(
          recon.trade.openPrice > 0 ? recon.trade.openPrice : requestedEntry,
          effectiveDigits
        );
        const closedFoundRec: TradeOrderRecord = {
          id: `ord-${nowMs}-${Math.random().toString(36).slice(2, 6)}`,
          signalId: signal.id,
          idempotencyKey,
          timestamp: new Date(nowMs).toISOString(),
          lusakaTime: clk.timeLusaka,
          symbol,
          side,
          requestedEntry,
          actualFillPrice: fillPx,
          lots: recon.trade.volume || normalizedVolume,
          stop: brokerStopLoss ?? stop,
          tp1,
          tp2,
          tp3,
          status: 'FILLED',
          brokerOrderId: String(recon.trade.ticket),
          environment,
          adapterUsed: 'TICKERALL_API',
          errorMessage: null,
          tickerAllAccountId: accountId,
          brokerTicket: recon.trade.ticket,
          brokerComment,
          verifiedViaBrokerPositions: true,
          closePrice: recon.trade.closePrice,
          realizedProfit: profitTotal,
        };
        processedIdempotencyKeys.set(idempotencyKey, closedFoundRec);
        return closedFoundRec;
      }

      // Neither open nor closed found — record UNCONFIRMED honestly and NEVER retry
      const unconfirmedRec: TradeOrderRecord = {
        id: `ord-${nowMs}-${Math.random().toString(36).slice(2, 6)}`,
        signalId: signal.id,
        idempotencyKey,
        timestamp: new Date(nowMs).toISOString(),
        lusakaTime: clk.timeLusaka,
        symbol,
        side,
        requestedEntry,
        actualFillPrice: null,
        lots: normalizedVolume,
        stop: brokerStopLoss ?? stop,
        tp1,
        tp2,
        tp3,
        status: 'UNCONFIRMED',
        brokerOrderId: null,
        environment,
        adapterUsed: 'TICKERALL_API',
        errorMessage: `${apiErr.code}: ${apiErr.message} (reconciliation queued; order NOT retried)`,
        errorCode: apiErr.code,
        executionUncertain: true,
        tickerAllAccountId: accountId,
        brokerComment,
        verifiedViaBrokerPositions: false,
      };
      processedIdempotencyKeys.set(idempotencyKey, unconfirmedRec);
      return unconfirmedRec;
    }

    // Known not_sent / rejected error
    const isInfraUnavailable =
      apiErr.code === 'EDGE_UNREACHABLE' ||
      apiErr.code === 'TICKERALL_API_KEY_MISSING';
    const rejectedRec: TradeOrderRecord = {
      id: `ord-${nowMs}-${Math.random().toString(36).slice(2, 6)}`,
      signalId: signal.id,
      idempotencyKey,
      timestamp: new Date(nowMs).toISOString(),
      lusakaTime: clk.timeLusaka,
      symbol,
      side,
      requestedEntry,
      actualFillPrice: null,
      lots: normalizedVolume,
      stop: brokerStopLoss ?? stop,
      tp1,
      tp2,
      tp3,
      status: isInfraUnavailable ? 'EXECUTION_UNAVAILABLE' : 'REJECTED',
      brokerOrderId: null,
      environment,
      adapterUsed: 'TICKERALL_API',
      errorMessage: `${apiErr.code}: ${apiErr.message}`,
      errorCode: apiErr.code,
      tickerAllAccountId: accountId,
      brokerComment,
    };
    // Only cache permanent business rejections under the same signal idempotency key when appropriate
    if (apiErr.status === 422 || apiErr.code === 'BROKER_READ_ONLY') {
      processedIdempotencyKeys.set(idempotencyKey, rejectedRec);
    }
    return rejectedRec;
  }

  // 7) Order succeeded (201) — verify against live broker positions when requested/available
  const orderTicket = orderResponse?.ticket ?? null;
  let confirmedPrice =
    typeof orderResponse?.price === 'number' && Number.isFinite(orderResponse.price) && orderResponse.price > 0
      ? roundToDigits(orderResponse.price, effectiveDigits)
      : requestedEntry;
  let verifiedViaPositions = false;
  let actualLots = orderResponse?.volume || normalizedVolume;

  if (tickerAllOptions?.verifyOrderAgainstPositions !== false && orderTicket !== null) {
    try {
      const posCheck = await getTickerAllPositions(accountId, tickerAllOptions);
      const foundPos = posCheck.positions.find(
        (p) =>
          String(p.ticket) === String(orderTicket) ||
          (p.comment && p.comment.trim() === brokerComment)
      );
      if (foundPos) {
        verifiedViaPositions = true;
        if (foundPos.entryPrice > 0) {
          confirmedPrice = roundToDigits(foundPos.entryPrice, effectiveDigits);
        }
        if (foundPos.volume > 0) {
          actualLots = foundPos.volume;
        }
      }
    } catch {
      // Non-fatal: POST /v1/accounts/{id}/orders already returned confirmed broker ticket & fill price
    }
  }

  const filledRec: TradeOrderRecord = {
    id: `ord-${nowMs}-${Math.random().toString(36).slice(2, 6)}`,
    signalId: signal.id,
    idempotencyKey,
    timestamp: orderResponse?.timestamp || new Date(nowMs).toISOString(),
    lusakaTime: clk.timeLusaka,
    symbol: orderResponse?.symbol || symbol,
    side,
    requestedEntry,
    actualFillPrice: confirmedPrice,
    lots: actualLots,
    stop: brokerStopLoss ?? stop,
    tp1,
    tp2,
    tp3,
    status: 'FILLED',
    brokerOrderId: orderTicket !== null ? String(orderTicket) : null,
    environment,
    adapterUsed: 'TICKERALL_API',
    errorMessage: null,
    tickerAllAccountId: accountId,
    brokerTicket: orderTicket,
    brokerComment,
    verifiedViaBrokerPositions: verifiedViaPositions,
  };
  processedIdempotencyKeys.set(idempotencyKey, filledRec);
  return filledRec;
}

export async function modifyOpenPositionViaTickerAll(params: {
  user: StoredUser;
  trade: TradeLogEntry;
  stopLoss?: number | null;
  takeProfit?: number | null;
  idempotencySuffix?: string;
  opts?: TickerAllExecutionOptions;
}): Promise<{ ok: boolean; message: string; result?: TickerAllModifyPositionResponse }> {
  const { user, trade, stopLoss, takeProfit, idempotencySuffix, opts } = params;
  const linkedOrder = (user.tradeOrders ?? []).find(
    (o) => o.id === trade.orderId || (trade.signalId && o.signalId === trade.signalId)
  );
  const ticket = linkedOrder?.brokerTicket ?? linkedOrder?.brokerOrderId;
  if (!ticket) {
    return { ok: false, message: 'Trade has no linked TickerAll broker position ticket.' };
  }
  const sessionRes = await ensureXmDemoAccountSession({
    user,
    opts: { ...opts, accountId: linkedOrder?.tickerAllAccountId || opts?.accountId },
  });
  if (sessionRes.ok === false) {
    return { ok: false, message: sessionRes.message };
  }

  const idempKey = generateTickerAllIdempotencyKey([
    'modify',
    user.id,
    String(ticket),
    idempotencySuffix ?? `${stopLoss ?? 'same'}-${takeProfit ?? 'same'}`,
  ]);

  try {
    const res = await modifyTickerAllPosition(
      sessionRes.accountId,
      ticket,
      {
        ...(stopLoss !== undefined ? { stopLoss } : {}),
        ...(takeProfit !== undefined ? { takeProfit } : {}),
      },
      idempKey,
      opts
    );
    return {
      ok: true,
      message: `Modified MT5 ticket #${ticket} (SL ${res.stopLoss ?? 'unchanged'} / TP ${res.takeProfit ?? 'unchanged'})`,
      result: res,
    };
  } catch (err) {
    if (err instanceof TickerAllApiError && err.code === 'BROKER_ACCOUNT_NOT_HOT') {
      const recon = await ensureXmDemoAccountSession({ user, forceReconnect: true, opts });
      if (recon.ok) {
        try {
          const retryRes = await modifyTickerAllPosition(
            recon.accountId,
            ticket,
            {
              ...(stopLoss !== undefined ? { stopLoss } : {}),
              ...(takeProfit !== undefined ? { takeProfit } : {}),
            },
            idempKey,
            opts
          );
          return {
            ok: true,
            message: `Modified MT5 ticket #${ticket} after session refresh`,
            result: retryRes,
          };
        } catch (retryErr) {
          return {
            ok: false,
            message: retryErr instanceof Error ? retryErr.message : 'TickerAll modify failed',
          };
        }
      }
    }
    return {
      ok: false,
      message: err instanceof Error ? err.message : 'TickerAll position modify failed',
    };
  }
}

export async function closeSinglePositionViaTickerAll(params: {
  user: StoredUser;
  trade: TradeLogEntry;
  volume?: number | null;
  idempotencySuffix?: string;
  opts?: TickerAllExecutionOptions;
}): Promise<{
  ok: boolean;
  message: string;
  uncertain?: boolean;
  result?: TickerAllClosePositionResponse;
}> {
  const { user, trade, volume, idempotencySuffix, opts } = params;
  const linkedOrder = (user.tradeOrders ?? []).find(
    (o) => o.id === trade.orderId || (trade.signalId && o.signalId === trade.signalId)
  );
  const ticket = linkedOrder?.brokerTicket ?? linkedOrder?.brokerOrderId;
  if (!ticket) {
    return { ok: false, message: 'Trade has no linked TickerAll broker ticket.' };
  }

  const sessionRes = await ensureXmDemoAccountSession({
    user,
    opts: { ...opts, accountId: linkedOrder?.tickerAllAccountId || opts?.accountId },
  });
  if (sessionRes.ok === false) {
    return { ok: false, message: sessionRes.message };
  }

  const normalizedVol =
    typeof volume === 'number' && Number.isFinite(volume) && volume > 0
      ? normalizeTickerAllVolume(volume)
      : undefined;

  const idempKey = generateTickerAllIdempotencyKey([
    'close',
    user.id,
    String(ticket),
    idempotencySuffix ?? (normalizedVol ? `partial-${normalizedVol}` : 'full'),
  ]);

  try {
    const res = await closeTickerAllPosition(
      sessionRes.accountId,
      ticket,
      { volume: normalizedVol, idempotencyKey: idempKey },
      opts
    );

    // If broker assigned a new remainderTicket after partial close, update linked TradeOrderRecord
    if (res.remainderTicket !== undefined && res.remainderTicket !== null && linkedOrder) {
      linkedOrder.brokerTicket = res.remainderTicket;
      linkedOrder.brokerOrderId = String(res.remainderTicket);
    }

    return {
      ok: true,
      message: normalizedVol
        ? `Partially closed ${normalizedVol} lots of #${ticket} @ ${res.closePrice ?? 'market'}`
        : `Closed #${ticket} @ ${res.closePrice ?? 'market'}`,
      result: res,
    };
  } catch (err) {
    if (err instanceof TickerAllApiError) {
      if (err.code === 'TICKET_NOT_FOUND' || err.status === 404) {
        return {
          ok: true,
          message: `Ticket #${ticket} is no longer open on MT5 (already closed).`,
        };
      }
      if (err.code === 'BROKER_ACCOUNT_NOT_HOT' && err.outcome !== 'unknown') {
        const recon = await ensureXmDemoAccountSession({ user, forceReconnect: true, opts });
        if (recon.ok) {
          try {
            const retryRes = await closeTickerAllPosition(
              recon.accountId,
              ticket,
              { volume: normalizedVol, idempotencyKey: idempKey },
              opts
            );
            return {
              ok: true,
              message: `Closed #${ticket} after session refresh`,
              result: retryRes,
            };
          } catch (retryErr) {
            return {
              ok: false,
              message: retryErr instanceof Error ? retryErr.message : 'TickerAll close failed',
            };
          }
        }
      }
      if (
        err.code === 'TRADE_UNCONFIRMED' ||
        err.code === 'TIMEOUT' ||
        err.code === 'NETWORK_ERROR' ||
        err.outcome === 'unknown'
      ) {
        return {
          ok: false,
          uncertain: true,
          message: `${err.code}: Close status unknown (${err.message}). Reconciling against MT5 positions without retrying.`,
        };
      }
      return { ok: false, message: `${err.code}: ${err.message}` };
    }
    return { ok: false, message: err instanceof Error ? err.message : 'TickerAll close failed' };
  }
}

export async function closeAllPositionsSafely(params: {
  user: StoredUser;
  confirm: boolean;
  latestMarketPrice: number | null;
  bid?: number | null;
  ask?: number | null;
  digits?: number;
  contractSize?: number;
  tickerAllOptions?: TickerAllExecutionOptions;
}): Promise<{
  ok: boolean;
  closedCount: number;
  failedCount?: number;
  message: string;
}> {
  const {
    user,
    confirm,
    digits = 2,
    tickerAllOptions,
  } = params;
  if (!confirm) {
    return {
      ok: false,
      closedCount: 0,
      message: 'Explicit user confirmation required to close all open positions.',
    };
  }

  const sessionRes = await ensureXmDemoAccountSession({
    user,
    opts: tickerAllOptions,
  });

  if (sessionRes.ok === false) {
    return {
      ok: false,
      closedCount: 0,
      message: `Cannot close MT5 positions: ${sessionRes.message}`,
    };
  }

  const nowMs = Date.now();
  const idempKey = generateTickerAllIdempotencyKey([
    'closeall',
    user.id,
    sessionRes.accountId,
    String(nowMs),
    Math.random().toString(36).slice(2, 6),
  ]);

  let closeResp: TickerAllCloseAllResponse;
  try {
    closeResp = await closeAllTickerAllPositions(
      sessionRes.accountId,
      idempKey,
      undefined,
      tickerAllOptions
    );
  } catch (err) {
    if (err instanceof TickerAllApiError && err.code === 'BROKER_ACCOUNT_NOT_HOT' && err.outcome !== 'unknown') {
      const recon = await ensureXmDemoAccountSession({
        user,
        forceReconnect: true,
        opts: tickerAllOptions,
      });
      if (!recon.ok) {
        return { ok: false, closedCount: 0, message: recon.message };
      }
      try {
        closeResp = await closeAllTickerAllPositions(
          recon.accountId,
          idempKey,
          undefined,
          tickerAllOptions
        );
      } catch (retryErr) {
        return {
          ok: false,
          closedCount: 0,
          message: retryErr instanceof Error ? retryErr.message : 'TickerAll close-all failed',
        };
      }
    } else {
      return {
        ok: false,
        closedCount: 0,
        message: err instanceof Error ? err.message : 'TickerAll close-all failed',
      };
    }
  }

  const nowIso = new Date(nowMs).toISOString();
  const results = Array.isArray(closeResp.results) ? closeResp.results : [];
  let closedCount = 0;
  let failedCount = 0;

  for (const item of results) {
    if (item.status === 'ok' && item.closed !== false) {
      closedCount += 1;
      const ticketStr = String(item.ticket);
      const linkedOrder = (user.tradeOrders ?? []).find(
        (o) =>
          (o.brokerTicket !== undefined && o.brokerTicket !== null && String(o.brokerTicket) === ticketStr) ||
          o.brokerOrderId === ticketStr
      );
      const trade = (user.tradeLog ?? []).find(
        (t) =>
          t.status === 'OPEN' &&
          ((linkedOrder && (t.orderId === linkedOrder.id || t.signalId === linkedOrder.signalId)) ||
            (t.notes && t.notes.includes(`#${ticketStr}`)))
      );
      const realizedPnl = round2((item.profit ?? 0) + (item.swap ?? 0) + (item.commission ?? 0));
      if (linkedOrder) {
        if (typeof item.closePrice === 'number') linkedOrder.closePrice = item.closePrice;
        linkedOrder.realizedProfit = realizedPnl;
      }
      if (trade) {
        trade.status = 'CLOSED';
        trade.closedAt = item.dealTicket ? nowIso : nowIso;
        trade.exitPrice =
          typeof item.closePrice === 'number' && Number.isFinite(item.closePrice)
            ? roundToDigits(item.closePrice, digits)
            : trade.entry;
        trade.pnlDollars = realizedPnl;
        trade.notes = `${trade.notes ? `${trade.notes} · ` : ''}Closed via TickerAll Close-All (#${ticketStr})`;
      }
    } else {
      failedCount += 1;
    }
  }

  // Fallback if results array was empty but summary.ok > 0 or there were zero broker positions
  if (results.length === 0 && (closeResp.summary?.ok ?? 0) > 0) {
    closedCount = closeResp.summary.ok;
  }

  // Refresh real balance & equity from TickerAll broker account snapshot
  try {
    const snap = await getTickerAllAccountSnapshot(sessionRes.accountId, tickerAllOptions);
    if (snap?.account) {
      if (typeof snap.account.balance === 'number' && Number.isFinite(snap.account.balance)) {
        user.balance = round2(snap.account.balance);
      }
      if (typeof snap.account.equity === 'number' && Number.isFinite(snap.account.equity)) {
        user.equity = round2(snap.account.equity);
      }
      user.lastBalanceSyncAt = nowIso;
      user.balanceSyncSource = 'TICKERALL_MT5';
    }
  } catch {
    // Next periodic sync will update balance/equity cleanly
  }

  const ok = failedCount === 0;
  return {
    ok,
    closedCount,
    failedCount,
    message:
      results.length === 0
        ? 'No open MT5 positions to close on TickerAll.'
        : failedCount > 0
          ? `Closed ${closedCount} MT5 position(s); ${failedCount} failed or unconfirmed — check positions.`
          : `Closed ${closedCount} MT5 position(s) via TickerAll Close-All.`,
  };
}

export async function syncUserAccountFromTickerAll(params: {
  user: StoredUser;
  reconcileOpenTrades?: boolean;
  opts?: TickerAllExecutionOptions;
}): Promise<{
  ok: boolean;
  updated: boolean;
  accountId: string | null;
  balance: number;
  equity: number;
  openPositionsCount: number;
  reconciledTradesCount: number;
  message: string;
}> {
  const { user, reconcileOpenTrades = true, opts } = params;
  const sessionRes = await ensureXmDemoAccountSession({ user, opts });
  if (sessionRes.ok === false) {
    return {
      ok: false,
      updated: false,
      accountId: user.tickerAllAccountId ?? null,
      balance: round2(user.balance),
      equity: round2(user.equity),
      openPositionsCount: 0,
      reconciledTradesCount: 0,
      message: sessionRes.message,
    };
  }

  const accountId = sessionRes.accountId;
  const nowIso = new Date().toISOString();
  let updated = false;
  let reconciledTradesCount = 0;

  let snapshot: TickerAllAccountSnapshot;
  try {
    snapshot = await getTickerAllAccountSnapshot(accountId, opts);
  } catch (err) {
    if (err instanceof TickerAllApiError && err.code === 'BROKER_ACCOUNT_NOT_HOT') {
      const recon = await ensureXmDemoAccountSession({ user, forceReconnect: true, opts });
      if (!recon.ok) {
        return {
          ok: false,
          updated: false,
          accountId,
          balance: round2(user.balance),
          equity: round2(user.equity),
          openPositionsCount: 0,
          reconciledTradesCount: 0,
          message: recon.message,
        };
      }
      snapshot = await getTickerAllAccountSnapshot(recon.accountId, opts);
    } else {
      return {
        ok: false,
        updated: false,
        accountId,
        balance: round2(user.balance),
        equity: round2(user.equity),
        openPositionsCount: 0,
        reconciledTradesCount: 0,
        message: err instanceof Error ? err.message : 'Failed to fetch TickerAll account snapshot',
      };
    }
  }

  if (snapshot?.account) {
    const nextBal = round2(snapshot.account.balance);
    const nextEq = round2(snapshot.account.equity);
    if (Number.isFinite(nextBal) && Math.abs(user.balance - nextBal) >= 0.01) {
      user.balance = nextBal;
      updated = true;
    }
    if (Number.isFinite(nextEq) && Math.abs(user.equity - nextEq) >= 0.01) {
      user.equity = nextEq;
      updated = true;
    }
    user.lastBalanceSyncAt = nowIso;
    user.balanceSyncSource = 'TICKERALL_MT5';
  }

  const brokerPositions = Array.isArray(snapshot.positions) ? snapshot.positions : [];

  if (reconcileOpenTrades) {
    // 1) Resolve any UNCONFIRMED TradeOrderRecords against positions/history
    for (const orderRec of user.tradeOrders ?? []) {
      if (orderRec.status !== 'UNCONFIRMED' || orderRec.adapterUsed !== 'TICKERALL_API') continue;
      const openPos = brokerPositions.find(
        (p) =>
          (orderRec.brokerTicket !== undefined &&
            orderRec.brokerTicket !== null &&
            String(p.ticket) === String(orderRec.brokerTicket)) ||
          (orderRec.brokerComment && p.comment && p.comment.trim() === orderRec.brokerComment.trim())
      );
      if (openPos) {
        orderRec.status = 'FILLED';
        orderRec.executionUncertain = false;
        orderRec.verifiedViaBrokerPositions = true;
        orderRec.brokerTicket = openPos.ticket;
        orderRec.brokerOrderId = String(openPos.ticket);
        orderRec.actualFillPrice = openPos.entryPrice || orderRec.requestedEntry;
        orderRec.errorMessage = null;
        updated = true;
        reconciledTradesCount += 1;
      }
    }

    // 2) Reconcile OPEN trades linked to TickerAll against live positions + closed history
    const openTickerAllTrades = (user.tradeLog ?? []).filter((t) => {
      if (t.status !== 'OPEN') return false;
      const ord = (user.tradeOrders ?? []).find(
        (o) => o.id === t.orderId || (t.signalId && o.signalId === t.signalId)
      );
      return Boolean(ord && ord.adapterUsed === 'TICKERALL_API' && (ord.brokerTicket || ord.brokerOrderId));
    });

    if (openTickerAllTrades.length > 0) {
      let historyTrades: TickerAllHistoryTrade[] = [];
      let historyFetched = false;

      for (const trade of openTickerAllTrades) {
        const ord = (user.tradeOrders ?? []).find(
          (o) => o.id === trade.orderId || (trade.signalId && o.signalId === trade.signalId)
        );
        const ticketStr = ord ? String(ord.brokerTicket ?? ord.brokerOrderId) : '';
        const stillOpen = brokerPositions.find(
          (p) =>
            String(p.ticket) === ticketStr ||
            (ord?.brokerComment && p.comment && p.comment.trim() === ord.brokerComment.trim())
        );

        if (stillOpen) {
          if (ord && String(stillOpen.ticket) !== ticketStr) {
            ord.brokerTicket = stillOpen.ticket;
            ord.brokerOrderId = String(stillOpen.ticket);
            updated = true;
          }
          continue;
        }

        if (!historyFetched) {
          historyFetched = true;
          try {
            const histRes = await getTickerAllHistory(accountId, { limit: 50 }, opts);
            historyTrades = histRes.trades;
          } catch {
            historyTrades = [];
          }
        }

        const closedHist = historyTrades.find(
          (h) =>
            String(h.ticket) === ticketStr ||
            (ord?.brokerComment && h.comment && h.comment.trim() === ord.brokerComment.trim())
        );

        if (closedHist && closedHist.complete !== false) {
          const totalPnl = round2(
            (closedHist.profit ?? 0) + (closedHist.swap ?? 0) + (closedHist.commission ?? 0)
          );
          const exitPx = closedHist.closePrice;
          trade.exitPrice = exitPx;
          trade.closedAt = closedHist.closeTime || nowIso;
          trade.pnlDollars = totalPnl;
          trade.commissionDollars = closedHist.commission ?? null;
          trade.swapDollars = closedHist.swap ?? null;
          trade.balanceAfter = user.balance;
          trade.status = totalPnl > 0 ? 'TP_HIT' : totalPnl < 0 ? 'SL_HIT' : 'CLOSED';
          trade.executionStatus = 'FILLED';
          trade.notes = `${trade.notes ? `${trade.notes} · ` : ''}Closed on MT5 (#${closedHist.ticket}) @ ${exitPx}`;
          if (ord) {
            ord.closePrice = exitPx;
            ord.realizedProfit = totalPnl;
          }
          updated = true;
          reconciledTradesCount += 1;
        }
      }
    }
  }

  return {
    ok: true,
    updated,
    accountId,
    balance: round2(user.balance),
    equity: round2(user.equity),
    openPositionsCount: brokerPositions.length,
    reconciledTradesCount,
    message: `Synced from TickerAll MT5 (#${sessionRes.accountNumber}): Balance $${user.balance.toFixed(2)}, Equity $${user.equity.toFixed(2)}`,
  };
}

export function getTickerAllCapabilitiesReport(settings?: StrategySettings) {
  const cfg = mergeEmaProConfig(settings?.emaPro);
  const envCfg = getXmDemoEnvConfig();
  return {
    bridge: 'Direct TickerAll REST Execution + Master Feed (XM MT5)',
    marketDataAuth: 'Authorization: Bearer <TICKERALL_API_KEY> via POST /v1/sessions',
    streamingFeed: 'WebSocket ticks, account equity/balance/margin, OHLC history',
    historicalRest: 'GET /v1/accounts/:id/candles & /v1/accounts/:id/history',
    tradeExecution:
      `Official TickerAll REST API (/v1/accounts/:id/orders, /positions, /positions/close-all) · Phase 1 Target: XM Demo (#${envCfg.accountNumber || 'Env Pending'})`,
    demoOnlySafetyLock: !isLiveExecutionAllowedByEnv(),
    symbolMapping: `Feed: GOLD -> Order Symbol: ${cfg.xauusdSymbol}`,
    idempotency: 'Unique Idempotency-Key header + persistent comment reconciliation (<=31 chars)',
  };
}
