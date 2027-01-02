import { defineConfig } from 'drizzle-kit';
import * as dotenv from 'dotenv';

dotenv.config();

const databaseUrl = (process.env['DATABASE_URL'] || '').trim();
const isRailway = Boolean(
  process.env['RAILWAY_ENVIRONMENT'] ||
    process.env['RAILWAY_PROJECT_ID'] ||
    process.env['RAILWAY_SERVICE_ID']
);

let dbCredentials:
  | { url: string }
  | { host: string; database: string; user: string; password?: string; ssl: false };

if (databaseUrl) {
  dbCredentials = { url: databaseUrl };
} else if (
  !isRailway &&
  (process.env['SQL_HOST'] || '').trim().startsWith('/app/cloudsql/') &&
  (process.env['SQL_DB_NAME'] || '').trim() &&
  (process.env['SQL_ADMIN_USER'] || '').trim()
) {
  dbCredentials = {
    host: (process.env['SQL_HOST'] || '').trim(),
    database: (process.env['SQL_DB_NAME'] || '').trim(),
    user: (process.env['SQL_ADMIN_USER'] || '').trim(),
    password: process.env['SQL_ADMIN_PASSWORD'] || undefined,
    ssl: false,
  };
} else {
  throw new Error('DATABASE_URL missing');
}

export default defineConfig({
  schema: './src/db/schema.ts',
  out: './drizzle',
  dialect: 'postgresql',
  schemaFilter: ['public'],
  dbCredentials,
  verbose: true,
});
