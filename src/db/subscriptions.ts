import crypto from 'node:crypto';
import { desc, eq, or } from 'drizzle-orm';
import { db, ensureSubDatabaseSchema } from './index.ts';
import {
  subMt5Accounts,
  subSessions,
  subSettings,
  subTrialRegistry,
  subUsers,
} from './schema.ts';
import {
  SUB_PLANS,
  type AdminMt5UserRow,
  type AdminSubUserAction,
  type Mt5Status,
  type SubAdminSettings,
  type SubMt5UserSummary,
  type SubPaymentSettingsPublic,
  type SubPlan,
  type SubRole,
  type SubUserProfile,
} from '../types/subscription.ts';
import {
  decryptSecret,
  encryptSecret,
  hashPassword,
  verifyPassword,
} from '../../server/businessStore.ts';

const DAY_MS = 24 * 60 * 60 * 1000;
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
  return cleaned.startsWith('+') ? `+${cleaned.slice(1).replace(/\+/g, '')}` : cleaned.replace(/\+/g, '');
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

export function isSubUserRowExpired(row: {
  role: string;
  subscriptionExpiresAt: Date;
}, nowMs = Date.now()): boolean {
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
    canAccessTelegram,
    canAccessMt5Form,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

function toMt5Summary(row: typeof subMt5Accounts.$inferSelect): SubMt5UserSummary {
  const status: Mt5Status =
    row.status === 'connected' || row.status === 'disconnected' ? row.status : 'pending';
  return {
    id: row.id,
    userId: row.userId,
    broker: row.broker,
    mt5Login: row.mt5Login,
    mt5Server: row.mt5Server,
    lotSize: row.lotSize,
    consentAccepted: row.consentAccepted,
    consentAcceptedAt: row.consentAcceptedAt.toISOString(),
    status,
    adminNote: row.adminNote,
    hasPassword: Boolean(row.mt5PasswordEnc),
    passwordMasked: '••••••••',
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

    // Keep role synced if ADMIN_EMAIL matches
    const adminEmail = getConfiguredAdminEmail();
    if (adminEmail && hit.user.email === adminEmail && hit.user.role !== 'admin') {
      const updated = await db
        .update(subUsers)
        .set({ role: 'admin', isActive: true, updatedAt: new Date() })
        .where(eq(subUsers.id, hit.user.id))
        .returning();
      if (updated[0]) return toSubUserProfile(updated[0]);
    }

    return toSubUserProfile(hit.user);
  } catch (error) {
    wrapDbError('getSubSessionUser', error);
  }
}

export async function registerSubUser(input: {
  fullName: string;
  email: string;
  phone: string;
  password: string;
}): Promise<{ user: SubUserProfile; sessionToken: string }> {
  const fullName = String(input.fullName || '').trim();
  const email = normalizeEmail(input.email);
  const phone = normalizeSubPhone(input.phone);
  const password = String(input.password || '');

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

    const now = new Date();
    const expiresAt = isAdminAccount
      ? new Date(now.getTime() + 3650 * DAY_MS)
      : new Date(now.getTime() + SUB_PLANS.FREE_TRIAL.durationDays * DAY_MS);

    const passwordHash = hashPassword(password);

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
          createdAt: now,
          updatedAt: now,
        })
        .returning();

      return userRow;
    });

    const sessionToken = await createSubSession(created.id);
    return { user: toSubUserProfile(created, now.getTime()), sessionToken };
  } catch (error) {
    // Handle concurrent unique constraint races cleanly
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

    const adminEmail = getConfiguredAdminEmail();
    let effective = row;
    if (adminEmail && row.email === adminEmail && row.role !== 'admin') {
      const updated = await db
        .update(subUsers)
        .set({ role: 'admin', isActive: true, updatedAt: new Date() })
        .where(eq(subUsers.id, row.id))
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
    'Send the exact amount for your chosen plan (Premium: K300 / $15, Auto Trading: K500 / $25) and send your proof of payment to Admin WhatsApp for activation.',
  telegramChannelLink: '',
  updatedAt: new Date(0).toISOString(),
  updatedBy: '',
};

export async function getSubSettings(): Promise<SubAdminSettings> {
  try {
    await ensureSubDatabaseSchema();
    const rows = await db
      .select()
      .from(subSettings)
      .where(eq(subSettings.id, 1))
      .limit(1);

    const row = rows[0];
    if (!row) return { ...DEFAULT_SETTINGS };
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
      updatedAt: row.updatedAt.toISOString(),
      updatedBy: row.updatedBy,
    };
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
    patch.telegramChannelLink !== undefined ? String(patch.telegramChannelLink || '').trim() : undefined;
  if (tgLink !== undefined && !isValidHttpUrl(tgLink)) {
    throw new SubDomainError('Telegram Channel Link must start with https:// or http://.');
  }

  const cleanStr = (val: unknown, max = 300): string =>
    typeof val === 'string' ? val.trim().slice(0, max) : '';

  try {
    const curr = await getSubSettings();
    const now = new Date();
    const next = {
      id: 1,
      mtnNumber: patch.mtnNumber !== undefined ? cleanStr(patch.mtnNumber, 80) : curr.mtnNumber,
      mtnName: patch.mtnName !== undefined ? cleanStr(patch.mtnName, 120) : curr.mtnName,
      airtelNumber: patch.airtelNumber !== undefined ? cleanStr(patch.airtelNumber, 80) : curr.airtelNumber,
      airtelName: patch.airtelName !== undefined ? cleanStr(patch.airtelName, 120) : curr.airtelName,
      zamtelNumber: patch.zamtelNumber !== undefined ? cleanStr(patch.zamtelNumber, 80) : curr.zamtelNumber,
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
          updatedAt: now,
          updatedBy: next.updatedBy,
        },
      })
      .returning();

    return {
      mtnNumber: saved.mtnNumber,
      mtnName: saved.mtnName,
      airtelNumber: saved.airtelNumber,
      airtelName: saved.airtelName,
      zamtelNumber: saved.zamtelNumber,
      zamtelName: saved.zamtelName,
      binanceUid: saved.binanceUid,
      binanceUsdtAddress: saved.binanceUsdtAddress,
      binanceUsdtNetwork: saved.binanceUsdtNetwork,
      adminWhatsappNumber: saved.adminWhatsappNumber,
      paymentInstructions: saved.paymentInstructions,
      telegramChannelLink: saved.telegramChannelLink,
      updatedAt: saved.updatedAt.toISOString(),
      updatedBy: saved.updatedBy,
    };
  } catch (error) {
    wrapDbError('updateSubSettings', error);
  }
}

