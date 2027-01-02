import { drizzle, type NodePgDatabase } from 'drizzle-orm/node-postgres';
import { Pool, type PoolConfig } from 'pg';
import * as schema from './schema.ts';

declare global {
  var _postgresPool: Pool | undefined;
  var _postgresDb: NodePgDatabase<typeof schema> | undefined;
  var _postgresConfigMeta: { host: string; database: string; sslEnabled: boolean } | undefined;
  var _postgresSchemaReady: boolean | undefined;
  var _postgresSchemaPromise: Promise<void> | undefined;
}

export interface DbConnectionMeta {
  host: string;
  database: string;
  sslEnabled: boolean;
}

function isRailwayEnvironment(): boolean {
  return Boolean(
    process.env.RAILWAY_ENVIRONMENT ||
      process.env.RAILWAY_PROJECT_ID ||
      process.env.RAILWAY_SERVICE_ID
  );
}

function isInternalHost(hostname: string): boolean {
  const h = hostname.trim().toLowerCase();
  return (
    h.endsWith('.railway.internal') ||
    h.endsWith('.internal') ||
    h === 'localhost' ||
    h === '127.0.0.1' ||
    h === '::1' ||
    h.startsWith('/')
  );
}

export function parseDatabaseUrlConfig(rawUrl: string): {
  poolConfig: PoolConfig;
  meta: DbConnectionMeta;
} {
  let parsed: URL;
  try {
    parsed = new URL(rawUrl);
  } catch {
    throw new Error('DATABASE_URL is invalid (failed to parse connection URL).');
  }

  if (parsed.protocol !== 'postgres:' && parsed.protocol !== 'postgresql:') {
    throw new Error('DATABASE_URL must start with postgresql:// or postgres://.');
  }

  const hostname = parsed.hostname;
  if (!hostname) {
    throw new Error('DATABASE_URL is missing a hostname.');
  }

  const port = parsed.port ? Number(parsed.port) : 5432;
  if (!Number.isInteger(port) || port <= 0 || port > 65535) {
    throw new Error('DATABASE_URL contains an invalid port number.');
  }

  const database = decodeURIComponent(parsed.pathname.replace(/^\/+/, '')) || 'postgres';
  const user = decodeURIComponent(parsed.username || '');
  const password = decodeURIComponent(parsed.password || '');

  const sslModeParam = (parsed.searchParams.get('sslmode') || '').trim().toLowerCase();
  const envSslMode = (process.env.PGSSLMODE || '').trim().toLowerCase();
  const effectiveSslMode = sslModeParam || envSslMode;

  let ssl: PoolConfig['ssl'];
  let sslEnabled = false;

  if (effectiveSslMode === 'disable') {
    ssl = false;
    sslEnabled = false;
  } else if (
    effectiveSslMode === 'require' ||
    effectiveSslMode === 'verify-ca' ||
    effectiveSslMode === 'verify-full' ||
    effectiveSslMode === 'no-verify'
  ) {
    ssl = effectiveSslMode === 'verify-full' ? true : { rejectUnauthorized: false };
    sslEnabled = true;
  } else if (isInternalHost(hostname)) {
    // Railway internal network (e.g. postgres.railway.internal) does not use SSL.
    ssl = false;
    sslEnabled = false;
  } else {
    // Public Railway proxy / external Postgres URLs support TLS.
    ssl = { rejectUnauthorized: false };
    sslEnabled = true;
  }

  return {
    poolConfig: {
      host: hostname,
      port,
      user: user || undefined,
      password: password || undefined,
      database,
      ssl,
      max: 10,
      connectionTimeoutMillis: 15000,
    },
    meta: { host: hostname, database, sslEnabled },
  };
}

function resolvePoolConfig(): { poolConfig: PoolConfig; meta: DbConnectionMeta } {
  const databaseUrl = (process.env.DATABASE_URL || '').trim();
  if (databaseUrl) {
    return parseDatabaseUrlConfig(databaseUrl);
  }

  // Strictly forbid any fallback in Railway production (no localhost, 127.0.0.1, PGHOST, or Cloud SQL).
  if (isRailwayEnvironment()) {
    console.error('[sub-db] DATABASE_URL missing');
    throw new Error('DATABASE_URL missing');
  }

  // AI Studio preview sandbox only (both dev & shared preview run on Cloud Run with /app/cloudsql/ socket).
  const previewSocketHost = (process.env.SQL_HOST || '').trim();
  const previewUser = (process.env.SQL_USER || '').trim();
  const previewPassword = process.env.SQL_PASSWORD || '';
  const previewDbName = (process.env.SQL_DB_NAME || '').trim();

  if (previewSocketHost.startsWith('/app/cloudsql/') && previewUser && previewDbName) {
    return {
      poolConfig: {
        host: previewSocketHost,
        user: previewUser,
        password: previewPassword,
        database: previewDbName,
        ssl: false,
        max: 10,
        connectionTimeoutMillis: 15000,
      },
      meta: { host: previewSocketHost, database: previewDbName, sslEnabled: false },
    };
  }

  console.error('[sub-db] DATABASE_URL missing');
  throw new Error('DATABASE_URL missing');
}

