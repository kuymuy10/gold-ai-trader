import { useEffect, useState } from 'react';
import { CheckCircle2, Lock, Save, Server } from 'lucide-react';
import type { Mt5AccountType, SubMt5UserSummary } from '../types/subscription';

interface Mt5DetailsFormProps {
  existing: SubMt5UserSummary | null;
  onSaved: (next: SubMt5UserSummary) => void;
}

export function Mt5DetailsForm({ existing, onSaved }: Mt5DetailsFormProps) {
  const [broker, setBroker] = useState(existing?.broker || '');
  const [accountType, setAccountType] = useState<Mt5AccountType>(existing?.accountType || 'Demo');
  const [mt5Login, setMt5Login] = useState(existing?.mt5Login || '');
  const [mt5Server, setMt5Server] = useState(existing?.mt5Server || '');
  const [mt5Password, setMt5Password] = useState('');
  const [lotSize, setLotSize] = useState(existing?.lotSize || '0.01');
  const [followerSymbolOverride, setFollowerSymbolOverride] = useState(
    existing?.followerSymbolOverride || ''
  );
  const [consentAccepted, setConsentAccepted] = useState(existing?.consentAccepted || false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);

  useEffect(() => {
    if (existing) {
      setBroker(existing.broker);
      setAccountType(existing.accountType || 'Demo');
      setMt5Login(existing.mt5Login);
      setMt5Server(existing.mt5Server);
      setLotSize(existing.lotSize);
      setFollowerSymbolOverride(existing.followerSymbolOverride || '');
      setConsentAccepted(existing.consentAccepted);
    }
  }, [existing]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setSuccess(null);

    if (!consentAccepted) {
      setError('Please confirm consent before submitting your MT5 details.');
      return;
    }
    if (!existing && !mt5Password.trim()) {
      setError('MT5 password is required.');
      return;
    }

    setBusy(true);
    try {
      const res = await fetch('/api/sub/mt5', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          broker: broker.trim(),
          accountType,
          mt5Login: mt5Login.trim(),
          mt5Server: mt5Server.trim(),
          mt5Password,
          lotSize: lotSize.trim(),
          followerSymbolOverride: followerSymbolOverride.trim().toUpperCase(),
          consentAccepted,
        }),
      });
      const json = (await res.json().catch(() => ({}))) as {
        ok?: boolean;
        error?: string;
        mt5?: SubMt5UserSummary;
      };
      if (!res.ok || !json.ok || !json.mt5) {
        setError(json.error || 'Could not save MT5 details.');
        return;
      }
      setMt5Password('');
      onSaved(json.mt5);
      setSuccess('MT5 details saved securely. Admin will verify and configure copy trading.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to submit MT5 details.');
    } finally {
      setBusy(false);
    }
  };

  const statusColor =
    existing?.status === 'connected'
      ? 'border-emerald-500/40 bg-emerald-500/15 text-emerald-300'
      : existing?.status === 'disconnected'
        ? 'border-rose-500/40 bg-rose-500/15 text-rose-300'
        : 'border-amber-500/40 bg-amber-500/15 text-amber-300';

  return (
    <section className="bg-[#0E131D] border border-[#D4A853]/35 rounded-lg p-4 sm:p-6 space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <Server className="w-4 h-4 text-[#D4A853]" />
          <h2 className="text-sm font-semibold uppercase tracking-wider text-[#D4A85C]">
            MT5 Connection (Auto Trading Plan)
          </h2>
        </div>
        {existing && (
          <div className="flex items-center gap-2">
            {existing.verifiedAt && (
              <span className="px-2 py-0.5 rounded border border-sky-500/40 bg-sky-500/15 text-sky-300 text-[10px] font-mono uppercase font-semibold">
                Verified
              </span>
            )}
            <span className={`px-2.5 py-0.5 rounded border text-[11px] font-mono uppercase font-semibold ${statusColor}`}>
              Status: {existing.status}
            </span>
          </div>
        )}
      </div>

      <p className="text-xs text-slate-400">
        Your MT5 credentials are encrypted at rest and visible only to the administrator for TickerAll follower setup. The XM master trades <strong className="text-[#E5B85C]">GOLD</strong>.
      </p>

      {existing?.adminNote && (
        <div className="rounded border border-sky-500/30 bg-sky-950/20 px-3 py-2 text-xs text-sky-200">
          Admin note: {existing.adminNote}
        </div>
      )}

      {error && (
        <div className="rounded border border-rose-500/40 bg-rose-950/25 px-3 py-2 text-xs text-rose-200">
          {error}
        </div>
      )}
      {success && (
        <div className="rounded border border-emerald-500/40 bg-emerald-950/25 px-3 py-2 text-xs text-emerald-200 flex items-center gap-2">
          <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
          {success}
        </div>
      )}

      <form onSubmit={handleSubmit} className="space-y-3.5">
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <label className="block text-xs">
            <span className="text-slate-300">Broker Name *</span>
            <input
              type="text"
              required
              placeholder="e.g. XM, Exness, Weltrade"
              value={broker}
              onChange={(e) => setBroker(e.target.value)}
              className="mt-1 w-full min-h-[42px] px-3 py-2 rounded bg-[#0B0F17] border border-white/12 text-white text-xs focus:outline-none focus:border-[#D4A853]"
            />
          </label>
          <label className="block text-xs">
            <span className="text-slate-300">MT5 Account Type *</span>
            <select
              value={accountType}
              onChange={(e) => setAccountType(e.target.value === 'Live' ? 'Live' : 'Demo')}
              className="mt-1 w-full min-h-[42px] px-3 py-2 rounded bg-[#0B0F17] border border-white/12 text-white text-xs focus:outline-none focus:border-[#D4A853]"
            >
              <option value="Demo">Demo Account</option>
              <option value="Live">Live Account</option>
            </select>
          </label>
          <label className="block text-xs">
            <span className="text-slate-300">MT5 Account Number (Login) *</span>
            <input
              type="text"
              required
              placeholder="e.g. 12345678"
              value={mt5Login}
              onChange={(e) => setMt5Login(e.target.value)}
              className="mt-1 w-full min-h-[42px] px-3 py-2 rounded bg-[#0B0F17] border border-white/12 text-white text-xs font-mono focus:outline-none focus:border-[#D4A853]"
            />
          </label>
          <label className="block text-xs">
            <span className="text-slate-300">MT5 Server *</span>
            <input
              type="text"
              required
              placeholder="e.g. XMGlobal-MT5 2"
              value={mt5Server}
              onChange={(e) => setMt5Server(e.target.value)}
              className="mt-1 w-full min-h-[42px] px-3 py-2 rounded bg-[#0B0F17] border border-white/12 text-white text-xs font-mono focus:outline-none focus:border-[#D4A853]"
            />
          </label>
          <label className="block text-xs">
            <span className="text-slate-300">
              Trading Password {existing ? '(leave blank to keep saved)' : '*'}
            </span>
            <input
              type="password"
              required={!existing}
              autoComplete="off"
              placeholder={existing ? '•••••••• (saved securely)' : 'Enter MT5 trading password'}
              value={mt5Password}
              onChange={(e) => setMt5Password(e.target.value)}
              className="mt-1 w-full min-h-[42px] px-3 py-2 rounded bg-[#0B0F17] border border-white/12 text-white text-xs font-mono focus:outline-none focus:border-[#D4A853]"
            />
          </label>
          <label className="block text-xs">
            <span className="text-slate-300">Preferred Lot Size *</span>
            <input
              type="number"
              required
              step="0.01"
              min="0.01"
              max="100"
              placeholder="0.01"
              value={lotSize}
              onChange={(e) => setLotSize(e.target.value)}
              className="mt-1 w-full min-h-[42px] px-3 py-2 rounded bg-[#0B0F17] border border-white/12 text-white text-xs font-mono focus:outline-none focus:border-[#D4A853]"
            />
          </label>
          <label className="block text-xs sm:col-span-2">
            <span className="text-slate-300">Broker Gold Symbol Override (optional)</span>
            <input
              type="text"
              placeholder="Leave blank if your broker uses GOLD (or enter XAUUSD / XAUUSDm)"
              value={followerSymbolOverride}
              onChange={(e) => setFollowerSymbolOverride(e.target.value.toUpperCase())}
              className="mt-1 w-full min-h-[42px] px-3 py-2 rounded bg-[#0B0F17] border border-white/12 text-white text-xs font-mono focus:outline-none focus:border-[#D4A853]"
            />
          </label>
        </div>

        <label className="flex items-start gap-2.5 text-xs text-slate-300 cursor-pointer rounded-lg border border-white/10 bg-[#0B0F17] p-3">
          <input
            type="checkbox"
            checked={consentAccepted}
            onChange={(e) => setConsentAccepted(e.target.checked)}
            className="mt-0.5 h-4 w-4 accent-[#D4A853]"
          />
          <span>
            I consent to submitting my MT5 account details and preferred lot size to the Gold AI Trader administrator for Auto Trading review and TickerAll copy trading setup.
          </span>
        </label>

        <div className="flex flex-wrap items-center justify-between gap-2">
          <span className="inline-flex items-center gap-1.5 text-[11px] text-slate-400">
            <Lock className="w-3.5 h-3.5 text-emerald-400" />
            Encrypted at rest · Admin-only access
          </span>
          <button
            type="submit"
            disabled={busy}
            className="min-h-[42px] inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-[#D4A853] hover:bg-[#E0B866] text-[#0B0F17] text-xs font-bold disabled:opacity-50"
          >
            <Save className="w-3.5 h-3.5" />
            {busy ? 'Saving...' : existing ? 'Update MT5 Details' : 'Submit MT5 Details'}
          </button>
        </div>
      </form>
    </section>
  );
}
