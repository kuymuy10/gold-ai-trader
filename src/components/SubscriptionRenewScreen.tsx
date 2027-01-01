import { AlertTriangle, Lock, LogOut, RefreshCw } from 'lucide-react';
import type { SubPaymentSettingsPublic, SubUserProfile } from '../types/subscription';
import { SubscriptionPaymentDetails } from './SubscriptionPaymentDetails';

interface SubscriptionRenewScreenProps {
  user: SubUserProfile;
  paymentSettings: SubPaymentSettingsPublic;
  onRefresh: () => Promise<void>;
  onLogout: () => Promise<void>;
  refreshing?: boolean;
}

export function SubscriptionRenewScreen({
  user,
  paymentSettings,
  onRefresh,
  onLogout,
  refreshing = false,
}: SubscriptionRenewScreenProps) {
  const isDeactivated = !user.isActive;
  const expiryText = new Date(user.subscriptionExpiresAt).toLocaleString();

  return (
    <div className="min-h-screen bg-[#0B0F17] text-slate-100 py-8 px-4">
      <div className="max-w-3xl mx-auto space-y-5">
        {/* Header */}
        <div className="rounded-xl border border-rose-500/35 bg-[#111722] p-5 flex flex-wrap items-start justify-between gap-4">
          <div className="space-y-1.5">
            <div className="inline-flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider text-rose-300">
              {isDeactivated ? (
                <AlertTriangle className="w-4 h-4 text-rose-400" />
              ) : (
                <Lock className="w-4 h-4 text-rose-400" />
              )}
              {isDeactivated ? 'Account Deactivated' : 'Subscription Expired — Renew to Continue'}
            </div>
            <h1 className="text-xl sm:text-2xl font-display font-bold text-white">
              Gold AI Trader Access Locked
            </h1>
            <p className="text-xs text-slate-300">
              Account: <strong className="text-white">{user.fullName}</strong> ·{' '}
              <span className="font-mono">{user.email}</span> ·{' '}
              <span className="font-mono">{user.phone}</span>
            </p>
            <p className="text-xs text-slate-400">
              Previous Plan: <strong className="text-[#E5B85C]">{user.planLabel}</strong> · Expired:{' '}
              <span className="font-mono text-slate-200">{expiryText}</span>
              {user.trialUsed && user.plan === 'FREE_TRIAL' && (
                <span className="ml-2 text-rose-300">· Free trial used (cannot be claimed again).</span>
              )}
            </p>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              disabled={refreshing}
              onClick={() => void onRefresh()}
              className="min-h-[40px] inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-[#D4A853] hover:bg-[#E0B866] text-[#0B0F17] text-xs font-bold disabled:opacity-50"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${refreshing ? 'animate-spin' : ''}`} />
              Check Status
            </button>
            <button
              type="button"
              onClick={() => void onLogout()}
              className="min-h-[40px] inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-white/15 bg-white/[0.04] hover:bg-white/[0.09] text-slate-200 text-xs font-medium"
            >
              <LogOut className="w-3.5 h-3.5" />
              Logout
            </button>
          </div>
        </div>

        {/* Plans & Admin Payment Details with Copy Buttons */}
        <SubscriptionPaymentDetails
          settings={paymentSettings}
          userName={user.fullName}
          userEmail={user.email}
          userPhone={user.phone}
          showPlanCards
        />
      </div>
    </div>
  );
}
