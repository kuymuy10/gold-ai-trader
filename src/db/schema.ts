import {
  boolean,
  integer,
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
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
});

/**
 * Permanent registry enforcing that each email AND each phone number
 * can only ever claim the 3-day free trial once.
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
 * Admin-editable payment details and Telegram channel link (single row id = 1).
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
  mt5Login: text('mt5_login').notNull(),
  mt5Server: text('mt5_server').notNull(),
  mt5PasswordEnc: text('mt5_password_enc').notNull(),
  lotSize: text('lot_size').notNull(),
  consentAccepted: boolean('consent_accepted').notNull().default(false),
  consentAcceptedAt: timestamp('consent_accepted_at', { withTimezone: true }).notNull(),
  status: text('status').notNull().default('pending'), // 'pending' | 'connected' | 'disconnected'
  adminNote: text('admin_note').notNull().default(''),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
});
