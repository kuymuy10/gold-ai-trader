import { desc, eq } from 'drizzle-orm';
import { db, ensureSubDatabaseSchema } from './index.ts';
import { systemLogs, tradingActivityLogs, xmMasterConfig } from './schema.ts';
import {
  type SystemLogRow,
  type TradingActivityLogRow,
  type XmAccountMode,
  type XmMasterConfigPublic,
  type XmMasterStatus,
} from '../types/subscription.ts';
import {
  decryptSecret,
  encryptSecret,
  isLiveExecutionAllowedByEnv,
} from '../../server/businessStore.ts';
import {
  TickerAllApiError,
  buildTickerAllOrderComment,
  connectTickerAllSession,
  disconnectTickerAllSession,
  executeMasterGoldOrder,
  getTickerAllAccountSnapshot,
  validateStrictMasterGoldSymbol,
} from '../../server/tickerAllExecution.ts';

const VALID_STATUSES: ReadonlySet<string> = new Set([
  'CONNECTED',
  'DISCONNECTED',
  'CONNECTING',
  'AUTH_FAILED',
  'TRADING_DISABLED',
]);

function normalizeStatus(raw: string | null | undefined): XmMasterStatus {
  const up = String(raw || '').toUpperCase();
  return (VALID_STATUSES.has(up) ? up : 'DISCONNECTED') as XmMasterStatus;
}

export async function writeSystemLog(entry: {
  category:
    | 'XM_MASTER'
    | 'TICKERALL'
    | 'SUBSCRIPTION'
    | 'PAYMENT'
    | 'REFERRAL'
    | 'TELEGRAM'
    | 'MT5'
    | 'SECURITY';
  level?: 'INFO' | 'WARN' | 'ERROR';
  message: string;
  actor?: string;
  meta?: Record<string, unknown>;
}): Promise<void> {
  try {
    await ensureSubDatabaseSchema();
    // Never log secrets or passwords in metaJson
    const sanitizedMeta: Record<string, unknown> = {};
    if (entry.meta) {
      for (const [k, v] of Object.entries(entry.meta)) {
        const lower = k.toLowerCase();
        if (
          lower.includes('password') ||
          lower.includes('secret') ||
          lower.includes('token') ||
          lower.includes('apikey') ||
          lower.includes('api_key')
        ) {
          sanitizedMeta[k] = '[REDACTED]';
        } else {
          sanitizedMeta[k] = v;
        }
      }
    }
    await db.insert(systemLogs).values({
      category: entry.category,
      level: entry.level ?? 'INFO',
      message: String(entry.message || '').slice(0, 1000),
      actor: String(entry.actor || 'system').slice(0, 120),
      metaJson: JSON.stringify(sanitizedMeta).slice(0, 4000),
    });
  } catch (err) {
    console.error('[system-logs] failed to persist log:', err instanceof Error ? err.message : err);
  }
}

export async function listSystemLogs(limit = 150, category?: string): Promise<SystemLogRow[]> {
  await ensureSubDatabaseSchema();
  const safeLimit = Math.min(Math.max(Math.trunc(limit) || 100, 1), 500);
  const rows = category && category.trim()
    ? await db
        .select()
        .from(systemLogs)
        .where(eq(systemLogs.category, category.trim().toUpperCase()))
        .orderBy(desc(systemLogs.createdAt))
        .limit(safeLimit)
    : await db
        .select()
        .from(systemLogs)
        .orderBy(desc(systemLogs.createdAt))
        .limit(safeLimit);

  return rows.map((r) => ({
    id: r.id,
    category: r.category,
    level: r.level === 'WARN' || r.level === 'ERROR' ? r.level : 'INFO',
    message: r.message,
    actor: r.actor,
    metaJson: r.metaJson,
    createdAt: r.createdAt.toISOString(),
  }));
}