export function getDbMeta(): DbConnectionMeta | null {
  if (global._postgresConfigMeta) return global._postgresConfigMeta;
  return null;
}

export function getPool(): Pool {
  if (!global._postgresPool) {
    const { poolConfig, meta } = resolvePoolConfig();
    global._postgresConfigMeta = meta;
    global._postgresPool = new Pool(poolConfig);

    global._postgresPool.on('error', (err) => {
      console.error('[sub-db] Unexpected error on idle PostgreSQL pool client:', err.message);
    });
  }
  return global._postgresPool;
}

export function getDb(): NodePgDatabase<typeof schema> {
  if (!global._postgresDb) {
    global._postgresDb = drizzle(getPool(), { schema });
  }
  return global._postgresDb;
}

// Lazy proxy so importing `db` never initializes a pool with empty/localhost defaults before env checks.
export const db = new Proxy({} as NodePgDatabase<typeof schema>, {
  get(_target, prop, receiver) {
    const instance = getDb();
    const value = Reflect.get(instance, prop, receiver);
    return typeof value === 'function' ? value.bind(instance) : value;
  },
});

const DEFAULT_PAYMENT_INSTRUCTIONS =
  'Send the exact amount for your chosen plan and share your payment reference or proof of payment with Admin WhatsApp for confirmation and activation.';

const REQUIRED_TABLES = [
  'sub_users',
  'sub_trial_registry',
  'sub_sessions',
  'sub_settings',
  'sub_mt5_accounts',
  'sub_payments',
  'sub_referrals',
  'xm_master_config',
  'trading_activity_logs',
  'system_logs',
] as const;

