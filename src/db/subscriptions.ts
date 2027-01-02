import crypto from 'node:crypto';
import { and, desc, eq, ilike, or, sql } from 'drizzle-orm';
import { db, ensureSubDatabaseSchema } from './index.ts';
import {
  subMt5Accounts,
  subPayments,
  subReferrals,
  subSessions,
  subSettings,
  subTrialRegistry,
  subUsers,
} from './schema.ts';
import {
  SUB_PLANS,
  type AdminMt5UserRow,
  type AdminReferralRelationshipRow,
  type AdminSubUserAction,
  type BillingCurrency,
  type Mt5AccountType,
  type Mt5Status,
  type PaymentStatus,
  type ReferralBonusType,
  type ReferralStatus,
  type SubAdminSettings,
  type SubMt5UserSummary,
  type SubPaymentRecord,
  type SubPaymentSettingsPublic,
  type SubPlan,
  type SubPlanMeta,
  type SubReferralRecord,
  type SubRole,
  type SubUserProfile,
  type UserReferralDashboard,
} from '../types/subscription.ts';
import {
  decryptSecret,
  encryptSecret,
  hashPassword,
  verifyPassword,
} from '../../server/businessStore.ts';
import { writeSystemLog } from './xmMaster.ts';

const HOUR_MS = 60 * 60 * 1000;
const DAY_MS = 24 * HOUR_MS;
const SESSION_TTL_MS = 30 * DAY_MS;

export const SUB_SESSION_COOKIE_NAME = 'gold_sub_session';

export class SubDomainError extends Error {
  status: number;
  constructor(message: string, status = 400) {
    super(message);
    this.status = status;
  }
}

export function normalizeEmail(raw: string): string {
  return String(raw || '').trim().toLowerCase();
}

export function normalizeSubPhone(raw: string): string {
  const cleaned = String(raw || '').replace(/[^\d+]/g, '').trim();
  if (!cleaned) return '';
  return cleaned.startsWith('+')
    ? `+${cleaned.slice(1).replace(/\+/g, '')}`
    : cleaned.replace(/\+/g, '');
}

export function normalizeReferralCode(raw: string | undefined | null): string {
  return String(raw || '')
    .trim()
    .toUpperCase()
    .replace(/[^A-Z0-9-]/g, '')
    .slice(0, 32);
}

export function generateReferralCode(): string {
  const rand = crypto.randomBytes(4).toString('hex').toUpperCase();
  return `GOLD-${rand}`;
}

export function isValidEmail(email: string): boolean {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) && email.length <= 200;
}

export function isValidHttpUrl(raw: string): boolean {
  const trimmed = raw.trim();
  if (!trimmed) return true;
  try {
    const u = new URL(trimmed);
    return u.protocol === 'https:' || u.protocol === 'http:';
  } catch {
    return false;
  }
}

export function getConfiguredAdminEmail(): string {
  return normalizeEmail(process.env.ADMIN_EMAIL || '');
}

function hashSessionToken(rawToken: string): string {
  return crypto.createHash('sha256').update(rawToken).digest('hex');
}

export function escapeCsvCell(value: unknown): string {
  const raw = String(value ?? '');
  const trimmed = /^[=+\-@\t\r]/.test(raw) ? `'${raw}` : raw;
  return `"${trimmed.replace(/"/g, '""')}"`;
}

export function calculateReferralBonusAmount(params: {
  bonusType: ReferralBonusType;
  bonusValue: number;
  qualifyingAmount: number;
}): number {
  const val = Number(params.bonusValue);
  const amt = Number(params.qualifyingAmount);
  if (!Number.isFinite(val) || val <= 0 || !Number.isFinite(amt) || amt <= 0) return 0;
  if (params.bonusType === 'FIXED') {
    return Number(val.toFixed(2));
  }
  return Number(((amt * val) / 100).toFixed(2));
}

export function buildDynamicPlans(settings: SubAdminSettings): Record<SubPlan, SubPlanMeta> {
  const trialHours = Math.max(1, Number(settings.trialDurationHours) || 72);
  const trialDays = Math.max(1, Math.round(trialHours / 24));
  const premZmw = Math.max(0, Number(settings.premiumPriceZmw) || 0);
  const premUsd = Math.max(0, Number(settings.premiumPriceUsd) || 0);
  const premDays = Math.max(1, Number(settings.premiumDurationDays) || 30);
  const autoZmw = Math.max(0, Number(settings.autoPriceZmw) || 0);
  const autoUsd = Math.max(0, Number(settings.autoPriceUsd) || 0);
  const autoDays = Math.max(1, Number(settings.autoDurationDays) || 30);

  return {
    FREE_TRIAL: {
      ...SUB_PLANS.FREE_TRIAL,
      durationDays: trialDays,
      durationHours: trialHours,
      priceDisplay: `Free (${trialHours} Hours)`,
      features: [
        `${trialHours}-hour bot & live GOLD signals access`,
        'SMC, EMA & Stochastic analysis dashboard',
        'One-time per email & phone number (no auto-renewal)',
      ],
    },
    PREMIUM: {
      ...SUB_PLANS.PREMIUM,
      priceZmw: premZmw,
      priceUsd: premUsd,
      durationDays: premDays,
      priceDisplay: `K${premZmw} / $${premUsd}`,
      features: [
        `${premDays} days bot & live GOLD signals access`,
        'Private Telegram Channel access button',
        'Daily, weekly & monthly performance reports',
      ],
    },
    AUTO_TRADING: {
      ...SUB_PLANS.AUTO_TRADING,
      priceZmw: autoZmw,
      priceUsd: autoUsd,
      durationDays: autoDays,
      priceDisplay: `K${autoZmw} / $${autoUsd}`,
      features: [
        `${autoDays} days bot & live GOLD signals access`,
        'Private Telegram Channel access button',
        'MT5 follower connection submission form (Demo / Live)',
      ],
    },
  };
}

export function isSubUserRowExpired(
  row: { role: string; subscriptionExpiresAt: Date },
  nowMs = Date.now()
): boolean {
  if (row.role === 'admin') return false;
  return row.subscriptionExpiresAt.getTime() <= nowMs;
}

