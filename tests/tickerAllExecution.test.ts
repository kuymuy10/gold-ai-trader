import assert from 'node:assert/strict';
import {
  TickerAllApiError,
  buildTickerAllOrderComment,
  clearTickerAllIdempotencyCacheForTests,
  closeAllPositionsSafely,
  closeSinglePositionViaTickerAll,
  connectTickerAllSession,
  disconnectTickerAllSession,
  ensureXmDemoAccountSession,
  executeTradeViaTickerAllAdapter,
  getTickerAllAccountSnapshot,
  getTickerAllHistory,
  getTickerAllPositions,
  modifyOpenPositionViaTickerAll,
  syncUserAccountFromTickerAll,
} from '../server/tickerAllExecution.ts';
import {
  createFreshDayLevels,
  normalizeBrokerSetup,
  type StoredUser,
} from '../server/businessStore.ts';
import { DEFAULT_STRATEGY_SETTINGS } from '../src/utils/strategyEngine.ts';
import { mergeEmaProConfig } from '../src/utils/emaStochasticPro.ts';
import type { TradeLogEntry, TradeSignal } from '../src/types/connectivity.ts';

function createXmDemoUser(overrides: Partial<StoredUser> = {}): StoredUser {
  const settings = structuredClone(DEFAULT_STRATEGY_SETTINGS);
  settings.emaPro = mergeEmaProConfig({
    tradingMode: 'AUTOMATIC_TRADING',
    tradingRunState: 'RUNNING',
    demoOnlyMode: true,
    liveTradingAuthorized: false,
    xauusdSymbol: 'XAUUSD',
  });
  return {
    id: 'usr-xm-demo',
    fullName: 'XM Demo Trader',
    phone: '+260970000123',
    normalizedPhone: '260970000123',
    passwordHash: 'hash',
    brokerName: 'XM',
    brokerServer: 'XMGlobal-MT5 9',
    mt5Login: '31005566',
    brokerApiKeyEnc: '',
    brokerApiKeyLast4: '',
    brokerBridgeUrl: '',
    brokerConnected: true,
    brokerSetup: normalizeBrokerSetup(
      {
        platformMt5: true,
        accountStandard: true,
        currencyUsd: true,
        leverageValid: true,
        selectedBrokerPreset: 'XM',
        accountVariant: 'STANDARD',
      },
      'XM'
    ),
    accountType: 'Demo',
    status: 'ACTIVE',
    plan: 'monthly',
    amountKwacha: 500,
    amountUsd: 20,
    paymentMethod: 'Airtel MoMo',
    transactionId: 'TX-XM-DEMO',
    screenshotDataUrl: null,
    submittedAt: '2026-12-01T00:00:00.000Z',
    approvedAt: '2026-12-01T00:05:00.000Z',
    expiresAt: '2027-01-01T00:00:00.000Z',
    feedAccess: true,
    autoTradeEnabled: true,
    balance: 1000,
    equity: 1000,
    settings,
    levels: createFreshDayLevels('2026-12-07'),
    tradeLog: [],
    tradeOrders: [],
    riskEvents: [],
    auditLogs: [],
    notifications: [],
    signalHistory: [],
    processedSignalIds: [],
    processedHistoryIds: [],
    processedAutoIds: [],
    createdAt: '2026-12-01T00:00:00.000Z',
    ...overrides,
  };
}

function makeSignal(id: string, side: 'BUY' | 'SELL' = 'BUY', nowMs = 1796637600000): TradeSignal {
  return {
    id,
    timestamp: new Date(nowMs).toISOString(),
    lusakaTime: '12:00:00',
    strategy: 'LONDON_SESSION',
    strategyModule: 'EMA_STOCHASTIC_PRO',
    action: side,
    symbol: 'XAUUSD',
    entry: 2700,
    stop: side === 'BUY' ? 2695 : 2705,
    tp1: side === 'BUY' ? 2704 : 2696,
    tp2: side === 'BUY' ? 2708 : 2692,
    tp3: side === 'BUY' ? 2712 : 2688,
    target: side === 'BUY' ? 2712 : 2688,
    rrRatio: 2.4,
    riskDollars: 5,
    suggestedLots: 0.01,
    reason: 'TickerAll mock test signal',
    expiresAt: new Date(nowMs + 15 * 60_000).toISOString(),
    conditions: [],
  };
}