export async function listTradingActivityLogs(limit = 150): Promise<TradingActivityLogRow[]> {
  await ensureSubDatabaseSchema();
  const safeLimit = Math.min(Math.max(Math.trunc(limit) || 100, 1), 500);
  const rows = await db
    .select()
    .from(tradingActivityLogs)
    .orderBy(desc(tradingActivityLogs.createdAt))
    .limit(safeLimit);

  return rows.map((r) => ({
    id: r.id,
    idempotencyKey: r.idempotencyKey,
    signalId: r.signalId,
    symbol: r.symbol,
    side: r.side,
    accountMode: r.accountMode === 'LIVE' ? 'LIVE' : 'DEMO',
    masterAccountId: r.masterAccountId,
    volume: r.volume !== null ? Number(r.volume) : null,
    entryPrice: r.entryPrice !== null ? Number(r.entryPrice) : null,
    stopLoss: r.stopLoss !== null ? Number(r.stopLoss) : null,
    takeProfit: r.takeProfit !== null ? Number(r.takeProfit) : null,
    brokerTicket: r.brokerTicket,
    status: r.status,
    errorMessage: r.errorMessage,
    responseSummary: r.responseSummary,
    createdBy: r.createdBy,
    createdAt: r.createdAt.toISOString(),
  }));
}

function toPublicXmMaster(row: typeof xmMasterConfig.$inferSelect): XmMasterConfigPublic {
  const mode: XmAccountMode = row.accountMode === 'LIVE' ? 'LIVE' : 'DEMO';
  return {
    accountMode: mode,
    symbol: row.symbol || 'GOLD',
    defaultLotSize: row.defaultLotSize || '0.01',
    copySetId: row.copySetId || '',
    demoServer: row.demoServer || '',
    demoAccountNumber: row.demoAccountNumber || '',
    demoHasPassword: Boolean(row.demoPasswordEnc),
    liveServer: row.liveServer || '',
    liveAccountNumber: row.liveAccountNumber || '',
    liveHasPassword: Boolean(row.livePasswordEnc),
    masterTradingEnabled: Boolean(row.masterTradingEnabled),
    liveTradingActivated: Boolean(row.liveTradingActivated),
    liveEnvAllowed: isLiveExecutionAllowedByEnv(),
    tickerAllConfigured: Boolean((process.env.TICKERALL_API_KEY || '').trim()),
    tickerAllAccountId: row.tickerAllAccountId || '',
    connectionStatus: normalizeStatus(row.connectionStatus),
    lastBalance: row.lastBalance !== null ? Number(row.lastBalance) : null,
    lastEquity: row.lastEquity !== null ? Number(row.lastEquity) : null,
    lastCurrency: row.lastCurrency || 'USD',
    lastError: row.lastError || '',
    lastConnectedAt: row.lastConnectedAt ? row.lastConnectedAt.toISOString() : null,
    lastCheckedAt: row.lastCheckedAt ? row.lastCheckedAt.toISOString() : null,
    updatedBy: row.updatedBy || '',
    updatedAt: row.updatedAt.toISOString(),
  };
}

async function getRawXmMasterRow(): Promise<typeof xmMasterConfig.$inferSelect> {
  await ensureSubDatabaseSchema();
  const rows = await db.select().from(xmMasterConfig).where(eq(xmMasterConfig.id, 1)).limit(1);
  if (rows[0]) return rows[0];
  const [inserted] = await db
    .insert(xmMasterConfig)
    .values({ id: 1, accountMode: 'DEMO', symbol: 'GOLD' })
    .onConflictDoNothing()
    .returning();
  if (inserted) return inserted;
  const retry = await db.select().from(xmMasterConfig).where(eq(xmMasterConfig.id, 1)).limit(1);
  return retry[0];
}

export async function getXmMasterPublicConfig(): Promise<XmMasterConfigPublic> {
  const row = await getRawXmMasterRow();
  return toPublicXmMaster(row);
}