export function toSubUserProfile(
  row: typeof subUsers.$inferSelect,
  nowMs = Date.now()
): SubUserProfile {
  const role: SubRole = row.role === 'admin' ? 'admin' : 'user';
  const plan: SubPlan =
    row.plan === 'PREMIUM' || row.plan === 'AUTO_TRADING' ? row.plan : 'FREE_TRIAL';
  const isExpired = isSubUserRowExpired(row, nowMs);
  const accessAllowed = role === 'admin' ? true : row.isActive && !isExpired;
  const remainingMs = row.subscriptionExpiresAt.getTime() - nowMs;
  const daysLeft = role === 'admin' ? 999 : remainingMs > 0 ? Math.ceil(remainingMs / DAY_MS) : 0;
  const hoursLeft = role === 'admin' ? 9999 : remainingMs > 0 ? Math.ceil(remainingMs / HOUR_MS) : 0;
  const canAccessTelegram =
    role === 'admin' || (accessAllowed && (plan === 'PREMIUM' || plan === 'AUTO_TRADING'));
  const canAccessMt5Form = role === 'admin' || (accessAllowed && plan === 'AUTO_TRADING');

  return {
    id: row.id,
    fullName: row.fullName,
    email: row.email,
    phone: row.phone,
    role,
    plan,
    planLabel: SUB_PLANS[plan].label,
    trialUsed: row.trialUsed,
    subscriptionExpiresAt: row.subscriptionExpiresAt.toISOString(),
    isActive: row.isActive,
    isExpired,
    accessAllowed,
    daysLeft,
    hoursLeft,
    canAccessTelegram,
    canAccessMt5Form,
    referralCode: row.referralCode || null,
    referredByUserId: row.referredByUserId ?? null,
    suspendedReason: row.suspendedReason || '',
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

function toMt5Summary(row: typeof subMt5Accounts.$inferSelect): SubMt5UserSummary {
  const status: Mt5Status =
    row.status === 'connected' || row.status === 'disconnected' ? row.status : 'pending';
  const accountType: Mt5AccountType = row.accountType === 'Live' ? 'Live' : 'Demo';
  return {
    id: row.id,
    userId: row.userId,
    broker: row.broker,
    accountType,
    mt5Login: row.mt5Login,
    mt5Server: row.mt5Server,
    lotSize: row.lotSize,
    followerSymbolOverride: row.followerSymbolOverride || '',
    consentAccepted: row.consentAccepted,
    consentAcceptedAt: row.consentAcceptedAt.toISOString(),
    status,
    verifiedAt: row.verifiedAt ? row.verifiedAt.toISOString() : null,
    adminNote: row.adminNote,
    hasPassword: Boolean(row.mt5PasswordEnc),
    passwordMasked: '••••••••',
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

function toPaymentRecord(
  row: typeof subPayments.$inferSelect,
  user?: { fullName: string; email: string; phone: string }
): SubPaymentRecord {
  const plan: SubPlan = row.plan === 'AUTO_TRADING' ? 'AUTO_TRADING' : 'PREMIUM';
  const currency: BillingCurrency = row.currency === 'USD' ? 'USD' : 'ZMW';
  const status: PaymentStatus =
    row.status === 'CONFIRMED' || row.status === 'REJECTED' || row.status === 'REFUNDED'
      ? row.status
      : 'PENDING';
  return {
    id: row.id,
    userId: row.userId,
    userFullName: user?.fullName,
    userEmail: user?.email,
    userPhone: user?.phone,
    plan,
    amount: Number(row.amount),
    currency,
    paymentMethod: row.paymentMethod,
    reference: row.reference,
    durationDays: row.durationDays,
    status,
    isRenewal: row.isRenewal,
    note: row.note,
    confirmedBy: row.confirmedBy,
    confirmedAt: row.confirmedAt ? row.confirmedAt.toISOString() : null,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

function toReferralRecord(
  row: typeof subReferrals.$inferSelect,
  referrer?: { fullName: string; email: string },
  referred?: { fullName: string; email: string }
): SubReferralRecord {
  const plan: SubPlan =
    row.plan === 'AUTO_TRADING'
      ? 'AUTO_TRADING'
      : row.plan === 'PREMIUM'
        ? 'PREMIUM'
        : 'FREE_TRIAL';
  const bonusType: ReferralBonusType = row.bonusType === 'FIXED' ? 'FIXED' : 'PERCENTAGE';
  const currency: BillingCurrency = row.currency === 'USD' ? 'USD' : 'ZMW';
  const status: ReferralStatus =
    row.status === 'APPROVED' || row.status === 'REJECTED' || row.status === 'PAID'
      ? row.status
      : 'PENDING';
  return {
    id: row.id,
    referrerUserId: row.referrerUserId,
    referrerName: referrer?.fullName,
    referrerEmail: referrer?.email,
    referredUserId: row.referredUserId,
    referredName: referred?.fullName,
    referredEmail: referred?.email,
    paymentId: row.paymentId ?? null,
    plan,
    qualifyingAmount: Number(row.qualifyingAmount),
    bonusType,
    bonusRate: Number(row.bonusRate),
    bonusAmount: Number(row.bonusAmount),
    currency,
    status,
    adminNote: row.adminNote,
    approvedBy: row.approvedBy,
    approvedAt: row.approvedAt ? row.approvedAt.toISOString() : null,
    paidAt: row.paidAt ? row.paidAt.toISOString() : null,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

function wrapDbError(label: string, error: unknown): never {
  if (error instanceof SubDomainError) throw error;
  if (error instanceof Error && error.message.startsWith('DATABASE_URL')) {
    console.error(`[sub-db] ${label}: ${error.message}`);
    throw error;
  }
  console.error(`[sub-db] ${label}:`, error);
  throw new Error('Database request failed. Please try again later.', { cause: error });
}

async function ensureUserReferralCode(row: typeof subUsers.$inferSelect): Promise<string> {
  if (row.referralCode && row.referralCode.trim()) return row.referralCode;
  for (let i = 0; i < 5; i += 1) {
    const code = generateReferralCode();
    try {
      const [updated] = await db
        .update(subUsers)
        .set({ referralCode: code, updatedAt: new Date() })
        .where(eq(subUsers.id, row.id))
        .returning({ referralCode: subUsers.referralCode });
      if (updated?.referralCode) return updated.referralCode;
    } catch {
      // Retry on rare collision
    }
  }
  return `GOLD-U${row.id}`;
}

export async function createSubSession(userId: number): Promise<string> {
  try {
    const rawToken = crypto.randomBytes(32).toString('base64url');
    const tokenHash = hashSessionToken(rawToken);
    const expiresAt = new Date(Date.now() + SESSION_TTL_MS);
    await db.insert(subSessions).values({
      tokenHash,
      userId,
      expiresAt,
    });
    return rawToken;
  } catch (error) {
    wrapDbError('createSubSession', error);
  }
}

export async function deleteSubSession(rawToken: string | undefined): Promise<void> {
  if (!rawToken) return;
  try {
    const tokenHash = hashSessionToken(rawToken);
    await db.delete(subSessions).where(eq(subSessions.tokenHash, tokenHash));
  } catch (error) {
    console.error('[sub-db] deleteSubSession:', error);
  }
}

export async function getSubSessionUser(
  rawToken: string | undefined
): Promise<SubUserProfile | null> {
  if (!rawToken || rawToken.length < 16) return null;
  try {
    await ensureSubDatabaseSchema();
    const tokenHash = hashSessionToken(rawToken);
    const rows = await db
      .select({
        sessionExpiresAt: subSessions.expiresAt,
        user: subUsers,
      })
      .from(subSessions)
      .innerJoin(subUsers, eq(subSessions.userId, subUsers.id))
      .where(eq(subSessions.tokenHash, tokenHash))
      .limit(1);

    if (rows.length === 0) return null;
    const hit = rows[0];
    if (hit.sessionExpiresAt.getTime() <= Date.now()) {
      await db.delete(subSessions).where(eq(subSessions.tokenHash, tokenHash)).catch(() => undefined);
      return null;
    }

    let userRow = hit.user;
    if (!userRow.referralCode) {
      const code = await ensureUserReferralCode(userRow);
      userRow = { ...userRow, referralCode: code };
    }

    const adminEmail = getConfiguredAdminEmail();
    if (adminEmail && userRow.email === adminEmail && userRow.role !== 'admin') {
      const updated = await db
        .update(subUsers)
        .set({ role: 'admin', isActive: true, updatedAt: new Date() })
        .where(eq(subUsers.id, userRow.id))
        .returning();
      if (updated[0]) userRow = updated[0];
    }

    return toSubUserProfile(userRow);
  } catch (error) {
    wrapDbError('getSubSessionUser', error);
  }
}

export async function registerSubUser(input: {
  fullName: string;
  email: string;
  phone: string;
  password: string;
  referralCode?: string;
}): Promise<{ user: SubUserProfile; sessionToken: string }> {
  const fullName = String(input.fullName || '').trim();
  const email = normalizeEmail(input.email);
  const phone = normalizeSubPhone(input.phone);
  const password = String(input.password || '');
  const refCodeInput = normalizeReferralCode(input.referralCode);

  if (fullName.length < 2 || fullName.length > 120) {
    throw new SubDomainError('Full name must be between 2 and 120 characters.');
  }
  if (!isValidEmail(email)) {
    throw new SubDomainError('Please enter a valid email address.');
  }
  const digitCount = phone.replace(/\D/g, '').length;
  if (digitCount < 7 || digitCount > 16) {
    throw new SubDomainError('Please enter a valid phone / WhatsApp number.');
  }
  if (password.length < 6 || password.length > 128) {
    throw new SubDomainError('Password must be at least 6 characters long.');
  }

  try {
    await ensureSubDatabaseSchema();
    const settings = await getSubSettings();
    const existingUsers = await db
      .select({ id: subUsers.id, email: subUsers.email, phone: subUsers.phone })
      .from(subUsers)
      .where(or(eq(subUsers.email, email), eq(subUsers.phone, phone)))
      .limit(2);

    if (existingUsers.some((u) => u.email === email)) {
      throw new SubDomainError('An account with this email address already exists.', 409);
    }
    if (existingUsers.some((u) => u.phone === phone)) {
      throw new SubDomainError('An account with this phone / WhatsApp number already exists.', 409);
    }

    const adminEmail = getConfiguredAdminEmail();
    const isAdminAccount = Boolean(adminEmail && email === adminEmail);

    if (!isAdminAccount) {
      const usedTrials = await db
        .select({ email: subTrialRegistry.email, phone: subTrialRegistry.phone })
        .from(subTrialRegistry)
        .where(or(eq(subTrialRegistry.email, email), eq(subTrialRegistry.phone, phone)))
        .limit(2);

      if (usedTrials.length > 0) {
        throw new SubDomainError(
          'Free trial has already been used for this email or phone number. Please contact admin to subscribe.',
          409
        );
      }
    }

    // Strict one-tier referral lookup (cannot self-refer; only valid existing user code accepted)
    let referredByUserId: number | null = null;
    if (refCodeInput && !isAdminAccount) {
      const [referrer] = await db
        .select({ id: subUsers.id, email: subUsers.email, phone: subUsers.phone })
        .from(subUsers)
        .where(eq(subUsers.referralCode, refCodeInput))
        .limit(1);
      if (referrer && referrer.email !== email && referrer.phone !== phone) {
        referredByUserId = referrer.id;
      }
    }

    const now = new Date();
    const trialHours = Math.max(1, Number(settings.trialDurationHours) || 72);
    const expiresAt = isAdminAccount
      ? new Date(now.getTime() + 3650 * DAY_MS)
      : new Date(now.getTime() + trialHours * HOUR_MS);

    const passwordHash = hashPassword(password);
    const ownReferralCode = generateReferralCode();

    const created = await db.transaction(async (tx) => {
      if (!isAdminAccount) {
        await tx.insert(subTrialRegistry).values({
          email,
          phone,
          usedAt: now,
        });
      }

      const [userRow] = await tx
        .insert(subUsers)
        .values({
          fullName,
          email,
          phone,
          passwordHash,
          role: isAdminAccount ? 'admin' : 'user',
          plan: isAdminAccount ? 'AUTO_TRADING' : 'FREE_TRIAL',
          trialUsed: true,
          subscriptionExpiresAt: expiresAt,
          isActive: true,
          referralCode: ownReferralCode,
          referredByUserId,
          suspendedReason: '',
          createdAt: now,
          updatedAt: now,
        })
        .returning();

      return userRow;
    });

    await writeSystemLog({
      category: 'SUBSCRIPTION',
      level: 'INFO',
      message: `New user registered (${email}, plan=${created.plan}, referred=${Boolean(referredByUserId)})`,
      actor: email,
    });

    const sessionToken = await createSubSession(created.id);
    return { user: toSubUserProfile(created, now.getTime()), sessionToken };
  } catch (error) {
    const pgCode =
      (error as { code?: string; cause?: { code?: string } })?.code ||
      (error as { cause?: { code?: string } })?.cause?.code;
    if (pgCode === '23505') {
      throw new SubDomainError(
        'An account or free trial with that email or phone number already exists.',
        409
      );
    }
    wrapDbError('registerSubUser', error);
  }
}

export async function loginSubUser(input: {
  email: string;
  password: string;
}): Promise<{ user: SubUserProfile; sessionToken: string }> {
  const email = normalizeEmail(input.email);
  const password = String(input.password || '');

  if (!email || !password) {
    throw new SubDomainError('Email and password are required.');
  }

  try {
    await ensureSubDatabaseSchema();
    const rows = await db
      .select()
      .from(subUsers)
      .where(eq(subUsers.email, email))
      .limit(1);

    const row = rows[0];
    if (!row || !verifyPassword(password, row.passwordHash)) {
      throw new SubDomainError('Invalid email or password.', 401);
    }

    let effective = row;
    if (!effective.referralCode) {
      const code = await ensureUserReferralCode(effective);
      effective = { ...effective, referralCode: code };
    }

    const adminEmail = getConfiguredAdminEmail();
    if (adminEmail && effective.email === adminEmail && effective.role !== 'admin') {
      const updated = await db
        .update(subUsers)
        .set({ role: 'admin', isActive: true, updatedAt: new Date() })
        .where(eq(subUsers.id, effective.id))
        .returning();
      if (updated[0]) effective = updated[0];
    }

    const sessionToken = await createSubSession(effective.id);
    return { user: toSubUserProfile(effective), sessionToken };
  } catch (error) {
    wrapDbError('loginSubUser', error);
  }
}

const DEFAULT_SETTINGS: SubAdminSettings = {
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
  paymentInstructions:
    'Send the exact amount for your chosen plan and share your payment reference or proof of payment with Admin WhatsApp for confirmation and activation.',
  telegramChannelLink: '',
  premiumPriceZmw: 300,
  premiumPriceUsd: 15,
  premiumDurationDays: 30,
  autoPriceZmw: 500,
  autoPriceUsd: 25,
  autoDurationDays: 30,
  trialDurationHours: 72,
  telegramAutoRevoke: true,
  referralEnabled: false,
  referralBonusType: 'PERCENTAGE',
  referralBonusValue: 0,
  referralBonusCurrency: 'ZMW',
  referralEligiblePlans: ['PREMIUM', 'AUTO_TRADING'],
  referralRecurring: false,
  referralMinPayment: 0,
  referralRequireApproval: true,
  updatedAt: new Date(0).toISOString(),
  updatedBy: '',
};

function parseEligiblePlans(raw: string | null | undefined): SubPlan[] {
  const parts = String(raw || '')
    .split(',')
    .map((p) => p.trim().toUpperCase())
    .filter((p): p is SubPlan => p === 'PREMIUM' || p === 'AUTO_TRADING');
  return parts.length > 0 ? Array.from(new Set(parts)) : ['PREMIUM', 'AUTO_TRADING'];
}

function mapSettingsRow(row: typeof subSettings.$inferSelect): SubAdminSettings {
  return {
    mtnNumber: row.mtnNumber,
    mtnName: row.mtnName,
    airtelNumber: row.airtelNumber,
    airtelName: row.airtelName,
    zamtelNumber: row.zamtelNumber,
    zamtelName: row.zamtelName,
    binanceUid: row.binanceUid,
    binanceUsdtAddress: row.binanceUsdtAddress,
    binanceUsdtNetwork: row.binanceUsdtNetwork || 'TRC20',
    adminWhatsappNumber: row.adminWhatsappNumber,
    paymentInstructions: row.paymentInstructions,
    telegramChannelLink: row.telegramChannelLink,
    premiumPriceZmw: Number(row.premiumPriceZmw ?? 300),
    premiumPriceUsd: Number(row.premiumPriceUsd ?? 15),
    premiumDurationDays: Number(row.premiumDurationDays ?? 30),
    autoPriceZmw: Number(row.autoPriceZmw ?? 500),
    autoPriceUsd: Number(row.autoPriceUsd ?? 25),
    autoDurationDays: Number(row.autoDurationDays ?? 30),
    trialDurationHours: Number(row.trialDurationHours ?? 72),
    telegramAutoRevoke: Boolean(row.telegramAutoRevoke),
    referralEnabled: Boolean(row.referralEnabled),
    referralBonusType: row.referralBonusType === 'FIXED' ? 'FIXED' : 'PERCENTAGE',
    referralBonusValue: Number(row.referralBonusValue ?? 0),
    referralBonusCurrency: row.referralBonusCurrency === 'USD' ? 'USD' : 'ZMW',
    referralEligiblePlans: parseEligiblePlans(row.referralEligiblePlans),
    referralRecurring: Boolean(row.referralRecurring),
    referralMinPayment: Number(row.referralMinPayment ?? 0),
    referralRequireApproval: Boolean(row.referralRequireApproval),
    updatedAt: row.updatedAt.toISOString(),
    updatedBy: row.updatedBy,
  };
}

export async function getSubSettings(): Promise<SubAdminSettings> {
  try {
    await ensureSubDatabaseSchema();
    const rows = await db.select().from(subSettings).where(eq(subSettings.id, 1)).limit(1);
    if (!rows[0]) return { ...DEFAULT_SETTINGS };
    return mapSettingsRow(rows[0]);
  } catch (error) {
    wrapDbError('getSubSettings', error);
  }
}

export function stripPublicPaymentSettings(s: SubAdminSettings): SubPaymentSettingsPublic {
  return {
    mtnNumber: s.mtnNumber,
    mtnName: s.mtnName,
    airtelNumber: s.airtelNumber,
    airtelName: s.airtelName,
    zamtelNumber: s.zamtelNumber,
    zamtelName: s.zamtelName,
    binanceUid: s.binanceUid,
    binanceUsdtAddress: s.binanceUsdtAddress,
    binanceUsdtNetwork: s.binanceUsdtNetwork,
    adminWhatsappNumber: s.adminWhatsappNumber,
    paymentInstructions: s.paymentInstructions,
  };
}

export async function updateSubSettings(
  patch: Partial<SubAdminSettings>,
  updatedBy: string
): Promise<SubAdminSettings> {
  const tgLink =
    patch.telegramChannelLink !== undefined
      ? String(patch.telegramChannelLink || '').trim()
      : undefined;
  if (tgLink !== undefined && !isValidHttpUrl(tgLink)) {
    throw new SubDomainError('Telegram Channel Link must start with https:// or http://.');
  }

  const cleanStr = (val: unknown, max = 300): string =>
    typeof val === 'string' ? val.trim().slice(0, max) : '';

  const nonNegNum = (val: unknown, fallback: number, max = 1_000_000): number => {
    if (val === undefined) return fallback;
    const n = Number(val);
    if (!Number.isFinite(n) || n < 0 || n > max) {
      throw new SubDomainError('Numeric settings must be valid non-negative numbers.');
    }
    return Number(n.toFixed(2));
  };

  const posInt = (val: unknown, fallback: number, min = 1, max = 3650): number => {
    if (val === undefined) return fallback;
    const n = Math.trunc(Number(val));
    if (!Number.isFinite(n) || n < min || n > max) {
      throw new SubDomainError(`Duration must be between ${min} and ${max}.`);
    }
    return n;
  };

  try {
    const curr = await getSubSettings();
    const now = new Date();
    const bonusType: ReferralBonusType =
      patch.referralBonusType === 'FIXED'
        ? 'FIXED'
        : patch.referralBonusType === 'PERCENTAGE'
          ? 'PERCENTAGE'
          : curr.referralBonusType;
    const bonusValue = nonNegNum(
      patch.referralBonusValue,
      curr.referralBonusValue,
      bonusType === 'PERCENTAGE' ? 100 : 100_000
    );
    const eligibleArr = Array.isArray(patch.referralEligiblePlans)
      ? patch.referralEligiblePlans.filter(
          (p): p is SubPlan => p === 'PREMIUM' || p === 'AUTO_TRADING'
        )
      : curr.referralEligiblePlans;

    const next = {
      id: 1,
      mtnNumber: patch.mtnNumber !== undefined ? cleanStr(patch.mtnNumber, 80) : curr.mtnNumber,
      mtnName: patch.mtnName !== undefined ? cleanStr(patch.mtnName, 120) : curr.mtnName,
      airtelNumber:
        patch.airtelNumber !== undefined ? cleanStr(patch.airtelNumber, 80) : curr.airtelNumber,
      airtelName: patch.airtelName !== undefined ? cleanStr(patch.airtelName, 120) : curr.airtelName,
      zamtelNumber:
        patch.zamtelNumber !== undefined ? cleanStr(patch.zamtelNumber, 80) : curr.zamtelNumber,
      zamtelName: patch.zamtelName !== undefined ? cleanStr(patch.zamtelName, 120) : curr.zamtelName,
      binanceUid: patch.binanceUid !== undefined ? cleanStr(patch.binanceUid, 80) : curr.binanceUid,
      binanceUsdtAddress:
        patch.binanceUsdtAddress !== undefined
          ? cleanStr(patch.binanceUsdtAddress, 180)
          : curr.binanceUsdtAddress,
      binanceUsdtNetwork:
        patch.binanceUsdtNetwork !== undefined
          ? cleanStr(patch.binanceUsdtNetwork, 40) || 'TRC20'
          : curr.binanceUsdtNetwork,
      adminWhatsappNumber:
        patch.adminWhatsappNumber !== undefined
          ? cleanStr(patch.adminWhatsappNumber, 80)
          : curr.adminWhatsappNumber,
      paymentInstructions:
        patch.paymentInstructions !== undefined
          ? cleanStr(patch.paymentInstructions, 1500)
          : curr.paymentInstructions,
      telegramChannelLink: tgLink !== undefined ? tgLink.slice(0, 300) : curr.telegramChannelLink,
      premiumPriceZmw: nonNegNum(patch.premiumPriceZmw, curr.premiumPriceZmw).toFixed(2),
      premiumPriceUsd: nonNegNum(patch.premiumPriceUsd, curr.premiumPriceUsd).toFixed(2),
      premiumDurationDays: posInt(patch.premiumDurationDays, curr.premiumDurationDays, 1, 3650),
      autoPriceZmw: nonNegNum(patch.autoPriceZmw, curr.autoPriceZmw).toFixed(2),
      autoPriceUsd: nonNegNum(patch.autoPriceUsd, curr.autoPriceUsd).toFixed(2),
      autoDurationDays: posInt(patch.autoDurationDays, curr.autoDurationDays, 1, 3650),
      trialDurationHours: posInt(patch.trialDurationHours, curr.trialDurationHours, 1, 720),
      telegramAutoRevoke:
        patch.telegramAutoRevoke !== undefined
          ? Boolean(patch.telegramAutoRevoke)
          : curr.telegramAutoRevoke,
      referralEnabled:
        patch.referralEnabled !== undefined ? Boolean(patch.referralEnabled) : curr.referralEnabled,
      referralBonusType: bonusType,
      referralBonusValue: bonusValue.toFixed(2),
      referralBonusCurrency:
        patch.referralBonusCurrency === 'USD'
          ? 'USD'
          : patch.referralBonusCurrency === 'ZMW'
            ? 'ZMW'
            : curr.referralBonusCurrency,
      referralEligiblePlans: (eligibleArr.length > 0 ? eligibleArr : ['PREMIUM', 'AUTO_TRADING']).join(','),
      referralRecurring:
        patch.referralRecurring !== undefined
          ? Boolean(patch.referralRecurring)
          : curr.referralRecurring,
      referralMinPayment: nonNegNum(patch.referralMinPayment, curr.referralMinPayment).toFixed(2),
      referralRequireApproval:
        patch.referralRequireApproval !== undefined
          ? Boolean(patch.referralRequireApproval)
          : curr.referralRequireApproval,
      updatedAt: now,
      updatedBy: cleanStr(updatedBy || 'Admin', 120),
    };

    const [saved] = await db
      .insert(subSettings)
      .values(next)
      .onConflictDoUpdate({
        target: subSettings.id,
        set: {
          mtnNumber: next.mtnNumber,
          mtnName: next.mtnName,
          airtelNumber: next.airtelNumber,
          airtelName: next.airtelName,
          zamtelNumber: next.zamtelNumber,
          zamtelName: next.zamtelName,
          binanceUid: next.binanceUid,
          binanceUsdtAddress: next.binanceUsdtAddress,
          binanceUsdtNetwork: next.binanceUsdtNetwork,
          adminWhatsappNumber: next.adminWhatsappNumber,
          paymentInstructions: next.paymentInstructions,
          telegramChannelLink: next.telegramChannelLink,
          premiumPriceZmw: next.premiumPriceZmw,
          premiumPriceUsd: next.premiumPriceUsd,
          premiumDurationDays: next.premiumDurationDays,
          autoPriceZmw: next.autoPriceZmw,
          autoPriceUsd: next.autoPriceUsd,
          autoDurationDays: next.autoDurationDays,
          trialDurationHours: next.trialDurationHours,
          telegramAutoRevoke: next.telegramAutoRevoke,
          referralEnabled: next.referralEnabled,
          referralBonusType: next.referralBonusType,
          referralBonusValue: next.referralBonusValue,
          referralBonusCurrency: next.referralBonusCurrency,
          referralEligiblePlans: next.referralEligiblePlans,
          referralRecurring: next.referralRecurring,
          referralMinPayment: next.referralMinPayment,
          referralRequireApproval: next.referralRequireApproval,
          updatedAt: now,
          updatedBy: next.updatedBy,
        },
      })
      .returning();

    await writeSystemLog({
      category: 'SUBSCRIPTION',
      level: 'INFO',
      message: `Admin updated payment/plan/referral settings (referralEnabled=${next.referralEnabled}, bonus=${next.referralBonusType}:${next.referralBonusValue})`,
      actor: updatedBy,
    });

    return mapSettingsRow(saved);
  } catch (error) {
    wrapDbError('updateSubSettings', error);
  }
}

export async function listAllSubUsers(search?: string): Promise<SubUserProfile[]> {
  try {
    await ensureSubDatabaseSchema();
    const q = String(search || '').trim();
    const rows = q
      ? await db
          .select()
          .from(subUsers)
          .where(
            or(
              ilike(subUsers.fullName, `%${q}%`),
              ilike(subUsers.email, `%${q}%`),
              ilike(subUsers.phone, `%${q}%`),
              ilike(subUsers.referralCode, `%${q}%`)
            )
          )
          .orderBy(desc(subUsers.createdAt))
      : await db.select().from(subUsers).orderBy(desc(subUsers.createdAt));

    const nowMs = Date.now();
    return rows.map((r) => toSubUserProfile(r, nowMs));
  } catch (error) {
    wrapDbError('listAllSubUsers', error);
  }
}

export async function applyAdminSubUserAction(input: {
  userId: number;
  action: AdminSubUserAction;
  plan?: SubPlan;
  days?: number;
  reason?: string;
  actor?: string;
}): Promise<SubUserProfile> {
  if (!Number.isInteger(input.userId) || input.userId <= 0) {
    throw new SubDomainError('Invalid user ID.');
  }

  try {
    const settings = await getSubSettings();
    const [curr] = await db
      .select()
      .from(subUsers)
      .where(eq(subUsers.id, input.userId))
      .limit(1);

    if (!curr) {
      throw new SubDomainError('User not found.', 404);
    }

    const now = new Date();
    const baseMs = Math.max(now.getTime(), curr.subscriptionExpiresAt.getTime());
    const premDays = Math.max(1, Number(settings.premiumDurationDays) || 30);
    const autoDays = Math.max(1, Number(settings.autoDurationDays) || 30);
    const customDays =
      input.days && Number.isFinite(Number(input.days)) && Number(input.days) > 0
        ? Math.min(Math.trunc(Number(input.days)), 3650)
        : curr.plan === 'AUTO_TRADING'
          ? autoDays
          : premDays;

    let nextPlan = curr.plan;
    let nextActive = curr.isActive;
    let nextExpiry = curr.subscriptionExpiresAt;
    let nextSuspendedReason = curr.suspendedReason || '';

    switch (input.action) {
      case 'ACTIVATE_PREMIUM_30':
        nextPlan = 'PREMIUM';
        nextActive = true;
        nextSuspendedReason = '';
        nextExpiry = new Date(baseMs + premDays * DAY_MS);
        break;
      case 'ACTIVATE_AUTO_30':
        nextPlan = 'AUTO_TRADING';
        nextActive = true;
        nextSuspendedReason = '';
        nextExpiry = new Date(baseMs + autoDays * DAY_MS);
        break;
      case 'RENEW_30':
        if (curr.plan === 'FREE_TRIAL') {
          throw new SubDomainError(
            'Free trial cannot be renewed. Choose Activate Premium or Activate Auto Trading.'
          );
        }
        nextActive = true;
        nextSuspendedReason = '';
        nextExpiry = new Date(
          baseMs + (curr.plan === 'AUTO_TRADING' ? autoDays : premDays) * DAY_MS
        );
        break;
      case 'EXTEND':
        if (curr.plan === 'FREE_TRIAL') {
          throw new SubDomainError('Free trial cannot be extended automatically.');
        }
        nextActive = true;
        nextSuspendedReason = '';
        nextExpiry = new Date(baseMs + customDays * DAY_MS);
        break;
      case 'REACTIVATE':
        nextActive = true;
        nextSuspendedReason = '';
        if (curr.subscriptionExpiresAt.getTime() <= now.getTime()) {
          if (curr.plan === 'FREE_TRIAL') {
            throw new SubDomainError(
              'Free trial has already been used and ended. Activate Premium or Auto Trading instead.'
            );
          }
          nextExpiry = new Date(
            now.getTime() + (curr.plan === 'AUTO_TRADING' ? autoDays : premDays) * DAY_MS
          );
        }
        break;
      case 'SUSPEND':
      case 'DEACTIVATE':
        if (curr.role === 'admin') {
          throw new SubDomainError('Cannot deactivate or suspend an administrator account.');
        }
        nextActive = false;
        nextSuspendedReason = String(input.reason || (input.action === 'SUSPEND' ? 'Suspended by admin' : 'Deactivated by admin')).slice(0, 300);
        // Disable MT5 access when deactivated/suspended
        await db
          .update(subMt5Accounts)
          .set({ status: 'disconnected', adminNote: 'Auto-disconnected due to subscription suspension/deactivation', updatedAt: now })
          .where(eq(subMt5Accounts.userId, curr.id));
        break;
      case 'SET_PLAN':
        if (input.plan === 'FREE_TRIAL') {
          throw new SubDomainError('Free trial can only be used once upon initial registration.');
        }
        if (input.plan !== 'PREMIUM' && input.plan !== 'AUTO_TRADING') {
          throw new SubDomainError('Choose PREMIUM or AUTO_TRADING.');
        }
        nextPlan = input.plan;
        nextActive = true;
        nextSuspendedReason = '';
        if (curr.subscriptionExpiresAt.getTime() <= now.getTime()) {
          nextExpiry = new Date(
            now.getTime() + (input.plan === 'AUTO_TRADING' ? autoDays : premDays) * DAY_MS
          );
        }
        break;
      default:
        throw new SubDomainError('Unsupported action.');
    }

    const [updated] = await db
      .update(subUsers)
      .set({
        plan: nextPlan,
        isActive: nextActive,
        suspendedReason: nextSuspendedReason,
        subscriptionExpiresAt: nextExpiry,
        updatedAt: now,
      })
      .where(eq(subUsers.id, curr.id))
      .returning();

    await writeSystemLog({
      category: 'SUBSCRIPTION',
      level: 'INFO',
      message: `Admin action ${input.action} on ${curr.email} -> plan=${nextPlan}, active=${nextActive}, expires=${nextExpiry.toISOString()}`,
      actor: input.actor || 'Admin',
    });

    return toSubUserProfile(updated, now.getTime());
  } catch (error) {
    wrapDbError('applyAdminSubUserAction', error);
  }
}

// ---------------------------------------------------------------------------
// SUBSCRIPTION PAYMENTS & ATOMIC ONE-TIER REFERRAL BONUS ENGINE
// ---------------------------------------------------------------------------

export async function createSubPayment(input: {
  userId: number;
  plan: SubPlan;
  amount: number;
  currency: BillingCurrency;
  paymentMethod?: string;
  reference?: string;
  durationDays?: number;
  note?: string;
  isRenewal?: boolean;
}): Promise<SubPaymentRecord> {
  if (input.plan !== 'PREMIUM' && input.plan !== 'AUTO_TRADING') {
    throw new SubDomainError('Payments only apply to PREMIUM or AUTO_TRADING plans.');
  }
  const amount = Number(input.amount);
  if (!Number.isFinite(amount) || amount <= 0) {
    throw new SubDomainError('Payment amount must be greater than zero.');
  }
  const currency: BillingCurrency = input.currency === 'USD' ? 'USD' : 'ZMW';

  try {
    await ensureSubDatabaseSchema();
    const settings = await getSubSettings();
    const [user] = await db.select().from(subUsers).where(eq(subUsers.id, input.userId)).limit(1);
    if (!user) throw new SubDomainError('User not found.', 404);

    const defaultDays =
      input.plan === 'AUTO_TRADING' ? settings.autoDurationDays : settings.premiumDurationDays;
    const durationDays =
      input.durationDays && Number.isFinite(Number(input.durationDays)) && Number(input.durationDays) > 0
        ? Math.min(Math.trunc(Number(input.durationDays)), 3650)
        : defaultDays;

    const [created] = await db
      .insert(subPayments)
      .values({
        userId: input.userId,
        plan: input.plan,
        amount: amount.toFixed(2),
        currency,
        paymentMethod: String(input.paymentMethod || 'MANUAL').trim().toUpperCase().slice(0, 40),
        reference: String(input.reference || '').trim().slice(0, 120),
        durationDays,
        status: 'PENDING',
        isRenewal: Boolean(input.isRenewal),
        note: String(input.note || '').trim().slice(0, 500),
      })
      .returning();

    await writeSystemLog({
      category: 'PAYMENT',
      level: 'INFO',
      message: `Payment #${created.id} recorded PENDING for ${user.email} (${input.plan}, ${amount.toFixed(2)} ${currency})`,
      actor: user.email,
    });

    return toPaymentRecord(created, {
      fullName: user.fullName,
      email: user.email,
      phone: user.phone,
    });
  } catch (error) {
    wrapDbError('createSubPayment', error);
  }
}

export async function listSubPayments(limit = 200): Promise<SubPaymentRecord[]> {
  try {
    await ensureSubDatabaseSchema();
    const safeLimit = Math.min(Math.max(Math.trunc(limit) || 100, 1), 500);
    const rows = await db
      .select({ payment: subPayments, user: subUsers })
      .from(subPayments)
      .innerJoin(subUsers, eq(subPayments.userId, subUsers.id))
      .orderBy(desc(subPayments.createdAt))
      .limit(safeLimit);

    return rows.map(({ payment, user }) =>
      toPaymentRecord(payment, {
        fullName: user.fullName,
        email: user.email,
        phone: user.phone,
      })
    );
  } catch (error) {
    wrapDbError('listSubPayments', error);
  }
}

export async function updateSubPaymentStatus(input: {
  paymentId: number;
  status: 'CONFIRMED' | 'REJECTED' | 'REFUNDED';
  note?: string;
  actor: string;
}): Promise<{ payment: SubPaymentRecord; referralCreated: boolean }> {
  if (!Number.isInteger(input.paymentId) || input.paymentId <= 0) {
    throw new SubDomainError('Invalid payment ID.');
  }

  try {
    await ensureSubDatabaseSchema();
    const settings = await getSubSettings();

    const result = await db.transaction(async (tx) => {
      const [payment] = await tx
        .select()
        .from(subPayments)
        .where(eq(subPayments.id, input.paymentId))
        .limit(1);

      if (!payment) throw new SubDomainError('Payment record not found.', 404);

      const [user] = await tx
        .select()
        .from(subUsers)
        .where(eq(subUsers.id, payment.userId))
        .limit(1);

      if (!user) throw new SubDomainError('Subscriber not found.', 404);

      const now = new Date();
      let referralCreated = false;

      if (input.status === 'CONFIRMED') {
        if (payment.status === 'CONFIRMED') {
          throw new SubDomainError('Payment is already confirmed.');
        }

        const [updatedPay] = await tx
          .update(subPayments)
          .set({
            status: 'CONFIRMED',
            confirmedBy: input.actor.slice(0, 120),
            confirmedAt: now,
            note: input.note !== undefined ? input.note.trim().slice(0, 500) : payment.note,
            updatedAt: now,
          })
          .where(eq(subPayments.id, payment.id))
          .returning();

        // Activate / extend subscription upon CONFIRMED payment
        const baseMs = Math.max(now.getTime(), user.subscriptionExpiresAt.getTime());
        const nextExpiry = new Date(baseMs + payment.durationDays * DAY_MS);
        await tx
          .update(subUsers)
          .set({
            plan: payment.plan,
            isActive: true,
            suspendedReason: '',
            subscriptionExpiresAt: nextExpiry,
            updatedAt: now,
          })
          .where(eq(subUsers.id, user.id));

        // Strict ONE-TIER referral bonus generation (only if enabled, configured, eligible, and no duplicate!)
        const qualifyingAmount = Number(payment.amount);
        const planEligible = settings.referralEligiblePlans.includes(payment.plan as SubPlan);
        const meetsMin = qualifyingAmount >= Number(settings.referralMinPayment || 0);
        const hasReferrer =
          user.referredByUserId !== null &&
          user.referredByUserId !== undefined &&
          user.referredByUserId !== user.id;

        if (settings.referralEnabled && settings.referralBonusValue > 0 && hasReferrer && planEligible && meetsMin) {
          let allowedByRecurring = true;
          if (!settings.referralRecurring) {
            const existingBonusForReferred = await tx
              .select({ id: subReferrals.id })
              .from(subReferrals)
              .where(eq(subReferrals.referredUserId, user.id))
              .limit(1);
            if (existingBonusForReferred.length > 0) {
              allowedByRecurring = false;
            }
          }

          if (allowedByRecurring) {
            const bonusAmount = calculateReferralBonusAmount({
              bonusType: settings.referralBonusType,
              bonusValue: settings.referralBonusValue,
              qualifyingAmount,
            });
            if (bonusAmount > 0) {
              const inserted = await tx
                .insert(subReferrals)
                .values({
                  referrerUserId: user.referredByUserId!,
                  referredUserId: user.id,
                  paymentId: payment.id,
                  plan: payment.plan,
                  qualifyingAmount: qualifyingAmount.toFixed(2),
                  bonusType: settings.referralBonusType,
                  bonusRate: settings.referralBonusValue.toFixed(2),
                  bonusAmount: bonusAmount.toFixed(2),
                  currency:
                    settings.referralBonusType === 'PERCENTAGE'
                      ? (payment.currency === 'USD' ? 'USD' : 'ZMW')
                      : settings.referralBonusCurrency,
                  status: settings.referralRequireApproval ? 'PENDING' : 'APPROVED',
                  approvedBy: settings.referralRequireApproval ? '' : 'auto',
                  approvedAt: settings.referralRequireApproval ? null : now,
                  createdAt: now,
                  updatedAt: now,
                })
                .onConflictDoNothing({ target: subReferrals.paymentId })
                .returning();
              referralCreated = inserted.length > 0;
            }
          }
        }

        return {
          payment: toPaymentRecord(updatedPay, {
            fullName: user.fullName,
            email: user.email,
            phone: user.phone,
          }),
          referralCreated,
        };
      }

      // REJECTED or REFUNDED: never generates bonus; rejects any pending/unpaid bonus linked to this payment
      const [updatedPay] = await tx
        .update(subPayments)
        .set({
          status: input.status,
          note: input.note !== undefined ? input.note.trim().slice(0, 500) : payment.note,
          updatedAt: now,
        })
        .where(eq(subPayments.id, payment.id))
        .returning();

      if (input.status === 'REFUNDED' || input.status === 'REJECTED') {
        await tx
          .update(subReferrals)
          .set({
            status: 'REJECTED',
            adminNote: `Payment marked ${input.status} by ${input.actor}`,
            updatedAt: now,
          })
          .where(
            and(
              eq(subReferrals.paymentId, payment.id),
              or(eq(subReferrals.status, 'PENDING'), eq(subReferrals.status, 'APPROVED'))
            )
          );
      }

      return {
        payment: toPaymentRecord(updatedPay, {
          fullName: user.fullName,
          email: user.email,
          phone: user.phone,
        }),
        referralCreated: false,
      };
    });

    await writeSystemLog({
      category: 'PAYMENT',
      level: 'INFO',
      message: `Payment #${input.paymentId} marked ${input.status} (referralCreated=${result.referralCreated})`,
      actor: input.actor,
    });

    return result;
  } catch (error) {
    wrapDbError('updateSubPaymentStatus', error);
  }
}

// ---------------------------------------------------------------------------
// ONE-TIER REFERRAL DASHBOARD & ADMIN MANAGEMENT
// ---------------------------------------------------------------------------

export async function getUserReferralDashboard(
  userId: number,
  originBaseUrl: string
): Promise<UserReferralDashboard> {
  try {
    await ensureSubDatabaseSchema();
    const settings = await getSubSettings();
    const [me] = await db.select().from(subUsers).where(eq(subUsers.id, userId)).limit(1);
    if (!me) throw new SubDomainError('User not found.', 404);

    const referralCode = await ensureUserReferralCode(me);
    const cleanOrigin = String(originBaseUrl || '').replace(/\/+$/, '');
    const referralLink = `${cleanOrigin}/register?ref=${encodeURIComponent(referralCode)}`;

    const referredUsers = await db
      .select({ id: subUsers.id, fullName: subUsers.fullName, plan: subUsers.plan })
      .from(subUsers)
      .where(eq(subUsers.referredByUserId, userId));

    const bonusRows = await db
      .select({ referral: subReferrals, referredName: subUsers.fullName })
      .from(subReferrals)
      .innerJoin(subUsers, eq(subReferrals.referredUserId, subUsers.id))
      .where(eq(subReferrals.referrerUserId, userId))
      .orderBy(desc(subReferrals.createdAt));

    const payingIds = new Set(bonusRows.map((b) => b.referral.referredUserId));

    let pendingBonuses = 0;
    let approvedBonuses = 0;
    let paidBonuses = 0;

    for (const b of bonusRows) {
      const amt = Number(b.referral.bonusAmount);
      if (b.referral.status === 'PENDING') pendingBonuses += amt;
      else if (b.referral.status === 'APPROVED') approvedBonuses += amt;
      else if (b.referral.status === 'PAID') paidBonuses += amt;
    }

    return {
      referralCode,
      referralLink,
      referralEnabled: settings.referralEnabled,
      bonusCurrency: settings.referralBonusCurrency,
      totalInvited: referredUsers.length,
      registeredReferrals: referredUsers.length,
      payingReferrals: payingIds.size,
      pendingBonuses: Number(pendingBonuses.toFixed(2)),
      approvedBonuses: Number(approvedBonuses.toFixed(2)),
      paidBonuses: Number(paidBonuses.toFixed(2)),
      totalEarnings: Number((approvedBonuses + paidBonuses).toFixed(2)),
      recentReferrals: bonusRows.slice(0, 50).map((b) => ({
        id: b.referral.id,
        referredName: b.referredName,
        plan: b.referral.plan === 'AUTO_TRADING' ? 'AUTO_TRADING' : 'PREMIUM',
        bonusAmount: Number(b.referral.bonusAmount),
        currency: b.referral.currency === 'USD' ? 'USD' : 'ZMW',
        status:
          b.referral.status === 'APPROVED' || b.referral.status === 'REJECTED' || b.referral.status === 'PAID'
            ? b.referral.status
            : 'PENDING',
        createdAt: b.referral.createdAt.toISOString(),
      })),
    };
  } catch (error) {
    wrapDbError('getUserReferralDashboard', error);
  }
}

export async function listAdminReferrals(limit = 300): Promise<SubReferralRecord[]> {
  try {
    await ensureSubDatabaseSchema();
    const safeLimit = Math.min(Math.max(Math.trunc(limit) || 200, 1), 1000);
    const rows = await db
      .select()
      .from(subReferrals)
      .orderBy(desc(subReferrals.createdAt))
      .limit(safeLimit);

    if (rows.length === 0) return [];
    const users = await db
      .select({ id: subUsers.id, fullName: subUsers.fullName, email: subUsers.email })
      .from(subUsers);
    const userMap = new Map(users.map((u) => [u.id, u]));

    return rows.map((r) =>
      toReferralRecord(r, userMap.get(r.referrerUserId), userMap.get(r.referredUserId))
    );
  } catch (error) {
    wrapDbError('listAdminReferrals', error);
  }
}

export async function listAdminReferralRelationships(): Promise<AdminReferralRelationshipRow[]> {
  try {
    await ensureSubDatabaseSchema();
    const users = await db
      .select({
        id: subUsers.id,
        fullName: subUsers.fullName,
        email: subUsers.email,
        plan: subUsers.plan,
        referralCode: subUsers.referralCode,
        referredByUserId: subUsers.referredByUserId,
        createdAt: subUsers.createdAt,
      })
      .from(subUsers)
      .orderBy(desc(subUsers.createdAt));

    const userMap = new Map(users.map((u) => [u.id, u]));
    const relationships: AdminReferralRelationshipRow[] = [];

    for (const u of users) {
      if (!u.referredByUserId) continue;
      const referrer = userMap.get(u.referredByUserId);
      if (!referrer) continue;
      relationships.push({
        referredUserId: u.id,
        referredName: u.fullName,
        referredEmail: u.email,
        referredPlan:
          u.plan === 'AUTO_TRADING' ? 'AUTO_TRADING' : u.plan === 'PREMIUM' ? 'PREMIUM' : 'FREE_TRIAL',
        referrerUserId: referrer.id,
        referrerName: referrer.fullName,
        referrerEmail: referrer.email,
        referrerCode: referrer.referralCode || '',
        registeredAt: u.createdAt.toISOString(),
      });
    }

    return relationships;
  } catch (error) {
    wrapDbError('listAdminReferralRelationships', error);
  }
}

export async function updateAdminReferralStatus(input: {
  referralId: number;
  status: 'APPROVED' | 'REJECTED' | 'PAID';
  adminNote?: string;
  actor: string;
}): Promise<SubReferralRecord> {
  if (!Number.isInteger(input.referralId) || input.referralId <= 0) {
    throw new SubDomainError('Invalid referral bonus ID.');
  }
  if (input.status !== 'APPROVED' && input.status !== 'REJECTED' && input.status !== 'PAID') {
    throw new SubDomainError('Status must be APPROVED, REJECTED, or PAID.');
  }

  try {
    const now = new Date();
    const [updated] = await db
      .update(subReferrals)
      .set({
        status: input.status,
        adminNote:
          input.adminNote !== undefined ? input.adminNote.trim().slice(0, 500) : sql`${subReferrals.adminNote}`,
        ...(input.status === 'APPROVED'
          ? { approvedBy: input.actor.slice(0, 120), approvedAt: now }
          : {}),
        ...(input.status === 'PAID'
          ? { approvedBy: input.actor.slice(0, 120), paidAt: now }
          : {}),
        updatedAt: now,
      })
      .where(eq(subReferrals.id, input.referralId))
      .returning();

    if (!updated) throw new SubDomainError('Referral record not found.', 404);

    await writeSystemLog({
      category: 'REFERRAL',
      level: 'INFO',
      message: `Referral bonus #${updated.id} marked ${input.status} (${updated.bonusAmount} ${updated.currency})`,
      actor: input.actor,
    });

    const users = await db
      .select({ id: subUsers.id, fullName: subUsers.fullName, email: subUsers.email })
      .from(subUsers)
      .where(or(eq(subUsers.id, updated.referrerUserId), eq(subUsers.id, updated.referredUserId)));
    const map = new Map(users.map((u) => [u.id, u]));

    return toReferralRecord(updated, map.get(updated.referrerUserId), map.get(updated.referredUserId));
  } catch (error) {
    wrapDbError('updateAdminReferralStatus', error);
  }
}

export async function exportAdminReferralsCsv(): Promise<string> {
  const rows = await listAdminReferrals(1000);
  const headers = [
    'ID',
    'Referrer Name',
    'Referrer Email',
    'Referred Name',
    'Referred Email',
    'Payment ID',
    'Plan',
    'Qualifying Amount',
    'Bonus Type',
    'Bonus Rate',
    'Bonus Amount',
    'Currency',
    'Status',
    'Admin Note',
    'Created At',
    'Paid At',
  ];
  const lines = [headers.map(escapeCsvCell).join(',')];
  for (const r of rows) {
    lines.push(
      [
        r.id,
        r.referrerName || '',
        r.referrerEmail || '',
        r.referredName || '',
        r.referredEmail || '',
        r.paymentId ?? '',
        r.plan,
        r.qualifyingAmount.toFixed(2),
        r.bonusType,
        r.bonusRate.toFixed(2),
        r.bonusAmount.toFixed(2),
        r.currency,
        r.status,
        r.adminNote,
        r.createdAt,
        r.paidAt || '',
      ]
        .map(escapeCsvCell)
        .join(',')
    );
  }
  return lines.join('\r\n');
}

// ---------------------------------------------------------------------------
// MT5 SUBSCRIBER DETAILS & ADMIN MANAGEMENT
// ---------------------------------------------------------------------------

export async function getUserMt5Summary(userId: number): Promise<SubMt5UserSummary | null> {
  try {
    await ensureSubDatabaseSchema();
    const rows = await db
      .select()
      .from(subMt5Accounts)
      .where(eq(subMt5Accounts.userId, userId))
      .limit(1);
    return rows[0] ? toMt5Summary(rows[0]) : null;
  } catch (error) {
    wrapDbError('getUserMt5Summary', error);
  }
}

export async function upsertUserMt5Account(input: {
  userId: number;
  broker: string;
  accountType?: Mt5AccountType;
  mt5Login: string;
  mt5Server: string;
  mt5Password: string;
  lotSize: string;
  followerSymbolOverride?: string;
  consentAccepted: boolean;
}): Promise<SubMt5UserSummary> {
  const broker = String(input.broker || '').trim();
  const accountType: Mt5AccountType = input.accountType === 'Live' ? 'Live' : 'Demo';
  const mt5Login = String(input.mt5Login || '').trim();
  const mt5Server = String(input.mt5Server || '').trim();
  const mt5Password = String(input.mt5Password || '').trim();
  const lotSize = String(input.lotSize || '').trim();
  const followerSymbolOverride = String(input.followerSymbolOverride || '')
    .trim()
    .toUpperCase()
    .slice(0, 32);

  if (!broker || broker.length > 100) {
    throw new SubDomainError('Broker name is required.');
  }
  if (!mt5Login || mt5Login.length > 60) {
    throw new SubDomainError('MT5 Login number is required.');
  }
  if (!mt5Server || mt5Server.length > 100) {
    throw new SubDomainError('MT5 Server is required.');
  }
  const parsedLot = Number(lotSize);
  if (!Number.isFinite(parsedLot) || parsedLot <= 0 || parsedLot > 100) {
    throw new SubDomainError('Lot size must be a positive number (e.g. 0.01 to 100).');
  }
  if (input.consentAccepted !== true) {
    throw new SubDomainError('You must tick the consent checkbox to submit your MT5 details.');
  }

  try {
    const existing = await db
      .select()
      .from(subMt5Accounts)
      .where(eq(subMt5Accounts.userId, input.userId))
      .limit(1);

    const passwordEnc = mt5Password
      ? encryptSecret(mt5Password)
      : existing[0]?.mt5PasswordEnc || '';

    if (!passwordEnc) {
      throw new SubDomainError('MT5 password is required.');
    }

    const now = new Date();
    const [saved] = await db
      .insert(subMt5Accounts)
      .values({
        userId: input.userId,
        broker,
        accountType,
        mt5Login,
        mt5Server,
        mt5PasswordEnc: passwordEnc,
        lotSize: parsedLot.toString(),
        followerSymbolOverride,
        consentAccepted: true,
        consentAcceptedAt: now,
        status: 'pending',
        verifiedAt: null,
        adminNote: existing[0]?.adminNote || '',
        createdAt: now,
        updatedAt: now,
      })
      .onConflictDoUpdate({
        target: subMt5Accounts.userId,
        set: {
          broker,
          accountType,
          mt5Login,
          mt5Server,
          mt5PasswordEnc: passwordEnc,
          lotSize: parsedLot.toString(),
          followerSymbolOverride,
          consentAccepted: true,
          consentAcceptedAt: now,
          status: 'pending',
          verifiedAt: null,
          updatedAt: now,
        },
      })
      .returning();

    await writeSystemLog({
      category: 'MT5',
      level: 'INFO',
      message: `MT5 details submitted/updated by user #${input.userId} (broker=${broker}, type=${accountType}, login=${mt5Login})`,
      actor: `user#${input.userId}`,
    });

    return toMt5Summary(saved);
  } catch (error) {
    wrapDbError('upsertUserMt5Account', error);
  }
}

export async function listAdminMt5Users(): Promise<AdminMt5UserRow[]> {
  try {
    await ensureSubDatabaseSchema();
    const rows = await db
      .select({
        mt5: subMt5Accounts,
        user: subUsers,
      })
      .from(subMt5Accounts)
      .innerJoin(subUsers, eq(subMt5Accounts.userId, subUsers.id))
      .orderBy(desc(subMt5Accounts.updatedAt));

    const nowMs = Date.now();
    return rows.map(({ mt5, user }) => {
      const profile = toSubUserProfile(user, nowMs);
      return {
        ...toMt5Summary(mt5),
        fullName: profile.fullName,
        email: profile.email,
        phone: profile.phone,
        plan: profile.plan,
        isActive: profile.isActive,
        isExpired: profile.isExpired,
        subscriptionExpiresAt: profile.subscriptionExpiresAt,
      };
    });
  } catch (error) {
    wrapDbError('listAdminMt5Users', error);
  }
}

export async function revealAdminMt5Password(userId: number): Promise<string> {
  if (!Number.isInteger(userId) || userId <= 0) {
    throw new SubDomainError('Invalid user ID.');
  }
  try {
    const rows = await db
      .select({ enc: subMt5Accounts.mt5PasswordEnc })
      .from(subMt5Accounts)
      .where(eq(subMt5Accounts.userId, userId))
      .limit(1);
    if (!rows[0]) {
      throw new SubDomainError('MT5 account record not found.', 404);
    }
    const plain = decryptSecret(rows[0].enc);
    if (!plain) {
      throw new SubDomainError('Unable to decrypt stored MT5 password.', 500);
    }
    return plain;
  } catch (error) {
    wrapDbError('revealAdminMt5Password', error);
  }
}

export async function updateAdminMt5Status(input: {
  userId: number;
  status: Mt5Status;
  adminNote?: string;
  verified?: boolean;
  actor?: string;
}): Promise<SubMt5UserSummary> {
  if (!Number.isInteger(input.userId) || input.userId <= 0) {
    throw new SubDomainError('Invalid user ID.');
  }
  if (
    input.status !== 'pending' &&
    input.status !== 'connected' &&
    input.status !== 'disconnected'
  ) {
    throw new SubDomainError('Status must be pending, connected, or disconnected.');
  }
  try {
    const now = new Date();
    const [updated] = await db
      .update(subMt5Accounts)
      .set({
        status: input.status,
        ...(input.verified ? { verifiedAt: now } : input.status === 'disconnected' ? { verifiedAt: null } : {}),
        ...(typeof input.adminNote === 'string'
          ? { adminNote: input.adminNote.trim().slice(0, 500) }
          : {}),
        updatedAt: now,
      })
      .where(eq(subMt5Accounts.userId, input.userId))
      .returning();

    if (!updated) {
      throw new SubDomainError('MT5 account record not found.', 404);
    }

    await writeSystemLog({
      category: 'MT5',
      level: 'INFO',
      message: `MT5 status updated for user #${input.userId} -> ${input.status}${input.verified ? ' (verified)' : ''}`,
      actor: input.actor || 'Admin',
    });

    return toMt5Summary(updated);
  } catch (error) {
    wrapDbError('updateAdminMt5Status', error);
  }
}

export async function updateAdminMt5Details(input: {
  userId: number;
  broker?: string;
  accountType?: Mt5AccountType;
  mt5Login?: string;
  mt5Server?: string;
  lotSize?: string;
  followerSymbolOverride?: string;
  adminNote?: string;
  actor?: string;
}): Promise<SubMt5UserSummary> {
  if (!Number.isInteger(input.userId) || input.userId <= 0) {
    throw new SubDomainError('Invalid user ID.');
  }
  try {
    const [curr] = await db
      .select()
      .from(subMt5Accounts)
      .where(eq(subMt5Accounts.userId, input.userId))
      .limit(1);
    if (!curr) throw new SubDomainError('MT5 account record not found.', 404);

    const parsedLot =
      input.lotSize !== undefined ? Number(input.lotSize) : Number(curr.lotSize);
    if (!Number.isFinite(parsedLot) || parsedLot <= 0 || parsedLot > 100) {
      throw new SubDomainError('Lot size must be a positive number (<= 100).');
    }

    const [updated] = await db
      .update(subMt5Accounts)
      .set({
        broker: input.broker !== undefined ? input.broker.trim().slice(0, 100) || curr.broker : curr.broker,
        accountType:
          input.accountType === 'Live'
            ? 'Live'
            : input.accountType === 'Demo'
              ? 'Demo'
              : curr.accountType,
        mt5Login:
          input.mt5Login !== undefined
            ? input.mt5Login.trim().slice(0, 60) || curr.mt5Login
            : curr.mt5Login,
        mt5Server:
          input.mt5Server !== undefined
            ? input.mt5Server.trim().slice(0, 100) || curr.mt5Server
            : curr.mt5Server,
        lotSize: parsedLot.toString(),
        followerSymbolOverride:
          input.followerSymbolOverride !== undefined
            ? input.followerSymbolOverride.trim().toUpperCase().slice(0, 32)
            : curr.followerSymbolOverride,
        adminNote:
          input.adminNote !== undefined ? input.adminNote.trim().slice(0, 500) : curr.adminNote,
        updatedAt: new Date(),
      })
      .where(eq(subMt5Accounts.userId, input.userId))
      .returning();

    await writeSystemLog({
      category: 'MT5',
      level: 'INFO',
      message: `Admin edited MT5 details for user #${input.userId}`,
      actor: input.actor || 'Admin',
    });

    return toMt5Summary(updated);
  } catch (error) {
    wrapDbError('updateAdminMt5Details', error);
  }
}