const REQUIRED_COLUMNS: Array<{ table: string; column: string; ddl: string }> = [
  // sub_users upgrades
  { table: 'sub_users', column: 'referral_code', ddl: 'ALTER TABLE sub_users ADD COLUMN IF NOT EXISTS referral_code TEXT UNIQUE' },
  { table: 'sub_users', column: 'referred_by_user_id', ddl: 'ALTER TABLE sub_users ADD COLUMN IF NOT EXISTS referred_by_user_id INTEGER' },
  { table: 'sub_users', column: 'suspended_reason', ddl: "ALTER TABLE sub_users ADD COLUMN IF NOT EXISTS suspended_reason TEXT NOT NULL DEFAULT ''" },
  // sub_settings upgrades
  { table: 'sub_settings', column: 'premium_price_zmw', ddl: 'ALTER TABLE sub_settings ADD COLUMN IF NOT EXISTS premium_price_zmw NUMERIC(12,2) NOT NULL DEFAULT 300' },
  { table: 'sub_settings', column: 'premium_price_usd', ddl: 'ALTER TABLE sub_settings ADD COLUMN IF NOT EXISTS premium_price_usd NUMERIC(12,2) NOT NULL DEFAULT 15' },
  { table: 'sub_settings', column: 'premium_duration_days', ddl: 'ALTER TABLE sub_settings ADD COLUMN IF NOT EXISTS premium_duration_days INTEGER NOT NULL DEFAULT 30' },
  { table: 'sub_settings', column: 'auto_price_zmw', ddl: 'ALTER TABLE sub_settings ADD COLUMN IF NOT EXISTS auto_price_zmw NUMERIC(12,2) NOT NULL DEFAULT 500' },
  { table: 'sub_settings', column: 'auto_price_usd', ddl: 'ALTER TABLE sub_settings ADD COLUMN IF NOT EXISTS auto_price_usd NUMERIC(12,2) NOT NULL DEFAULT 25' },
  { table: 'sub_settings', column: 'auto_duration_days', ddl: 'ALTER TABLE sub_settings ADD COLUMN IF NOT EXISTS auto_duration_days INTEGER NOT NULL DEFAULT 30' },
  { table: 'sub_settings', column: 'trial_duration_hours', ddl: 'ALTER TABLE sub_settings ADD COLUMN IF NOT EXISTS trial_duration_hours INTEGER NOT NULL DEFAULT 72' },
  { table: 'sub_settings', column: 'telegram_auto_revoke', ddl: 'ALTER TABLE sub_settings ADD COLUMN IF NOT EXISTS telegram_auto_revoke BOOLEAN NOT NULL DEFAULT true' },
  { table: 'sub_settings', column: 'referral_enabled', ddl: 'ALTER TABLE sub_settings ADD COLUMN IF NOT EXISTS referral_enabled BOOLEAN NOT NULL DEFAULT false' },
  { table: 'sub_settings', column: 'referral_bonus_type', ddl: "ALTER TABLE sub_settings ADD COLUMN IF NOT EXISTS referral_bonus_type TEXT NOT NULL DEFAULT 'PERCENTAGE'" },
  { table: 'sub_settings', column: 'referral_bonus_value', ddl: 'ALTER TABLE sub_settings ADD COLUMN IF NOT EXISTS referral_bonus_value NUMERIC(12,2) NOT NULL DEFAULT 0' },
  { table: 'sub_settings', column: 'referral_bonus_currency', ddl: "ALTER TABLE sub_settings ADD COLUMN IF NOT EXISTS referral_bonus_currency TEXT NOT NULL DEFAULT 'ZMW'" },
  { table: 'sub_settings', column: 'referral_eligible_plans', ddl: "ALTER TABLE sub_settings ADD COLUMN IF NOT EXISTS referral_eligible_plans TEXT NOT NULL DEFAULT 'PREMIUM,AUTO_TRADING'" },
  { table: 'sub_settings', column: 'referral_recurring', ddl: 'ALTER TABLE sub_settings ADD COLUMN IF NOT EXISTS referral_recurring BOOLEAN NOT NULL DEFAULT false' },
  { table: 'sub_settings', column: 'referral_min_payment', ddl: 'ALTER TABLE sub_settings ADD COLUMN IF NOT EXISTS referral_min_payment NUMERIC(12,2) NOT NULL DEFAULT 0' },
  { table: 'sub_settings', column: 'referral_require_approval', ddl: 'ALTER TABLE sub_settings ADD COLUMN IF NOT EXISTS referral_require_approval BOOLEAN NOT NULL DEFAULT true' },
  // sub_mt5_accounts upgrades
  { table: 'sub_mt5_accounts', column: 'account_type', ddl: "ALTER TABLE sub_mt5_accounts ADD COLUMN IF NOT EXISTS account_type TEXT NOT NULL DEFAULT 'Demo'" },
  { table: 'sub_mt5_accounts', column: 'follower_symbol_override', ddl: "ALTER TABLE sub_mt5_accounts ADD COLUMN IF NOT EXISTS follower_symbol_override TEXT NOT NULL DEFAULT ''" },
  { table: 'sub_mt5_accounts', column: 'verified_at', ddl: 'ALTER TABLE sub_mt5_accounts ADD COLUMN IF NOT EXISTS verified_at TIMESTAMPTZ' },
];

/**
 * Idempotently creates all required tables and upgrades missing columns
 * so registration, referrals, payments, and XM Master trading work immediately
 * on both empty and existing Railway PostgreSQL databases.
 */
