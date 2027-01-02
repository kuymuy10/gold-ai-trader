import {
  boolean,
  index,
  integer,
  numeric,
  pgTable,
  serial,
  text,
  timestamp,
} from 'drizzle-orm/pg-core';

export const subUsers = pgTable('sub_users', {
  id: serial('id').primaryKey(),
  fullName: text('full_name').notNull(),
  email: text('email').notNull().unique(),
  phone: text('phone').notNull().unique(),
  passwordHash: text('password_hash').notNull(),
  role: text('role').notNull().default('user'), // 'user' | 'admin'
  plan: text('plan').notNull().default('FREE_TRIAL'), // 'FREE_TRIAL' | 'PREMIUM' | 'AUTO_TRADING'
  trialUsed: boolean('trial_used').notNull().default(true),
  subscriptionExpiresAt: timestamp('subscription_expires_at', { withTimezone: true }).notNull(),
  isActive: boolean('is_active').notNull().default(true),
  referralCode: text('referral_code').unique(),
  referredByUserId: integer('referred_by_user_id'),
  suspendedReason: text('suspended_reason').notNull().default(''),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
});

/**
 * Permanent registry enforcing that each email AND each phone number
 * can only ever claim the 72-hour free trial once.
 */
export const subTrialRegistry = pgTable('sub_trial_registry', {
  id: serial('id').primaryKey(),
  email: text('email').notNull().unique(),
  phone: text('phone').notNull().unique(),
  usedAt: timestamp('used_at', { withTimezone: true }).defaultNow().notNull(),
});

/**
 * Persistent server-side sessions (only SHA-256 hash of raw token is stored).
 */
export const subSessions = pgTable('sub_sessions', {
  tokenHash: text('token_hash').primaryKey(),
  userId: integer('user_id')
    .notNull()
    .references(() => subUsers.id, { onDelete: 'cascade' }),
  expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
});

/**
 * Admin-editable payment details, subscription pricing/durations,
 * Telegram channel link, and one-tier referral bonus settings (single row id = 1).
 */
export const subSettings = pgTable('sub_settings', {
  id: integer('id').primaryKey().default(1),
  mtnNumber: text('mtn_number').notNull().default(''),
  mtnName: text('mtn_name').notNull().default(''),
  airtelNumber: text('airtel_number').notNull().default(''),
  airtelName: text('airtel_name').notNull().default(''),
  zamtelNumber: text('zamtel_number').notNull().default(''),
  zamtelName: text('zamtel_name').notNull().default(''),
  binanceUid: text('binance_uid').notNull().default(''),
  binanceUsdtAddress: text('binance_usdt_address').notNull().default(''),
  binanceUsdtNetwork: text('binance_usdt_network').notNull().default('TRC20'),
  adminWhatsappNumber: text('admin_whatsapp_number').notNull().default(''),
  paymentInstructions: text('payment_instructions').notNull().default(''),
  telegramChannelLink: text('telegram_channel_link').notNull().default(''),
  premiumPriceZmw: numeric('premium_price_zmw', { precision: 12, scale: 2 }).notNull().default('300'),
  premiumPriceUsd: numeric('premium_price_usd', { precision: 12, scale: 2 }).notNull().default('15'),
  premiumDurationDays: integer('premium_duration_days').notNull().default(30),
  autoPriceZmw: numeric('auto_price_zmw', { precision: 12, scale: 2 }).notNull().default('500'),
  autoPriceUsd: numeric('auto_price_usd', { precision: 12, scale: 2 }).notNull().default('25'),
  autoDurationDays: integer('auto_duration_days').notNull().default(30),
  trialDurationHours: integer('trial_duration_hours').notNull().default(72),
  telegramAutoRevoke: boolean('telegram_auto_revoke').notNull().default(true),
  // One-tier referral bonus configuration (no hardcoded commission %)
  referralEnabled: boolean('referral_enabled').notNull().default(false),
  referralBonusType: text('referral_bonus_type').notNull().default('PERCENTAGE'), // 'PERCENTAGE' | 'FIXED'
  referralBonusValue: numeric('referral_bonus_value', { precision: 12, scale: 2 }).notNull().default('0'),
  referralBonusCurrency: text('referral_bonus_currency').notNull().default('ZMW'), // 'ZMW' | 'USD'
  referralEligiblePlans: text('referral_eligible_plans').notNull().default('PREMIUM,AUTO_TRADING'),
  referralRecurring: boolean('referral_recurring').notNull().default(false),
  referralMinPayment: numeric('referral_min_payment', { precision: 12, scale: 2 }).notNull().default('0'),
  referralRequireApproval: boolean('referral_require_approval').notNull().default(true),
  updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
  updatedBy: text('updated_by').notNull().default(''),
});

