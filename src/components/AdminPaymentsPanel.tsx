import { useCallback, useEffect, useState } from 'react';
import { CheckCircle2, CreditCard, RefreshCw, Save, XCircle } from 'lucide-react';
import type {
  BillingCurrency,
  SubAdminSettings,
  SubPaymentRecord,
  SubPlan,
  SubUserProfile,
} from '../types/subscription';

export function AdminPaymentsPanel() {
  const [payments, setPayments] = useState<SubPaymentRecord[]>([]);
  const [users, setUsers] = useState<SubUserProfile[]>([]);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ kind: 'ok' | 'err'; text: string } | null>(null);

  // Plan Pricing & Duration Configuration
  const [premiumPriceZmw, setPremiumPriceZmw] = useState('300');
  const [premiumPriceUsd, setPremiumPriceUsd] = useState('15');
  const [premiumDurationDays, setPremiumDurationDays] = useState('30');
  const [autoPriceZmw, setAutoPriceZmw] = useState('500');
  const [autoPriceUsd, setAutoPriceUsd] = useState('25');
  const [autoDurationDays, setAutoDurationDays] = useState('30');
  const [trialDurationHours, setTrialDurationHours] = useState('72');
  const [telegramAutoRevoke, setTelegramAutoRevoke] = useState(true);

  // Record Manual Payment Form
  const [userId, setUserId] = useState('');
  const [plan, setPlan] = useState<SubPlan>('PREMIUM');
  const [amount, setAmount] = useState('300');
  const [currency, setCurrency] = useState<BillingCurrency>('ZMW');
  const [method, setMethod] = useState('MTN');
  const [reference, setReference] = useState('');

  const loadAll = useCallback(async () => {
    setBusy(true);
    try {
      const [pRes, uRes, sRes] = await Promise.all([
        fetch('/api/admin/sub/payments'),
        fetch('/api/admin/sub/users'),
        fetch('/api/admin/sub/payment-settings'),
      ]);
      const pJson = (await pRes.json().catch(() => ({}))) as { ok?: boolean; payments?: SubPaymentRecord[] };
      if (pRes.ok && pJson.ok && pJson.payments) setPayments(pJson.payments);
      const uJson = (await uRes.json().catch(() => ({}))) as { ok?: boolean; users?: SubUserProfile[] };
      if (uRes.ok && uJson.ok && uJson.users) setUsers(uJson.users);
      const sJson = (await sRes.json().catch(() => ({}))) as { ok?: boolean; settings?: SubAdminSettings };
      if (sRes.ok && sJson.ok && sJson.settings) {
        const s = sJson.settings;
        setPremiumPriceZmw(String(s.premiumPriceZmw));
        setPremiumPriceUsd(String(s.premiumPriceUsd));
        setPremiumDurationDays(String(s.premiumDurationDays));
        setAutoPriceZmw(String(s.autoPriceZmw));
        setAutoPriceUsd(String(s.autoPriceUsd));
        setAutoDurationDays(String(s.autoDurationDays));
        setTrialDurationHours(String(s.trialDurationHours));
        setTelegramAutoRevoke(Boolean(s.telegramAutoRevoke));
      }
    } finally {
      setBusy(false);
    }
  }, []);

  useEffect(() => {
    void loadAll();
  }, [loadAll]);

  const handleSavePricing = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setMsg(null);
    try {
      const res = await fetch('/api/admin/sub/payment-settings', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          premiumPriceZmw: Number(premiumPriceZmw),
          premiumPriceUsd: Number(premiumPriceUsd),
          premiumDurationDays: Number(premiumDurationDays),
          autoPriceZmw: Number(autoPriceZmw),
          autoPriceUsd: Number(autoPriceUsd),
          autoDurationDays: Number(autoDurationDays),
          trialDurationHours: Number(trialDurationHours),
          telegramAutoRevoke,
        }),
      });
      const json = (await res.json().catch(() => ({}))) as { ok?: boolean; error?: string };
      if (!res.ok || !json.ok) {
        setMsg({ kind: 'err', text: json.error || 'Failed to update pricing & durations.' });
        return;
      }
      setMsg({ kind: 'ok', text: 'Plan pricing and durations updated.' });
      await loadAll();
    } finally {
      setBusy(false);
    }
  };

  const handleRecordPayment = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setMsg(null);
    try {
      const res = await fetch('/api/admin/sub/payments', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          userId: Number(userId),
          plan,
          amount: Number(amount),
          currency,
          paymentMethod: method,
          reference,
        }),
      });
      const json = (await res.json().catch(() => ({}))) as { ok?: boolean; error?: string };
      if (!res.ok || !json.ok) {
        setMsg({ kind: 'err', text: json.error || 'Failed to record payment.' });
        return;
      }
      setReference('');
      setMsg({ kind: 'ok', text: 'Payment recorded as PENDING. Confirm it below to activate access & referral bonus.' });
      await loadAll();
    } finally {
      setBusy(false);
    }
  };

  const handleStatus = async (id: number, status: 'CONFIRMED' | 'REJECTED' | 'REFUNDED') => {
    setBusy(true);
    setMsg(null);
    try {
      const res = await fetch(`/api/admin/sub/payments/${id}/status`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ status }),
      });
      const json = (await res.json().catch(() => ({}))) as {
        ok?: boolean;
        error?: string;
        referralCreated?: boolean;
      };
      if (!res.ok || !json.ok) {
        setMsg({ kind: 'err', text: json.error || 'Failed to update payment status.' });
        return;
      }
      setMsg({
        kind: 'ok',
        text: `Payment #${id} marked ${status}${json.referralCreated ? ' · One-tier referral bonus generated.' : ''}`,
      });
      await loadAll();
    } finally {
      setBusy(false);
    }
  };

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

      {/* Configurable Plan Pricing & Durations */}
      <section className="rounded-lg border border-white/10 bg-[#0E131D] p-4 sm:p-5 space-y-4">
        <div className="flex items-center gap-2">
          <CreditCard className="w-4 h-4 text-[#D4A853]" />
          <h2 className="text-sm font-semibold uppercase tracking-wider text-[#E5B85C]">
            Plan Pricing &amp; Duration Controls (3 Exact Plans)
          </h2>
        </div>

        <form onSubmit={handleSavePricing} className="space-y-3.5">
          <div className="grid grid-cols-1 sm:grid-cols-3 lg:grid-cols-7 gap-2.5 text-xs">
            <label className="block">
              <span className="text-slate-400">Free Trial (hrs)</span>
              <input type="number" min="1" value={trialDurationHours} onChange={(e) => setTrialDurationHours(e.target.value)} className="mt-1 w-full min-h-[40px] px-2.5 rounded bg-[#0B0F17] border border-white/12 text-white font-mono" />
            </label>
            <label className="block">
              <span className="text-slate-400">Premium (ZMW)</span>
              <input type="number" min="0" value={premiumPriceZmw} onChange={(e) => setPremiumPriceZmw(e.target.value)} className="mt-1 w-full min-h-[40px] px-2.5 rounded bg-[#0B0F17] border border-white/12 text-white font-mono" />
            </label>
            <label className="block">
              <span className="text-slate-400">Premium (USD)</span>
              <input type="number" min="0" value={premiumPriceUsd} onChange={(e) => setPremiumPriceUsd(e.target.value)} className="mt-1 w-full min-h-[40px] px-2.5 rounded bg-[#0B0F17] border border-white/12 text-white font-mono" />
            </label>
            <label className="block">
              <span className="text-slate-400">Premium (days)</span>
              <input type="number" min="1" value={premiumDurationDays} onChange={(e) => setPremiumDurationDays(e.target.value)} className="mt-1 w-full min-h-[40px] px-2.5 rounded bg-[#0B0F17] border border-white/12 text-white font-mono" />
            </label>
            <label className="block">
              <span className="text-slate-400">Auto (ZMW)</span>
              <input type="number" min="0" value={autoPriceZmw} onChange={(e) => setAutoPriceZmw(e.target.value)} className="mt-1 w-full min-h-[40px] px-2.5 rounded bg-[#0B0F17] border border-white/12 text-white font-mono" />
            </label>
            <label className="block">
              <span className="text-slate-400">Auto (USD)</span>
              <input type="number" min="0" value={autoPriceUsd} onChange={(e) => setAutoPriceUsd(e.target.value)} className="mt-1 w-full min-h-[40px] px-2.5 rounded bg-[#0B0F17] border border-white/12 text-white font-mono" />
            </label>
            <label className="block">
              <span className="text-slate-400">Auto (days)</span>
              <input type="number" min="1" value={autoDurationDays} onChange={(e) => setAutoDurationDays(e.target.value)} className="mt-1 w-full min-h-[40px] px-2.5 rounded bg-[#0B0F17] border border-white/12 text-white font-mono" />
            </label>
          </div>
          <label className="flex items-center gap-2 text-xs text-slate-300 cursor-pointer">
            <input type="checkbox" checked={telegramAutoRevoke} onChange={(e) => setTelegramAutoRevoke(e.target.checked)} className="accent-[#D4A853]" />
            Auto-disable Telegram access link upon subscription expiry
          </label>
          <button type="submit" disabled={busy} className="min-h-[40px] inline-flex items-center gap-1.5 px-4 rounded-lg bg-[#D4A853] hover:bg-[#E0B866] text-[#0B0F17] text-xs font-bold disabled:opacity-50">
            <Save className="w-3.5 h-3.5" /> Save Pricing &amp; Durations
          </button>
        </form>
      </section>

      {/* Record Manual Payment */}
      <section className="rounded-lg border border-white/10 bg-[#0E131D] p-4 sm:p-5 space-y-3">
        <h3 className="text-xs font-bold uppercase tracking-wider text-slate-300">
          Record Subscriber Payment (Pending Confirmation)
        </h3>
        <form onSubmit={handleRecordPayment} className="grid grid-cols-1 sm:grid-cols-3 lg:grid-cols-6 gap-2.5 text-xs">
          <select value={userId} onChange={(e) => setUserId(e.target.value)} required className="min-h-[40px] px-2.5 rounded bg-[#0B0F17] border border-white/12 text-white">
            <option value="">Select Subscriber...</option>
            {users.map((u) => (
              <option key={u.id} value={u.id}>{u.fullName} ({u.email})</option>
            ))}
          </select>
          <select value={plan} onChange={(e) => setPlan(e.target.value === 'AUTO_TRADING' ? 'AUTO_TRADING' : 'PREMIUM')} className="min-h-[40px] px-2.5 rounded bg-[#0B0F17] border border-white/12 text-white">
            <option value="PREMIUM">Premium</option>
            <option value="AUTO_TRADING">Auto Trading</option>
          </select>
          <input type="number" step="0.01" min="0.01" required value={amount} onChange={(e) => setAmount(e.target.value)} placeholder="Amount" className="min-h-[40px] px-2.5 rounded bg-[#0B0F17] border border-white/12 text-white font-mono" />
          <select value={currency} onChange={(e) => setCurrency(e.target.value === 'USD' ? 'USD' : 'ZMW')} className="min-h-[40px] px-2.5 rounded bg-[#0B0F17] border border-white/12 text-white">
            <option value="ZMW">ZMW</option>
            <option value="USD">USD</option>
          </select>
          <input type="text" value={method} onChange={(e) => setMethod(e.target.value)} placeholder="Method (MTN/Airtel/Binance)" className="min-h-[40px] px-2.5 rounded bg-[#0B0F17] border border-white/12 text-white" />
          <input type="text" value={reference} onChange={(e) => setReference(e.target.value)} placeholder="Transaction Reference" className="min-h-[40px] px-2.5 rounded bg-[#0B0F17] border border-white/12 text-white font-mono" />
          <button type="submit" disabled={busy} className="sm:col-span-3 lg:col-span-6 min-h-[40px] rounded bg-sky-500 hover:bg-sky-400 text-[#06111B] text-xs font-bold disabled:opacity-50">
            Record Pending Payment
          </button>
        </form>
      </section>

      {/* Complete Payment History */}
      <section className="rounded-lg border border-white/10 bg-[#0E131D] p-4 sm:p-5 space-y-3">
        <div className="flex items-center justify-between gap-2">
          <h3 className="text-xs font-bold uppercase tracking-wider text-[#E5B85C]">
            Subscription Payment History ({payments.length})
          </h3>
          <button type="button" onClick={() => void loadAll()} className="inline-flex items-center gap-1 text-xs text-slate-300 hover:text-white">
            <RefreshCw className="w-3.5 h-3.5" /> Refresh
          </button>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-xs text-left">
            <thead className="text-[10px] uppercase text-slate-400 border-b border-white/10">
              <tr>
                <th className="py-2 pr-3">#</th>
                <th className="py-2 pr-3">Subscriber</th>
                <th className="py-2 pr-3">Plan</th>
                <th className="py-2 pr-3">Amount</th>
                <th className="py-2 pr-3">Method / Ref</th>
                <th className="py-2 pr-3">Status</th>
                <th className="py-2">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-white/5">
              {payments.length === 0 ? (
                <tr>
                  <td colSpan={7} className="py-4 text-center text-slate-400">No payments recorded yet.</td>
                </tr>
              ) : (
                payments.map((p) => (
                  <tr key={p.id}>
                    <td className="py-2 pr-3 font-mono text-slate-400">#{p.id}</td>
                    <td className="py-2 pr-3">
                      <div className="text-white">{p.userFullName}</div>
                      <div className="text-[10px] text-slate-400 font-mono">{p.userEmail}</div>
                    </td>
                    <td className="py-2 pr-3 font-mono">{p.plan}</td>
                    <td className="py-2 pr-3 font-mono text-[#E5B85C]">{p.currency} {p.amount.toFixed(2)}</td>
                    <td className="py-2 pr-3 font-mono text-[11px] text-slate-300">
                      {p.paymentMethod} {p.reference ? `· ${p.reference}` : ''}
                    </td>
                    <td className="py-2 pr-3 font-mono">{p.status}</td>
                    <td className="py-2 whitespace-nowrap">
                      <div className="flex items-center gap-1.5">
                        {p.status === 'PENDING' && (
                          <>
                            <button
                              type="button"
                              onClick={() => void handleStatus(p.id, 'CONFIRMED')}
                              className="inline-flex items-center gap-1 px-2 py-1 rounded bg-emerald-500/20 text-emerald-300 border border-emerald-500/35 text-[11px]"
                            >
                              <CheckCircle2 className="w-3 h-3" /> Confirm
                            </button>
                            <button
                              type="button"
                              onClick={() => void handleStatus(p.id, 'REJECTED')}
                              className="inline-flex items-center gap-1 px-2 py-1 rounded bg-rose-500/20 text-rose-300 border border-rose-500/35 text-[11px]"
                            >
                              <XCircle className="w-3 h-3" /> Reject
                            </button>
                          </>
                        )}
                        {p.status === 'CONFIRMED' && (
                          <button
                            type="button"
                            onClick={() => void handleStatus(p.id, 'REFUNDED')}
                            className="px-2 py-1 rounded bg-amber-500/20 text-amber-300 border border-amber-500/35 text-[11px]"
                          >
                            Refund
                          </button>
                        )}
                      </div>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}
