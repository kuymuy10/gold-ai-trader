import assert from 'node:assert/strict';
import {
  SIGNALS_ONLY_ERROR_MESSAGE,
  TickerAllApiError,
  closeAllTickerAllPositions,
  closeTickerAllPosition,
  getTickerAllAccountSnapshot,
  getTickerAllHistory,
  getTickerAllPositions,
  modifyTickerAllPosition,
  placeTickerAllMarketOrder,
  validateExecutionGate,
} from '../server/tickerAllExecution.ts';
import {
  createFreshDayLevels,
  normalizeBrokerSetup,
  type StoredUser,
} from '../server/businessStore.ts';
import { DEFAULT_STRATEGY_SETTINGS } from '../src/utils/strategyEngine.ts';
import { mergeEmaProConfig } from '../src/utils/emaStochasticPro.ts';
import type { TradeSignal } from '../src/types/connectivity.ts';

function createTestUser(): StoredUser {
  const settings = structuredClone(DEFAULT_STRATEGY_SETTINGS);
  settings.emaPro = mergeEmaProConfig({
    tradingMode: 'SIGNALS_ONLY',
    tradingRunState: 'RUNNING',
    demoOnlyMode: true,
    liveTradingAuthorized: false,
    xauusdSymbol: 'XAUUSD',
  });
  return {
    id: 'usr-test-signals-only',
    fullName: 'Signals Only Trader',
    phone: '+260970000123',
    normalizedPhone: '260970000123',
    passwordHash: 'hash',
    brokerName: 'XM',
    brokerServer: '',
    mt5Login: '',
    brokerApiKeyEnc: '',
    brokerApiKeyLast4: '',
    brokerBridgeUrl: '',
    brokerConnected: false,
    brokerSetup: normalizeBrokerSetup({}, 'XM'),
    accountType: 'Demo',
    status: 'ACTIVE',
    plan: 'monthly',
    amountKwacha: 500,
    amountUsd: 20,
    paymentMethod: 'Airtel MoMo',
    transactionId: 'TX-SO',
    screenshotDataUrl: null,
    submittedAt: '2026-12-01T00:00:00.000Z',
    approvedAt: '2026-12-01T00:05:00.000Z',
    expiresAt: '2027-01-01T00:00:00.000Z',
    feedAccess: true,
    autoTradeEnabled: false,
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
  };
}

function makeSignal(): TradeSignal {
  return {
    id: 'sig-blocked-1',
    timestamp: new Date().toISOString(),
    lusakaTime: '12:00:00',
    strategy: 'LONDON_SESSION',
    strategyModule: 'EMA_STOCHASTIC_PRO',
    action: 'BUY',
    symbol: 'XAUUSD',
    entry: 2700,
    stop: 2695,
    tp1: 2704,
    tp2: 2708,
    tp3: 2712,
    target: 2712,
    rrRatio: 2.4,
    riskDollars: 5,
    suggestedLots: 0.01,
    reason: 'Should never execute',
    conditions: [],
  };
}

async function runTests() {
  let passed = 0;
  let failed = 0;

  async function runTest(name: string, fn: () => Promise<void> | void) {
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

  await runTest('1. validateExecutionGate permanently denies automated execution', () => {
    const gate = validateExecutionGate({
      user: createTestUser(),
      signal: makeSignal(),
      latestMarketPrice: 2700,
      feedConnected: true,
      isWeekend: false,
      nowMs: Date.now(),
    });
    assert.equal(gate.allowed, false);
    assert.equal(gate.reason, SIGNALS_ONLY_ERROR_MESSAGE);
  });

  await runTest('2. Order placement, modify, close, close-all throw 403 SIGNALS_ONLY_MODE with ZERO broker requests', async () => {
    let fetchCalls = 0;
    const mockFetch: typeof fetch = async () => {
      fetchCalls += 1;
      throw new Error('Broker mutation must NEVER be called in Signals-Only mode');
    };
    const opts = { apiKey: 'tk_test', accountId: 'acc-test', fetchFn: mockFetch };

    await assert.rejects(
      () =>
        placeTickerAllMarketOrder(
          'acc-test',
          { symbol: 'XAUUSD', side: 'BUY', volume: 0.01, stopLoss: 2695, takeProfit: 2710 },
          'idemp-1',
          opts
        ),
      (err: unknown) =>
        err instanceof TickerAllApiError && err.code === 'SIGNALS_ONLY_MODE' && err.status === 403
    );

    await assert.rejects(
      () =>
        modifyTickerAllPosition(
          'acc-test',
          12345,
          { stopLoss: 2700, takeProfit: 2712 },
          'idemp-2',
          opts
        ),
      (err: unknown) =>
        err instanceof TickerAllApiError && err.code === 'SIGNALS_ONLY_MODE' && err.status === 403
    );

    await assert.rejects(
      () => closeTickerAllPosition('acc-test', 12345, { idempotencyKey: 'idemp-3' }, opts),
      (err: unknown) =>
        err instanceof TickerAllApiError && err.code === 'SIGNALS_ONLY_MODE' && err.status === 403
    );

    await assert.rejects(
      () => closeAllTickerAllPositions('acc-test', 'idemp-4', undefined, opts),
      (err: unknown) =>
        err instanceof TickerAllApiError && err.code === 'SIGNALS_ONLY_MODE' && err.status === 403
    );

    assert.equal(fetchCalls, 0, 'Zero outbound HTTP calls may occur for blocked broker execution');
  });

  await runTest('3. Read-only TickerAll account/positions/history helpers remain preserved', async () => {
    const mockFetch: typeof fetch = async (input) => {
      const url = String(input);
      if (url.endsWith('/v1/accounts/acc-ro')) {
        return new Response(
          JSON.stringify({
            id: 'acc-ro',
            broker: 'mt5',
            accountNumber: '31005566',
            isDemo: true,
            status: 'connected',
            account: { balance: 1000, equity: 1000, currency: 'USD', leverage: 500 },
            positions: [],
            orders: [],
          }),
          { status: 200 }
        );
      }
      if (url.endsWith('/v1/accounts/acc-ro/positions')) {
        return new Response(JSON.stringify({ accountId: 'acc-ro', positions: [] }), { status: 200 });
      }
      if (url.includes('/v1/accounts/acc-ro/history')) {
        return new Response(JSON.stringify({ trades: [], count: 0, limit: 10, hasMore: false }), {
          status: 200,
        });
      }
      return new Response('{}', { status: 404 });
    };
    const opts = { apiKey: 'tk_test', accountId: 'acc-ro', fetchFn: mockFetch };
    const snap = await getTickerAllAccountSnapshot('acc-ro', opts);
    assert.equal(snap.account.balance, 1000);
    const pos = await getTickerAllPositions('acc-ro', opts);
    assert.equal(pos.positions.length, 0);
    const hist = await getTickerAllHistory('acc-ro', { limit: 10 }, opts);
    assert.equal(hist.trades.length, 0);
  });

  console.log(`\nTickerAll Signals-Only Tests Summary: ${passed} passed, ${failed} failed`);
  if (failed > 0) process.exit(1);
}

void runTests();
