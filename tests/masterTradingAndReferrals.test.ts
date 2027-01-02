import assert from 'node:assert/strict';
import test from 'node:test';
import {
  TickerAllApiError,
  createTickerAllCopySet,
  executeMasterGoldOrder,
  validateStrictMasterGoldSymbol,
} from '../server/tickerAllExecution.ts';
import {
  buildDynamicPlans,
  calculateReferralBonusAmount,
  escapeCsvCell,
  normalizeReferralCode,
} from '../src/db/subscriptions.ts';
import type { SubAdminSettings } from '../src/types/subscription.ts';

test('strict GOLD symbol validation accepts GOLD and rejects XAUUSD', () => {
  assert.equal(validateStrictMasterGoldSymbol('GOLD'), 'GOLD');
  assert.equal(validateStrictMasterGoldSymbol('gold'), 'GOLD');

  assert.throws(
    () => validateStrictMasterGoldSymbol('XAUUSD'),
    (err: unknown) => err instanceof TickerAllApiError && err.code === 'SYMBOL_MISMATCH'
  );
  assert.throws(
    () => validateStrictMasterGoldSymbol('XAUUSDm'),
    (err: unknown) => err instanceof TickerAllApiError && err.code === 'SYMBOL_MISMATCH'
  );
  assert.throws(
    () => validateStrictMasterGoldSymbol(''),
    (err: unknown) => err instanceof TickerAllApiError && err.code === 'SYMBOL_MISMATCH'
  );
});

test('executeMasterGoldOrder blocks disabled, disconnected, XAUUSD, and locked LIVE execution', async () => {
  const base = {
    accountId: 'acc-master-1',
    accountMode: 'DEMO' as const,
    masterTradingEnabled: true,
    liveTradingActivated: false,
    connectionStatus: 'CONNECTED',
    symbol: 'GOLD',
    side: 'BUY' as const,
    volume: 0.01,
    idempotencyKey: 'test-idem-1',
    opts: { apiKey: 'test-key' },
  };

  await assert.rejects(
    () => executeMasterGoldOrder({ ...base, masterTradingEnabled: false }),
    (err: unknown) => err instanceof TickerAllApiError && err.code === 'TRADING_DISABLED'
  );

  await assert.rejects(
    () => executeMasterGoldOrder({ ...base, connectionStatus: 'DISCONNECTED' }),
    (err: unknown) => err instanceof TickerAllApiError && err.code === 'MASTER_DISCONNECTED'
  );

  await assert.rejects(
    () => executeMasterGoldOrder({ ...base, symbol: 'XAUUSD' }),
    (err: unknown) => err instanceof TickerAllApiError && err.code === 'SYMBOL_MISMATCH'
  );

  await assert.rejects(
    () =>
      executeMasterGoldOrder({
        ...base,
        accountMode: 'LIVE',
        liveTradingActivated: false,
        opts: { apiKey: 'test-key', allowLiveExecution: true },
      }),
    (err: unknown) => err instanceof TickerAllApiError && err.code === 'LIVE_TRADING_LOCKED'
  );

  await assert.rejects(
    () =>
      executeMasterGoldOrder({
        ...base,
        accountMode: 'LIVE',
        liveTradingActivated: true,
        opts: { apiKey: 'test-key', allowLiveExecution: false },
      }),
    (err: unknown) => err instanceof TickerAllApiError && err.code === 'LIVE_TRADING_LOCKED'
  );
});

test('executeMasterGoldOrder sends official /v1/accounts/:id/orders payload with GOLD and Idempotency-Key', async () => {
  let capturedUrl = '';
  let capturedIdem = '';
  let capturedBody: Record<string, unknown> = {};

  const mockFetch: typeof fetch = async (input, init) => {
    capturedUrl = String(input);
    const hdrs = new Headers(init?.headers);
    capturedIdem = hdrs.get('Idempotency-Key') || '';
    capturedBody = JSON.parse(String(init?.body || '{}')) as Record<string, unknown>;
    return new Response(
      JSON.stringify({
        ticket: 991122,
        symbol: 'GOLD',
        side: 'BUY',
        type: 'market',
        volume: 0.02,
        price: 2905.5,
        status: 'filled',
      }),
      { status: 200, headers: { 'Content-Type': 'application/json' } }
    );
  };

  const res = await executeMasterGoldOrder({
    accountId: 'xm-master-9',
    accountMode: 'DEMO',
    masterTradingEnabled: true,
    liveTradingActivated: false,
    connectionStatus: 'CONNECTED',
    symbol: 'GOLD',
    side: 'BUY',
    volume: 0.02,
    stopLoss: 2898.0,
    takeProfit: 2920.0,
    idempotencyKey: 'sig-123:GOLD:BUY',
    opts: { apiKey: 'secret-test', fetchFn: mockFetch },
  });

  assert.equal(res.ticket, 991122);
  assert.ok(capturedUrl.endsWith('/v1/accounts/xm-master-9/orders'));
  assert.equal(capturedIdem, 'sig-123:GOLD:BUY');
  assert.equal(capturedBody.symbol, 'GOLD');
  assert.equal(capturedBody.side, 'BUY');
  assert.equal(capturedBody.volume, 0.02);
});

