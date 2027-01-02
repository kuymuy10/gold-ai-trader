import { useCallback, useEffect, useState } from 'react';
import {
  Activity,
  Link2,
  Power,
  RefreshCw,
  Save,
  ShieldAlert,
  ShieldCheck,
  Trash2,
  Unplug,
  Users,
} from 'lucide-react';
import type {
  TickerAllCopySetSummary,
  TradingActivityLogRow,
  XmAccountMode,
  XmMasterConfigPublic,
} from '../types/subscription';

interface AdminXmMasterPanelProps {
  section?: 'all' | 'master' | 'tickerall' | 'live' | 'followers' | 'activity';
}

export function AdminXmMasterPanel({ section = 'all' }: AdminXmMasterPanelProps) {
  const [master, setMaster] = useState<XmMasterConfigPublic | null>(null);
  const [copySets, setCopySets] = useState<TickerAllCopySetSummary[]>([]);
  const [activity, setActivity] = useState<TradingActivityLogRow[]>([]);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ kind: 'ok' | 'err'; text: string } | null>(null);

  // Form state (separate Demo & Live credentials)
  const [accountMode, setAccountMode] = useState<XmAccountMode>('DEMO');
  const [defaultLotSize, setDefaultLotSize] = useState('0.01');
  const [copySetId, setCopySetId] = useState('');
  const [demoServer, setDemoServer] = useState('');
  const [demoAccountNumber, setDemoAccountNumber] = useState('');
  const [demoPassword, setDemoPassword] = useState('');
  const [liveServer, setLiveServer] = useState('');
  const [liveAccountNumber, setLiveAccountNumber] = useState('');
  const [livePassword, setLivePassword] = useState('');
  const [masterTradingEnabled, setMasterTradingEnabled] = useState(false);
  const [liveTradingActivated, setLiveTradingActivated] = useState(false);

  // New Copy Set form
  const [newSetName, setNewSetName] = useState('');
  const [newFollowerId, setNewFollowerId] = useState('');
  const [newFollowerSymbolOverride, setNewFollowerSymbolOverride] = useState('XAUUSD');

  const syncForm = (m: XmMasterConfigPublic) => {
    setMaster(m);
    setAccountMode(m.accountMode);
    setDefaultLotSize(m.defaultLotSize);
    setCopySetId(m.copySetId);
    setDemoServer(m.demoServer);
    setDemoAccountNumber(m.demoAccountNumber);
    setLiveServer(m.liveServer);
    setLiveAccountNumber(m.liveAccountNumber);
    setMasterTradingEnabled(m.masterTradingEnabled);
    setLiveTradingActivated(m.liveTradingActivated);
  };

  const loadAll = useCallback(async () => {
    setBusy(true);
    try {
      const [mRes, aRes] = await Promise.all([
        fetch('/api/admin/xm-master/status'),
        fetch('/api/admin/trading-activity'),
      ]);
      const mJson = (await mRes.json().catch(() => ({}))) as {
        ok?: boolean;
        master?: XmMasterConfigPublic;
        error?: string;
      };
      if (mRes.ok && mJson.ok && mJson.master) {
        syncForm(mJson.master);
      } else if (mJson.error) {
        setMsg({ kind: 'err', text: mJson.error });
      }
      const aJson = (await aRes.json().catch(() => ({}))) as {
        ok?: boolean;
        logs?: TradingActivityLogRow[];
      };
      if (aRes.ok && aJson.ok && Array.isArray(aJson.logs)) {
        setActivity(aJson.logs);
      }
      // Copy sets (real TickerAll call — displays honest error if API key missing)
      const cRes = await fetch('/api/admin/copy-sets');
      const cJson = (await cRes.json().catch(() => ({}))) as {
        ok?: boolean;
        copySets?: TickerAllCopySetSummary[];
      };
      if (cRes.ok && cJson.ok && Array.isArray(cJson.copySets)) {
        setCopySets(cJson.copySets);
      }
    } finally {
      setBusy(false);
    }
  }, []);

  useEffect(() => {
    void loadAll();
  }, [loadAll]);

  const handleSaveConfig = async (e: React.FormEvent) => {
    e.preventDefault();
    setMsg(null);
    setBusy(true);
    try {
      const res = await fetch('/api/admin/xm-master/config', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          accountMode,
          symbol: 'GOLD',
          defaultLotSize,
          copySetId,
          demoServer,
          demoAccountNumber,
          demoPassword: demoPassword || undefined,
          liveServer,
          liveAccountNumber,
          livePassword: livePassword || undefined,
          masterTradingEnabled,
          liveTradingActivated,
        }),
      });
      const json = (await res.json().catch(() => ({}))) as {
        ok?: boolean;
        master?: XmMasterConfigPublic;
        error?: string;
      };
      if (!res.ok || !json.ok || !json.master) {
        setMsg({ kind: 'err', text: json.error || 'Could not save XM Master config.' });
        return;
      }
      setDemoPassword('');
      setLivePassword('');
      syncForm(json.master);
      setMsg({ kind: 'ok', text: 'XM Master configuration saved securely.' });
    } finally {
      setBusy(false);
    }
  };

  const handleMasterAction = async (path: 'connect' | 'refresh' | 'disconnect') => {
    setMsg(null);
    setBusy(true);
    try {
      const res = await fetch(`/api/admin/xm-master/${path}`, { method: 'POST' });
      const json = (await res.json().catch(() => ({}))) as {
        ok?: boolean;
        master?: XmMasterConfigPublic;
        error?: string;
      };
      if (json.master) syncForm(json.master);
      if (!res.ok || !json.ok) {
        setMsg({
          kind: 'err',
          text: json.master?.lastError || json.error || `Action ${path} did not succeed.`,
        });
        return;
      }
      setMsg({ kind: 'ok', text: `XM Master ${path} completed.` });
    } finally {
      setBusy(false);
    }
  };

  const handleCreateCopySet = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!master?.tickerAllAccountId) {
      setMsg({ kind: 'err', text: 'Connect the XM Master account first to obtain masterAccountId.' });
      return;
    }
    setBusy(true);
    setMsg(null);
    try {
      const followers = newFollowerId.trim()
        ? [
            {
              followerAccountId: newFollowerId.trim(),
              sizingMethod: 'multiplier' as const,
              multiplier: 1,
              symbolOverrides: newFollowerSymbolOverride.trim()
                ? { GOLD: newFollowerSymbolOverride.trim() }
                : undefined,
            },
          ]
        : [];
      const res = await fetch('/api/admin/copy-sets', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name: newSetName.trim() || 'GOLD AI Trader Followers',
          masterAccountId: master.tickerAllAccountId,
          followers,
        }),
      });
      const json = (await res.json().catch(() => ({}))) as {
        ok?: boolean;
        error?: string;
      };
      if (!res.ok || !json.ok) {
        setMsg({ kind: 'err', text: json.error || 'Failed to create TickerAll Copy Set.' });
        return;
      }
      setNewSetName('');
      setNewFollowerId('');
      setMsg({ kind: 'ok', text: 'TickerAll Copy Set created.' });
      await loadAll();
    } finally {
      setBusy(false);
    }
  };

  const handleToggleCopySet = async (setId: string, nextState: 'armed' | 'paused') => {
    setBusy(true);
    setMsg(null);
    try {
      const res = await fetch(`/api/admin/copy-sets/${encodeURIComponent(setId)}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ state: nextState }),
      });
      const json = (await res.json().catch(() => ({}))) as { ok?: boolean; error?: string };
      if (!res.ok || !json.ok) {
        setMsg({ kind: 'err', text: json.error || 'Failed to update Copy Set.' });
        return;
      }
      await loadAll();
    } finally {
      setBusy(false);
    }
  };

  const handleDeleteCopySet = async (setId: string) => {
    setBusy(true);
    setMsg(null);
    try {
      const res = await fetch(`/api/admin/copy-sets/${encodeURIComponent(setId)}`, {
        method: 'DELETE',
      });
      const json = (await res.json().catch(() => ({}))) as { ok?: boolean; error?: string };
      if (!res.ok || !json.ok) {
        setMsg({ kind: 'err', text: json.error || 'Failed to delete Copy Set.' });
        return;
      }
      await loadAll();
    } finally {
      setBusy(false);
    }
  };

  const statusBadge =
    master?.connectionStatus === 'CONNECTED'
      ? 'border-emerald-500/40 bg-emerald-500/15 text-emerald-300'
      : master?.connectionStatus === 'CONNECTING'
        ? 'border-amber-500/40 bg-amber-500/15 text-amber-300'
        : master?.connectionStatus === 'AUTH_FAILED'
          ? 'border-rose-500/40 bg-rose-500/15 text-rose-300'
          : 'border-slate-500/40 bg-slate-800/40 text-slate-300';

  const showMaster = section === 'all' || section === 'master' || section === 'tickerall' || section === 'live';
  const showFollowers = section === 'all' || section === 'followers';
  const showActivity = section === 'all' || section === 'activity';

  return (
    <div className="space-y-5">
      {msg && (
        <div
          className={`rounded-lg border px-3.5 py-2.5 text-xs ${
            msg.kind === 'ok'
              ? 'border-emerald-500/40 bg-emerald-950/25 text-emerald-200'
              : 'border-rose-500/40 bg-rose-950/25 text-rose-200'
          }`}
        >
          {msg.text}
        </div>
      )}

      {/* Connection Summary Cards */}
      {showMaster && (
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
          <div className="rounded-lg border border-white/10 bg-[#0E131D] p-3">
            <div className="text-[10px] uppercase text-slate-400">Connection Status</div>
            <div className={`mt-1 inline-flex px-2 py-0.5 rounded border text-xs font-mono font-bold ${statusBadge}`}>
              {master?.connectionStatus || 'DISCONNECTED'}
            </div>
          </div>
          <div className="rounded-lg border border-white/10 bg-[#0E131D] p-3">
            <div className="text-[10px] uppercase text-slate-400">Account Mode / Symbol</div>
            <div className="mt-1 font-mono text-sm font-bold text-[#E5B85C]">
              {master?.accountMode || 'DEMO'} · GOLD
            </div>
          </div>
          <div className="rounded-lg border border-white/10 bg-[#0E131D] p-3">
            <div className="text-[10px] uppercase text-slate-400">Balance / Equity</div>
            <div className="mt-1 font-mono text-sm font-bold text-white">
              {master?.lastBalance !== null && master?.lastBalance !== undefined
                ? `${master.lastCurrency} ${master.lastBalance.toFixed(2)}`
                : '—'}
            </div>
          </div>
          <div className="rounded-lg border border-white/10 bg-[#0E131D] p-3">
            <div className="text-[10px] uppercase text-slate-400">TickerAll API Key</div>
            <div className={`mt-1 font-mono text-xs font-bold ${master?.tickerAllConfigured ? 'text-emerald-300' : 'text-amber-300'}`}>
              {master?.tickerAllConfigured ? 'CONFIGURED' : 'MISSING IN ENV'}
            </div>
          </div>
        </div>
      )}

      {/* XM Master Account Configuration */}
      {showMaster && (
        <section className="rounded-lg border border-white/10 bg-[#0E131D] p-4 sm:p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Link2 className="w-4 h-4 text-[#D4A853]" />
              <h2 className="text-sm font-semibold uppercase tracking-wider text-[#E5B85C]">
                XM MT5 Master Account (TickerAll API)
              </h2>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                disabled={busy}
                onClick={() => void handleMasterAction('connect')}
                className="min-h-[38px] inline-flex items-center gap-1.5 px-3 py-1.5 rounded bg-emerald-500 hover:bg-emerald-400 text-[#07110D] text-xs font-bold disabled:opacity-50"
              >
                <Power className="w-3.5 h-3.5" /> Connect
              </button>
              <button
                type="button"
                disabled={busy}
                onClick={() => void handleMasterAction('refresh')}
                className="min-h-[38px] inline-flex items-center gap-1.5 px-3 py-1.5 rounded border border-white/15 bg-white/[0.04] hover:bg-white/[0.08] text-xs text-slate-200 disabled:opacity-50"
              >
                <RefreshCw className="w-3.5 h-3.5" /> Refresh
              </button>
              <button
                type="button"
                disabled={busy}
                onClick={() => void handleMasterAction('disconnect')}
                className="min-h-[38px] inline-flex items-center gap-1.5 px-3 py-1.5 rounded border border-rose-500/40 bg-rose-500/15 hover:bg-rose-500/25 text-xs text-rose-200 disabled:opacity-50"
              >
                <Unplug className="w-3.5 h-3.5" /> Disconnect
              </button>
            </div>
          </div>

          {master?.lastError && (
            <div className="rounded border border-amber-500/35 bg-amber-950/25 px-3 py-2 text-xs text-amber-200 flex items-start gap-2">
              <ShieldAlert className="w-4 h-4 shrink-0 mt-0.5 text-amber-400" />
              <span>{master.lastError}</span>
            </div>
          )}

          <form onSubmit={handleSaveConfig} className="space-y-4">
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <label className="block text-xs">
                <span className="text-slate-300">Active Mode (Never Auto-Switches)</span>
                <select
                  value={accountMode}
                  onChange={(e) => setAccountMode(e.target.value === 'LIVE' ? 'LIVE' : 'DEMO')}
                  className="mt-1 w-full min-h-[42px] px-3 py-2 rounded bg-[#0B0F17] border border-white/12 text-white text-xs focus:border-[#D4A853]"
                >
                  <option value="DEMO">XM DEMO Master</option>
                  <option value="LIVE">XM LIVE Master</option>
                </select>
              </label>
              <label className="block text-xs">
                <span className="text-slate-300">Master Lot Size</span>
                <input
                  type="number"
                  step="0.01"
                  min="0.01"
                  max="100"
                  value={defaultLotSize}
                  onChange={(e) => setDefaultLotSize(e.target.value)}
                  className="mt-1 w-full min-h-[42px] px-3 py-2 rounded bg-[#0B0F17] border border-white/12 text-white text-xs font-mono"
                />
              </label>
              <label className="block text-xs">
                <span className="text-slate-300">Master Instrument (Locked)</span>
                <input
                  type="text"
                  value="GOLD"
                  readOnly
                  className="mt-1 w-full min-h-[42px] px-3 py-2 rounded bg-[#0B0F17] border border-[#D4A853]/30 text-[#E5B85C] text-xs font-mono font-bold"
                />
              </label>
            </div>

            <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
              {/* Demo Credentials */}
              <div className="rounded-lg border border-sky-500/25 bg-[#0B0F17] p-3.5 space-y-2.5">
                <div className="text-xs font-bold uppercase tracking-wider text-sky-300">
                  XM Demo Credentials
                </div>
                <input
                  type="text"
                  placeholder="Demo Server (e.g. XMGlobal-MT5 2)"
                  value={demoServer}
                  onChange={(e) => setDemoServer(e.target.value)}
                  className="w-full min-h-[40px] px-3 rounded bg-[#111722] border border-white/10 text-xs text-white font-mono"
                />
                <input
                  type="text"
                  placeholder="Demo Account Number"
                  value={demoAccountNumber}
                  onChange={(e) => setDemoAccountNumber(e.target.value)}
                  className="w-full min-h-[40px] px-3 rounded bg-[#111722] border border-white/10 text-xs text-white font-mono"
                />
                <input
                  type="password"
                  autoComplete="off"
                  placeholder={master?.demoHasPassword ? '•••••••• (saved encrypted)' : 'Demo MT5 Password'}
                  value={demoPassword}
                  onChange={(e) => setDemoPassword(e.target.value)}
                  className="w-full min-h-[40px] px-3 rounded bg-[#111722] border border-white/10 text-xs text-white font-mono"
                />
              </div>

              {/* Live Credentials */}
              <div className="rounded-lg border border-rose-500/25 bg-[#0B0F17] p-3.5 space-y-2.5">
                <div className="flex items-center justify-between text-xs font-bold uppercase tracking-wider text-rose-300">
                  <span>XM Live Credentials</span>
                  <span className="text-[10px] font-mono">
                    {master?.liveEnvAllowed ? 'ENV ENABLED' : 'ENV LOCKED'}
                  </span>
                </div>
                <input
                  type="text"
                  placeholder="Live Server (e.g. XMGlobal-MT5)"
                  value={liveServer}
                  onChange={(e) => setLiveServer(e.target.value)}
                  className="w-full min-h-[40px] px-3 rounded bg-[#111722] border border-white/10 text-xs text-white font-mono"
                />
                <input
                  type="text"
                  placeholder="Live Account Number"
                  value={liveAccountNumber}
                  onChange={(e) => setLiveAccountNumber(e.target.value)}
                  className="w-full min-h-[40px] px-3 rounded bg-[#111722] border border-white/10 text-xs text-white font-mono"
                />
                <input
                  type="password"
                  autoComplete="off"
                  placeholder={master?.liveHasPassword ? '•••••••• (saved encrypted)' : 'Live MT5 Password'}
                  value={livePassword}
                  onChange={(e) => setLivePassword(e.target.value)}
                  className="w-full min-h-[40px] px-3 rounded bg-[#111722] border border-white/10 text-xs text-white font-mono"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <label className="flex items-center gap-2.5 rounded-lg border border-white/10 bg-[#0B0F17] p-3 text-xs text-slate-200 cursor-pointer">
                <input
                  type="checkbox"
                  checked={masterTradingEnabled}
                  onChange={(e) => setMasterTradingEnabled(e.target.checked)}
                  className="h-4 w-4 accent-[#D4A853]"
                />
                <span>Enable XM Master GOLD Execution</span>
              </label>
              <label className="flex items-center gap-2.5 rounded-lg border border-rose-500/25 bg-[#0B0F17] p-3 text-xs text-rose-200 cursor-pointer">
                <input
                  type="checkbox"
                  checked={liveTradingActivated}
                  disabled={accountMode !== 'LIVE' || !master?.liveEnvAllowed}
                  onChange={(e) => setLiveTradingActivated(e.target.checked)}
                  className="h-4 w-4 accent-rose-500"
                />
                <span>
                  Explicit LIVE Trading Activation (requires TICKERALL_ALLOW_LIVE_EXECUTION=true)
                </span>
              </label>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="inline-flex items-center gap-1.5 text-[11px] text-slate-400">
                <ShieldCheck className="w-3.5 h-3.5 text-emerald-400" />
                Credentials encrypted at rest; never exposed in responses or logs.
              </span>
              <button
                type="submit"
                disabled={busy}
                className="min-h-[42px] inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-[#D4A853] hover:bg-[#E0B866] text-[#0B0F17] text-xs font-bold disabled:opacity-50"
              >
                <Save className="w-3.5 h-3.5" /> Save Master Config
              </button>
            </div>
          </form>
        </section>
      )}

      {/* Follower Account Management (TickerAll Copy Sets) */}
      {showFollowers && (
        <section className="rounded-lg border border-white/10 bg-[#0E131D] p-4 sm:p-5 space-y-4">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Users className="w-4 h-4 text-[#D4A853]" />
              <h2 className="text-sm font-semibold uppercase tracking-wider text-[#E5B85C]">
                Follower Copy Trading Sets (/v1/copy/sets)
              </h2>
            </div>
            <button
              type="button"
              onClick={() => void loadAll()}
              className="text-xs text-slate-300 hover:text-white inline-flex items-center gap-1"
            >
              <RefreshCw className="w-3.5 h-3.5" /> Refresh
            </button>
          </div>
          <p className="text-xs text-slate-400">
            Map XM Master <strong className="text-[#E5B85C]">GOLD</strong> to each follower broker symbol via <code className="text-slate-300">symbolOverrides</code> (e.g. <code className="text-slate-300">{`{ GOLD: "XAUUSD" }`}</code>).
          </p>

          <form onSubmit={handleCreateCopySet} className="grid grid-cols-1 sm:grid-cols-4 gap-2.5">
            <input
              type="text"
              placeholder="Copy Set Name"
              value={newSetName}
              onChange={(e) => setNewSetName(e.target.value)}
              className="min-h-[40px] px-3 rounded bg-[#0B0F17] border border-white/12 text-xs text-white"
            />
            <input
              type="text"
              placeholder="Follower TickerAll Account ID"
              value={newFollowerId}
              onChange={(e) => setNewFollowerId(e.target.value)}
              className="min-h-[40px] px-3 rounded bg-[#0B0F17] border border-white/12 text-xs text-white font-mono"
            />
            <input
              type="text"
              placeholder="Symbol Override (e.g. XAUUSD)"
              value={newFollowerSymbolOverride}
              onChange={(e) => setNewFollowerSymbolOverride(e.target.value.toUpperCase())}
              className="min-h-[40px] px-3 rounded bg-[#0B0F17] border border-white/12 text-xs text-white font-mono"
            />
            <button
              type="submit"
              disabled={busy}
              className="min-h-[40px] rounded bg-[#D4A853] hover:bg-[#E0B866] text-[#0B0F17] text-xs font-bold disabled:opacity-50"
            >
              Create Copy Set
            </button>
          </form>

          {copySets.length === 0 ? (
            <div className="text-xs text-slate-400 border border-dashed border-white/10 rounded p-4 text-center">
              No TickerAll Copy Sets loaded yet. Connect XM Master with a valid <code className="text-slate-300">TICKERALL_API_KEY</code> to manage live follower copy sets.
            </div>
          ) : (
            <div className="space-y-2.5">
              {copySets.map((cs) => (
                <div key={cs.id} className="rounded border border-white/10 bg-[#0B0F17] p-3 flex flex-wrap items-center justify-between gap-2 text-xs">
                  <div>
                    <div className="font-semibold text-white">{cs.name || cs.id}</div>
                    <div className="font-mono text-[11px] text-slate-400">
                      ID: {cs.id} · State: {cs.state || 'unknown'} · Followers: {cs.followers?.length ?? 0}
                    </div>
                  </div>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() =>
                        void handleToggleCopySet(cs.id, cs.state === 'armed' ? 'paused' : 'armed')
                      }
                      className="px-2.5 py-1 rounded border border-white/15 bg-white/[0.04] hover:bg-white/[0.08] text-slate-200"
                    >
                      {cs.state === 'armed' ? 'Pause' : 'Arm'}
                    </button>
                    <button
                      type="button"
                      onClick={() => void handleDeleteCopySet(cs.id)}
                      className="p-1.5 rounded border border-rose-500/35 text-rose-300 hover:bg-rose-500/15"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </section>
      )}

      {/* Trading Activity Log */}
      {showActivity && (
        <section className="rounded-lg border border-white/10 bg-[#0E131D] p-4 sm:p-5 space-y-3">
          <div className="flex items-center gap-2">
            <Activity className="w-4 h-4 text-[#D4A853]" />
            <h2 className="text-sm font-semibold uppercase tracking-wider text-[#E5B85C]">
              XM Master Trading Activity Log
            </h2>
          </div>
          {activity.length === 0 ? (
            <div className="text-xs text-slate-400 py-4 text-center">No execution records yet.</div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-xs text-left">
                <thead className="text-[10px] uppercase text-slate-400 border-b border-white/10">
                  <tr>
                    <th className="py-2 pr-3">Time</th>
                    <th className="py-2 pr-3">Mode</th>
                    <th className="py-2 pr-3">Symbol</th>
                    <th className="py-2 pr-3">Side</th>
                    <th className="py-2 pr-3">Lot</th>
                    <th className="py-2 pr-3">Ticket</th>
                    <th className="py-2 pr-3">Status</th>
                    <th className="py-2">Error / Note</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-white/5">
                  {activity.map((row) => (
                    <tr key={row.id}>
                      <td className="py-2 pr-3 font-mono text-[11px] text-slate-400 whitespace-nowrap">
                        {new Date(row.createdAt).toLocaleString()}
                      </td>
                      <td className="py-2 pr-3 font-mono">{row.accountMode}</td>
                      <td className="py-2 pr-3 font-mono text-[#E5B85C] font-semibold">{row.symbol}</td>
                      <td className="py-2 pr-3 font-mono">{row.side}</td>
                      <td className="py-2 pr-3 font-mono">{row.volume ?? '—'}</td>
                      <td className="py-2 pr-3 font-mono">{row.brokerTicket || '—'}</td>
                      <td className="py-2 pr-3 font-mono">{row.status}</td>
                      <td className="py-2 text-rose-300 text-[11px]">{row.errorMessage || '—'}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>
      )}
    </div>
  );
}