/**
 * MT5 account submissions for active AUTO_TRADING subscribers only.
 * Passwords are encrypted at rest using AES-256-GCM before storage.
 */
export const subMt5Accounts = pgTable('sub_mt5_accounts', {
  id: serial('id').primaryKey(),
  userId: integer('user_id')
    .notNull()
    .unique()
    .references(() => subUsers.id, { onDelete: 'cascade' }),
  broker: text('broker').notNull(),
  accountType: text('account_type').notNull().default('Demo'), // 'Demo' | 'Live'
  mt5Login: text('mt5_login').notNull(),
  mt5Server: text('mt5_server').notNull(),
  mt5PasswordEnc: text('mt5_password_enc').notNull(),
  lotSize: text('lot_size').notNull(),
  followerSymbolOverride: text('follower_symbol_override').notNull().default(''),
  consentAccepted: boolean('consent_accepted').notNull().default(false),
  consentAcceptedAt: timestamp('consent_accepted_at', { withTimezone: true }).notNull(),
  status: text('status').notNull().default('pending'), // 'pending' | 'connected' | 'disconnected'
  verifiedAt: timestamp('verified_at', { withTimezone: true }),
  adminNote: text('admin_note').notNull().default(''),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
});

/**
 * Subscription payment records. Access is only activated/extended on CONFIRMED payments.
 */
