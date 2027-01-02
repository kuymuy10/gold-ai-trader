import { useEffect, useState } from 'react';
import { Gift, Lock, LogIn, ShieldCheck, UserPlus } from 'lucide-react';
import { SUB_PLANS, type SubPlan, type SubPlanMeta, type SubSessionPayload } from '../types/subscription';

interface SubscriptionAuthScreenProps {
  onAuthenticated: (payload: SubSessionPayload) => void;
  onNavigateAdmin: () => void;
}

export function SubscriptionAuthScreen({
  onAuthenticated,
  onNavigateAdmin,
}: SubscriptionAuthScreenProps) {
  const [mode, setMode] = useState<'login' | 'register'>(() => {
    if (typeof window === 'undefined') return 'login';
    const path = window.location.pathname.toLowerCase();
    const params = new URLSearchParams(window.location.search);
    if (path === '/register' || params.get('ref')) return 'register';
    return 'login';
  });
  const [referralCode, setReferralCode] = useState<string>(() => {
    if (typeof window === 'undefined') return '';
    const params = new URLSearchParams(window.location.search);
    return (params.get('ref') || '').trim().toUpperCase();
  });
  const [plans, setPlans] = useState<Record<SubPlan, SubPlanMeta>>(SUB_PLANS);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [loginEmail, setLoginEmail] = useState('');
  const [loginPassword, setLoginPassword] = useState('');

  const [fullName, setFullName] = useState('');
  const [email, setEmail] = useState('');
  const [phone, setPhone] = useState('');
  const [password, setPassword] = useState('');

  useEffect(() => {
    let active = true;
    fetch('/api/sub/payment-settings')
      .then((r) => r.json())
      .then((json: { ok?: boolean; plans?: Record<SubPlan, SubPlanMeta> }) => {
        if (active && json.ok && json.plans) {
          setPlans(json.plans);
        }
      })
      .catch(() => undefined);
    return () => {
      active = false;
    };
  }, []);

  const trialHours = plans.FREE_TRIAL.durationHours ?? plans.FREE_TRIAL.durationDays * 24;

  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setBusy(true);
    try {
      const res = await fetch('/api/sub/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: loginEmail.trim(), password: loginPassword }),
      });
      const json = (await res.json().catch(() => ({}))) as Partial<SubSessionPayload> & {
        ok?: boolean;
        error?: string;
      };
      if (!res.ok || !json.ok || !json.user) {
        setError(json.error || 'Invalid email or password.');
        return;
      }
      onAuthenticated(json as SubSessionPayload);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to sign in right now.');
    } finally {
      setBusy(false);
    }
  };

  const handleRegister = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setBusy(true);
    try {
      const res = await fetch('/api/sub/register', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          fullName: fullName.trim(),
          email: email.trim(),
          phone: phone.trim(),
          password,
          referralCode: referralCode.trim() || undefined,
        }),
      });
      const json = (await res.json().catch(() => ({}))) as Partial<SubSessionPayload> & {
        ok?: boolean;
        error?: string;
      };
      if (!res.ok || !json.ok || !json.user) {
        setError(json.error || 'Registration failed.');
        return;
      }
      onAuthenticated(json as SubSessionPayload);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to create account right now.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="min-h-screen bg-[#0B0F17] text-slate-100 flex flex-col justify-center py-8 px-4">
      <div className="w-full max-w-3xl mx-auto space-y-6">
        <div className="text-center space-y-2">
          <div className="inline-flex items-center gap-2 px-3 py-1 rounded border border-[#D4A853]/35 bg-[#D4A853]/10 text-[#E5B85C] text-[11px] font-semibold uppercase tracking-wider">
            <ShieldCheck className="w-3.5 h-3.5" />
            GOLD · AI SIGNAL &amp; XM MASTER PLATFORM
          </div>
          <h1 className="text-2xl sm:text-3xl font-display font-bold text-white">
            Gold AI Trader
          </h1>
          <p className="text-xs sm:text-sm text-slate-400">
            Live GOLD signals powered by TickerAll, SMC, EMA 9/21/50/200, Stochastic &amp; Telegram alerts.
          </p>
        </div>

        {/* Auth Card */}
        <div className="border border-white/10 bg-[#111722] rounded-xl overflow-hidden shadow-xl">
          <div className="grid grid-cols-2 border-b border-white/8 bg-[#0E131D]">
            <button
              type="button"
              onClick={() => {
                setMode('login');
                setError(null);
              }}
              className={`min-h-[48px] flex items-center justify-center gap-2 text-xs font-semibold uppercase tracking-wider transition-colors ${
                mode === 'login'
                  ? 'text-[#E5B85C] border-b-2 border-[#D4A853] bg-[#111722]'
                  : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              <LogIn className="w-3.5 h-3.5" />
              Login
            </button>
            <button
              type="button"
              onClick={() => {
                setMode('register');
                setError(null);
              }}
              className={`min-h-[48px] flex items-center justify-center gap-2 text-xs font-semibold uppercase tracking-wider transition-colors ${
                mode === 'register'
                  ? 'text-[#E5B85C] border-b-2 border-[#D4A853] bg-[#111722]'
                  : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              <UserPlus className="w-3.5 h-3.5" />
              Register ({trialHours}h Trial)
            </button>
          </div>

          <div className="p-5 sm:p-6 space-y-4">
            {error && (
              <div className="rounded-lg border border-rose-500/40 bg-rose-950/30 px-3.5 py-2.5 text-xs text-rose-200">
                {error}
              </div>
            )}

            {mode === 'login' ? (
              <form onSubmit={handleLogin} className="space-y-4">
                <label className="block text-xs">
                  <span className="text-slate-300 font-medium">Email Address</span>
                  <input
                    type="email"
                    required
                    autoComplete="email"
                    placeholder="you@example.com"
                    value={loginEmail}
                    onChange={(e) => setLoginEmail(e.target.value)}
                    className="mt-1.5 w-full min-h-[44px] px-3.5 py-2 rounded-lg bg-[#0B0F17] border border-white/12 text-slate-100 text-sm focus:outline-none focus:border-[#D4A853]"
                  />
                </label>

                <label className="block text-xs">
                  <span className="text-slate-300 font-medium">Password</span>
                  <input
                    type="password"
                    required
                    autoComplete="current-password"
                    placeholder="Enter your password"
                    value={loginPassword}
                    onChange={(e) => setLoginPassword(e.target.value)}
                    className="mt-1.5 w-full min-h-[44px] px-3.5 py-2 rounded-lg bg-[#0B0F17] border border-white/12 text-slate-100 text-sm focus:outline-none focus:border-[#D4A853]"
                  />
                </label>

                <button
                  type="submit"
                  disabled={busy}
                  className="w-full min-h-[46px] rounded-lg bg-[#D4A853] hover:bg-[#E0B866] text-[#0B0F17] text-sm font-bold disabled:opacity-50 transition-colors"
                >
                  {busy ? 'Signing in...' : 'Login to Gold AI Trader'}
                </button>
              </form>
            ) : (
              <form onSubmit={handleRegister} className="space-y-4">
                <div className="rounded-lg border border-emerald-500/30 bg-emerald-950/20 px-3.5 py-2.5 text-xs text-emerald-200 flex items-start gap-2">
                  <Lock className="w-4 h-4 text-emerald-400 shrink-0 mt-0.5" />
                  <span>
                    New accounts automatically start with a <strong>{trialHours}-hour Free Trial</strong> (bot &amp; GOLD signals dashboard only). One trial per email and phone number; no auto-renewal.
                  </span>
                </div>

                {referralCode && (
                  <div className="rounded-lg border border-[#D4A853]/40 bg-[#D4A853]/10 px-3.5 py-2.5 text-xs text-[#F3CF7F] flex items-center gap-2">
                    <Gift className="w-4 h-4 text-[#D4A853] shrink-0" />
                    <span>
                      Invitation code applied: <strong className="font-mono">{referralCode}</strong>
                    </span>
                  </div>
                )}

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                  <label className="block text-xs">
                    <span className="text-slate-300 font-medium">Full Name *</span>
                    <input
                      type="text"
                      required
                      placeholder="John Banda"
                      value={fullName}
                      onChange={(e) => setFullName(e.target.value)}
                      className="mt-1.5 w-full min-h-[44px] px-3.5 py-2 rounded-lg bg-[#0B0F17] border border-white/12 text-slate-100 text-sm focus:outline-none focus:border-[#D4A853]"
                    />
                  </label>
                  <label className="block text-xs">
                    <span className="text-slate-300 font-medium">Phone / WhatsApp Number *</span>
                    <input
                      type="tel"
                      required
                      placeholder="+260971234567"
                      value={phone}
                      onChange={(e) => setPhone(e.target.value)}
                      className="mt-1.5 w-full min-h-[44px] px-3.5 py-2 rounded-lg bg-[#0B0F17] border border-white/12 text-slate-100 text-sm font-mono focus:outline-none focus:border-[#D4A853]"
                    />
                  </label>
                  <label className="block text-xs">
                    <span className="text-slate-300 font-medium">Email Address *</span>
                    <input
                      type="email"
                      required
                      autoComplete="email"
                      placeholder="you@example.com"
                      value={email}
                      onChange={(e) => setEmail(e.target.value)}
                      className="mt-1.5 w-full min-h-[44px] px-3.5 py-2 rounded-lg bg-[#0B0F17] border border-white/12 text-slate-100 text-sm focus:outline-none focus:border-[#D4A853]"
                    />
                  </label>
                  <label className="block text-xs">
                    <span className="text-slate-300 font-medium">Password (min 6 chars) *</span>
                    <input
                      type="password"
                      required
                      minLength={6}
                      autoComplete="new-password"
                      placeholder="Create a password"
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      className="mt-1.5 w-full min-h-[44px] px-3.5 py-2 rounded-lg bg-[#0B0F17] border border-white/12 text-slate-100 text-sm focus:outline-none focus:border-[#D4A853]"
                    />
                  </label>
                  <label className="block text-xs sm:col-span-2">
                    <span className="text-slate-400 font-medium">Invitation / Referral Code (optional)</span>
                    <input
                      type="text"
                      placeholder="e.g. GOLD-ABCD1234"
                      value={referralCode}
                      onChange={(e) => setReferralCode(e.target.value.toUpperCase())}
                      className="mt-1.5 w-full min-h-[44px] px-3.5 py-2 rounded-lg bg-[#0B0F17] border border-white/12 text-slate-100 text-xs font-mono focus:outline-none focus:border-[#D4A853]"
                    />
                  </label>
                </div>

                <button
                  type="submit"
                  disabled={busy}
                  className="w-full min-h-[46px] rounded-lg bg-[#D4A853] hover:bg-[#E0B866] text-[#0B0F17] text-sm font-bold disabled:opacity-50 transition-colors"
                >
                  {busy ? 'Creating account...' : `Create Account & Start ${trialHours}-Hour Free Trial`}
                </button>
              </form>
            )}
          </div>
        </div>

        {/* 3 Subscription Plans Overview (dynamically synced with Admin pricing) */}
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
          {([plans.FREE_TRIAL, plans.PREMIUM, plans.AUTO_TRADING] as const).map((p) => (
            <div
              key={p.id}
              className={`rounded-xl border p-4 space-y-2 ${
                p.id === 'PREMIUM'
                  ? 'border-[#D4A853]/50 bg-[#111722]'
                  : 'border-white/10 bg-[#0E131D]'
              }`}
            >
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-bold uppercase tracking-wider text-white">
                  {p.label}
                </span>
                <span className="text-[10px] font-mono text-[#E5B85C]">
                  {p.id === 'FREE_TRIAL' ? `${trialHours}h` : `${p.durationDays}d`}
                </span>
              </div>
              <div className="font-mono text-lg font-bold text-[#E5B85C]">
                {p.priceDisplay}
              </div>
              <ul className="space-y-1 text-[11px] text-slate-400">
                {p.features.map((f) => (
                  <li key={f} className="flex items-start gap-1.5">
                    <span className="text-emerald-400">•</span>
                    <span>{f}</span>
                  </li>
                ))}
              </ul>
            </div>
          ))}
        </div>

        <div className="text-center">
          <a
            href="/admin"
            onClick={(e) => {
              e.preventDefault();
              onNavigateAdmin();
            }}
            className="text-xs text-slate-500 hover:text-[#E5B85C] transition-colors"
          >
            Admin Panel (/admin)
          </a>
        </div>
      </div>
    </div>
  );
}