export async function listAllSubUsers(): Promise<SubUserProfile[]> {
  try {
    await ensureSubDatabaseSchema();
    const rows = await db
      .select()
      .from(subUsers)
      .orderBy(desc(subUsers.createdAt));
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
}): Promise<SubUserProfile> {
  if (!Number.isInteger(input.userId) || input.userId <= 0) {
    throw new SubDomainError('Invalid user ID.');
  }

  try {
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

    let nextPlan = curr.plan;
    let nextActive = curr.isActive;
    let nextExpiry = curr.subscriptionExpiresAt;

    switch (input.action) {
      case 'ACTIVATE_PREMIUM_30':
        nextPlan = 'PREMIUM';
        nextActive = true;
        nextExpiry = new Date(baseMs + 30 * DAY_MS);
        break;
      case 'ACTIVATE_AUTO_30':
        nextPlan = 'AUTO_TRADING';
        nextActive = true;
        nextExpiry = new Date(baseMs + 30 * DAY_MS);
        break;
      case 'RENEW_30':
        if (curr.plan === 'FREE_TRIAL') {
          throw new SubDomainError(
            'Free trial cannot be renewed. Choose Activate Premium 30 Days or Activate Auto Trading 30 Days.'
          );
        }
        nextActive = true;
        nextExpiry = new Date(baseMs + 30 * DAY_MS);
        break;
      case 'REACTIVATE':
        nextActive = true;
        if (curr.subscriptionExpiresAt.getTime() <= now.getTime()) {
          if (curr.plan === 'FREE_TRIAL') {
            throw new SubDomainError(
              'Free trial has already been used and ended. Activate Premium or Auto Trading instead.'
            );
          }
          nextExpiry = new Date(now.getTime() + 30 * DAY_MS);
        }
        break;
      case 'DEACTIVATE':
        if (curr.role === 'admin') {
          throw new SubDomainError('Cannot deactivate an administrator account.');
        }
        nextActive = false;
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
        if (curr.subscriptionExpiresAt.getTime() <= now.getTime()) {
          nextExpiry = new Date(now.getTime() + 30 * DAY_MS);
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
        subscriptionExpiresAt: nextExpiry,
        updatedAt: now,
      })
      .where(eq(subUsers.id, curr.id))
      .returning();

    return toSubUserProfile(updated, now.getTime());
  } catch (error) {
    wrapDbError('applyAdminSubUserAction', error);
  }
}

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
  mt5Login: string;
  mt5Server: string;
  mt5Password: string;
  lotSize: string;
  consentAccepted: boolean;
}): Promise<SubMt5UserSummary> {
  const broker = String(input.broker || '').trim();
  const mt5Login = String(input.mt5Login || '').trim();
  const mt5Server = String(input.mt5Server || '').trim();
  const mt5Password = String(input.mt5Password || '').trim();
  const lotSize = String(input.lotSize || '').trim();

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
        mt5Login,
        mt5Server,
        mt5PasswordEnc: passwordEnc,
        lotSize: parsedLot.toString(),
        consentAccepted: true,
        consentAcceptedAt: now,
        status: existing[0]?.status === 'connected' ? 'pending' : (existing[0]?.status || 'pending'),
        adminNote: existing[0]?.adminNote || '',
        createdAt: now,
        updatedAt: now,
      })
      .onConflictDoUpdate({
        target: subMt5Accounts.userId,
        set: {
          broker,
          mt5Login,
          mt5Server,
          mt5PasswordEnc: passwordEnc,
          lotSize: parsedLot.toString(),
          consentAccepted: true,
          consentAcceptedAt: now,
          status: 'pending',
          updatedAt: now,
        },
      })
      .returning();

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
    const [updated] = await db
      .update(subMt5Accounts)
      .set({
        status: input.status,
        ...(typeof input.adminNote === 'string'
          ? { adminNote: input.adminNote.trim().slice(0, 500) }
          : {}),
        updatedAt: new Date(),
      })
      .where(eq(subMt5Accounts.userId, input.userId))
      .returning();

    if (!updated) {
      throw new SubDomainError('MT5 account record not found.', 404);
    }
    return toMt5Summary(updated);
  } catch (error) {
    wrapDbError('updateAdminMt5Status', error);
  }
}