export const subPayments = pgTable(
  'sub_payments',
  {
    id: serial('id').primaryKey(),
    userId: integer('user_id')
      .notNull()
      .references(() => subUsers.id, { onDelete: 'cascade' }),
    plan: text('plan').notNull(), // 'PREMIUM' | 'AUTO_TRADING'
    amount: numeric('amount', { precision: 12, scale: 2 }).notNull(),
    currency: text('currency').notNull().default('ZMW'), // 'ZMW' | 'USD'
    paymentMethod: text('payment_method').notNull().default('MANUAL'), // 'MTN' | 'AIRTEL' | 'ZAMTEL' | 'BINANCE' | 'MANUAL'
    reference: text('reference').notNull().default(''),
    durationDays: integer('duration_days').notNull().default(30),
    status: text('status').notNull().default('PENDING'), // 'PENDING' | 'CONFIRMED' | 'REJECTED' | 'REFUNDED'
    isRenewal: boolean('is_renewal').notNull().default(false),
    note: text('note').notNull().default(''),
    confirmedBy: text('confirmed_by').notNull().default(''),
    confirmedAt: timestamp('confirmed_at', { withTimezone: true }),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [index('idx_sub_payments_user_id').on(t.userId), index('idx_sub_payments_status').on(t.status)]
);

/**
 * Strict one-tier referral bonus ledger.
 * Unique paymentId guarantees a payment can never generate duplicate bonuses.
 */
export const subReferrals = pgTable(
  'sub_referrals',
  {
    id: serial('id').primaryKey(),
    referrerUserId: integer('referrer_user_id')
      .notNull()
      .references(() => subUsers.id, { onDelete: 'cascade' }),
    referredUserId: integer('referred_user_id')
      .notNull()
      .references(() => subUsers.id, { onDelete: 'cascade' }),
    paymentId: integer('payment_id')
      .unique()
      .references(() => subPayments.id, { onDelete: 'set null' }),
    plan: text('plan').notNull(),
    qualifyingAmount: numeric('qualifying_amount', { precision: 12, scale: 2 }).notNull(),
    bonusType: text('bonus_type').notNull(), // 'PERCENTAGE' | 'FIXED'
    bonusRate: numeric('bonus_rate', { precision: 12, scale: 2 }).notNull(),
    bonusAmount: numeric('bonus_amount', { precision: 12, scale: 2 }).notNull(),
    currency: text('currency').notNull().default('ZMW'),
    status: text('status').notNull().default('PENDING'), // 'PENDING' | 'APPROVED' | 'REJECTED' | 'PAID'
    adminNote: text('admin_note').notNull().default(''),
    approvedBy: text('approved_by').notNull().default(''),
    approvedAt: timestamp('approved_at', { withTimezone: true }),
    paidAt: timestamp('paid_at', { withTimezone: true }),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [
    index('idx_sub_referrals_referrer').on(t.referrerUserId),
    index('idx_sub_referrals_referred').on(t.referredUserId),
    index('idx_sub_referrals_status').on(t.status),
  ]
);

/**
 * Primary XM MT5 Master Account configuration (single row id = 1).
 * Demo and Live credentials are stored separately and encrypted with AES-256-GCM.
 */
export const xmMasterConfig = pgTable('xm_master_config', {
  id: integer('id').primaryKey().default(1),
  accountMode: text('account_mode').notNull().default('DEMO'), // 'DEMO' | 'LIVE'
  symbol: text('symbol').notNull().default('GOLD'),
  defaultLotSize: text('default_lot_size').notNull().default('0.01'),
  copySetId: text('copy_set_id').notNull().default(''),
  // Separate Demo credentials
  demoServer: text('demo_server').notNull().default(''),
  demoAccountNumber: text('demo_account_number').notNull().default(''),
  demoPasswordEnc: text('demo_password_enc').notNull().default(''),
  // Separate Live credentials
  liveServer: text('live_server').notNull().default(''),
  liveAccountNumber: text('live_account_number').notNull().default(''),
  livePasswordEnc: text('live_password_enc').notNull().default(''),
  // Active runtime safety flags (must be explicitly enabled by admin)
  masterTradingEnabled: boolean('master_trading_enabled').notNull().default(false),
  liveTradingActivated: boolean('live_trading_activated').notNull().default(false),
  // Last verified TickerAll state
  tickerAllAccountId: text('tickerall_account_id').notNull().default(''),
  connectionStatus: text('connection_status').notNull().default('DISCONNECTED'), // 'CONNECTED' | 'DISCONNECTED' | 'CONNECTING' | 'AUTH_FAILED' | 'TRADING_DISABLED'
  lastBalance: numeric('last_balance', { precision: 18, scale: 2 }),
  lastEquity: numeric('last_equity', { precision: 18, scale: 2 }),
  lastCurrency: text('last_currency').notNull().default('USD'),
  lastError: text('last_error').notNull().default(''),
  lastConnectedAt: timestamp('last_connected_at', { withTimezone: true }),
  lastCheckedAt: timestamp('last_checked_at', { withTimezone: true }),
  updatedBy: text('updated_by').notNull().default(''),
  updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
});

/**
 * Audit trail of XM Master trading executions via TickerAll API.
 * Unique idempotencyKey strictly prevents duplicate orders.
 */
export const tradingActivityLogs = pgTable(
  'trading_activity_logs',
  {
    id: serial('id').primaryKey(),
    idempotencyKey: text('idempotency_key').notNull().unique(),
    signalId: text('signal_id').notNull().default(''),
    symbol: text('symbol').notNull().default('GOLD'),
    side: text('side').notNull(), // 'BUY' | 'SELL' | 'CLOSE' | 'MODIFY'
    accountMode: text('account_mode').notNull().default('DEMO'), // 'DEMO' | 'LIVE'
    masterAccountId: text('master_account_id').notNull().default(''),
    volume: numeric('volume', { precision: 12, scale: 4 }),
    entryPrice: numeric('entry_price', { precision: 14, scale: 5 }),
    stopLoss: numeric('stop_loss', { precision: 14, scale: 5 }),
    takeProfit: numeric('take_profit', { precision: 14, scale: 5 }),
    brokerTicket: text('broker_ticket').notNull().default(''),
    status: text('status').notNull().default('PENDING'), // 'PENDING' | 'SUBMITTED' | 'FILLED' | 'REJECTED' | 'CLOSED'
    errorMessage: text('error_message').notNull().default(''),
    responseSummary: text('response_summary').notNull().default(''),
    createdBy: text('created_by').notNull().default('system'),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [index('idx_trading_activity_created').on(t.createdAt)]
);

/**
 * Operational system audit logs (no secrets or passwords ever stored here).
 */
export const systemLogs = pgTable(
  'system_logs',
  {
    id: serial('id').primaryKey(),
    category: text('category').notNull(), // 'XM_MASTER' | 'TICKERALL' | 'SUBSCRIPTION' | 'PAYMENT' | 'REFERRAL' | 'TELEGRAM' | 'MT5' | 'SECURITY'
    level: text('level').notNull().default('INFO'), // 'INFO' | 'WARN' | 'ERROR'
    message: text('message').notNull(),
    actor: text('actor').notNull().default('system'),
    metaJson: text('meta_json').notNull().default('{}'),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [index('idx_system_logs_created').on(t.createdAt), index('idx_system_logs_category').on(t.category)]
);