export async function saveXmMasterConfig(
  input: {
    accountMode?: XmAccountMode;
    symbol?: string;
    defaultLotSize?: string;
    copySetId?: string;
    demoServer?: string;
    demoAccountNumber?: string;
    demoPassword?: string;
    liveServer?: string;
    liveAccountNumber?: string;
    livePassword?: string;
    masterTradingEnabled?: boolean;
    liveTradingActivated?: boolean;
  },
  actor: string
): Promise<XmMasterConfigPublic> {
  const curr = await getRawXmMasterRow();

  const nextMode: XmAccountMode =
    input.accountMode === 'LIVE' ? 'LIVE' : input.accountMode === 'DEMO' ? 'DEMO' : (curr.accountMode === 'LIVE' ? 'LIVE' : 'DEMO');

  const switchingMode = nextMode !== (curr.accountMode === 'LIVE' ? 'LIVE' : 'DEMO');

  const nextSymbol =
    input.symbol !== undefined ? validateStrictMasterGoldSymbol(input.symbol) : 'GOLD';

  const lotRaw = input.defaultLotSize !== undefined ? Number(input.defaultLotSize) : Number(curr.defaultLotSize || '0.01');
  if (!Number.isFinite(lotRaw) || lotRaw <= 0 || lotRaw > 100) {
    throw new Error('Default lot size must be a positive number (e.g. 0.01 to 100).');
  }

  const nextDemoServer =
    input.demoServer !== undefined ? input.demoServer.trim().slice(0, 120) : curr.demoServer;
  const nextDemoAccount =
    input.demoAccountNumber !== undefined
      ? input.demoAccountNumber.trim().slice(0, 40)
      : curr.demoAccountNumber;
  const nextDemoPasswordEnc =
    input.demoPassword && input.demoPassword.trim()
      ? encryptSecret(input.demoPassword.trim())
      : curr.demoPasswordEnc;

  const nextLiveServer =
    input.liveServer !== undefined ? input.liveServer.trim().slice(0, 120) : curr.liveServer;
  const nextLiveAccount =
    input.liveAccountNumber !== undefined
      ? input.liveAccountNumber.trim().slice(0, 40)
      : curr.liveAccountNumber;
  const nextLivePasswordEnc =
    input.livePassword && input.livePassword.trim()
      ? encryptSecret(input.livePassword.trim())
      : curr.livePasswordEnc;

  // Safety: never carry live activation or connected session across a Demo <-> Live mode switch
  const nextLiveActivated = switchingMode
    ? false
    : input.liveTradingActivated !== undefined
      ? Boolean(input.liveTradingActivated)
      : curr.liveTradingActivated;

  const nextTradingEnabled = switchingMode
    ? false
    : input.masterTradingEnabled !== undefined
      ? Boolean(input.masterTradingEnabled)
      : curr.masterTradingEnabled;

  if (nextMode === 'LIVE' && nextLiveActivated && !isLiveExecutionAllowedByEnv()) {
    throw new Error(
      'Cannot activate LIVE trading because TICKERALL_ALLOW_LIVE_EXECUTION is not set to "true" on the server.'
    );
  }

  const now = new Date();
  const [saved] = await db
    .update(xmMasterConfig)
    .set({
      accountMode: nextMode,
      symbol: nextSymbol,
      defaultLotSize: lotRaw.toFixed(2),
      copySetId: input.copySetId !== undefined ? input.copySetId.trim().slice(0, 120) : curr.copySetId,
      demoServer: nextDemoServer,
      demoAccountNumber: nextDemoAccount,
      demoPasswordEnc: nextDemoPasswordEnc,
      liveServer: nextLiveServer,
      liveAccountNumber: nextLiveAccount,
      livePasswordEnc: nextLivePasswordEnc,
      masterTradingEnabled: nextTradingEnabled,
      liveTradingActivated: nextLiveActivated,
      connectionStatus: switchingMode ? 'DISCONNECTED' : curr.connectionStatus,
      tickerAllAccountId: switchingMode ? '' : curr.tickerAllAccountId,
      lastError: switchingMode ? 'Mode changed; reconnect required.' : curr.lastError,
      updatedBy: actor.slice(0, 120),
      updatedAt: now,
    })
    .where(eq(xmMasterConfig.id, 1))
    .returning();

  await writeSystemLog({
    category: 'XM_MASTER',
    level: 'INFO',
    message: `XM Master config updated (mode=${nextMode}, symbol=${nextSymbol}, tradingEnabled=${nextTradingEnabled}, liveActivated=${nextLiveActivated})`,
    actor,
    meta: { switchingMode, defaultLotSize: lotRaw.toFixed(2) },
  });

  return toPublicXmMaster(saved);
}

