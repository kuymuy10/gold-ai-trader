import type { Express, NextFunction, Request, Response } from 'express';
import {
  SUB_SESSION_COOKIE_NAME,
  SubDomainError,
  applyAdminSubUserAction,
  buildDynamicPlans,
  createSubPayment,
  createSubSession,
  deleteSubSession,
  exportAdminReferralsCsv,
  getSubSessionUser,
  getSubSettings,
  getUserMt5Summary,
  getUserReferralDashboard,
  listAdminMt5Users,
  listAdminReferralRelationships,
  listAdminReferrals,
  listAllSubUsers,
  listSubPayments,
  loginSubUser,
  registerSubUser,
  revealAdminMt5Password,
  stripPublicPaymentSettings,
  updateAdminMt5Details,
  updateAdminMt5Status,
  updateAdminReferralStatus,
  updateSubPaymentStatus,
  updateSubSettings,
  upsertUserMt5Account,
} from '../src/db/subscriptions.ts';
import {
  connectXmMasterAccount,
  disconnectXmMasterAccount,
  executeMasterGoldSignalOrder,
  getXmMasterPublicConfig,
  listSystemLogs,
  listTradingActivityLogs,
  refreshXmMasterStatus,
  saveXmMasterConfig,
  writeSystemLog,
} from '../src/db/xmMaster.ts';
import {
  TickerAllApiError,
  createTickerAllCopySet,
  deleteTickerAllCopySet,
  listTickerAllCopySets,
  updateTickerAllCopySet,
  type TickerAllCopyFollowerInput,
} from './tickerAllExecution.ts';
import {
  type AdminSubUserAction,
  type BillingCurrency,
  type Mt5AccountType,
  type Mt5Status,
  type SubPlan,
  type SubSessionPayload,
  type SubUserProfile,
  type XmAccountMode,
} from '../src/types/subscription.ts';
import {
  ADMIN_COOKIE_NAME,
  clearAuthCookie,
  isAdminAuthenticated,
  issueAdminSessionCookie,
  parseCookies,
} from './businessStore.ts';

const SUB_COOKIE_MAX_AGE_SEC = 30 * 24 * 60 * 60;

// WeakMap avoids polluting Express Request objects or trusting client headers.
const subUserByReq = new WeakMap<Request, SubUserProfile | null>();

export function getAttachedSubUser(req: Request): SubUserProfile | null {
  return subUserByReq.get(req) ?? null;
}

function isHttpsRequest(req: Request): boolean {
  const fwdProto = String(req.headers['x-forwarded-proto'] || '').toLowerCase();
  const origin = String(req.headers.origin || '').toLowerCase();
  return req.secure || fwdProto.includes('https') || origin.startsWith('https://');
}

