import type { Express, NextFunction, Request, Response } from 'express';
import {
  SUB_SESSION_COOKIE_NAME,
  SubDomainError,
  applyAdminSubUserAction,
  createSubSession,
  deleteSubSession,
  getSubSessionUser,
  getSubSettings,
  getUserMt5Summary,
  listAdminMt5Users,
  listAllSubUsers,
  loginSubUser,
  registerSubUser,
  revealAdminMt5Password,
  stripPublicPaymentSettings,
  updateAdminMt5Status,
  updateSubSettings,
  upsertUserMt5Account,
} from '../src/db/subscriptions.ts';
import {
  SUB_PLANS,
  type AdminSubUserAction,
  type Mt5Status,
  type SubPlan,
  type SubSessionPayload,
  type SubUserProfile,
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
 * only when the cookie is present (never queries DB on startup or unauthenticated requests).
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
  if (!user) {
    return {
      authenticated: false,
      user: null,
      telegramChannelLink: null,
      mt5: null,
      paymentSettings,
      plans: SUB_PLANS,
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
    plans: SUB_PLANS,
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
        plans: SUB_PLANS,
      });
    } catch (error) {
      handleRouteError(res, error, 'Unable to load payment settings.');
    }
  });

  // Register new account (unique email + unique phone, one-time 3-day FREE_TRIAL unless ADMIN_EMAIL)
  app.post('/api/sub/register', async (req: Request, res: Response) => {
    if (!verifySameOriginForMutation(req, res)) return;
    try {
      const body = (req.body || {}) as {
        fullName?: string;
        email?: string;
        phone?: string;
        password?: string;
      };
      const { user, sessionToken } = await registerSubUser({
        fullName: body.fullName || '',
        email: body.email || '',
        phone: body.phone || '',
        password: body.password || '',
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
      const body = (req.body || {}) as {
        email?: string;
        password?: string;
      };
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
        mt5Login?: string;
        mt5Server?: string;
        mt5Password?: string;
        lotSize?: string | number;
        consentAccepted?: boolean;
      };
      const mt5 = await upsertUserMt5Account({
        userId: user.id,
        broker: body.broker || '',
        mt5Login: body.mt5Login || '',
        mt5Server: body.mt5Server || '',
        mt5Password: body.mt5Password || '',
        lotSize: String(body.lotSize ?? ''),
        consentAccepted: body.consentAccepted === true,
      });
      res.json({ ok: true, mt5 });
    } catch (error) {
      handleRouteError(res, error, 'Failed to save MT5 details.');
    }
  });

  // --- ADMIN SUBSCRIPTION & PAYMENT MANAGEMENT ---
  app.get('/api/admin/sub/users', async (req: Request, res: Response) => {
    if (!requireAdmin(req, res)) return;
    try {
      const users = await listAllSubUsers();
      res.json({ ok: true, users, plans: SUB_PLANS });
    } catch (error) {
      handleRouteError(res, error, 'Unable to load subscription users.');
    }
  });

  app.post('/api/admin/sub/users/:id/action', async (req: Request, res: Response) => {
    if (!verifySameOriginForMutation(req, res)) return;
    if (!requireAdmin(req, res)) return;
    try {
      const userId = Number(req.params.id);
      const body = (req.body || {}) as { action?: AdminSubUserAction; plan?: SubPlan };
      const updated = await applyAdminSubUserAction({
        userId,
        action: body.action as AdminSubUserAction,
        plan: body.plan,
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
      res.json({ ok: true, settings, plans: SUB_PLANS });
    } catch (error) {
      handleRouteError(res, error, 'Unable to load payment settings.');
    }
  });

  app.post('/api/admin/sub/payment-settings', async (req: Request, res: Response) => {
    if (!verifySameOriginForMutation(req, res)) return;
    if (!requireAdmin(req, res)) return;
    try {
      const body = (req.body || {}) as Record<string, unknown>;
      const actor = getAttachedSubUser(req)?.email || 'Admin';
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
        },
        actor
      );
      res.json({ ok: true, settings });
    } catch (error) {
      handleRouteError(res, error, 'Failed to save payment settings.');
    }
  });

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
      const body = (req.body || {}) as { status?: Mt5Status; adminNote?: string };
      const mt5 = await updateAdminMt5Status({
        userId,
        status: body.status as Mt5Status,
        adminNote: typeof body.adminNote === 'string' ? body.adminNote : undefined,
      });
      res.json({ ok: true, mt5 });
    } catch (error) {
      handleRouteError(res, error, 'Failed to update MT5 status.');
    }
  });

  // Helper export check so callers can also create sessions programmatically if needed
  void createSubSession;
}