export async function connectXmMasterAccount(actor: string): Promise<XmMasterConfigPublic> {
  const row = await getRawXmMasterRow();
  const mode: XmAccountMode = row.accountMode === 'LIVE' ? 'LIVE' : 'DEMO';
  const apiKey = (process.env.TICKERALL_API_KEY || '').trim();

  if (!apiKey) {
    const msg = 'TICKERALL_API_KEY is not configured in server environment variables.';
    const [updated] = await db
      .update(xmMasterConfig)
      .set({
        connectionStatus: 'DISCONNECTED',
        lastError: msg,
        lastCheckedAt: new Date(),
        updatedAt: new Date(),
      })
      .where(eq(xmMasterConfig.id, 1))
      .returning();
    await writeSystemLog({ category: 'TICKERALL', level: 'ERROR', message: msg, actor });
    return toPublicXmMaster(updated);
  }

  const server = mode === 'LIVE' ? row.liveServer : row.demoServer;
  const accountNumber = mode === 'LIVE' ? row.liveAccountNumber : row.demoAccountNumber;
  const passwordEnc = mode === 'LIVE' ? row.livePasswordEnc : row.demoPasswordEnc;

  if (!server || !accountNumber || !passwordEnc) {
    const msg = `Missing ${mode} XM MT5 credentials (server, account number, or password).`;
    const [updated] = await db
      .update(xmMasterConfig)
      .set({
        connectionStatus: 'AUTH_FAILED',
        lastError: msg,
        lastCheckedAt: new Date(),
        updatedAt: new Date(),
      })
      .where(eq(xmMasterConfig.id, 1))
      .returning();
    await writeSystemLog({ category: 'XM_MASTER', level: 'WARN', message: msg, actor });
    return toPublicXmMaster(updated);
  }

  const password = decryptSecret(passwordEnc);
  if (!password) {
    const msg = `Stored ${mode} MT5 password could not be decrypted. Re-enter and save it.`;
    const [updated] = await db
      .update(xmMasterConfig)
      .set({
        connectionStatus: 'AUTH_FAILED',
        lastError: msg,
        lastCheckedAt: new Date(),
        updatedAt: new Date(),
      })
      .where(eq(xmMasterConfig.id, 1))
      .returning();
    await writeSystemLog({ category: 'XM_MASTER', level: 'ERROR', message: msg, actor });
    return toPublicXmMaster(updated);
  }

  await db
    .update(xmMasterConfig)
    .set({ connectionStatus: 'CONNECTING', lastError: '', lastCheckedAt: new Date() })
    .where(eq(xmMasterConfig.id, 1));

  try {
    const session = await connectTickerAllSession(
      {
        broker: 'mt5',
        server,
        account: accountNumber,
        password,
      },
      {
        apiKey,
        server,
        accountNumber,
        password,
        allowLiveExecution: mode === 'LIVE' && isLiveExecutionAllowedByEnv(),
      }
    );

    // Strict Demo vs Live guard: refuse mismatched account types!
    if (mode === 'DEMO' && !session.isDemo) {
      await disconnectTickerAllSession(session.accountId, { apiKey }).catch(() => undefined);
      throw new TickerAllApiError({
        status: 403,
        code: 'ACCOUNT_MODE_MISMATCH',
        message: 'DEMO mode is selected, but TickerAll reported a LIVE broker account. Disconnected for safety.',
      });
    }
    if (mode === 'LIVE' && session.isDemo) {
      await disconnectTickerAllSession(session.accountId, { apiKey }).catch(() => undefined);
      throw new TickerAllApiError({
        status: 403,
        code: 'ACCOUNT_MODE_MISMATCH',
        message: 'LIVE mode is selected, but TickerAll reported a DEMO broker account. Disconnected for safety.',
      });
    }

    const snapshot = await getTickerAllAccountSnapshot(session.accountId, { apiKey });
    const now = new Date();
    const balance = Number.isFinite(snapshot.account?.balance)
      ? snapshot.account.balance.toFixed(2)
      : null;
    const equity = Number.isFinite(snapshot.account?.equity)
      ? snapshot.account.equity.toFixed(2)
      : null;
    const currency = snapshot.account?.currency || 'USD';

    const nextStatus: XmMasterStatus = row.masterTradingEnabled ? 'CONNECTED' : 'CONNECTED';

    const [updated] = await db
      .update(xmMasterConfig)
      .set({
        tickerAllAccountId: session.accountId,
        connectionStatus: nextStatus,
        lastBalance: balance,
        lastEquity: equity,
        lastCurrency: currency,
        lastError: '',
        lastConnectedAt: now,
        lastCheckedAt: now,
        updatedAt: now,
      })
      .where(eq(xmMasterConfig.id, 1))
      .returning();

    await writeSystemLog({
      category: 'XM_MASTER',
      level: 'INFO',
      message: `XM ${mode} Master connected via TickerAll (#${accountNumber}, server=${server}, balance=${balance ?? 'n/a'} ${currency})`,
      actor,
      meta: { accountId: session.accountId, isDemo: session.isDemo },
    });

    return toPublicXmMaster(updated);
  } catch (err) {
    const code = err instanceof TickerAllApiError ? err.code : 'CONNECTION_FAILED';
    const message = err instanceof Error ? err.message : 'Failed to connect XM Master account.';
    const status: XmMasterStatus =
      err instanceof TickerAllApiError && (err.status === 401 || err.status === 403 || code.includes('AUTH'))
        ? 'AUTH_FAILED'
        : 'DISCONNECTED';

    const [updated] = await db
      .update(xmMasterConfig)
      .set({
        connectionStatus: status,
        lastError: `${code}: ${message}`.slice(0, 500),
        lastCheckedAt: new Date(),
        updatedAt: new Date(),
      })
      .where(eq(xmMasterConfig.id, 1))
      .returning();

    await writeSystemLog({
      category: 'XM_MASTER',
      level: 'ERROR',
      message: `XM ${mode} Master connection failed (${code}): ${message}`,
      actor,
    });

    return toPublicXmMaster(updated);
  }
}

