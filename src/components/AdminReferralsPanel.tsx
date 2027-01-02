import { useCallback, useEffect, useState } from 'react';
import { CheckCircle2, Download, Gift, RefreshCw, Save, XCircle } from 'lucide-react';
import type {
  AdminReferralRelationshipRow,
  BillingCurrency,
  ReferralBonusType,
  SubAdminSettings,
  SubPlan,
  SubReferralRecord,
} from '../types/subscription';

interface AdminReferralsPanelProps {
  mode?: 'all' | 'manage' | 'config';
}

export function AdminReferralsPanel({ mode = 'all' }: AdminReferralsPanelProps) {
  const [referrals, setReferrals] = useState<SubReferralRecord[]>([]);
  const [relationships, setRelationships] = useState<AdminReferralRelationshipRow[]>([]);
  const [search, setSearch] = useState('');
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ kind: 'ok' | 'err'; text: string } | null>(null);

  // Config state (no hardcoded commission %)
  const [referralEnabled, setReferralEnabled] = useState(false);
  const [bonusType, setBonusType] = useState<ReferralBonusType>('PERCENTAGE');
  const [bonusValue, setBonusValue] = useState('0');
  const [bonusCurrency, setBonusCurrency] = useState<BillingCurrency>('ZMW');
  const [eligiblePremium, setEligiblePremium] = useState(true);
  const [eligibleAuto, setEligibleAuto] = useState(true);
  const [recurring, setRecurring] = useState(false);
  const [minPayment, setMinPayment] = useState('0');
  const [requireApproval, setRequireApproval] = useState(true);

  const loadAll = useCallback(async () => {
    setBusy(true);
    try {
      const [rRes, sRes] = await Promise.all([
        fetch('/api/admin/sub/referrals'),
        fetch('/api/admin/sub/payment-settings'),
      ]);
      const rJson = (await rRes.json().catch(() => ({}))) as {
        ok?: boolean;
        referrals?: SubReferralRecord[];
        relationships?: AdminReferralRelationshipRow[];
      };
      if (rRes.ok && rJson.ok) {
        setReferrals(rJson.referrals || []);
        setRelationships(rJson.relationships || []);
      }
      const sJson = (await sRes.json().catch(() => ({}))) as {
        ok?: boolean;
        settings?: SubAdminSettings;
      };
      if (sRes.ok && sJson.ok && sJson.settings) {
        const s = sJson.settings;
        setReferralEnabled(Boolean(s.referralEnabled));
        setBonusType(s.referralBonusType === 'FIXED' ? 'FIXED' : 'PERCENTAGE');
        setBonusValue(String(s.referralBonusValue ?? 0));
        setBonusCurrency(s.referralBonusCurrency === 'USD' ? 'USD' : 'ZMW');
        setEligiblePremium(s.referralEligiblePlans.includes('PREMIUM'));
        setEligibleAuto(s.referralEligiblePlans.includes('AUTO_TRADING'));
        setRecurring(Boolean(s.referralRecurring));
        setMinPayment(String(s.referralMinPayment ?? 0));
        setRequireApproval(Boolean(s.referralRequireApproval));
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
    setBusy(true);
    setMsg(null);
    try {
      const eligiblePlans: SubPlan[] = [];
      if (eligiblePremium) eligiblePlans.push('PREMIUM');
      if (eligibleAuto) eligiblePlans.push('AUTO_TRADING');
      const res = await fetch('/api/admin/sub/payment-settings', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          referralEnabled,
          referralBonusType: bonusType,
          referralBonusValue: Number(bonusValue),
          referralBonusCurrency: bonusCurrency,
          referralEligiblePlans: eligiblePlans,
          referralRecurring: recurring,
          referralMinPayment: Number(minPayment),
          referralRequireApproval: requireApproval,
        }),
      });
      const json = (await res.json().catch(() => ({}))) as { ok?: boolean; error?: string };
      if (!res.ok || !json.ok) {
        setMsg({ kind: 'err', text: json.error || 'Failed to save referral settings.' });
        return;
      }
      setMsg({ kind: 'ok', text: 'One-tier referral bonus rules saved.' });
      await loadAll();
    } finally {
      setBusy(false);
    }
  };

  const handleBonusStatus = async (id: number, status: 'APPROVED' | 'REJECTED' | 'PAID') => {
    setBusy(true);
    setMsg(null);
    try {
      const res = await fetch(`/api/admin/sub/referrals/${id}/status`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ status }),
      });
      const json = (await res.json().catch(() => ({}))) as { ok?: boolean; error?: string };
      if (!res.ok || !json.ok) {
        setMsg({ kind: 'err', text: json.error || 'Failed to update bonus status.' });
        return;
      }
      setMsg({ kind: 'ok', text: `Referral bonus #${id} marked ${status}.` });
      await loadAll();
    } finally {
      setBusy(false);
    }
  };

  const q = search.trim().toLowerCase();
  const filteredReferrals = q
    ? referrals.filter(
        (r) =>
          (r.referrerName || '').toLowerCase().includes(q) ||
          (r.referrerEmail || '').toLowerCase().includes(q) ||
          (r.referredName || '').toLowerCase().includes(q) ||
          (r.referredEmail || '').toLowerCase().includes(q)
      )
    : referrals;

  const filteredRelationships = q
    ? relationships.filter(
        (rel) =>
          rel.referrerName.toLowerCase().includes(q) ||
          rel.referrerEmail.toLowerCase().includes(q) ||
          rel.referredName.toLowerCase().includes(q) ||
          rel.referredEmail.toLowerCase().includes(q)
      )
    : relationships;

  const showConfig = mode === 'all' || mode === 'config';
  const showManage = mode === 'all' || mode === 'manage';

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

      {showConfig && (
        <section className="rounded-lg border border-white/10 bg-[#0E131D] p-4 sm:p-5 space-y-4">
          <div className="flex items-center gap-2">
            <Gift className="w-4 h-4 text-[#D4A853]" />
            <h2 className="text-sm font-semibold uppercase tracking-wider text-[#E5B85C]">
              One-Tier Referral Bonus Configuration
            </h2>
          </div>
          <p className="text-xs text-slate-400">
            Strictly 1 level only (no multi-level or downline commissions). Bonuses are created only after a qualifying subscription payment is confirmed.
          </p>

          <form onSubmit={handleSaveConfig} className="space-y-3.5">
            <label className="flex items-center gap-2.5 text-xs text-white cursor-pointer rounded border border-white/10 bg-[#0B0F17] p-3">
              <input
                type="checkbox"
                checked={referralEnabled}
                onChange={(e) => setReferralEnabled(e.target.checked)}
                className="h-4 w-4 accent-[#D4A853]"
              />
              <span>Enable One-Tier Referral Bonus Program</span>
            </label>

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
              <label className="block text-xs">
                <span className="text-slate-300">Bonus Type</span>
                <select
                  value={bonusType}
                  onChange={(e) => setBonusType(e.target.value === 'FIXED' ? 'FIXED' : 'PERCENTAGE')}
                  className="mt-1 w-full min-h-[42px] px-3 rounded bg-[#0B0F17] border border-white/12 text-white text-xs"
                >
                  <option value="PERCENTAGE">Percentage (%)</option>
                  <option value="FIXED">Fixed Amount</option>
                </select>
              </label>
              <label className="block text-xs">
                <span className="text-slate-300">
                  Bonus Value {bonusType === 'PERCENTAGE' ? '(%)' : `(${bonusCurrency})`}
                </span>
                <input
                  type="number"
                  step="0.01"
                  min="0"
                  max={bonusType === 'PERCENTAGE' ? '100' : '100000'}
                  value={bonusValue}
                  onChange={(e) => setBonusValue(e.target.value)}
                  className="mt-1 w-full min-h-[42px] px-3 rounded bg-[#0B0F17] border border-white/12 text-white text-xs font-mono"
                />
              </label>
              <label className="block text-xs">
                <span className="text-slate-300">Bonus Currency</span>
                <select
                  value={bonusCurrency}
                  onChange={(e) => setBonusCurrency(e.target.value === 'USD' ? 'USD' : 'ZMW')}
                  className="mt-1 w-full min-h-[42px] px-3 rounded bg-[#0B0F17] border border-white/12 text-white text-xs"
                >
                  <option value="ZMW">ZMW (K)</option>
                  <option value="USD">USD ($)</option>
                </select>
              </label>
              <label className="block text-xs">
                <span className="text-slate-300">Min Qualifying Payment</span>
                <input
                  type="number"
                  step="0.01"
                  min="0"
                  value={minPayment}
                  onChange={(e) => setMinPayment(e.target.value)}
                  className="mt-1 w-full min-h-[42px] px-3 rounded bg-[#0B0F17] border border-white/12 text-white text-xs font-mono"
                />
              </label>
            </div>

            <div className="flex flex-wrap gap-3 text-xs text-slate-300">
              <label className="inline-flex items-center gap-2 cursor-pointer">
                <input type="checkbox" checked={eligiblePremium} onChange={(e) => setEligiblePremium(e.target.checked)} className="accent-[#D4A853]" />
                Premium Plan Eligible
              </label>
              <label className="inline-flex items-center gap-2 cursor-pointer">
                <input type="checkbox" checked={eligibleAuto} onChange={(e) => setEligibleAuto(e.target.checked)} className="accent-[#D4A853]" />
                Auto Trading Plan Eligible
              </label>
              <label className="inline-flex items-center gap-2 cursor-pointer">
                <input type="checkbox" checked={recurring} onChange={(e) => setRecurring(e.target.checked)} className="accent-[#D4A853]" />
                Apply to Recurring Renewals (otherwise First Payment Only)
              </label>
              <label className="inline-flex items-center gap-2 cursor-pointer">
                <input type="checkbox" checked={requireApproval} onChange={(e) => setRequireApproval(e.target.checked)} className="accent-[#D4A853]" />
                Require Admin Approval
              </label>
            </div>

            <button
              type="submit"
              disabled={busy}
              className="min-h-[42px] inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-[#D4A853] hover:bg-[#E0B866] text-[#0B0F17] text-xs font-bold disabled:opacity-50"
            >
              <Save className="w-3.5 h-3.5" /> Save Bonus Configuration
            </button>
          </form>
        </section>
      )}

      {showManage && (
        <section className="rounded-lg border border-white/10 bg-[#0E131D] p-4 sm:p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-sm font-semibold uppercase tracking-wider text-[#E5B85C]">
              Referral Bonus Ledger &amp; Relationships
            </h2>
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => void loadAll()}
                className="min-h-[36px] inline-flex items-center gap-1 px-3 rounded border border-white/15 bg-white/[0.04] text-xs text-slate-200"
              >
                <RefreshCw className="w-3.5 h-3.5" /> Refresh
              </button>
              <a
                href="/api/admin/sub/referrals/export.csv"
                className="min-h-[36px] inline-flex items-center gap-1 px-3 rounded bg-sky-500 hover:bg-sky-400 text-[#06111B] text-xs font-bold"
              >
                <Download className="w-3.5 h-3.5" /> Export CSV
              </a>
            </div>
          </div>

          <input
            type="text"
            placeholder="Search referrer or referred user..."
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            className="w-full sm:w-80 min-h-[40px] px-3 rounded bg-[#0B0F17] border border-white/12 text-xs text-white"
          />

          <div className="overflow-x-auto">
            <table className="w-full text-xs text-left">
              <thead className="text-[10px] uppercase text-slate-400 border-b border-white/10">
                <tr>
                  <th className="py-2 pr-3">Referrer</th>
                  <th className="py-2 pr-3">Invited User</th>
                  <th className="py-2 pr-3">Plan</th>
                  <th className="py-2 pr-3">Payment</th>
                  <th className="py-2 pr-3">Bonus</th>
                  <th className="py-2 pr-3">Status</th>
                  <th className="py-2">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-white/5">
                {filteredReferrals.length === 0 ? (
                  <tr>
                    <td colSpan={7} className="py-4 text-center text-slate-400">
                      No referral bonuses recorded yet.
                    </td>
                  </tr>
                ) : (
                  filteredReferrals.map((r) => (
                    <tr key={r.id}>
                      <td className="py-2 pr-3">
                        <div className="text-white">{r.referrerName || `#${r.referrerUserId}`}</div>
                        <div className="text-[10px] text-slate-400 font-mono">{r.referrerEmail}</div>
                      </td>
                      <td className="py-2 pr-3">
                        <div className="text-slate-200">{r.referredName || `#${r.referredUserId}`}</div>
                        <div className="text-[10px] text-slate-400 font-mono">{r.referredEmail}</div>
                      </td>
                      <td className="py-2 pr-3 font-mono">{r.plan}</td>
                      <td className="py-2 pr-3 font-mono">{r.qualifyingAmount.toFixed(2)}</td>
                      <td className="py-2 pr-3 font-mono text-[#E5B85C] font-semibold">
                        {r.currency} {r.bonusAmount.toFixed(2)}
                      </td>
                      <td className="py-2 pr-3 font-mono">{r.status}</td>
                      <td className="py-2 whitespace-nowrap">
                        <div className="flex items-center gap-1.5">
                          {r.status === 'PENDING' && (
                            <button
                              type="button"
                              onClick={() => void handleBonusStatus(r.id, 'APPROVED')}
                              className="inline-flex items-center gap-1 px-2 py-1 rounded bg-emerald-500/20 text-emerald-300 border border-emerald-500/35 text-[11px]"
                            >
                              <CheckCircle2 className="w-3 h-3" /> Approve
                            </button>
                          )}
                          {(r.status === 'PENDING' || r.status === 'APPROVED') && (
                            <>
                              <button
                                type="button"
                                onClick={() => void handleBonusStatus(r.id, 'PAID')}
                                className="px-2 py-1 rounded bg-sky-500/20 text-sky-300 border border-sky-500/35 text-[11px]"
                              >
                                Mark Paid
                              </button>
                              <button
                                type="button"
                                onClick={() => void handleBonusStatus(r.id, 'REJECTED')}
                                className="inline-flex items-center gap-1 px-2 py-1 rounded bg-rose-500/20 text-rose-300 border border-rose-500/35 text-[11px]"
                              >
                                <XCircle className="w-3 h-3" /> Reject
                              </button>
                            </>
                          )}
                        </div>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>

          <div className="pt-2 border-t border-white/10 space-y-2">
            <div className="text-xs font-semibold uppercase text-slate-300">
              Registered Referral Relationships ({filteredRelationships.length})
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-xs text-left">
                <thead className="text-[10px] uppercase text-slate-400 border-b border-white/10">
                  <tr>
                    <th className="py-2 pr-3">Invited User</th>
                    <th className="py-2 pr-3">Plan</th>
                    <th className="py-2 pr-3">Referred By</th>
                    <th className="py-2">Joined</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-white/5">
                  {filteredRelationships.length === 0 ? (
                    <tr>
                      <td colSpan={4} className="py-3 text-center text-slate-400">
                        No invited signups yet.
                      </td>
                    </tr>
                  ) : (
                    filteredRelationships.map((rel) => (
                      <tr key={rel.referredUserId}>
                        <td className="py-2 pr-3 text-white">{rel.referredName} ({rel.referredEmail})</td>
                        <td className="py-2 pr-3 font-mono">{rel.referredPlan}</td>
                        <td className="py-2 pr-3 text-[#E5B85C]">{rel.referrerName} ({rel.referrerCode})</td>
                        <td className="py-2 font-mono text-[11px] text-slate-400">
                          {new Date(rel.registeredAt).toLocaleDateString()}
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </section>
      )}
    </div>
  );
}