async function runTests() {
  let passed = 0;
  let failed = 0;

  async function runTest(name: string, fn: () => Promise<void> | void) {
    clearTickerAllIdempotencyCacheForTests();
    try {
      await fn();
      passed += 1;
      console.log(`PASS: ${name}`);
    } catch (err) {
      failed += 1;
      console.error(`FAIL: ${name}`);
      console.error(err);
    }
  }

  // 1. Session Connect/Disconnect, XM Demo Enforcement & No Retry Loop on BROKER_AUTH_FAILED
  await runTest('1. Session lifecycle, XM Demo enforcement & BROKER_AUTH_FAILED anti-loop', async () => {
    const requests: Array<{ url: string; method: string; body: Record<string, unknown> | null }> = [];
    let forceAuthFail = false;
    let forceLiveAccount = false;

    const mockFetch: typeof fetch = async (input, init) => {
      const url = String(input);
      const method = (init?.method || 'GET').toUpperCase();
      const body = init?.body ? (JSON.parse(String(init.body)) as Record<string, unknown>) : null;
      requests.push({ url, method, body });

      if (url.endsWith('/v1/accounts') && method === 'GET') {
        return new Response(JSON.stringify({ accounts: [] }), { status: 200 });
      }
      if (url.endsWith('/v1/sessions') && method === 'POST') {
        if (forceAuthFail) {
          return new Response(
            JSON.stringify({
              error: { code: 'BROKER_AUTH_FAILED', message: 'Invalid MT5 password' },
            }),
            { status: 401 }
          );
        }
        return new Response(
          JSON.stringify({
            accountId: forceLiveAccount ? 'acc-live-99' : 'acc-xm-demo-31005566',
            isDemo: !forceLiveAccount,
            status: 'connected',
            expiresAt: '2026-12-08T00:00:00.000Z',
          }),
          { status: 201 }
        );
      }
      if (url.endsWith('/v1/sessions/acc-live-99') && method === 'DELETE') {
        return new Response(null, { status: 204 });
      }
      if (url.endsWith('/v1/sessions/acc-xm-demo-31005566') && method === 'DELETE') {
        return new Response(null, { status: 204 });
      }
      return new Response('{}', { status: 404 });
    };

    const opts = {
      baseUrl: 'https://api.tickerall.com',
      apiKey: 'tk_secret_test',
      server: 'XMGlobal-MT5 9',
      accountNumber: '31005566',
      password: 'xm_demo_pass_not_real',
      allowLiveExecution: false,
      fetchFn: mockFetch,
    };

    const user = createXmDemoUser();
    const res = await ensureXmDemoAccountSession({ user, opts });
    assert.equal(res.ok, true);
    if (res.ok) {
      assert.equal(res.accountId, 'acc-xm-demo-31005566');
      assert.equal(res.isDemo, true);
    }
    assert.equal(user.tickerAllAccountId, 'acc-xm-demo-31005566');

    const disc = await disconnectTickerAllSession('acc-xm-demo-31005566', opts);
    assert.equal(disc.disconnected, true);

    // Reject isDemo: false under Demo-Only Safety Lock & immediately disconnect live session
    forceLiveAccount = true;
    await assert.rejects(
      () => connectTickerAllSession(undefined, opts),
      (err: unknown) => err instanceof TickerAllApiError && err.code === 'DEMO_ONLY_SAFETY_LOCK'
    );
    assert.ok(
      requests.some((r) => r.method === 'DELETE' && r.url.endsWith('/v1/sessions/acc-live-99')),
      'Safety Lock must tear down accidentally opened Live session immediately'
    );
    forceLiveAccount = false;

    // 401 BROKER_AUTH_FAILED must record error and NEVER enter reconnect loop on subsequent call
    forceAuthFail = true;
    const authUser = createXmDemoUser();
    const fail1 = await ensureXmDemoAccountSession({ user: authUser, opts });
    assert.equal(fail1.ok, false);
    if (!fail1.ok) assert.equal(fail1.code, 'BROKER_AUTH_FAILED');
    const sessionCallsAfterFail1 = requests.filter((r) => r.url.endsWith('/v1/sessions')).length;

    const fail2 = await ensureXmDemoAccountSession({ user: authUser, opts });
    assert.equal(fail2.ok, false);
    const sessionCallsAfterFail2 = requests.filter((r) => r.url.endsWith('/v1/sessions')).length;
    assert.equal(
      sessionCallsAfterFail2,
      sessionCallsAfterFail1,
      'Must NOT retry POST /v1/sessions automatically after BROKER_AUTH_FAILED'
    );
  });

  // 2. Balance/Equity, Positions, History & Real Reconciliation (No Fake Simulated Execution)
  await runTest('2. Account snapshot, open positions & closed history reconciliation', async () => {
    const user = createXmDemoUser({
      tickerAllAccountId: 'acc-xm-demo-31005566',
      balance: 1000,
      equity: 1000,
    });
    user.tradeOrders = [
      {
        id: 'ord-open-1',
        signalId: 'sig-101',
        idempotencyKey: 'usr-xm-demo:sig-101',
        timestamp: '2026-12-07T10:00:00.000Z',
        lusakaTime: '12:00:00',
        symbol: 'XAUUSD',
        side: 'BUY',
        requestedEntry: 2700,
        actualFillPrice: 2700.1,
        lots: 0.02,
        stop: 2695,
        tp1: 2704,
        tp2: 2708,
        tp3: 2712,
        status: 'FILLED',
        brokerOrderId: '50011',
        tickerAllAccountId: 'acc-xm-demo-31005566',
        brokerTicket: 50011,
        environment: 'DEMO',
        adapterUsed: 'TICKERALL_API',
        errorMessage: null,
      },
    ];
    user.tradeLog = [
      {
        id: 'trd-50011',
        signalId: 'sig-101',
        orderId: 'ord-open-1',
        dateLusaka: '2026-12-07',
        timeLusaka: '12:00:00',
        timestamp: '2026-12-07T10:00:00.000Z',
        session: 'LONDON_SESSION',
        symbol: 'XAUUSD',
        side: 'BUY',
        entry: 2700.1,
        stop: 2695,
        tp1: 2704,
        tp2: 2708,
        tp3: 2712,
        target: 2712,
        rrRatio: 2.3,
        lots: 0.02,
        riskDollars: 10.2,
        status: 'OPEN',
        executionStatus: 'FILLED',
        exitPrice: null,
        pnlDollars: null,
        notes: 'Open via TickerAll',
      },
    ];

    const mockFetch: typeof fetch = async (input) => {
      const url = String(input);
      if (url.endsWith('/v1/accounts')) {
        return new Response(
          JSON.stringify({
            accounts: [
              {
                id: 'acc-xm-demo-31005566',
                broker: 'mt5',
                server: 'XMGlobal-MT5 9',
                accountNumber: '31005566',
                isDemo: true,
                status: 'connected',
                hot: true,
              },
            ],
          }),
          { status: 200 }
        );
      }
      if (url.endsWith('/v1/accounts/acc-xm-demo-31005566')) {
        return new Response(
          JSON.stringify({
            id: 'acc-xm-demo-31005566',
            broker: 'mt5',
            server: 'XMGlobal-MT5 9',
            accountNumber: '31005566',
            isDemo: true,
            status: 'connected',
            account: { balance: 1023.8, equity: 1023.8, currency: 'USD', leverage: 1000 },
            positions: [],
            orders: [],
          }),
          { status: 200 }
        );
      }
      if (url.includes('/v1/accounts/acc-xm-demo-31005566/history')) {
        return new Response(
          JSON.stringify({
            trades: [
              {
                ticket: 50011,
                symbol: 'XAUUSD',
                side: 'BUY',
                volume: 0.02,
                openPrice: 2700.1,
                closePrice: 2712.0,
                openTime: '2026-12-07T10:00:00.000Z',
                closeTime: '2026-12-07T11:30:00.000Z',
                profit: 23.8,
                swap: 0,
                commission: 0,
                complete: true,
              },
            ],
            count: 1,
            limit: 50,
            hasMore: false,
          }),
          { status: 200 }
        );
      }
      if (url.endsWith('/v1/accounts/acc-xm-demo-31005566/positions')) {
        return new Response(JSON.stringify({ accountId: 'acc-xm-demo-31005566', positions: [] }), {
          status: 200,
        });
      }
      return new Response('{}', { status: 404 });
    };

    const opts = { apiKey: 'tk_test', accountId: 'acc-xm-demo-31005566', fetchFn: mockFetch };
    const snap = await getTickerAllAccountSnapshot('acc-xm-demo-31005566', opts);
    assert.equal(snap.account.balance, 1023.8);
    const posRes = await getTickerAllPositions('acc-xm-demo-31005566', opts);
    assert.equal(posRes.positions.length, 0);
    const histRes = await getTickerAllHistory('acc-xm-demo-31005566', { limit: 10 }, opts);
    assert.equal(histRes.trades.length, 1);

    const syncRes = await syncUserAccountFromTickerAll({ user, reconcileOpenTrades: true, opts });
    assert.equal(syncRes.ok, true);
    assert.equal(syncRes.reconciledTradesCount, 1);
    assert.equal(user.balance, 1023.8);
    assert.equal(user.equity, 1023.8);
    assert.equal(user.tradeLog[0].status, 'TP_HIT');
    assert.equal(user.tradeLog[0].exitPrice, 2712);
    assert.equal(user.tradeLog[0].pnlDollars, 23.8);
  });

  // 3. Market BUY & SELL Orders with SL/TP, Idempotency-Key Header, and Position Verification
  await runTest('3. Market BUY/SELL orders include Idempotency-Key, SL/TP & verify /positions', async () => {
    const user = createXmDemoUser({ tickerAllAccountId: 'acc-xm-demo-31005566' });
    const capturedOrders: Array<{ headers: Record<string, string>; body: Record<string, unknown> }> = [];
    const openBrokerPositions: Array<Record<string, unknown>> = [];

    const mockFetch: typeof fetch = async (input, init) => {
      const url = String(input);
      const method = (init?.method || 'GET').toUpperCase();
      if (url.endsWith('/v1/accounts') && method === 'GET') {
        return new Response(
          JSON.stringify({
            accounts: [
              {
                id: 'acc-xm-demo-31005566',
                broker: 'mt5',
                server: 'XMGlobal-MT5 9',
                accountNumber: '31005566',
                isDemo: true,
                status: 'connected',
                hot: true,
              },
            ],
          }),
          { status: 200 }
        );
      }
      if (url.endsWith('/v1/accounts/acc-xm-demo-31005566/orders') && method === 'POST') {
        const hdrs = (init?.headers || {}) as Record<string, string>;
        const body = JSON.parse(String(init?.body)) as Record<string, unknown>;
        capturedOrders.push({ headers: hdrs, body });
        const ticket = 7000 + capturedOrders.length;
        openBrokerPositions.push({
          ticket,
          symbol: body.symbol,
          side: body.side,
          volume: body.volume,
          entryPrice: body.side === 'BUY' ? 2700.15 : 2699.85,
          stopLoss: body.stopLoss,
          takeProfit: body.takeProfit,
          comment: body.comment,
        });
        return new Response(
          JSON.stringify({
            ticket,
            symbol: body.symbol,
            side: body.side,
            type: 'market',
            volume: body.volume,
            price: body.side === 'BUY' ? 2700.15 : 2699.85,
            stopLoss: body.stopLoss,
            takeProfit: body.takeProfit,
            comment: body.comment,
            status: 'filled',
          }),
          { status: 201 }
        );
      }
      if (url.endsWith('/v1/accounts/acc-xm-demo-31005566/positions') && method === 'GET') {
        return new Response(
          JSON.stringify({ accountId: 'acc-xm-demo-31005566', positions: openBrokerPositions }),
          { status: 200 }
        );
      }
      return new Response('{}', { status: 404 });
    };

    const opts = { apiKey: 'tk_test', accountId: 'acc-xm-demo-31005566', fetchFn: mockFetch };

    const buyOrder = await executeTradeViaTickerAllAdapter({
      user,
      signal: makeSignal('sig-buy-1', 'BUY'),
      latestMarketPrice: 2700,
      feedConnected: true,
      isWeekend: false,
      nowMs: 1796637601000,
      tickerAllOptions: opts,
    });
    assert.equal(buyOrder.status, 'FILLED');
    assert.equal(buyOrder.adapterUsed, 'TICKERALL_API');
    assert.equal(buyOrder.verifiedViaBrokerPositions, true);
    assert.equal(buyOrder.actualFillPrice, 2700.15);

    const sellOrder = await executeTradeViaTickerAllAdapter({
      user,
      signal: makeSignal('sig-sell-1', 'SELL'),
      latestMarketPrice: 2700,
      feedConnected: true,
      isWeekend: false,
      nowMs: 1796637602000,
      tickerAllOptions: opts,
    });
    assert.equal(sellOrder.status, 'FILLED');
    assert.equal(sellOrder.side, 'SELL');
    assert.equal(sellOrder.actualFillPrice, 2699.85);

    assert.equal(capturedOrders.length, 2);
    for (const c of capturedOrders) {
      assert.ok(c.headers['Idempotency-Key'], 'Every state-changing order must carry Idempotency-Key');
      assert.equal(c.body.type, 'market');
      assert.equal(c.body.timeType, undefined, 'Market orders must not send timeType');
      assert.ok(typeof c.body.comment === 'string' && c.body.comment.length <= 31);
    }
  });

  // 4. 409 BROKER_ACCOUNT_NOT_HOT Auto-Reconnects Once Safely With Same Idempotency-Key
  await runTest('4. BROKER_ACCOUNT_NOT_HOT triggers single session reconnect and safe retry', async () => {
    const user = createXmDemoUser({ tickerAllAccountId: 'acc-old-stale' });
    const postOrderKeys: string[] = [];
    let staleSession = true;

    const mockFetch: typeof fetch = async (input, init) => {
      const url = String(input);
      const method = (init?.method || 'GET').toUpperCase();
      if (url.endsWith('/v1/accounts') && method === 'GET') {
        return new Response(
          JSON.stringify({
            accounts: [
              {
                id: staleSession ? 'acc-old-stale' : 'acc-reconnected',
                broker: 'mt5',
                server: 'XMGlobal-MT5 9',
                accountNumber: '31005566',
                isDemo: true,
                status: 'connected',
                hot: true,
              },
            ],
          }),
          { status: 200 }
        );
      }
      if (url.endsWith('/v1/sessions') && method === 'POST') {
        staleSession = false;
        return new Response(
          JSON.stringify({ accountId: 'acc-reconnected', isDemo: true, status: 'connected' }),
          { status: 201 }
        );
      }
      if (url.includes('/orders') && method === 'POST') {
        const hdrs = (init?.headers || {}) as Record<string, string>;
        postOrderKeys.push(hdrs['Idempotency-Key']);
        if (url.includes('acc-old-stale')) {
          return new Response(
            JSON.stringify({
              error: {
                code: 'BROKER_ACCOUNT_NOT_HOT',
                message: 'Session worker asleep',
                outcome: 'not_sent',
              },
            }),
            { status: 409 }
          );
        }
        return new Response(
          JSON.stringify({
            ticket: 81001,
            symbol: 'XAUUSD',
            side: 'BUY',
            type: 'market',
            volume: 0.01,
            price: 2700.05,
            status: 'filled',
          }),
          { status: 201 }
        );
      }
      if (url.includes('/positions') && method === 'GET') {
        return new Response(
          JSON.stringify({
            accountId: 'acc-reconnected',
            positions: [{ ticket: 81001, symbol: 'XAUUSD', side: 'BUY', volume: 0.01, entryPrice: 2700.05 }],
          }),
          { status: 200 }
        );
      }
      return new Response('{}', { status: 404 });
    };

    const ord = await executeTradeViaTickerAllAdapter({
      user,
      signal: makeSignal('sig-nothot-1', 'BUY'),
      latestMarketPrice: 2700,
      feedConnected: true,
      isWeekend: false,
      nowMs: 1796637605000,
      tickerAllOptions: {
        apiKey: 'tk_test',
        server: 'XMGlobal-MT5 9',
        accountNumber: '31005566',
        password: 'demo_password',
        fetchFn: mockFetch,
      },
    });

    assert.equal(ord.status, 'FILLED');
    assert.equal(ord.tickerAllAccountId, 'acc-reconnected');
    assert.equal(postOrderKeys.length, 2);
    assert.equal(postOrderKeys[0], postOrderKeys[1], 'Retry after BROKER_ACCOUNT_NOT_HOT must reuse exact Idempotency-Key');
  });

  // 5. 409 TRADE_UNCONFIRMED & Timeout NEVER Blindly Retry — Reconciles /positions and Reports UNCONFIRMED When Absent
  await runTest('5. TRADE_UNCONFIRMED / network timeout NEVER blind-retries & reconciles broker state', async () => {
    const user = createXmDemoUser({ tickerAllAccountId: 'acc-xm-demo-31005566' });
    const sig1 = makeSignal('sig-unconf-found', 'BUY');
    const expectedComment1 = buildTickerAllOrderComment(sig1.id);
    let orderPosts = 0;

    // Case A: 409 TRADE_UNCONFIRMED, but position actually landed in /positions!
    const mockFoundFetch: typeof fetch = async (input, init) => {
      const url = String(input);
      const method = (init?.method || 'GET').toUpperCase();
      if (url.endsWith('/v1/accounts') && method === 'GET') {
        return new Response(
          JSON.stringify({
            accounts: [{ id: 'acc-xm-demo-31005566', accountNumber: '31005566', isDemo: true, hot: true, status: 'connected' }],
          }),
          { status: 200 }
        );
      }
      if (url.endsWith('/v1/accounts/acc-xm-demo-31005566/orders') && method === 'POST') {
        orderPosts += 1;
        return new Response(
          JSON.stringify({
            error: {
              code: 'TRADE_UNCONFIRMED',
              message: 'MT5 broker connection dropped after sending order',
              outcome: 'unknown',
            },
          }),
          { status: 409 }
        );
      }
      if (url.endsWith('/v1/accounts/acc-xm-demo-31005566/positions') && method === 'GET') {
        return new Response(
          JSON.stringify({
            accountId: 'acc-xm-demo-31005566',
            positions: [
              {
                ticket: 91005,
                symbol: 'XAUUSD',
                side: 'BUY',
                volume: 0.01,
                entryPrice: 2700.25,
                comment: expectedComment1,
              },
            ],
          }),
          { status: 200 }
        );
      }
      return new Response('{}', { status: 404 });
    };

    const recoveredOrder = await executeTradeViaTickerAllAdapter({
      user,
      signal: sig1,
      latestMarketPrice: 2700,
      feedConnected: true,
      isWeekend: false,
      nowMs: 1796637610000,
      tickerAllOptions: { apiKey: 'tk_test', accountId: 'acc-xm-demo-31005566', fetchFn: mockFoundFetch },
    });
    assert.equal(orderPosts, 1, 'Must NOT retry POST /orders when status is TRADE_UNCONFIRMED');
    assert.equal(recoveredOrder.status, 'FILLED');
    assert.equal(recoveredOrder.brokerTicket, 91005);

    // Case B: Network failure during POST /orders and absent in /positions + /history -> UNCONFIRMED
    let orderPosts2 = 0;
    const mockUnknownFetch: typeof fetch = async (input, init) => {
      const url = String(input);
      const method = (init?.method || 'GET').toUpperCase();
      if (url.endsWith('/v1/accounts') && method === 'GET') {
        return new Response(
          JSON.stringify({
            accounts: [{ id: 'acc-xm-demo-31005566', accountNumber: '31005566', isDemo: true, hot: true, status: 'connected' }],
          }),
          { status: 200 }
        );
      }
      if (url.endsWith('/v1/accounts/acc-xm-demo-31005566/orders') && method === 'POST') {
        orderPosts2 += 1;
        throw new Error('socket hang up');
      }
      if (url.endsWith('/v1/accounts/acc-xm-demo-31005566/positions') && method === 'GET') {
        return new Response(JSON.stringify({ accountId: 'acc-xm-demo-31005566', positions: [] }), { status: 200 });
      }
      if (url.endsWith('/v1/accounts/acc-xm-demo-31005566/orders') && method === 'GET') {
        return new Response(JSON.stringify({ accountId: 'acc-xm-demo-31005566', orders: [] }), { status: 200 });
      }
      if (url.includes('/history') && method === 'GET') {
        return new Response(JSON.stringify({ trades: [], count: 0, limit: 50, hasMore: false }), { status: 200 });
      }
      return new Response('{}', { status: 404 });
    };

    const unconfirmedOrder = await executeTradeViaTickerAllAdapter({
      user,
      signal: makeSignal('sig-unconf-missing', 'SELL'),
      latestMarketPrice: 2700,
      feedConnected: true,
      isWeekend: false,
      nowMs: 1796637615000,
      tickerAllOptions: { apiKey: 'tk_test', accountId: 'acc-xm-demo-31005566', fetchFn: mockUnknownFetch },
    });
    assert.equal(orderPosts2, 1, 'Must NOT retry network-dropped order without knowing status');
    assert.equal(unconfirmedOrder.status, 'UNCONFIRMED');
    assert.equal(unconfirmedOrder.executionUncertain, true);
  });

  // 6. Position Modification, Partial Close, Full Close & Close-All Error Handling
  await runTest('6. Position modification, partial close, full close & BROKER_REJECTED / EDGE_UNREACHABLE handling', async () => {
    const calls: Array<{ method: string; url: string; idemp?: string; body?: unknown }> = [];
    const mockFetch: typeof fetch = async (input, init) => {
      const url = String(input);
      const method = (init?.method || 'GET').toUpperCase();
      const hdrs = (init?.headers || {}) as Record<string, string>;
      const body = init?.body ? JSON.parse(String(init.body)) : undefined;
      calls.push({ method, url, idemp: hdrs['Idempotency-Key'], body });

      if (url.endsWith('/v1/accounts') && method === 'GET') {
        return new Response(
          JSON.stringify({
            accounts: [{ id: 'acc-xm-demo-31005566', accountNumber: '31005566', isDemo: true, hot: true, status: 'connected' }],
          }),
          { status: 200 }
        );
      }
      if (url.endsWith('/v1/accounts/acc-xm-demo-31005566/positions/55001') && method === 'PATCH') {
        return new Response(
          JSON.stringify({ ticket: 55001, stopLoss: 2704, takeProfit: 2712 }),
          { status: 200 }
        );
      }
      if (url.endsWith('/v1/accounts/acc-xm-demo-31005566/positions/55001') && method === 'DELETE') {
        return new Response(
          JSON.stringify({
            ticket: 55001,
            volume: 0.02,
            closed: true,
            closePrice: 2704.1,
            dealTicket: 7711,
            profit: 8.0,
            remainderTicket: 55002,
          }),
          { status: 200 }
        );
      }
      if (url.endsWith('/v1/accounts/acc-xm-demo-31005566/positions/55002') && method === 'DELETE') {
        return new Response(
          JSON.stringify({
            ticket: 55002,
            volume: 0.04,
            closed: true,
            closePrice: 2708.2,
            dealTicket: 7712,
            profit: 32.4,
          }),
          { status: 200 }
        );
      }
      if (url.endsWith('/v1/accounts/acc-xm-demo-31005566/positions/close-all') && method === 'POST') {
        return new Response(
          JSON.stringify({
            results: [
              { ticket: 55002, status: 'ok', closed: true, closePrice: 2708.2, profit: 32.4 },
              { ticket: 55003, status: 'failed', code: 'TRADE_UNCONFIRMED', outcome: 'unknown', reason: 'timeout' },
            ],
            summary: { requested: 2, ok: 1, failed: 1 },
          }),
          { status: 200 }
        );
      }
      if (url.endsWith('/v1/accounts/acc-xm-demo-31005566') && method === 'GET') {
        return new Response(
          JSON.stringify({
            id: 'acc-xm-demo-31005566',
            accountNumber: '31005566',
            isDemo: true,
            status: 'connected',
            account: { balance: 1040.4, equity: 1042.0 },
            positions: [],
            orders: [],
          }),
          { status: 200 }
        );
      }
      if (url.endsWith('/v1/accounts/acc-xm-demo-31005566/orders') && method === 'POST') {
        return new Response(
          JSON.stringify({ error: { code: 'BROKER_REJECTED', message: 'INVALID_STOPS' } }),
          { status: 422 }
        );
      }
      return new Response('{}', { status: 404 });
    };

    const opts = { apiKey: 'tk_test', accountId: 'acc-xm-demo-31005566', fetchFn: mockFetch };
    const user = createXmDemoUser({ tickerAllAccountId: 'acc-xm-demo-31005566' });
    const trade: TradeLogEntry = {
      id: 'trd-mod-1',
      signalId: 'sig-mod-1',
      orderId: 'ord-mod-1',
      dateLusaka: '2026-12-07',
      timeLusaka: '12:00:00',
      timestamp: '2026-12-07T10:00:00.000Z',
      session: 'LONDON_SESSION',
      symbol: 'XAUUSD',
      side: 'BUY',
      entry: 2700,
      stop: 2695,
      tp1: 2704,
      tp2: 2708,
      tp3: 2712,
      target: 2712,
      rrRatio: 2.4,
      lots: 0.06,
      riskDollars: 30,
      status: 'OPEN',
      exitPrice: null,
      pnlDollars: null,
      notes: 'Open',
    };
    user.tradeLog = [trade];
    user.tradeOrders = [
      {
        id: 'ord-mod-1',
        signalId: 'sig-mod-1',
        idempotencyKey: 'usr-xm-demo:sig-mod-1',
        timestamp: '2026-12-07T10:00:00.000Z',
        lusakaTime: '12:00:00',
        symbol: 'XAUUSD',
        side: 'BUY',
        requestedEntry: 2700,
        actualFillPrice: 2700,
        lots: 0.06,
        stop: 2695,
        tp1: 2704,
        tp2: 2708,
        tp3: 2712,
        status: 'FILLED',
        brokerOrderId: '55001',
        brokerTicket: 55001,
        tickerAllAccountId: 'acc-xm-demo-31005566',
        environment: 'DEMO',
        adapterUsed: 'TICKERALL_API',
        errorMessage: null,
      },
    ];

    const modRes = await modifyOpenPositionViaTickerAll({
      user,
      trade,
      stopLoss: 2704,
      takeProfit: 2712,
      opts,
    });
    assert.equal(modRes.ok, true);

    // Partial close updates ticket cleanly to remainderTicket 55002
    const partialRes = await closeSinglePositionViaTickerAll({ user, trade, volume: 0.02, opts });
    assert.equal(partialRes.ok, true);
    assert.equal(partialRes.result?.remainderTicket, 55002);
    assert.equal(user.tradeOrders[0].brokerTicket, 55002);

    // Full close now closes remainderTicket 55002
    const fullRes = await closeSinglePositionViaTickerAll({ user, trade, opts });
    assert.equal(fullRes.ok, true);

    // Close-all partially failing reports ok=false with exact counts and refreshes real broker balance
    const closeAllRes = await closeAllPositionsSafely({
      user,
      confirm: true,
      latestMarketPrice: 2708,
      tickerAllOptions: opts,
    });
    assert.equal(closeAllRes.ok, false);
    assert.equal(closeAllRes.closedCount, 1);
    assert.equal(closeAllRes.failedCount, 1);
    assert.equal(user.balance, 1040.4);

    // Every mutating call had Idempotency-Key
    const mutating = calls.filter((c) => ['POST', 'PATCH', 'DELETE'].includes(c.method));
    assert.ok(mutating.length >= 4);
    for (const m of mutating) {
      assert.ok(m.idemp && m.idemp.length > 0, `${m.method} ${m.url} must include Idempotency-Key`);
    }

    // BROKER_REJECTED 422 returns REJECTED cleanly with errorCode
    const rejOrd = await executeTradeViaTickerAllAdapter({
      user,
      signal: makeSignal('sig-bad-stops', 'BUY'),
      latestMarketPrice: 2700,
      feedConnected: true,
      isWeekend: false,
      nowMs: 1796637625000,
      tickerAllOptions: opts,
    });
    assert.equal(rejOrd.status, 'REJECTED');
    assert.equal(rejOrd.errorCode, 'BROKER_REJECTED');
  });

  // 7. Single XM Demo Account Lock Enforcement (TICKERALL_XM_DEMO_ACCOUNT isolation)
  await runTest('7. Phase 1 XM Demo account isolation blocks non-matching MT5 accounts', async () => {
    const otherAccountUser = createXmDemoUser({ mt5Login: '99887766' });
    const rejectedOrd = await executeTradeViaTickerAllAdapter({
      user: otherAccountUser,
      signal: makeSignal('sig-other-acct', 'BUY'),
      latestMarketPrice: 2700,
      feedConnected: true,
      isWeekend: false,
      nowMs: 1796637630000,
      tickerAllOptions: {
        apiKey: 'tk_test',
        xmDemoOnlyAccount: '31005566',
      },
    });
    assert.equal(rejectedOrd.status, 'REJECTED');
    assert.match(rejectedOrd.errorMessage ?? '', /XM Demo account #31005566/);
  });

  console.log(`\nTickerAll Execution Tests Summary: ${passed} passed, ${failed} failed`);
  if (failed > 0) process.exit(1);
}

void runTests();