export async function ensureSubDatabaseSchema(): Promise<void> {
  if (global._postgresSchemaReady) return;
  if (global._postgresSchemaPromise) return global._postgresSchemaPromise;

  global._postgresSchemaPromise = (async () => {
    const pool = getPool();

    const existingRes = await pool.query<{ table_name: string }>(
      `
        SELECT table_name
        FROM information_schema.tables
        WHERE table_schema = 'public'
          AND table_name = ANY($1::text[]);
      `,
      [REQUIRED_TABLES]
    );
    const existingSet = new Set(existingRes.rows.map((r) => r.table_name));
    const missingTables = REQUIRED_TABLES.filter((t) => !existingSet.has(t));

    if (missingTables.length > 0) {
      console.log(
        `[sub-db] Creating missing PostgreSQL tables: ${missingTables.join(', ')}`
      );

      await pool.query(`
        CREATE TABLE IF NOT EXISTS sub_users (
          id SERIAL PRIMARY KEY,
          full_name TEXT NOT NULL,
          email TEXT NOT NULL UNIQUE,
          phone TEXT NOT NULL UNIQUE,
          password_hash TEXT NOT NULL,
          role TEXT NOT NULL DEFAULT 'user',
          plan TEXT NOT NULL DEFAULT 'FREE_TRIAL',
          trial_used BOOLEAN NOT NULL DEFAULT true,
          subscription_expires_at TIMESTAMPTZ NOT NULL,
          is_active BOOLEAN NOT NULL DEFAULT true,
          referral_code TEXT UNIQUE,
          referred_by_user_id INTEGER,
          suspended_reason TEXT NOT NULL DEFAULT '',
          created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
          updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
        );
      `);

      await pool.query(`
        CREATE TABLE IF NOT EXISTS sub_trial_registry (
          id SERIAL PRIMARY KEY,
          email TEXT NOT NULL UNIQUE,
          phone TEXT NOT NULL UNIQUE,
          used_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
        );
      `);

      await pool.query(`
        CREATE TABLE IF NOT EXISTS sub_sessions (
          token_hash TEXT PRIMARY KEY,
          user_id INTEGER NOT NULL REFERENCES sub_users(id) ON DELETE CASCADE,
          expires_at TIMESTAMPTZ NOT NULL,
          created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
        );
      `);

      await pool.query(`
        CREATE TABLE IF NOT EXISTS sub_settings (
          id INTEGER PRIMARY KEY DEFAULT 1,
          mtn_number TEXT NOT NULL DEFAULT '',
          mtn_name TEXT NOT NULL DEFAULT '',
          airtel_number TEXT NOT NULL DEFAULT '',
          airtel_name TEXT NOT NULL DEFAULT '',
          zamtel_number TEXT NOT NULL DEFAULT '',
          zamtel_name TEXT NOT NULL DEFAULT '',
          binance_uid TEXT NOT NULL DEFAULT '',
          binance_usdt_address TEXT NOT NULL DEFAULT '',
          binance_usdt_network TEXT NOT NULL DEFAULT 'TRC20',
          admin_whatsapp_number TEXT NOT NULL DEFAULT '',
          payment_instructions TEXT NOT NULL DEFAULT '',
          telegram_channel_link TEXT NOT NULL DEFAULT '',
          premium_price_zmw NUMERIC(12,2) NOT NULL DEFAULT 300,
          premium_price_usd NUMERIC(12,2) NOT NULL DEFAULT 15,
          premium_duration_days INTEGER NOT NULL DEFAULT 30,
          auto_price_zmw NUMERIC(12,2) NOT NULL DEFAULT 500,
          auto_price_usd NUMERIC(12,2) NOT NULL DEFAULT 25,
          auto_duration_days INTEGER NOT NULL DEFAULT 30,
          trial_duration_hours INTEGER NOT NULL DEFAULT 72,
          telegram_auto_revoke BOOLEAN NOT NULL DEFAULT true,
          referral_enabled BOOLEAN NOT NULL DEFAULT false,
          referral_bonus_type TEXT NOT NULL DEFAULT 'PERCENTAGE',
          referral_bonus_value NUMERIC(12,2) NOT NULL DEFAULT 0,
          referral_bonus_currency TEXT NOT NULL DEFAULT 'ZMW',
          referral_eligible_plans TEXT NOT NULL DEFAULT 'PREMIUM,AUTO_TRADING',
          referral_recurring BOOLEAN NOT NULL DEFAULT false,
          referral_min_payment NUMERIC(12,2) NOT NULL DEFAULT 0,
          referral_require_approval BOOLEAN NOT NULL DEFAULT true,
          updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
          updated_by TEXT NOT NULL DEFAULT ''
        );
      `);

      await pool.query(`
        CREATE TABLE IF NOT EXISTS sub_mt5_accounts (
          id SERIAL PRIMARY KEY,
          user_id INTEGER NOT NULL UNIQUE REFERENCES sub_users(id) ON DELETE CASCADE,
          broker TEXT NOT NULL,
          account_type TEXT NOT NULL DEFAULT 'Demo',
          mt5_login TEXT NOT NULL,
          mt5_server TEXT NOT NULL,
          mt5_password_enc TEXT NOT NULL,
          lot_size TEXT NOT NULL,
          follower_symbol_override TEXT NOT NULL DEFAULT '',
          consent_accepted BOOLEAN NOT NULL DEFAULT false,
          consent_accepted_at TIMESTAMPTZ NOT NULL,
          status TEXT NOT NULL DEFAULT 'pending',
          verified_at TIMESTAMPTZ,
          admin_note TEXT NOT NULL DEFAULT '',
          created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
          updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
        );
      `);

      await pool.query(`
        CREATE TABLE IF NOT EXISTS sub_payments (
          id SERIAL PRIMARY KEY,
          user_id INTEGER NOT NULL REFERENCES sub_users(id) ON DELETE CASCADE,
          plan TEXT NOT NULL,
          amount NUMERIC(12,2) NOT NULL,
          currency TEXT NOT NULL DEFAULT 'ZMW',
          payment_method TEXT NOT NULL DEFAULT 'MANUAL',
          reference TEXT NOT NULL DEFAULT '',
          duration_days INTEGER NOT NULL DEFAULT 30,
          status TEXT NOT NULL DEFAULT 'PENDING',
          is_renewal BOOLEAN NOT NULL DEFAULT false,
          note TEXT NOT NULL DEFAULT '',
          confirmed_by TEXT NOT NULL DEFAULT '',
          confirmed_at TIMESTAMPTZ,
          created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
          updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
        );
      `);

      await pool.query(`
        CREATE TABLE IF NOT EXISTS sub_referrals (
          id SERIAL PRIMARY KEY,
          referrer_user_id INTEGER NOT NULL REFERENCES sub_users(id) ON DELETE CASCADE,
          referred_user_id INTEGER NOT NULL REFERENCES sub_users(id) ON DELETE CASCADE,
          payment_id INTEGER UNIQUE REFERENCES sub_payments(id) ON DELETE SET NULL,
          plan TEXT NOT NULL,
          qualifying_amount NUMERIC(12,2) NOT NULL,
          bonus_type TEXT NOT NULL,
          bonus_rate NUMERIC(12,2) NOT NULL,
          bonus_amount NUMERIC(12,2) NOT NULL,
          currency TEXT NOT NULL DEFAULT 'ZMW',
          status TEXT NOT NULL DEFAULT 'PENDING',
          admin_note TEXT NOT NULL DEFAULT '',
          approved_by TEXT NOT NULL DEFAULT '',
          approved_at TIMESTAMPTZ,
          paid_at TIMESTAMPTZ,
          created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
          updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
        );
      `);

      await pool.query(`
        CREATE TABLE IF NOT EXISTS xm_master_config (
          id INTEGER PRIMARY KEY DEFAULT 1,
          account_mode TEXT NOT NULL DEFAULT 'DEMO',
          symbol TEXT NOT NULL DEFAULT 'GOLD',
          default_lot_size TEXT NOT NULL DEFAULT '0.01',
          copy_set_id TEXT NOT NULL DEFAULT '',
          demo_server TEXT NOT NULL DEFAULT '',
          demo_account_number TEXT NOT NULL DEFAULT '',
          demo_password_enc TEXT NOT NULL DEFAULT '',
          live_server TEXT NOT NULL DEFAULT '',
          live_account_number TEXT NOT NULL DEFAULT '',
          live_password_enc TEXT NOT NULL DEFAULT '',
          master_trading_enabled BOOLEAN NOT NULL DEFAULT false,
          live_trading_activated BOOLEAN NOT NULL DEFAULT false,
          tickerall_account_id TEXT NOT NULL DEFAULT '',
          connection_status TEXT NOT NULL DEFAULT 'DISCONNECTED',
          last_balance NUMERIC(18,2),
          last_equity NUMERIC(18,2),
          last_currency TEXT NOT NULL DEFAULT 'USD',
          last_error TEXT NOT NULL DEFAULT '',
          last_connected_at TIMESTAMPTZ,
          last_checked_at TIMESTAMPTZ,
          updated_by TEXT NOT NULL DEFAULT '',
          updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
        );
      `);

      await pool.query(`
        CREATE TABLE IF NOT EXISTS trading_activity_logs (
          id SERIAL PRIMARY KEY,
          idempotency_key TEXT NOT NULL UNIQUE,
          signal_id TEXT NOT NULL DEFAULT '',
          symbol TEXT NOT NULL DEFAULT 'GOLD',
          side TEXT NOT NULL,
          account_mode TEXT NOT NULL DEFAULT 'DEMO',
          master_account_id TEXT NOT NULL DEFAULT '',
          volume NUMERIC(12,4),
          entry_price NUMERIC(14,5),
          stop_loss NUMERIC(14,5),
          take_profit NUMERIC(14,5),
          broker_ticket TEXT NOT NULL DEFAULT '',
          status TEXT NOT NULL DEFAULT 'PENDING',
          error_message TEXT NOT NULL DEFAULT '',
          response_summary TEXT NOT NULL DEFAULT '',
          created_by TEXT NOT NULL DEFAULT 'system',
          created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
        );
      `);

      await pool.query(`
        CREATE TABLE IF NOT EXISTS system_logs (
          id SERIAL PRIMARY KEY,
          category TEXT NOT NULL,
          level TEXT NOT NULL DEFAULT 'INFO',
          message TEXT NOT NULL,
          actor TEXT NOT NULL DEFAULT 'system',
          meta_json TEXT NOT NULL DEFAULT '{}',
          created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
        );
      `);

      await pool.query(`CREATE INDEX IF NOT EXISTS idx_sub_sessions_user_id ON sub_sessions(user_id);`);
      await pool.query(`CREATE INDEX IF NOT EXISTS idx_sub_payments_user_id ON sub_payments(user_id);`);
      await pool.query(`CREATE INDEX IF NOT EXISTS idx_sub_payments_status ON sub_payments(status);`);
      await pool.query(`CREATE INDEX IF NOT EXISTS idx_sub_referrals_referrer ON sub_referrals(referrer_user_id);`);
      await pool.query(`CREATE INDEX IF NOT EXISTS idx_sub_referrals_referred ON sub_referrals(referred_user_id);`);
      await pool.query(`CREATE INDEX IF NOT EXISTS idx_sub_referrals_status ON sub_referrals(status);`);
      await pool.query(`CREATE INDEX IF NOT EXISTS idx_trading_activity_created ON trading_activity_logs(created_at);`);
      await pool.query(`CREATE INDEX IF NOT EXISTS idx_system_logs_created ON system_logs(created_at);`);
      await pool.query(`CREATE INDEX IF NOT EXISTS idx_system_logs_category ON system_logs(category);`);
    }

    // Check columns first so least-privilege Cloud SQL dev user never runs unnecessary ALTER TABLE DDL.
    const existingColsRes = await pool.query<{ table_name: string; column_name: string }>(
      `
        SELECT table_name, column_name
        FROM information_schema.columns
        WHERE table_schema = 'public'
          AND table_name = ANY($1::text[]);
      `,
      [REQUIRED_TABLES]
    );
    const colSet = new Set(existingColsRes.rows.map((r) => `${r.table_name}.${r.column_name}`));
    const missingCols = REQUIRED_COLUMNS.filter((c) => !colSet.has(`${c.table}.${c.column}`));

    if (missingCols.length > 0) {
      console.log(
        `[sub-db] Adding missing PostgreSQL columns: ${missingCols.map((c) => `${c.table}.${c.column}`).join(', ')}`
      );
      for (const col of missingCols) {
        await pool.query(col.ddl);
      }
    }

    await pool.query(
      `
        INSERT INTO sub_settings (id, binance_usdt_network, payment_instructions)
        VALUES (1, 'TRC20', $1)
        ON CONFLICT (id) DO NOTHING;
      `,
      [DEFAULT_PAYMENT_INSTRUCTIONS]
    );

    await pool.query(
      `
        INSERT INTO xm_master_config (id, account_mode, symbol)
        VALUES (1, 'DEMO', 'GOLD')
        ON CONFLICT (id) DO NOTHING;
      `
    );

    global._postgresSchemaReady = true;
  })().catch((err) => {
    global._postgresSchemaPromise = undefined;
    throw err;
  });

  return global._postgresSchemaPromise;
}

/**
 * Startup initializer for server.ts: verifies connection via DATABASE_URL,
 * logs ONLY host and database name (never password or full URL), and auto-creates/upgrades tables.
 */
export async function initializeSubDatabase(): Promise<void> {
  const pool = getPool();
  const meta = getDbMeta();
  const sslLabel = meta?.sslEnabled ? 'on' : 'off';

  console.log(
    `[sub-db] Connecting to PostgreSQL (host=${meta?.host ?? 'unknown'}, db=${meta?.database ?? 'unknown'}, ssl=${sslLabel})`
  );

  await pool.query('SELECT 1');
  await ensureSubDatabaseSchema();

  console.log(
    `[sub-db] PostgreSQL ready (host=${meta?.host ?? 'unknown'}, db=${meta?.database ?? 'unknown'}, ssl=${sslLabel}) — tables verified`
  );
}