export async function refreshXmMasterStatus(actor: string): Promise<XmMasterConfigPublic> {
  const row = await getRawXmMasterRow();
  const apiKey = (process.env.TICKERALL_API_KEY || '').trim();
  if (!row.tickerAllAccountId || !apiKey) {
    return toPublicXmMaster(row);
  }

  try {
    const snapshot = await getTickerAllAccountSnapshot(row.tickerAllAccountId, { apiKey });
    const now = new Date();
    const balance = Number.isFinite(snapshot.account?.balance)
      ? snapshot.account.balance.toFixed(2)
      : null;
    const equity = Number.isFinite(snapshot.account?.equity)
      ? snapshot.account.equity.toFixed(2)
      : null;
    const [updated] = await db
      .update(xmMasterConfig)
      .set({
        connectionStatus: 'CONNECTED',
        lastBalance: balance,
        lastEquity: equity,
        lastCurrency: snapshot.account?.currency || row.lastCurrency || 'USD',
        lastError: '',
        lastCheckedAt: now,
        updatedAt: now,
      })
      .where(eq(xmMasterConfig.id, 1))
      .returning();
    return toPublicXmMaster(updated);
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Status check failed.';
    const [updated] = await db
      .update(xmMasterConfig)
      .set({
        connectionStatus: 'DISCONNECTED',
        lastError: msg.slice(0, 500),
        lastCheckedAt: new Date(),
        updatedAt: new Date(),
      })
      .where(eq(xmMasterConfig.id, 1))
      .returning();
    await writeSystemLog({
      category: 'XM_MASTER',
      level: 'WARN',
      message: `XM Master status refresh failed: ${msg}`,
      actor,
    });
    return toPublicXmMaster(updated);
  }
}

export async function disconnectXmMasterAccount(actor: string): Promise<XmMasterConfigPublic> {
  const row = await getRawXmMasterRow();
  const apiKey = (process.env.TICKERALL_API_KEY || '').trim();
  let disconnectNote = '';
  if (row.tickerAllAccountId && apiKey) {
    try {
      await disconnectTickerAllSession(row.tickerAllAccountId, { apiKey });
    } catch (err) {
      disconnectNote = err instanceof Error ? ` (${err.message})` : '';
    }
  }
  const [updated] = await db
    .update(xmMasterConfig)
    .set({
      connectionStatus: 'DISCONNECTED',
      masterTradingEnabled: false,
      liveTradingActivated: false,
      lastError: disconnectNote ? `Disconnected${disconnectNote}` : '',
      lastCheckedAt: new Date(),
      updatedBy: actor.slice(0, 120),
      updatedAt: new Date(),
    })
    .where(eq(xmMasterConfig.id, 1))
    .returning();

  await writeSystemLog({
    category: 'XM_MASTER',
    level: 'INFO',
    message: `XM Master disconnected by admin${disconnectNote}`,
    actor,
  });

  return toPublicXmMaster(updated);
}

