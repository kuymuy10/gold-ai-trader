import { useState } from 'react';
import {
  Activity,
  CreditCard,
  Gift,
  Link2,
  ScrollText,
  Send,
  ShieldCheck,
  Users,
} from 'lucide-react';
import { AdminXmMasterPanel } from './AdminXmMasterPanel';
import { AdminSubscriptionsPanel } from './AdminSubscriptionsPanel';
import { AdminReferralsPanel } from './AdminReferralsPanel';
import { AdminPaymentsPanel } from './AdminPaymentsPanel';
import { AdminCentralSignalsPanel } from './AdminCentralSignalsPanel';
import { AdminSystemLogsPanel } from './AdminSystemLogsPanel';

type ConsoleSectionId =
  | 'xm_master'
  | 'tickerall'
  | 'live_status'
  | 'followers'
  | 'trading_activity'
  | 'subscriptions'
  | 'free_trials'
  | 'premium'
  | 'auto_trading'
  | 'referrals'
  | 'referral_config'
  | 'payments'
  | 'telegram'
  | 'logs';

const CONSOLE_SECTIONS: Array<{
  id: ConsoleSectionId;
  label: string;
  short: string;
  icon: typeof Link2;
}> = [
  { id: 'xm_master', label: '1. XM Master Account', short: 'XM Master', icon: Link2 },
  { id: 'tickerall', label: '2. TickerAll API', short: 'TickerAll', icon: Link2 },
  { id: 'live_status', label: '3. Live Trading Status', short: 'Live Status', icon: ShieldCheck },
  { id: 'followers', label: '4. Follower Accounts', short: 'Followers', icon: Users },
  { id: 'trading_activity', label: '5. Trading Activity', short: 'Activity', icon: Activity },
  { id: 'subscriptions', label: '6. Subscriptions', short: 'Subscriptions', icon: Users },
  { id: 'free_trials', label: '7. Free Trials (72h)', short: 'Trials', icon: Users },
  { id: 'premium', label: '8. Premium Subscribers', short: 'Premium', icon: Users },
  { id: 'auto_trading', label: '9. Auto Trading & MT5', short: 'Auto MT5', icon: Users },
  { id: 'referrals', label: '10. Referral Management', short: 'Referrals', icon: Gift },
  { id: 'referral_config', label: '11. Referral Bonus Rules', short: 'Bonus Rules', icon: Gift },
  { id: 'payments', label: '12. Payment Management', short: 'Payments', icon: CreditCard },
  { id: 'telegram', label: '13. Telegram & Signals', short: 'Telegram', icon: Send },
  { id: 'logs', label: '14. System Logs', short: 'Logs', icon: ScrollText },
];

export function AdminMasterConsole() {
  const [active, setActive] = useState<ConsoleSectionId>('xm_master');

  return (
    <div className="space-y-4">
      {/* Android / Mobile-Friendly Scrollable 14-Section Navigation */}
      <div className="rounded-xl border border-[#D4A853]/30 bg-[#111722] p-3 space-y-2.5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="text-xs font-bold uppercase tracking-wider text-[#E5B85C]">
            Admin Command Console · 14 Sections
          </div>
          <select
            aria-label="Jump to Admin Section"
            value={active}
            onChange={(e) => setActive(e.target.value as ConsoleSectionId)}
            className="sm:hidden min-h-[38px] px-2.5 rounded-lg bg-[#0B0F17] border border-white/15 text-xs text-white"
          >
            {CONSOLE_SECTIONS.map((s) => (
              <option key={s.id} value={s.id}>
                {s.label}
              </option>
            ))}
          </select>
        </div>

        <div className="hidden sm:grid sm:grid-cols-4 lg:grid-cols-7 gap-1.5">
          {CONSOLE_SECTIONS.map((s) => {
            const Icon = s.icon;
            const isActive = active === s.id;
            return (
              <button
                key={s.id}
                type="button"
                onClick={() => setActive(s.id)}
                className={`min-h-[38px] px-2 py-1.5 rounded-lg border text-[11px] font-medium flex items-center justify-center gap-1.5 transition-colors ${
                  isActive
                    ? 'border-[#D4A853] bg-[#D4A853]/20 text-[#E5B85C] font-semibold'
                    : 'border-white/8 bg-[#0B0F17] text-slate-300 hover:border-white/25'
                }`}
              >
                <Icon className="w-3.5 h-3.5 shrink-0" />
                <span className="truncate">{s.short}</span>
              </button>
            );
          })}
        </div>
      </div>

      {/* Active Section */}
      {active === 'xm_master' && <AdminXmMasterPanel section="master" />}
      {active === 'tickerall' && <AdminXmMasterPanel section="tickerall" />}
      {active === 'live_status' && <AdminXmMasterPanel section="live" />}
      {active === 'followers' && <AdminXmMasterPanel section="followers" />}
      {active === 'trading_activity' && <AdminXmMasterPanel section="activity" />}

      {active === 'subscriptions' && <AdminSubscriptionsPanel initialTab="users" planFilter="ALL" />}
      {active === 'free_trials' && <AdminSubscriptionsPanel initialTab="users" planFilter="FREE_TRIAL" />}
      {active === 'premium' && <AdminSubscriptionsPanel initialTab="users" planFilter="PREMIUM" />}
      {active === 'auto_trading' && <AdminSubscriptionsPanel initialTab="mt5" planFilter="AUTO_TRADING" />}

      {active === 'referrals' && <AdminReferralsPanel mode="manage" />}
      {active === 'referral_config' && <AdminReferralsPanel mode="config" />}
      {active === 'payments' && <AdminPaymentsPanel />}
      {active === 'telegram' && <AdminCentralSignalsPanel />}
      {active === 'logs' && <AdminSystemLogsPanel />}
    </div>
  );
}
