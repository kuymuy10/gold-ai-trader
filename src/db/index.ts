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
  'Send the exact amount for your chosen plan (Premium: K300 / $15, Auto Trading: K500 / $25) and send your proof of payment to Admin WhatsApp for activation.';

/**
 * Idempotently creates all required subscription tables and default settings row
 * so registration works immediately on a brand-new empty PostgreSQL database.
 */
const REQUIRED_TABLES = [
  'sub_users',
  'sub_trial_registry',
  'sub_sessions',
  'sub_settings',
  'sub_mt5_accounts',
] as const;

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
          updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
          updated_by TEXT NOT NULL DEFAULT ''
        );
      `);

      await pool.query(`
        CREATE TABLE IF NOT EXISTS sub_mt5_accounts (
          id SERIAL PRIMARY KEY,
          user_id INTEGER NOT NULL UNIQUE REFERENCES sub_users(id) ON DELETE CASCADE,
          broker TEXT NOT NULL,
          mt5_login TEXT NOT NULL,
          mt5_server TEXT NOT NULL,
          mt5_password_enc TEXT NOT NULL,
          lot_size TEXT NOT NULL,
          consent_accepted BOOLEAN NOT NULL DEFAULT false,
          consent_accepted_at TIMESTAMPTZ NOT NULL,
          status TEXT NOT NULL DEFAULT 'pending',
          admin_note TEXT NOT NULL DEFAULT '',
          created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
          updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
        );
      `);

      await pool.query(`
        CREATE INDEX IF NOT EXISTS idx_sub_sessions_user_id ON sub_sessions(user_id);
      `);
    }

    await pool.query(
      `
        INSERT INTO sub_settings (id, binance_usdt_network, payment_instructions)
        VALUES (1, 'TRC20', $1)
        ON CONFLICT (id) DO NOTHING;
      `,
      [DEFAULT_PAYMENT_INSTRUCTIONS]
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
 * logs ONLY host and database name (never password or full URL), and auto-creates tables.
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