function resolveRequestOrigin(req: Request): string {
  const envOrigin = (process.env.APP_URL || '').trim().replace(/\/+$/, '');
  if (envOrigin && /^https?:\/\//i.test(envOrigin)) return envOrigin;
  const proto = isHttpsRequest(req) ? 'https' : 'http';
  const host = String(req.headers['x-forwarded-host'] || req.headers.host || 'localhost:3000')
    .split(',')[0]
    .trim();
  return `${proto}://${host}`;
}

function setSubSessionCookie(req: Request, res: Response, token: string): void {
  const https = isHttpsRequest(req);
  const attrs = [
    `${SUB_SESSION_COOKIE_NAME}=${encodeURIComponent(token)}`,
    'Path=/',
    'HttpOnly',
    `Max-Age=${SUB_COOKIE_MAX_AGE_SEC}`,
    https ? 'SameSite=None' : 'SameSite=Lax',
  ];
  if (https) {
    attrs.push('Secure', 'Partitioned');
  }
  res.append('Set-Cookie', attrs.join('; '));
}

function clearSubSessionCookie(req: Request, res: Response): void {
  const https = isHttpsRequest(req);
  const attrs = [
    `${SUB_SESSION_COOKIE_NAME}=`,
    'Path=/',
    'HttpOnly',
    'Max-Age=0',
    https ? 'SameSite=None' : 'SameSite=Lax',
  ];
  if (https) {
    attrs.push('Secure', 'Partitioned');
  }
  res.append('Set-Cookie', attrs.join('; '));
}

function getSubTokenFromReq(req: Request): string | undefined {
  const cookies = parseCookies(req);
  return cookies[SUB_SESSION_COOKIE_NAME];
}

function verifySameOriginForMutation(req: Request, res: Response): boolean {
  const method = req.method.toUpperCase();
  if (method === 'GET' || method === 'HEAD' || method === 'OPTIONS') return true;
  const origin = req.headers.origin;
  if (!origin) return true;
  try {
    const originHost = new URL(origin).host.toLowerCase();
    const expectedHost = String(req.headers['x-forwarded-host'] || req.headers.host || '')
      .split(',')[0]
      .trim()
      .toLowerCase();
    if (!expectedHost || originHost === expectedHost) return true;
  } catch {
    // Reject malformed Origin headers
  }
  res.status(403).json({ ok: false, error: 'Cross-origin request denied.' });
  return false;
}

function handleRouteError(res: Response, error: unknown, fallback: string): void {
  if (error instanceof SubDomainError) {
    res.status(error.status).json({ ok: false, error: error.message });
    return;
  }
  if (error instanceof TickerAllApiError) {
    res.status(error.status || 502).json({ ok: false, code: error.code, error: error.message });
    return;
  }
  const message = error instanceof Error ? error.message : fallback;
  res.status(500).json({ ok: false, error: message || fallback });
}

export function isAnyAdminAuthenticated(req: Request): boolean {
  if (isAdminAuthenticated(req)) return true;
  const sub = getAttachedSubUser(req);
  return Boolean(sub && sub.role === 'admin');
}

export async function clearAdminSubSessionIfPresent(req: Request, res: Response): Promise<void> {
  const sub = getAttachedSubUser(req);
  if (!sub || sub.role !== 'admin') return;
  const token = getSubTokenFromReq(req);
  await deleteSubSession(token);
  clearSubSessionCookie(req, res);
}

function requireAdmin(req: Request, res: Response): boolean {
  if (!isAnyAdminAuthenticated(req)) {
    res.status(401).json({ ok: false, error: 'Admin login required.' });
    return false;
  }
  return true;
}

function getAdminActor(req: Request): string {
  return getAttachedSubUser(req)?.email || 'Admin';
}

function requireSubUser(req: Request, res: Response): SubUserProfile | null {
  const user = getAttachedSubUser(req);
  if (!user) {
    res.status(401).json({ ok: false, error: 'Please log in to continue.' });
    return null;
  }
  return user;
}

/**
 * Lazy per-request middleware that resolves a PostgreSQL subscription session
 * only when the cookie is present.
 */
export async function attachSubscriptionSession(
  req: Request,
  _res: Response,
  next: NextFunction
): Promise<void> {
  try {
    const token = getSubTokenFromReq(req);
    if (!token) {
      subUserByReq.set(req, null);
      next();
      return;
    }
    const user = await getSubSessionUser(token);
    subUserByReq.set(req, user);
  } catch (err) {
    console.error('[sub-auth] Failed to resolve subscription session:', err);
    subUserByReq.set(req, null);
  }
  next();
}

async function buildSessionPayload(user: SubUserProfile | null): Promise<SubSessionPayload> {
  const settings = await getSubSettings();
  const paymentSettings = stripPublicPaymentSettings(settings);
  const plans = buildDynamicPlans(settings);
  if (!user) {
    return {
      authenticated: false,
      user: null,
      telegramChannelLink: null,
      mt5: null,
      paymentSettings,
      plans,
      referralEnabled: settings.referralEnabled,
    };
  }
  const mt5 = user.canAccessMt5Form ? await getUserMt5Summary(user.id) : null;
  const telegramChannelLink =
    user.canAccessTelegram && settings.telegramChannelLink.trim()
      ? settings.telegramChannelLink.trim()
      : null;

  return {
    authenticated: true,
    user,
    telegramChannelLink,
    mt5,
    paymentSettings,
    plans,
    referralEnabled: settings.referralEnabled,
  };
}

export function registerSubscriptionRoutes(app: Express): void {
  // Public plan pricing + admin-editable payment instructions (never exposes Telegram link or MT5 data)
  app.get('/api/sub/payment-settings', async (_req: Request, res: Response) => {
    try {
      const settings = await getSubSettings();
      res.json({
        ok: true,
        paymentSettings: stripPublicPaymentSettings(settings),
        plans: buildDynamicPlans(settings),
        referralEnabled: settings.referralEnabled,
      });
    } catch (error) {
      handleRouteError(res, error, 'Unable to load payment settings.');
    }
  });

  // Register new account (unique email + phone, optional one-tier referralCode, one-time 72h FREE_TRIAL unless ADMIN_EMAIL)
  app.post('/api/sub/register', async (req: Request, res: Response) => {
    if (!verifySameOriginForMutation(req, res)) return;
    try {
      const body = (req.body || {}) as {
        fullName?: string;
        email?: string;
        phone?: string;
        password?: string;
        referralCode?: string;
      };
      const { user, sessionToken } = await registerSubUser({
        fullName: body.fullName || '',
        email: body.email || '',
        phone: body.phone || '',
        password: body.password || '',
        referralCode: body.referralCode,
      });
      setSubSessionCookie(req, res, sessionToken);
      if (user.role === 'admin') {
        issueAdminSessionCookie(req, res);
      }
      const payload = await buildSessionPayload(user);
      res.status(201).json({ ok: true, ...payload });
    } catch (error) {
      handleRouteError(res, error, 'Registration failed.');
    }
  });

  // Login with email and password (checks expiry immediately)
  app.post('/api/sub/login', async (req: Request, res: Response) => {
    if (!verifySameOriginForMutation(req, res)) return;
    try {
      const body = (req.body || {}) as { email?: string; password?: string };
      const { user, sessionToken } = await loginSubUser({
        email: body.email || '',
        password: body.password || '',
      });
      setSubSessionCookie(req, res, sessionToken);
      if (user.role === 'admin') {
        issueAdminSessionCookie(req, res);
      }
      const payload = await buildSessionPayload(user);
      res.json({ ok: true, ...payload });
    } catch (error) {
      handleRouteError(res, error, 'Login failed.');
    }
  });

  // Current subscription session & expiry check (called on every app load)
  app.get('/api/sub/me', async (req: Request, res: Response) => {
    try {
      const user = getAttachedSubUser(req);
      const payload = await buildSessionPayload(user);
      res.json({ ok: true, ...payload });
    } catch (error) {
      handleRouteError(res, error, 'Unable to verify subscription status.');
    }
  });

  app.post('/api/sub/logout', async (req: Request, res: Response) => {
    if (!verifySameOriginForMutation(req, res)) return;
    const token = getSubTokenFromReq(req);
    const current = getAttachedSubUser(req);
    await deleteSubSession(token);
    clearSubSessionCookie(req, res);
    if (current?.role === 'admin') {
      clearAuthCookie(req, res, ADMIN_COOKIE_NAME);
    }
    res.json({ ok: true });
  });

  // User referral dashboard (authenticated user sees ONLY their own link and stats)
  app.get('/api/sub/referrals', async (req: Request, res: Response) => {
    const user = requireSubUser(req, res);
    if (!user) return;
    try {
      const dashboard = await getUserReferralDashboard(user.id, resolveRequestOrigin(req));
      res.json({ ok: true, referral: dashboard });
    } catch (error) {
      handleRouteError(res, error, 'Unable to load referral dashboard.');
    }
  });

  // User submits a pending payment claim (does NOT unlock access until admin confirms)
  app.post('/api/sub/payments', async (req: Request, res: Response) => {
    if (!verifySameOriginForMutation(req, res)) return;
    const user = requireSubUser(req, res);
    if (!user) return;
    try {
      const body = (req.body || {}) as {
        plan?: SubPlan;
        amount?: number | string;
        currency?: BillingCurrency;
        paymentMethod?: string;
        reference?: string;
        note?: string;
      };
      const settings = await getSubSettings();
      const plan: SubPlan = body.plan === 'AUTO_TRADING' ? 'AUTO_TRADING' : 'PREMIUM';
      const currency: BillingCurrency = body.currency === 'USD' ? 'USD' : 'ZMW';
      const expectedAmount =
        plan === 'AUTO_TRADING'
          ? currency === 'USD'
            ? settings.autoPriceUsd
            : settings.autoPriceZmw
          : currency === 'USD'
            ? settings.premiumPriceUsd
            : settings.premiumPriceZmw;
      const payment = await createSubPayment({
        userId: user.id,
        plan,
        amount: Number(body.amount) > 0 ? Number(body.amount) : expectedAmount,
        currency,
        paymentMethod: body.paymentMethod,
        reference: body.reference,
        note: body.note,
        isRenewal: user.plan === plan,
      });
      res.status(201).json({ ok: true, payment });
    } catch (error) {
      handleRouteError(res, error, 'Failed to submit payment claim.');
    }
  });

  // MT5 form submission (AUTO_TRADING active users only!)
  app.get('/api/sub/mt5', async (req: Request, res: Response) => {
    const user = requireSubUser(req, res);
    if (!user) return;
    if (!user.canAccessMt5Form) {
      res.status(403).json({
        ok: false,
        error: 'MT5 details form is available for active Auto Trading subscribers only.',
      });
      return;
    }
    try {
      const mt5 = await getUserMt5Summary(user.id);
      res.json({ ok: true, mt5 });
    } catch (error) {
      handleRouteError(res, error, 'Unable to load MT5 details.');
    }
  });

  app.post('/api/sub/mt5', async (req: Request, res: Response) => {
    if (!verifySameOriginForMutation(req, res)) return;
    const user = requireSubUser(req, res);
    if (!user) return;
    if (!user.canAccessMt5Form) {
      res.status(403).json({
        ok: false,
        error: 'Active Auto Trading subscription is required to submit MT5 details.',
      });
      return;
    }
    try {
      const body = (req.body || {}) as {
        broker?: string;
        accountType?: Mt5AccountType;
        mt5Login?: string;
        mt5Server?: string;
        mt5Password?: string;
        lotSize?: string | number;
        followerSymbolOverride?: string;
        consentAccepted?: boolean;
      };
      const mt5 = await upsertUserMt5Account({
        userId: user.id,
        broker: body.broker || '',
        accountType: body.accountType === 'Live' ? 'Live' : 'Demo',
        mt5Login: body.mt5Login || '',
        mt5Server: body.mt5Server || '',
        mt5Password: body.mt5Password || '',
        lotSize: String(body.lotSize ?? ''),
        followerSymbolOverride: body.followerSymbolOverride || '',
        consentAccepted: body.consentAccepted === true,
      });
      res.json({ ok: true, mt5 });
    } catch (error) {
      handleRouteError(res, error, 'Failed to save MT5 details.');
    }
  });

  // --- ADMIN SUBSCRIPTION, PAYMENT, REFERRAL & MT5 MANAGEMENT ---
  app.get('/api/admin/sub/users', async (req: Request, res: Response) => {
    if (!requireAdmin(req, res)) return;
    try {
      const q = typeof req.query.q === 'string' ? req.query.q : undefined;
      const [users, settings] = await Promise.all([listAllSubUsers(q), getSubSettings()]);
      res.json({ ok: true, users, plans: buildDynamicPlans(settings) });
    } catch (error) {
      handleRouteError(res, error, 'Unable to load subscription users.');
    }
  });

  app.post('/api/admin/sub/users/:id/action', async (req: Request, res: Response) => {
    if (!verifySameOriginForMutation(req, res)) return;
    if (!requireAdmin(req, res)) return;
    try {
      const userId = Number(req.params.id);
      const body = (req.body || {}) as {
        action?: AdminSubUserAction;
        plan?: SubPlan;
        days?: number;
        reason?: string;
      };
      const updated = await applyAdminSubUserAction({
        userId,
        action: body.action as AdminSubUserAction,
        plan: body.plan,
        days: body.days,
        reason: body.reason,
        actor: getAdminActor(req),
      });
      res.json({ ok: true, user: updated });
    } catch (error) {
      handleRouteError(res, error, 'Failed to update subscription user.');
    }
  });

  app.get('/api/admin/sub/payment-settings', async (req: Request, res: Response) => {
    if (!requireAdmin(req, res)) return;
    try {
      const settings = await getSubSettings();
      res.json({ ok: true, settings, plans: buildDynamicPlans(settings) });
    } catch (error) {
      handleRouteError(res, error, 'Unable to load payment settings.');
    }
  });

  app.post('/api/admin/sub/payment-settings', async (req: Request, res: Response) => {
    if (!verifySameOriginForMutation(req, res)) return;
    if (!requireAdmin(req, res)) return;
    try {
      const body = (req.body || {}) as Record<string, unknown>;
      const actor = getAdminActor(req);
      const settings = await updateSubSettings(
        {
          mtnNumber: typeof body.mtnNumber === 'string' ? body.mtnNumber : undefined,
          mtnName: typeof body.mtnName === 'string' ? body.mtnName : undefined,
          airtelNumber: typeof body.airtelNumber === 'string' ? body.airtelNumber : undefined,
          airtelName: typeof body.airtelName === 'string' ? body.airtelName : undefined,
          zamtelNumber: typeof body.zamtelNumber === 'string' ? body.zamtelNumber : undefined,
          zamtelName: typeof body.zamtelName === 'string' ? body.zamtelName : undefined,
          binanceUid: typeof body.binanceUid === 'string' ? body.binanceUid : undefined,
          binanceUsdtAddress:
            typeof body.binanceUsdtAddress === 'string' ? body.binanceUsdtAddress : undefined,
          binanceUsdtNetwork:
            typeof body.binanceUsdtNetwork === 'string' ? body.binanceUsdtNetwork : undefined,
          adminWhatsappNumber:
            typeof body.adminWhatsappNumber === 'string' ? body.adminWhatsappNumber : undefined,
          paymentInstructions:
            typeof body.paymentInstructions === 'string' ? body.paymentInstructions : undefined,
          telegramChannelLink:
            typeof body.telegramChannelLink === 'string' ? body.telegramChannelLink : undefined,
          premiumPriceZmw: body.premiumPriceZmw !== undefined ? Number(body.premiumPriceZmw) : undefined,
          premiumPriceUsd: body.premiumPriceUsd !== undefined ? Number(body.premiumPriceUsd) : undefined,
          premiumDurationDays:
            body.premiumDurationDays !== undefined ? Number(body.premiumDurationDays) : undefined,
          autoPriceZmw: body.autoPriceZmw !== undefined ? Number(body.autoPriceZmw) : undefined,
          autoPriceUsd: body.autoPriceUsd !== undefined ? Number(body.autoPriceUsd) : undefined,
          autoDurationDays:
            body.autoDurationDays !== undefined ? Number(body.autoDurationDays) : undefined,
          trialDurationHours:
            body.trialDurationHours !== undefined ? Number(body.trialDurationHours) : undefined,
          telegramAutoRevoke:
            typeof body.telegramAutoRevoke === 'boolean' ? body.telegramAutoRevoke : undefined,
          referralEnabled:
            typeof body.referralEnabled === 'boolean' ? body.referralEnabled : undefined,
          referralBonusType:
            body.referralBonusType === 'FIXED' || body.referralBonusType === 'PERCENTAGE'
              ? body.referralBonusType
              : undefined,
          referralBonusValue:
            body.referralBonusValue !== undefined ? Number(body.referralBonusValue) : undefined,
          referralBonusCurrency:
            body.referralBonusCurrency === 'USD' || body.referralBonusCurrency === 'ZMW'
              ? body.referralBonusCurrency
              : undefined,
          referralEligiblePlans: Array.isArray(body.referralEligiblePlans)
            ? (body.referralEligiblePlans as SubPlan[])
            : undefined,
          referralRecurring:
            typeof body.referralRecurring === 'boolean' ? body.referralRecurring : undefined,
          referralMinPayment:
            body.referralMinPayment !== undefined ? Number(body.referralMinPayment) : undefined,
          referralRequireApproval:
            typeof body.referralRequireApproval === 'boolean'
              ? body.referralRequireApproval
              : undefined,
        },
        actor
      );
      res.json({ ok: true, settings, plans: buildDynamicPlans(settings) });
    } catch (error) {
      handleRouteError(res, error, 'Failed to save payment settings.');
    }
  });

  // Payment Management
  app.get('/api/admin/sub/payments', async (req: Request, res: Response) => {
    if (!requireAdmin(req, res)) return;
    try {
      const payments = await listSubPayments(250);
      res.json({ ok: true, payments });
    } catch (error) {
      handleRouteError(res, error, 'Unable to load payment records.');
    }
  });

  app.post('/api/admin/sub/payments', async (req: Request, res: Response) => {
    if (!verifySameOriginForMutation(req, res)) return;
    if (!requireAdmin(req, res)) return;
    try {
      const body = (req.body || {}) as {
        userId?: number;
        plan?: SubPlan;
        amount?: number;
        currency?: BillingCurrency;
        paymentMethod?: string;
        reference?: string;
        durationDays?: number;
        note?: string;
        isRenewal?: boolean;
      };
      const payment = await createSubPayment({
        userId: Number(body.userId),
        plan: body.plan as SubPlan,
        amount: Number(body.amount),
        currency: body.currency === 'USD' ? 'USD' : 'ZMW',
        paymentMethod: body.paymentMethod,
        reference: body.reference,
        durationDays: body.durationDays,
        note: body.note,
        isRenewal: body.isRenewal,
      });
      res.status(201).json({ ok: true, payment });
    } catch (error) {
      handleRouteError(res, error, 'Failed to record payment.');
    }
  });

  app.post('/api/admin/sub/payments/:id/status', async (req: Request, res: Response) => {
    if (!verifySameOriginForMutation(req, res)) return;
    if (!requireAdmin(req, res)) return;
    try {
      const paymentId = Number(req.params.id);
      const body = (req.body || {}) as {
        status?: 'CONFIRMED' | 'REJECTED' | 'REFUNDED';
        note?: string;
      };
      if (
        body.status !== 'CONFIRMED' &&
        body.status !== 'REJECTED' &&
        body.status !== 'REFUNDED'
      ) {
        res.status(400).json({ ok: false, error: 'Status must be CONFIRMED, REJECTED, or REFUNDED.' });
        return;
      }
      const result = await updateSubPaymentStatus({
        paymentId,
        status: body.status,
        note: body.note,
        actor: getAdminActor(req),
      });
      res.json({ ok: true, ...result });
    } catch (error) {
      handleRouteError(res, error, 'Failed to update payment status.');
    }
  });

  // Referral Management & CSV Export
  app.get('/api/admin/sub/referrals', async (req: Request, res: Response) => {
    if (!requireAdmin(req, res)) return;
    try {
      const [referrals, relationships] = await Promise.all([
        listAdminReferrals(300),
        listAdminReferralRelationships(),
      ]);
      res.json({ ok: true, referrals, relationships });
    } catch (error) {
      handleRouteError(res, error, 'Unable to load referral records.');
    }
  });

  app.post('/api/admin/sub/referrals/:id/status', async (req: Request, res: Response) => {
    if (!verifySameOriginForMutation(req, res)) return;
    if (!requireAdmin(req, res)) return;
    try {
      const referralId = Number(req.params.id);
      const body = (req.body || {}) as {
        status?: 'APPROVED' | 'REJECTED' | 'PAID';
        adminNote?: string;
      };
      const referral = await updateAdminReferralStatus({
        referralId,
        status: body.status as 'APPROVED' | 'REJECTED' | 'PAID',
        adminNote: body.adminNote,
        actor: getAdminActor(req),
      });
      res.json({ ok: true, referral });
    } catch (error) {
      handleRouteError(res, error, 'Failed to update referral bonus status.');
    }
  });

  app.get('/api/admin/sub/referrals/export.csv', async (req: Request, res: Response) => {
    if (!requireAdmin(req, res)) return;
    try {
      const csv = await exportAdminReferralsCsv();
      res.setHeader('Content-Type', 'text/csv; charset=utf-8');
      res.setHeader('Content-Disposition', 'attachment; filename="gold-ai-trader-referrals.csv"');
      res.setHeader('Cache-Control', 'no-store');
      res.send(csv);
    } catch (error) {
      handleRouteError(res, error, 'Failed to export referral CSV.');
    }
  });

  // MT5 subscriber management
  app.get('/api/admin/sub/mt5-users', async (req: Request, res: Response) => {
    if (!requireAdmin(req, res)) return;
    try {
      const rows = await listAdminMt5Users();
      res.setHeader('Cache-Control', 'no-store');
      res.json({ ok: true, mt5Users: rows });
    } catch (error) {
      handleRouteError(res, error, 'Unable to load MT5 users.');
    }
  });

  app.post('/api/admin/sub/mt5-users/:userId/reveal-password', async (req: Request, res: Response) => {
    if (!verifySameOriginForMutation(req, res)) return;
    if (!requireAdmin(req, res)) return;
    try {
      const userId = Number(req.params.userId);
      const password = await revealAdminMt5Password(userId);
      res.setHeader('Cache-Control', 'no-store');
      res.json({ ok: true, userId, password });
    } catch (error) {
      handleRouteError(res, error, 'Unable to reveal MT5 password.');
    }
  });

  app.post('/api/admin/sub/mt5-users/:userId/status', async (req: Request, res: Response) => {
    if (!verifySameOriginForMutation(req, res)) return;
    if (!requireAdmin(req, res)) return;
    try {
      const userId = Number(req.params.userId);
      const body = (req.body || {}) as {
        status?: Mt5Status;
        adminNote?: string;
        verified?: boolean;
      };
      const mt5 = await updateAdminMt5Status({
        userId,
        status: body.status as Mt5Status,
        adminNote: typeof body.adminNote === 'string' ? body.adminNote : undefined,
        verified: body.verified === true,
        actor: getAdminActor(req),
      });
      res.json({ ok: true, mt5 });
    } catch (error) {
      handleRouteError(res, error, 'Failed to update MT5 status.');
    }
  });

  app.post('/api/admin/sub/mt5-users/:userId/update', async (req: Request, res: Response) => {
    if (!verifySameOriginForMutation(req, res)) return;
    if (!requireAdmin(req, res)) return;
    try {
      const userId = Number(req.params.userId);
      const body = (req.body || {}) as {
        broker?: string;
        accountType?: Mt5AccountType;
        mt5Login?: string;
        mt5Server?: string;
        lotSize?: string;
        followerSymbolOverride?: string;
        adminNote?: string;
      };
      const mt5 = await updateAdminMt5Details({
        userId,
        ...body,
        actor: getAdminActor(req),
      });
      res.json({ ok: true, mt5 });
    } catch (error) {
      handleRouteError(res, error, 'Failed to update MT5 details.');
    }
  });

  // --- XM MT5 MASTER ACCOUNT & TICKERALL COPY TRADING ROUTES ---
  app.get('/api/admin/xm-master/status', async (req: Request, res: Response) => {
    if (!requireAdmin(req, res)) return;
    try {
      const config = await getXmMasterPublicConfig();
      res.setHeader('Cache-Control', 'no-store');
      res.json({ ok: true, master: config });
    } catch (error) {
      handleRouteError(res, error, 'Unable to load XM Master status.');
    }
  });

  app.post('/api/admin/xm-master/config', async (req: Request, res: Response) => {
    if (!verifySameOriginForMutation(req, res)) return;
    if (!requireAdmin(req, res)) return;
    try {
      const body = (req.body || {}) as Record<string, unknown>;
      const master = await saveXmMasterConfig(
        {
          accountMode:
            body.accountMode === 'LIVE' || body.accountMode === 'DEMO'
              ? (body.accountMode as XmAccountMode)
              : undefined,
          symbol: typeof body.symbol === 'string' ? body.symbol : undefined,
          defaultLotSize:
            body.defaultLotSize !== undefined ? String(body.defaultLotSize) : undefined,
          copySetId: typeof body.copySetId === 'string' ? body.copySetId : undefined,
          demoServer: typeof body.demoServer === 'string' ? body.demoServer : undefined,
          demoAccountNumber:
            typeof body.demoAccountNumber === 'string' ? body.demoAccountNumber : undefined,
          demoPassword: typeof body.demoPassword === 'string' ? body.demoPassword : undefined,
          liveServer: typeof body.liveServer === 'string' ? body.liveServer : undefined,
          liveAccountNumber:
            typeof body.liveAccountNumber === 'string' ? body.liveAccountNumber : undefined,
          livePassword: typeof body.livePassword === 'string' ? body.livePassword : undefined,
          masterTradingEnabled:
            typeof body.masterTradingEnabled === 'boolean' ? body.masterTradingEnabled : undefined,
          liveTradingActivated:
            typeof body.liveTradingActivated === 'boolean' ? body.liveTradingActivated : undefined,
        },
        getAdminActor(req)
      );
      res.setHeader('Cache-Control', 'no-store');
      res.json({ ok: true, master });
    } catch (error) {
      handleRouteError(res, error, 'Failed to save XM Master config.');
    }
  });

  app.post('/api/admin/xm-master/connect', async (req: Request, res: Response) => {
    if (!verifySameOriginForMutation(req, res)) return;
    if (!requireAdmin(req, res)) return;
    try {
      const master = await connectXmMasterAccount(getAdminActor(req));
      res.setHeader('Cache-Control', 'no-store');
      res.json({ ok: master.connectionStatus === 'CONNECTED', master });
    } catch (error) {
      handleRouteError(res, error, 'Failed to connect XM Master account.');
    }
  });

  app.post('/api/admin/xm-master/refresh', async (req: Request, res: Response) => {
    if (!verifySameOriginForMutation(req, res)) return;
    if (!requireAdmin(req, res)) return;
    try {
      const master = await refreshXmMasterStatus(getAdminActor(req));
      res.json({ ok: true, master });
    } catch (error) {
      handleRouteError(res, error, 'Failed to refresh XM Master status.');
    }
  });

  app.post('/api/admin/xm-master/disconnect', async (req: Request, res: Response) => {
    if (!verifySameOriginForMutation(req, res)) return;
    if (!requireAdmin(req, res)) return;
    try {
      const master = await disconnectXmMasterAccount(getAdminActor(req));
      res.json({ ok: true, master });
    } catch (error) {
      handleRouteError(res, error, 'Failed to disconnect XM Master account.');
    }
  });

  app.post('/api/admin/xm-master/execute', async (req: Request, res: Response) => {
    if (!verifySameOriginForMutation(req, res)) return;
    if (!requireAdmin(req, res)) return;
    try {
      const body = (req.body || {}) as {
        signalId?: string;
        symbol?: string;
        side?: 'BUY' | 'SELL';
        volume?: number;
        stopLoss?: number;
        takeProfit?: number;
        idempotencyKey?: string;
      };
      if (body.side !== 'BUY' && body.side !== 'SELL') {
        res.status(400).json({ ok: false, error: 'Order side must be BUY or SELL.' });
        return;
      }
      const result = await executeMasterGoldSignalOrder({
        signalId: body.signalId || `manual-${Date.now()}`,
        symbol: body.symbol || 'GOLD',
        side: body.side,
        volume: body.volume,
        stopLoss: body.stopLoss,
        takeProfit: body.takeProfit,
        idempotencyKey: body.idempotencyKey || `manual:${Date.now()}:${Math.random().toString(36).slice(2, 8)}`,
        actor: getAdminActor(req),
      });
      res.status(result.ok ? 200 : 400).json(result);
    } catch (error) {
      handleRouteError(res, error, 'Order execution failed.');
    }
  });

  // Official TickerAll Copy Sets proxy (/v1/copy/sets)
  app.get('/api/admin/copy-sets', async (req: Request, res: Response) => {
    if (!requireAdmin(req, res)) return;
    try {
      const sets = await listTickerAllCopySets();
      res.json({ ok: true, copySets: sets });
    } catch (error) {
      handleRouteError(res, error, 'Unable to load TickerAll Copy Sets.');
    }
  });

  app.post('/api/admin/copy-sets', async (req: Request, res: Response) => {
    if (!verifySameOriginForMutation(req, res)) return;
    if (!requireAdmin(req, res)) return;
    try {
      const body = (req.body || {}) as {
        name?: string;
        masterAccountId?: string;
        followers?: TickerAllCopyFollowerInput[];
      };
      if (!body.name || !body.masterAccountId) {
        res.status(400).json({ ok: false, error: 'Copy set name and masterAccountId are required.' });
        return;
      }
      const created = await createTickerAllCopySet({
        name: body.name,
        masterAccountId: body.masterAccountId,
        followers: Array.isArray(body.followers) ? body.followers : [],
      });
      await writeSystemLog({
        category: 'TICKERALL',
        level: 'INFO',
        message: `TickerAll Copy Set created (${created.id || body.name})`,
        actor: getAdminActor(req),
      });
      res.status(201).json({ ok: true, copySet: created });
    } catch (error) {
      handleRouteError(res, error, 'Failed to create TickerAll Copy Set.');
    }
  });

  app.patch('/api/admin/copy-sets/:id', async (req: Request, res: Response) => {
    if (!verifySameOriginForMutation(req, res)) return;
    if (!requireAdmin(req, res)) return;
    try {
      const body = (req.body || {}) as {
        name?: string;
        state?: 'armed' | 'paused';
        followers?: TickerAllCopyFollowerInput[];
      };
      const updated = await updateTickerAllCopySet(req.params.id, body);
      await writeSystemLog({
        category: 'TICKERALL',
        level: 'INFO',
        message: `TickerAll Copy Set updated (${req.params.id}, state=${body.state ?? 'unchanged'})`,
        actor: getAdminActor(req),
      });
      res.json({ ok: true, copySet: updated });
    } catch (error) {
      handleRouteError(res, error, 'Failed to update TickerAll Copy Set.');
    }
  });

  app.delete('/api/admin/copy-sets/:id', async (req: Request, res: Response) => {
    if (!verifySameOriginForMutation(req, res)) return;
    if (!requireAdmin(req, res)) return;
    try {
      const result = await deleteTickerAllCopySet(req.params.id);
      await writeSystemLog({
        category: 'TICKERALL',
        level: 'INFO',
        message: `TickerAll Copy Set deleted (${req.params.id})`,
        actor: getAdminActor(req),
      });
      res.json({ ok: true, ...result });
    } catch (error) {
      handleRouteError(res, error, 'Failed to delete TickerAll Copy Set.');
    }
  });

  // Trading Activity & System Logs
  app.get('/api/admin/trading-activity', async (req: Request, res: Response) => {
    if (!requireAdmin(req, res)) return;
    try {
      const logs = await listTradingActivityLogs(200);
      res.json({ ok: true, logs });
    } catch (error) {
      handleRouteError(res, error, 'Unable to load trading activity logs.');
    }
  });

  app.get('/api/admin/system-logs', async (req: Request, res: Response) => {
    if (!requireAdmin(req, res)) return;
    try {
      const category = typeof req.query.category === 'string' ? req.query.category : undefined;
      const logs = await listSystemLogs(200, category);
      res.json({ ok: true, logs });
    } catch (error) {
      handleRouteError(res, error, 'Unable to load system logs.');
    }
  });

  void createSubSession;
}