/**
 * Executes a single GOLD order on the XM MT5 Master Account via TickerAll API,
 * protected by DB-level idempotency_key uniqueness, strict GOLD validation,
 * and Demo/Live safety gates.
 */
export async function executeMasterGoldSignalOrder(params: {
  signalId: string;
  symbol: string;
  side: 'BUY' | 'SELL';
  volume?: number;
  stopLoss?: number | null;
  takeProfit?: number | null;
  idempotencyKey: string;
  actor: string;
}): Promise<{
  ok: boolean;
  duplicate?: boolean;
  ticket?: string;
  status: string;
  error?: string;
}> {
  await ensureSubDatabaseSchema();
  const row = await getRawXmMasterRow();
  const mode: XmAccountMode = row.accountMode === 'LIVE' ? 'LIVE' : 'DEMO';
  const lotSize = Number(params.volume ?? row.defaultLotSize ?? 0.01);
  const idemKey = String(params.idempotencyKey || '').trim().slice(0, 128);
  if (!idemKey) {
    return { ok: false, status: 'REJECTED', error: 'Missing idempotency key.' };
  }

  // Reserve idempotency slot atomically before contacting broker
  try {
    await db.insert(tradingActivityLogs).values({
      idempotencyKey: idemKey,
      signalId: String(params.signalId || '').slice(0, 120),
      symbol: String(params.symbol || '').trim().toUpperCase().slice(0, 20),
      side: params.side,
      accountMode: mode,
      masterAccountId: row.tickerAllAccountId || '',
      volume: Number.isFinite(lotSize) ? lotSize.toFixed(4) : null,
      stopLoss: typeof params.stopLoss === 'number' ? params.stopLoss.toFixed(5) : null,
      takeProfit: typeof params.takeProfit === 'number' ? params.takeProfit.toFixed(5) : null,
      status: 'PENDING',
      createdBy: params.actor.slice(0, 120),
    });
  } catch (err) {
    const pgCode =
      (err as { code?: string; cause?: { code?: string } })?.code ||
      (err as { cause?: { code?: string } })?.cause?.code;
    if (pgCode === '23505') {
      return { ok: false, duplicate: true, status: 'DUPLICATE_BLOCKED', error: 'Duplicate order prevented by idempotency key.' };
    }
    throw err;
  }

  try {
    const order = await executeMasterGoldOrder({
      accountId: row.tickerAllAccountId,
      accountMode: mode,
      masterTradingEnabled: row.masterTradingEnabled,
      liveTradingActivated: row.liveTradingActivated,
      connectionStatus: row.connectionStatus,
      symbol: params.symbol,
      side: params.side,
      volume: lotSize,
      stopLoss: params.stopLoss,
      takeProfit: params.takeProfit,
      comment: buildTickerAllOrderComment(params.signalId || idemKey),
      idempotencyKey: idemKey,
    });

    const ticket = String(order.ticket ?? '');
    await db
      .update(tradingActivityLogs)
      .set({
        status: 'FILLED',
        brokerTicket: ticket,
        entryPrice: Number.isFinite(order.price) ? order.price.toFixed(5) : null,
        responseSummary: JSON.stringify({
          ticket: order.ticket,
          symbol: order.symbol,
          side: order.side,
          volume: order.volume,
          price: order.price,
          status: order.status,
        }).slice(0, 1500),
      })
      .where(eq(tradingActivityLogs.idempotencyKey, idemKey));

    await writeSystemLog({
      category: 'TICKERALL',
      level: 'INFO',
      message: `XM ${mode} GOLD ${params.side} filled (ticket=${ticket}, lot=${lotSize})`,
      actor: params.actor,
      meta: { signalId: params.signalId, idempotencyKey: idemKey },
    });

    return { ok: true, ticket, status: 'FILLED' };
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Order execution failed.';
    await db
      .update(tradingActivityLogs)
      .set({
        status: 'REJECTED',
        errorMessage: msg.slice(0, 500),
      })
      .where(eq(tradingActivityLogs.idempotencyKey, idemKey));

    await writeSystemLog({
      category: 'TICKERALL',
      level: 'ERROR',
      message: `XM ${mode} order rejected: ${msg}`,
      actor: params.actor,
      meta: { signalId: params.signalId, symbol: params.symbol, side: params.side },
    });

    return { ok: false, status: 'REJECTED', error: msg };
  }
}
