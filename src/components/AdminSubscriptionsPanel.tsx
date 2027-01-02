import { useCallback, useEffect, useState } from 'react';
import {
  Check,
  CheckCircle2,
  Copy,
  Eye,
  EyeOff,
  RefreshCw,
  Save,
  Search,
  Server,
  Users,
  Wallet,
} from 'lucide-react';
import type {
  AdminMt5UserRow,
  AdminSubUserAction,
  Mt5Status,
  SubAdminSettings,
  SubPlan,
  SubUserProfile,
} from '../types/subscription';

type SubAdminTab = 'users' | 'payment' | 'mt5';

interface AdminSubscriptionsPanelProps {
  initialTab?: SubAdminTab;
  planFilter?: 'ALL' | SubPlan;
}

export function AdminSubscriptionsPanel({
  initialTab = 'users',
  planFilter = 'ALL',
}: AdminSubscriptionsPanelProps = {}) {
  const [tab, setTab] = useState<SubAdminTab>(initialTab);
  const [activePlanFilter, setActivePlanFilter] = useState<'ALL' | SubPlan>(planFilter);
  const [loading, setLoading] = useState(false);
  const [busyKey, setBusyKey] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [copiedMt5Id, setCopiedMt5Id] = useState<number | null>(null);

  const [users, setUsers] = useState<SubUserProfile[]>([]);
  const [search, setSearch] = useState('');

  const [settings, setSettings] = useState<SubAdminSettings>({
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
    paymentInstructions: '',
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
    updatedAt: '',
    updatedBy: '',
  });

  const [mt5Rows, setMt5Rows] = useState<AdminMt5UserRow[]>([]);
  const [revealedPasswords, setRevealedPasswords] = useState<Record<number, string>>({});
  const [noteDrafts, setNoteDrafts] = useState<Record<number, string>>({});

  const loadAll = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [usersRes, payRes, mt5Res] = await Promise.all([
        fetch('/api/admin/sub/users', { cache: 'no-store' }),
        fetch('/api/admin/sub/payment-settings', { cache: 'no-store' }),
        fetch('/api/admin/sub/mt5-users', { cache: 'no-store' }),
      ]);
      const usersJson = (await usersRes.json().catch(() => ({}))) as {
        ok?: boolean;
        users?: SubUserProfile[];
        error?: string;
      };
      const payJson = (await payRes.json().catch(() => ({}))) as {
        ok?: boolean;
        settings?: SubAdminSettings;
        error?: string;
      };
      const mt5Json = (await mt5Res.json().catch(() => ({}))) as {
        ok?: boolean;
        mt5Users?: AdminMt5UserRow[];
        error?: string;
      };
      if (!usersRes.ok || !usersJson.ok) {
        setError(usersJson.error || 'Could not load subscription users.');
      } else {
        setUsers(usersJson.users || []);
      }
      if (payRes.ok && payJson.ok && payJson.settings) {
        setSettings(payJson.settings);
      }
      if (mt5Res.ok && mt5Json.ok) {
        const rows = mt5Json.mt5Users || [];
        setMt5Rows(rows);
        const notes: Record<number, string> = {};
        for (const r of rows) notes[r.userId] = r.adminNote || '';
        setNoteDrafts(notes);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to reach subscription admin endpoints.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadAll();
  }, [loadAll]);

  useEffect(() => {
    setTab(initialTab);
  }, [initialTab]);

  useEffect(() => {
    setActivePlanFilter(planFilter);
  }, [planFilter]);

  const handleUserAction = async (userId: number, action: AdminSubUserAction) => {
    setBusyKey(`u-${userId}-${action}`);
    setError(null);
    setNotice(null);
    try {
      const res = await fetch(`/api/admin/sub/users/${userId}/action`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action }),
      });
      const json = (await res.json().catch(() => ({}))) as {
        ok?: boolean;
        user?: SubUserProfile;
        error?: string;
      };
      if (!res.ok || !json.ok || !json.user) {
        setError(json.error || 'Action failed.');
        return;
      }
      setUsers((prev) => prev.map((u) => (u.id === json.user!.id ? json.user! : u)));
      setNotice(`Updated ${json.user.fullName} (${json.user.planLabel}).`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Request failed.');
    } finally {
      setBusyKey(null);
    }
  };

  const handleSavePaymentSettings = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusyKey('save-payment');
    setError(null);
    setNotice(null);
    try {
      const res = await fetch('/api/admin/sub/payment-settings', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(settings),
      });
      const json = (await res.json().catch(() => ({}))) as {
        ok?: boolean;
        settings?: SubAdminSettings;
        error?: string;
      };
      if (!res.ok || !json.ok || !json.settings) {
        setError(json.error || 'Failed to save payment settings.');
        return;
      }
      setSettings(json.settings);
      setNotice('Payment settings and Telegram channel link saved.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to save settings.');
    } finally {
      setBusyKey(null);
    }
  };

  const handleToggleRevealPassword = async (userId: number) => {
    if (revealedPasswords[userId] !== undefined) {
      setRevealedPasswords((prev) => {
        const next = { ...prev };
        delete next[userId];
        return next;
      });
      return;
    }
    setBusyKey(`rev-${userId}`);
    setError(null);
    try {
      const res = await fetch(`/api/admin/sub/mt5-users/${userId}/reveal-password`, {
        method: 'POST',
      });
      const json = (await res.json().catch(() => ({}))) as {
        ok?: boolean;
        password?: string;
        error?: string;
      };
      if (!res.ok || !json.ok || typeof json.password !== 'string') {
        setError(json.error || 'Could not reveal password.');
        return;
      }
      setRevealedPasswords((prev) => ({ ...prev, [userId]: json.password! }));
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not reveal password.');
    } finally {
      setBusyKey(null);
    }
  };

  const handleUpdateMt5Status = async (userId: number, status: Mt5Status) => {
    setBusyKey(`mt5-${userId}`);
    setError(null);
    setNotice(null);
    try {
      const res = await fetch(`/api/admin/sub/mt5-users/${userId}/status`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ status, adminNote: noteDrafts[userId] ?? '' }),
      });
      const json = (await res.json().catch(() => ({}))) as {
        ok?: boolean;
        error?: string;
      };
      if (!res.ok || !json.ok) {
        setError(json.error || 'Could not update MT5 status.');
        return;
      }
      setMt5Rows((prev) =>
        prev.map((r) =>
          r.userId === userId
            ? { ...r, status, adminNote: noteDrafts[userId] ?? r.adminNote }
            : r
        )
      );
      setNotice(`MT5 status updated to ${status}.`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to update MT5 status.');
    } finally {
      setBusyKey(null);
    }
  };

  const handleCopyAllMt5 = async (row: AdminMt5UserRow) => {
    let pw = revealedPasswords[row.userId];
    if (pw === undefined) {
      try {
        const res = await fetch(`/api/admin/sub/mt5-users/${row.userId}/reveal-password`, {
          method: 'POST',
        });
        const json = (await res.json().catch(() => ({}))) as { ok?: boolean; password?: string };
        if (res.ok && json.ok && json.password) {
          pw = json.password;
          setRevealedPasswords((prev) => ({ ...prev, [row.userId]: pw! }));
        }
      } catch {
        pw = '(could not reveal)';
      }
    }
    const text = [
      `Subscriber: ${row.fullName} (${row.email})`,
      `Broker: ${row.broker}`,
      `Account Type: ${row.accountType || 'Demo'}`,
      `MT5 Login: ${row.mt5Login}`,
      `MT5 Server: ${row.mt5Server}`,
      `Password: ${pw ?? '(hidden)'}`,
      `Lot Size: ${row.lotSize}`,
      `Symbol Override: ${row.followerSymbolOverride || 'GOLD (default)'}`,
      `Status: ${row.status}`,
    ].join('\n');
    try {
      await navigator.clipboard.writeText(text);
      setCopiedMt5Id(row.userId);
      setTimeout(() => setCopiedMt5Id(null), 2000);
      setNotice(`Copied all MT5 details for ${row.fullName}.`);
    } catch {
      setError('Clipboard copy failed on this browser.');
    }
  };

  const handleVerifyMt5 = async (userId: number) => {
    setBusyKey(`mt5-${userId}`);
    setError(null);
    setNotice(null);
    try {
      const res = await fetch(`/api/admin/sub/mt5-users/${userId}/status`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ status: 'connected', verified: true, adminNote: noteDrafts[userId] ?? '' }),
      });
      const json = (await res.json().catch(() => ({}))) as { ok?: boolean; error?: string; mt5?: AdminMt5UserRow };
      if (!res.ok || !json.ok) {
        setError(json.error || 'Could not verify MT5 account.');
        return;
      }
      setMt5Rows((prev) =>
        prev.map((r) =>
          r.userId === userId
            ? { ...r, status: 'connected', verifiedAt: json.mt5?.verifiedAt || new Date().toISOString() }
            : r
        )
      );
      setNotice('MT5 account marked verified and connected.');
    } finally {
      setBusyKey(null);
    }
  };

  const filteredUsers = users.filter((u) => {
    if (activePlanFilter !== 'ALL' && u.plan !== activePlanFilter) return false;
    const q = search.trim().toLowerCase();
    if (!q) return true;
    return (
      u.fullName.toLowerCase().includes(q) ||
      u.email.toLowerCase().includes(q) ||
      u.phone.toLowerCase().includes(q) ||
      u.plan.toLowerCase().includes(q)
    );
  });

  return (
    <section className="bg-[#111722] border border-[#D4A853]/35 rounded-xl p-4 sm:p-6 space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-white/10 pb-4">
        <div>
          <h2 className="text-base sm:text-lg font-bold text-[#E5B85C]">
            Subscriptions, Payment Settings &amp; MT5 Users
          </h2>
          <p className="text-xs text-slate-400 mt-0.5">
            Persistent PostgreSQL accounts · Premium K300 / $15 (30d) · Auto Trading K500 / $25 (30d) · One-time 3-day Free Trial
          </p>
        </div>
        <button
          type="button"
          disabled={loading}
          onClick={() => void loadAll()}
          className="min-h-[38px] inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-white/15 bg-white/[0.04] hover:bg-white/[0.08] text-xs font-medium text-slate-200 disabled:opacity-50"
        >
          <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
          Refresh
        </button>
      </div>

      {/* Sub-navigation Tabs */}
      <div className="grid grid-cols-3 gap-2">
        <button
          type="button"
          onClick={() => setTab('users')}
          className={`min-h-[42px] px-3 py-2 rounded-lg border text-xs font-semibold flex items-center justify-center gap-1.5 transition-colors ${
            tab === 'users'
              ? 'border-[#D4A853] bg-[#D4A853]/20 text-[#E5B85C]'
              : 'border-white/10 bg-[#0B0F17] text-slate-300 hover:border-white/25'
          }`}
        >
          <Users className="w-3.5 h-3.5" />
          <span>Users ({users.length})</span>
        </button>
        <button
          type="button"
          onClick={() => setTab('payment')}
          className={`min-h-[42px] px-3 py-2 rounded-lg border text-xs font-semibold flex items-center justify-center gap-1.5 transition-colors ${
            tab === 'payment'
              ? 'border-[#D4A853] bg-[#D4A853]/20 text-[#E5B85C]'
              : 'border-white/10 bg-[#0B0F17] text-slate-300 hover:border-white/25'
          }`}
        >
          <Wallet className="w-3.5 h-3.5" />
          <span>Payment Settings</span>
        </button>
        <button
          type="button"
          onClick={() => setTab('mt5')}
          className={`min-h-[42px] px-3 py-2 rounded-lg border text-xs font-semibold flex items-center justify-center gap-1.5 transition-colors ${
            tab === 'mt5'
              ? 'border-[#D4A853] bg-[#D4A853]/20 text-[#E5B85C]'
              : 'border-white/10 bg-[#0B0F17] text-slate-300 hover:border-white/25'
          }`}
        >
          <Server className="w-3.5 h-3.5" />
          <span>MT5 Users ({mt5Rows.length})</span>
        </button>
      </div>

      {error && (
        <div className="rounded-lg border border-rose-500/40 bg-rose-950/30 px-3.5 py-2.5 text-xs text-rose-200">
          {error}
        </div>
      )}
      {notice && (
        <div className="rounded-lg border border-emerald-500/40 bg-emerald-950/30 px-3.5 py-2.5 text-xs text-emerald-200 flex items-center gap-2">
          <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
          {notice}
        </div>
      )}

      {/* TAB 1: USERS */}
      {tab === 'users' && (
        <div className="space-y-3">
          <div className="relative">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              placeholder="Search by name, email, phone, or plan..."
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              className="w-full min-h-[40px] pl-9 pr-3 py-2 rounded-lg bg-[#0B0F17] border border-white/12 text-xs text-white focus:outline-none focus:border-[#D4A853]"
            />
          </div>

          {filteredUsers.length === 0 ? (
            <div className="rounded-lg border border-white/8 bg-[#0B0F17] p-6 text-center text-xs text-slate-400">
              No registered subscription users found.
            </div>
          ) : (
            <div className="space-y-2.5">
              {filteredUsers.map((u) => {
                const statusBadge =
                  u.role === 'admin'
                    ? 'border-[#D4A853]/50 bg-[#D4A853]/15 text-[#E5B85C]'
                    : !u.isActive
                      ? 'border-rose-500/40 bg-rose-500/15 text-rose-300'
                      : u.isExpired
                        ? 'border-amber-500/40 bg-amber-500/15 text-amber-300'
                        : 'border-emerald-500/40 bg-emerald-500/15 text-emerald-300';
                const statusLabel =
                  u.role === 'admin'
                    ? 'ADMIN'
                    : !u.isActive
                      ? 'DEACTIVATED'
                      : u.isExpired
                        ? 'EXPIRED'
                        : 'ACTIVE';

                return (
                  <div
                    key={u.id}
                    className="rounded-lg border border-white/10 bg-[#0B0F17] p-3.5 space-y-3"
                  >
                    <div className="flex flex-wrap items-start justify-between gap-2">
                      <div className="min-w-0 space-y-0.5">
                        <div className="text-sm font-semibold text-white">{u.fullName}</div>
                        <div className="text-xs font-mono text-slate-300 break-all">{u.email}</div>
                        <div className="text-xs font-mono text-slate-400">{u.phone}</div>
                      </div>
                      <div className="flex flex-wrap items-center gap-1.5 text-[10px] font-mono font-bold">
                        <span className="px-2 py-0.5 rounded border border-white/15 bg-white/[0.04] text-slate-200">
                          {u.plan}
                        </span>
                        <span className={`px-2 py-0.5 rounded border ${statusBadge}`}>
                          {statusLabel}
                        </span>
                      </div>
                    </div>

                    <div className="text-[11px] text-slate-400 font-mono">
                      Expires: <span className="text-slate-200">{new Date(u.subscriptionExpiresAt).toLocaleString()}</span>
                      {u.role !== 'admin' && !u.isExpired && u.isActive && (
                        <span className="text-emerald-400"> · {u.daysLeft}d left</span>
                      )}
                      {u.trialUsed && <span className="ml-2 text-slate-500">· Trial Used</span>}
                    </div>

                    <div className="flex flex-wrap gap-2">
                      <button
                        type="button"
                        disabled={busyKey !== null}
                        onClick={() => void handleUserAction(u.id, 'ACTIVATE_PREMIUM_30')}
                        className="min-h-[34px] px-2.5 py-1.5 rounded bg-[#D4A853] hover:bg-[#E0B866] text-[#0B0F17] text-[11px] font-bold disabled:opacity-50"
                      >
                        Activate Premium 30d
                      </button>
                      <button
                        type="button"
                        disabled={busyKey !== null}
                        onClick={() => void handleUserAction(u.id, 'ACTIVATE_AUTO_30')}
                        className="min-h-[34px] px-2.5 py-1.5 rounded bg-sky-500 hover:bg-sky-400 text-[#071117] text-[11px] font-bold disabled:opacity-50"
                      >
                        Activate Auto Trading 30d
                      </button>
                      {u.plan !== 'FREE_TRIAL' && (
                        <button
                          type="button"
                          disabled={busyKey !== null}
                          onClick={() => void handleUserAction(u.id, 'RENEW_30')}
                          className="min-h-[34px] px-2.5 py-1.5 rounded border border-emerald-500/40 bg-emerald-500/15 hover:bg-emerald-500/25 text-emerald-200 text-[11px] font-semibold disabled:opacity-50"
                        >
                          Renew +30d
                        </button>
                      )}
                      {!u.isActive && u.role !== 'admin' && (
                        <button
                          type="button"
                          disabled={busyKey !== null}
                          onClick={() => void handleUserAction(u.id, 'REACTIVATE')}
                          className="min-h-[34px] px-2.5 py-1.5 rounded border border-emerald-500/40 bg-emerald-500/15 hover:bg-emerald-500/25 text-emerald-200 text-[11px] font-semibold disabled:opacity-50"
                        >
                          Reactivate
                        </button>
                      )}
                      {u.isActive && u.role !== 'admin' && (
                        <button
                          type="button"
                          disabled={busyKey !== null}
                          onClick={() => void handleUserAction(u.id, 'DEACTIVATE')}
                          className="min-h-[34px] px-2.5 py-1.5 rounded border border-rose-500/40 bg-rose-500/15 hover:bg-rose-500/25 text-rose-200 text-[11px] font-semibold disabled:opacity-50"
                        >
                          Deactivate
                        </button>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* TAB 2: PAYMENT SETTINGS & TELEGRAM LINK */}
      {tab === 'payment' && (
        <form onSubmit={handleSavePaymentSettings} className="space-y-4">
          <div className="rounded-lg border border-white/10 bg-[#0B0F17] p-4 grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
            <label className="space-y-1">
              <span className="text-slate-300 font-medium">MTN Number</span>
              <input
                type="text"
                value={settings.mtnNumber}
                onChange={(e) => setSettings({ ...settings, mtnNumber: e.target.value })}
                placeholder="+260 96..."
                className="w-full min-h-[40px] px-3 py-2 rounded bg-[#111722] border border-white/12 text-white font-mono focus:outline-none focus:border-[#D4A853]"
              />
            </label>
            <label className="space-y-1">
              <span className="text-slate-300 font-medium">MTN Account Name</span>
              <input
                type="text"
                value={settings.mtnName}
                onChange={(e) => setSettings({ ...settings, mtnName: e.target.value })}
                placeholder="Account holder name"
                className="w-full min-h-[40px] px-3 py-2 rounded bg-[#111722] border border-white/12 text-white focus:outline-none focus:border-[#D4A853]"
              />
            </label>

            <label className="space-y-1">
              <span className="text-slate-300 font-medium">Airtel Number</span>
              <input
                type="text"
                value={settings.airtelNumber}
                onChange={(e) => setSettings({ ...settings, airtelNumber: e.target.value })}
                placeholder="+260 97..."
                className="w-full min-h-[40px] px-3 py-2 rounded bg-[#111722] border border-white/12 text-white font-mono focus:outline-none focus:border-[#D4A853]"
              />
            </label>
            <label className="space-y-1">
              <span className="text-slate-300 font-medium">Airtel Account Name</span>
              <input
                type="text"
                value={settings.airtelName}
                onChange={(e) => setSettings({ ...settings, airtelName: e.target.value })}
                placeholder="Account holder name"
                className="w-full min-h-[40px] px-3 py-2 rounded bg-[#111722] border border-white/12 text-white focus:outline-none focus:border-[#D4A853]"
              />
            </label>

            <label className="space-y-1">
              <span className="text-slate-300 font-medium">Zamtel Number</span>
              <input
                type="text"
                value={settings.zamtelNumber}
                onChange={(e) => setSettings({ ...settings, zamtelNumber: e.target.value })}
                placeholder="+260 95..."
                className="w-full min-h-[40px] px-3 py-2 rounded bg-[#111722] border border-white/12 text-white font-mono focus:outline-none focus:border-[#D4A853]"
              />
            </label>
            <label className="space-y-1">
              <span className="text-slate-300 font-medium">Zamtel Account Name</span>
              <input
                type="text"
                value={settings.zamtelName}
                onChange={(e) => setSettings({ ...settings, zamtelName: e.target.value })}
                placeholder="Account holder name"
                className="w-full min-h-[40px] px-3 py-2 rounded bg-[#111722] border border-white/12 text-white focus:outline-none focus:border-[#D4A853]"
              />
            </label>

            <label className="space-y-1">
              <span className="text-slate-300 font-medium">Binance UID</span>
              <input
                type="text"
                value={settings.binanceUid}
                onChange={(e) => setSettings({ ...settings, binanceUid: e.target.value })}
                placeholder="e.g. 123456789"
                className="w-full min-h-[40px] px-3 py-2 rounded bg-[#111722] border border-white/12 text-white font-mono focus:outline-none focus:border-[#D4A853]"
              />
            </label>
            <label className="space-y-1">
              <span className="text-slate-300 font-medium">Binance USDT Network</span>
              <input
                type="text"
                value={settings.binanceUsdtNetwork}
                onChange={(e) => setSettings({ ...settings, binanceUsdtNetwork: e.target.value })}
                placeholder="TRC20"
                className="w-full min-h-[40px] px-3 py-2 rounded bg-[#111722] border border-white/12 text-white font-mono focus:outline-none focus:border-[#D4A853]"
              />
            </label>

            <label className="space-y-1 sm:col-span-2">
              <span className="text-slate-300 font-medium">Binance USDT Address</span>
              <input
                type="text"
                value={settings.binanceUsdtAddress}
                onChange={(e) => setSettings({ ...settings, binanceUsdtAddress: e.target.value })}
                placeholder="T..."
                className="w-full min-h-[40px] px-3 py-2 rounded bg-[#111722] border border-white/12 text-white font-mono focus:outline-none focus:border-[#D4A853]"
              />
            </label>

            <label className="space-y-1 sm:col-span-2">
              <span className="text-slate-300 font-medium">Admin WhatsApp Number</span>
              <input
                type="text"
                value={settings.adminWhatsappNumber}
                onChange={(e) => setSettings({ ...settings, adminWhatsappNumber: e.target.value })}
                placeholder="+26097..."
                className="w-full min-h-[40px] px-3 py-2 rounded bg-[#111722] border border-white/12 text-white font-mono focus:outline-none focus:border-[#D4A853]"
              />
            </label>

            <label className="space-y-1 sm:col-span-2">
              <span className="text-slate-300 font-medium">
                Telegram Channel Link (shown only to active Premium &amp; Auto Trading users)
              </span>
              <input
                type="text"
                inputMode="url"
                value={settings.telegramChannelLink}
                onChange={(e) => setSettings({ ...settings, telegramChannelLink: e.target.value })}
                placeholder="https://t.me/+yourPrivateInviteLink"
                className="w-full min-h-[40px] px-3 py-2 rounded bg-[#111722] border border-white/12 text-white font-mono focus:outline-none focus:border-[#D4A853]"
              />
            </label>

            <label className="space-y-1 sm:col-span-2">
              <span className="text-slate-300 font-medium">Payment Instructions</span>
              <textarea
                rows={4}
                value={settings.paymentInstructions}
                onChange={(e) => setSettings({ ...settings, paymentInstructions: e.target.value })}
                placeholder="Explain how subscribers should send proof of payment..."
                className="w-full px-3 py-2 rounded bg-[#111722] border border-white/12 text-white focus:outline-none focus:border-[#D4A853]"
              />
            </label>
          </div>

          <button
            type="submit"
            disabled={busyKey !== null}
            className="min-h-[44px] inline-flex items-center gap-2 px-5 py-2.5 rounded-lg bg-[#D4A853] hover:bg-[#E0B866] text-[#0B0F17] text-xs font-bold disabled:opacity-50"
          >
            <Save className="w-4 h-4" />
            {busyKey === 'save-payment' ? 'Saving...' : 'Save Payment & Telegram Settings'}
          </button>
        </form>
      )}

      {/* TAB 3: MT5 USERS */}
      {tab === 'mt5' && (
        <div className="space-y-3">
          {mt5Rows.length === 0 ? (
            <div className="rounded-lg border border-white/8 bg-[#0B0F17] p-6 text-center text-xs text-slate-400">
              No Auto Trading subscribers have submitted MT5 details yet.
            </div>
          ) : (
            mt5Rows.map((row) => {
              const revealed = revealedPasswords[row.userId];
              return (
                <div
                  key={row.id}
                  className="rounded-lg border border-white/10 bg-[#0B0F17] p-4 space-y-3 text-xs"
                >
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div>
                      <div className="text-sm font-semibold text-white">{row.fullName}</div>
                      <div className="font-mono text-slate-300">{row.email} · {row.phone}</div>
                      <div className="text-[11px] text-slate-400 mt-0.5">
                        Plan: <span className="text-[#E5B85C]">{row.plan}</span> ·{' '}
                        {row.isExpired ? 'EXPIRED' : row.isActive ? 'ACTIVE' : 'DEACTIVATED'}
                      </div>
                    </div>
                    <span
                      className={`px-2 py-0.5 rounded border font-mono uppercase text-[10px] font-bold ${
                        row.status === 'connected'
                          ? 'border-emerald-500/40 bg-emerald-500/15 text-emerald-300'
                          : row.status === 'disconnected'
                            ? 'border-rose-500/40 bg-rose-500/15 text-rose-300'
                            : 'border-amber-500/40 bg-amber-500/15 text-amber-300'
                      }`}
                    >
                      {row.status}
                    </span>
                  </div>

                  <div className="grid grid-cols-2 sm:grid-cols-6 gap-2.5 bg-[#111722] rounded p-3 border border-white/8 font-mono">
                    <div>
                      <div className="text-[10px] text-slate-400 font-sans">Broker</div>
                      <div className="text-white">{row.broker}</div>
                    </div>
                    <div>
                      <div className="text-[10px] text-slate-400 font-sans">Type</div>
                      <div className={row.accountType === 'Live' ? 'text-rose-300 font-bold' : 'text-sky-300 font-bold'}>
                        {row.accountType || 'Demo'}
                      </div>
                    </div>
                    <div>
                      <div className="text-[10px] text-slate-400 font-sans">MT5 Login</div>
                      <div className="text-white">{row.mt5Login}</div>
                    </div>
                    <div>
                      <div className="text-[10px] text-slate-400 font-sans">Server</div>
                      <div className="text-white break-all">{row.mt5Server}</div>
                    </div>
                    <div>
                      <div className="text-[10px] text-slate-400 font-sans">Lot Size</div>
                      <div className="text-[#E5B85C]">{row.lotSize}</div>
                    </div>
                    <div>
                      <div className="text-[10px] text-slate-400 font-sans">Symbol Map</div>
                      <div className="text-slate-200">{row.followerSymbolOverride || 'GOLD'}</div>
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center justify-between gap-2 bg-[#111722] rounded p-2.5 border border-white/8">
                    <div className="font-mono text-xs">
                      <span className="text-slate-400 font-sans mr-2">MT5 Password:</span>
                      <span className="text-white">{revealed !== undefined ? revealed : row.passwordMasked}</span>
                    </div>
                    <div className="flex flex-wrap items-center gap-2">
                      <button
                        type="button"
                        onClick={() => void handleCopyAllMt5(row)}
                        className="min-h-[34px] inline-flex items-center gap-1.5 px-2.5 py-1 rounded bg-[#D4A853] hover:bg-[#E0B866] text-[#0B0F17] text-[11px] font-bold"
                      >
                        {copiedMt5Id === row.userId ? (
                          <>
                            <Check className="w-3.5 h-3.5" /> Copied
                          </>
                        ) : (
                          <>
                            <Copy className="w-3.5 h-3.5" /> Copy All MT5
                          </>
                        )}
                      </button>
                      <button
                        type="button"
                        disabled={busyKey === `mt5-${row.userId}`}
                        onClick={() => void handleVerifyMt5(row.userId)}
                        className="min-h-[34px] inline-flex items-center gap-1.5 px-2.5 py-1 rounded border border-sky-500/40 bg-sky-500/15 hover:bg-sky-500/25 text-sky-200 text-[11px] font-semibold"
                      >
                        <CheckCircle2 className="w-3.5 h-3.5" />
                        {row.verifiedAt ? 'Verified' : 'Verify & Connect'}
                      </button>
                      <button
                        type="button"
                        disabled={busyKey === `rev-${row.userId}`}
                        onClick={() => void handleToggleRevealPassword(row.userId)}
                        className="min-h-[34px] inline-flex items-center gap-1.5 px-2.5 py-1 rounded border border-white/15 bg-white/[0.04] hover:bg-white/[0.09] text-[11px] text-slate-200"
                      >
                        {revealed !== undefined ? (
                          <>
                            <EyeOff className="w-3.5 h-3.5 text-[#D4A853]" /> Hide
                          </>
                        ) : (
                          <>
                            <Eye className="w-3.5 h-3.5 text-[#D4A853]" /> Reveal
                          </>
                        )}
                      </button>
                    </div>
                  </div>

                  <div className="flex flex-col sm:flex-row gap-2">
                    <input
                      type="text"
                      placeholder="Optional admin note for this MT5 account..."
                      value={noteDrafts[row.userId] ?? ''}
                      onChange={(e) =>
                        setNoteDrafts((prev) => ({ ...prev, [row.userId]: e.target.value }))
                      }
                      className="flex-1 min-h-[38px] px-3 py-1.5 rounded bg-[#111722] border border-white/12 text-xs text-white focus:outline-none focus:border-[#D4A853]"
                    />
                    <div className="flex flex-wrap gap-1.5">
                      {(['pending', 'connected', 'disconnected'] as Mt5Status[]).map((st) => (
                        <button
                          key={st}
                          type="button"
                          disabled={busyKey === `mt5-${row.userId}`}
                          onClick={() => void handleUpdateMt5Status(row.userId, st)}
                          className={`min-h-[38px] px-2.5 py-1 rounded border text-[11px] font-semibold capitalize ${
                            row.status === st
                              ? 'border-[#D4A853] bg-[#D4A853]/20 text-[#E5B85C]'
                              : 'border-white/12 bg-[#111722] text-slate-300 hover:border-white/30'
                          }`}
                        >
                          {st}
                        </button>
                      ))}
                    </div>
                  </div>
                </div>
              );
            })
          )}
        </div>
      )}
    </section>
  );
}