test('createTickerAllCopySet sends per-follower symbolOverrides mapping GOLD -> XAUUSD', async () => {
  let capturedUrl = '';
  let capturedBody: Record<string, unknown> = {};

  const mockFetch: typeof fetch = async (input, init) => {
    capturedUrl = String(input);
    capturedBody = JSON.parse(String(init?.body || '{}')) as Record<string, unknown>;
    return new Response(JSON.stringify({ id: 'set-1', state: 'armed' }), {
      status: 200,
      headers: { 'Content-Type': 'application/json' },
    });
  };

  const set = await createTickerAllCopySet(
    {
      name: 'XM Followers',
      masterAccountId: 'xm-master-9',
      followers: [
        {
          followerAccountId: 'follower-42',
          sizingMethod: 'multiplier',
          multiplier: 1,
          symbolOverrides: { GOLD: 'XAUUSD' },
        },
      ],
    },
    { apiKey: 'secret-test', fetchFn: mockFetch }
  );

  assert.equal(set.id, 'set-1');
  assert.ok(capturedUrl.endsWith('/v1/copy/sets'));
  const followers = capturedBody.followers as Array<{ symbolOverrides?: Record<string, string> }>;
  assert.equal(followers[0].symbolOverrides?.GOLD, 'XAUUSD');
});

test('one-tier referral bonus math handles PERCENTAGE, FIXED, and zero/negative safely', () => {
  assert.equal(
    calculateReferralBonusAmount({ bonusType: 'PERCENTAGE', bonusValue: 10, qualifyingAmount: 300 }),
    30
  );
  assert.equal(
    calculateReferralBonusAmount({ bonusType: 'FIXED', bonusValue: 50, qualifyingAmount: 500 }),
    50
  );
  assert.equal(
    calculateReferralBonusAmount({ bonusType: 'PERCENTAGE', bonusValue: 0, qualifyingAmount: 500 }),
    0
  );
  assert.equal(
    calculateReferralBonusAmount({ bonusType: 'FIXED', bonusValue: 25, qualifyingAmount: 0 }),
    0
  );
});

test('CSV export cell escaping protects against spreadsheet formula injection', () => {
  assert.equal(escapeCsvCell('=CMD("calc")'), `"'=CMD(""calc"")"`);
  assert.equal(escapeCsvCell('+123'), `"'+123"`);
  assert.equal(escapeCsvCell('-99'), `"'-99"`);
  assert.equal(escapeCsvCell('@evil'), `"'@evil"`);
  assert.equal(escapeCsvCell('normal "text"'), `"normal ""text"""`);
});

test('normalizeReferralCode sanitizes input and buildDynamicPlans honors 72h trial & custom pricing', () => {
  assert.equal(normalizeReferralCode(' gold-ab12!@# '), 'GOLD-AB12');
  const settings: SubAdminSettings = {
    mtnNumber: '',
    mtnName: '',
    airtelNumber: '',
    airtelName: '',
    zamtelNumber: '',
    zamtelName: '',
    binanceUid: '',
    binanceUsdtAddress: '',
    binanceUsdtNetwork: 'TRC20',
    adminWhatsappNumber: '',
    paymentInstructions: '',
    telegramChannelLink: '',
    premiumPriceZmw: 350,
    premiumPriceUsd: 18,
    premiumDurationDays: 30,
    autoPriceZmw: 600,
    autoPriceUsd: 30,
    autoDurationDays: 30,
    trialDurationHours: 72,
    telegramAutoRevoke: true,
    referralEnabled: true,
    referralBonusType: 'PERCENTAGE',
    referralBonusValue: 10,
    referralBonusCurrency: 'ZMW',
    referralEligiblePlans: ['PREMIUM', 'AUTO_TRADING'],
    referralRecurring: false,
    referralMinPayment: 100,
    referralRequireApproval: true,
    updatedAt: '',
    updatedBy: '',
  };
  const plans = buildDynamicPlans(settings);
  assert.equal(plans.FREE_TRIAL.durationHours, 72);
  assert.equal(plans.PREMIUM.priceDisplay, 'K350 / $18');
  assert.equal(plans.AUTO_TRADING.priceDisplay, 'K600 / $30');
});
