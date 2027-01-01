import {
  Bell,
  CheckCircle2,
  Cloud,
  ExternalLink,
  KeyRound,
  Lock,
  MessageCircle,
  RefreshCw,
  ShieldCheck,
} from 'lucide-react';
import type { PublicBusinessConfig, UserPublicProfile } from '../types/connectivity';
import type {
  SubMt5UserSummary,
  SubPaymentSettingsPublic,
  SubUserProfile,
} from '../types/subscription';
import { PWAInstallButton } from './PWAInstallButton';
import { SubscriptionPaymentDetails } from './SubscriptionPaymentDetails';
import { Mt5DetailsForm } from './Mt5DetailsForm';

interface AccountSubscriptionViewProps {
  user?: UserPublicProfile | null;
  subUser?: SubUserProfile | null;
  telegramChannelLink?: string | null;
  paymentSettings?: SubPaymentSettingsPublic | null;
  mt5?: SubMt5UserSummary | null;
  onMt5Saved?: (next: SubMt5UserSummary) => void;
  onRefreshSub?: () => Promise<void>;
  refreshingSub?: boolean;
  publicConfig: PublicBusinessConfig | null;
  firebaseEmail: string | null;
  onOpenChangePin: () => void;
  onLinkGoogle: () => void;
  onOpenNotifications?: () => void;
  onLogout: () => void;
}

export function AccountSubscriptionView({
  user,
  subUser,
  telegramChannelLink,
  paymentSettings,
  mt5,
  onMt5Saved,
  onRefreshSub,
  refreshingSub = false,
  publicConfig,
  firebaseEmail,
  onOpenChangePin,
  onLinkGoogle,
  onOpenNotifications,
  onLogout,
}: AccountSubscriptionViewProps) {
  if (subUser) {
    const canOpenTelegram = Boolean(subUser.canAccessTelegram && telegramChannelLink);
    const expiryDate = new Date(subUser.subscriptionExpiresAt).toLocaleString();
    const statusLabel = !subUser.isActive
      ? 'DEACTIVATED'
      : subUser.isExpired
        ? 'EXPIRED'
        : 'ACTIVE';

    return (
      <div className="space-y-6">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h1 className="text-xl sm:text-2xl font-semibold text-white tracking-tight">
              Account &amp; Subscription
            </h1>
            <p className="text-xs sm:text-sm text-slate-400 mt-1">
              Manage your plan, renewal details, Telegram access, and account settings.
            </p>
          </div>
          {onRefreshSub && (
            <button
              type="button"
              disabled={refreshingSub}
              onClick={() => void onRefreshSub()}
              className="min-h-[40px] inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-white/15 bg-white/[0.04] hover:bg-white/[0.08] text-xs font-medium text-slate-200 disabled:opacity-50"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${refreshingSub ? 'animate-spin' : ''}`} />
              Refresh Status
            </button>
          )}
        </div>

        {/* Subscription Summary & Actions */}
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          <section className="bg-[#0E131D] border border-white/10 rounded-lg p-4 sm:p-6 space-y-4">
            <div className="flex items-center justify-between gap-2">
              <h2 className="text-sm font-semibold uppercase tracking-wider text-[#D4A853]">
                Subscription Status
              </h2>
              <span
                className={`px-2.5 py-1 rounded text-[11px] font-bold uppercase tracking-wider ${
                  statusLabel === 'ACTIVE'
                    ? 'bg-emerald-500/15 text-emerald-300 border border-emerald-500/35'
                    : 'bg-rose-500/15 text-rose-300 border border-rose-500/35'
                }`}
              >
                {statusLabel}
              </span>
            </div>

            <dl className="divide-y divide-white/8 text-xs">
              <div className="py-2.5 flex justify-between gap-2">
                <dt className="text-slate-400">Subscriber</dt>
                <dd className="text-white font-medium text-right">{subUser.fullName}</dd>
              </div>
              <div className="py-2.5 flex justify-between gap-2">
                <dt className="text-slate-400">Email</dt>
                <dd className="font-mono text-slate-200 text-right break-all">{subUser.email}</dd>
              </div>
              <div className="py-2.5 flex justify-between gap-2">
                <dt className="text-slate-400">Phone / WhatsApp</dt>
                <dd className="font-mono text-slate-200">{subUser.phone}</dd>
              </div>
              <div className="py-2.5 flex justify-between gap-2">
                <dt className="text-slate-400">Plan</dt>
                <dd className="text-[#E5B85C] font-semibold">{subUser.planLabel}</dd>
              </div>
              <div className="py-2.5 flex justify-between gap-2">
                <dt className="text-slate-400">Days Remaining</dt>
                <dd className="font-mono tabular-nums text-[#D4A853] font-semibold">
                  {subUser.accessAllowed ? `${subUser.daysLeft} days` : '0 days'}
                </dd>
              </div>
              <div className="py-2.5 flex justify-between gap-2">
                <dt className="text-slate-400">Expires</dt>
                <dd className="font-mono text-slate-300 text-right">{expiryDate}</dd>
              </div>
            </dl>

            {/* Telegram Channel Access strictly for Active Premium & Auto Trading */}
            {canOpenTelegram && telegramChannelLink ? (
              <a
                href={telegramChannelLink}
                target="_blank"
                rel="noreferrer"
                className="min-h-[44px] w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-lg bg-sky-500 hover:bg-sky-400 text-[#06111B] text-xs font-bold transition-colors"
              >
                <ExternalLink className="w-4 h-4" />
                Open Private Telegram Channel
              </a>
            ) : subUser.plan === 'FREE_TRIAL' ? (
              <div className="rounded-lg border border-white/10 bg-[#0B0F17] p-3 flex items-start gap-2.5 text-xs text-slate-300">
                <Lock className="w-4 h-4 text-[#D4A853] shrink-0 mt-0.5" />
                <span>
                  Telegram Channel access is available on <strong className="text-white">Premium (K300 / $15)</strong> and <strong className="text-white">Auto Trading (K500 / $25)</strong> plans.
                </span>
              </div>
            ) : null}
          </section>

          {/* App Tools & Security */}
          <section className="bg-[#0E131D] border border-white/10 rounded-lg p-4 sm:p-6 space-y-4">
            <h2 className="text-sm font-semibold uppercase tracking-wider text-[#D4A853]">
              App &amp; Account Controls
            </h2>

            <div className="rounded-lg border border-emerald-500/25 bg-emerald-950/15 p-3.5 flex items-start gap-2.5 text-xs text-slate-300">
              <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0 mt-0.5" />
              <div className="space-y-1">
                <div className="font-semibold text-white">Plan Privileges</div>
                <p>
                  {subUser.plan === 'AUTO_TRADING'
                    ? 'Full bot signals, private Telegram channel access, and MT5 details form.'
                    : subUser.plan === 'PREMIUM'
                      ? 'Full bot signals and private Telegram channel access.'
                      : '3-day trial includes live bot signals and SMC/EMA/Stochastic analysis.'}
                </p>
              </div>
            </div>

            <div className="space-y-3">
              <PWAInstallButton />

              {onOpenNotifications && (
                <button
                  type="button"
                  onClick={onOpenNotifications}
                  className="min-h-[44px] w-full flex items-center justify-center gap-2 px-4 py-2.5 rounded border border-white/15 bg-white/[0.03] hover:bg-white/[0.07] text-xs font-medium text-slate-200 transition-colors"
                >
                  <Bell className="w-4 h-4 text-[#D4A853]" />
                  View Signal Alerts &amp; Announcements
                </button>
              )}

              <button
                type="button"
                onClick={onLogout}
                className="min-h-[44px] w-full flex items-center justify-center gap-2 px-4 py-2.5 rounded border border-rose-500/35 bg-rose-500/10 hover:bg-rose-500/20 text-xs font-semibold text-rose-300 transition-colors"
              >
                Sign Out
              </button>
            </div>
          </section>
        </div>

        {/* MT5 Details Form — STRICTLY Active Auto Trading Users Only */}
        {subUser.canAccessMt5Form && (
          <Mt5DetailsForm
            existing={mt5 ?? null}
            onSaved={(next) => onMt5Saved?.(next)}
          />
        )}

        {/* Upgrade / Renew Payment Details with Copy Buttons */}
        {paymentSettings && (
          <SubscriptionPaymentDetails
            settings={paymentSettings}
            userName={subUser.fullName}
            userEmail={subUser.email}
            userPhone={subUser.phone}
            showPlanCards
          />
        )}
      </div>
    );
  }

  // Legacy subscriber account view fallback
  if (!user) return null;

  const whatsappNumber = (publicConfig?.momo.whatsappRenewNumber ?? '').replace(/\D/g, '');
  const whatsappHref = whatsappNumber
    ? `https://wa.me/${whatsappNumber}?text=${encodeURIComponent(
        `Hi Gold AI Trader, I would like to renew my signals subscription (${user.fullName} / ${user.phone}).`
      )}`
    : null;

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-xl sm:text-2xl font-semibold text-white tracking-tight">
          Account &amp; Subscription
        </h1>
        <p className="text-xs sm:text-sm text-slate-400 mt-1">
          Manage your signals-platform membership, renewal status, and security settings.
        </p>
      </div>

      {/* Signals-Only Privacy Notice */}
      <div className="bg-[#0E131D] border border-emerald-500/30 rounded-lg p-4 flex items-start gap-3">
        <ShieldCheck className="w-5 h-5 text-emerald-400 shrink-0 mt-0.5" />
        <div className="space-y-1 text-xs">
          <div className="font-semibold text-white">Signals-Only Platform — Your Broker Account Stays Private</div>
          <p className="text-slate-300 leading-relaxed">
            Execute signals manually in your preferred MT5 app. Upgrade to Auto Trading through your account portal if you wish to submit MT5 details.
          </p>
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        {/* Subscription Summary */}
        <section className="bg-[#0E131D] border border-white/10 rounded-lg p-4 sm:p-6 space-y-4">
          <h2 className="text-sm font-semibold uppercase tracking-wider text-[#D4A853]">
            Subscription Status
          </h2>
          <dl className="divide-y divide-white/8 text-xs">
            <div className="py-2.5 flex justify-between gap-2">
              <dt className="text-slate-400">Subscriber</dt>
              <dd className="text-white font-medium text-right">{user.fullName}</dd>
            </div>
            <div className="py-2.5 flex justify-between gap-2">
              <dt className="text-slate-400">Phone</dt>
              <dd className="font-mono text-slate-200">{user.phone}</dd>
            </div>
            <div className="py-2.5 flex justify-between gap-2">
              <dt className="text-slate-400">Status</dt>
              <dd
                className={`font-semibold ${
                  user.status === 'ACTIVE'
                    ? 'text-emerald-400'
                    : user.status === 'PENDING'
                      ? 'text-amber-400'
                      : 'text-rose-400'
                }`}
              >
                {user.status}
              </dd>
            </div>
            <div className="py-2.5 flex justify-between gap-2">
              <dt className="text-slate-400">Plan</dt>
              <dd className="text-white">{user.planLabel} ({user.amountLabel})</dd>
            </div>
            <div className="py-2.5 flex justify-between gap-2">
              <dt className="text-slate-400">Days Remaining</dt>
              <dd className="font-mono tabular-nums text-[#D4A853] font-semibold">
                {user.status === 'ACTIVE' ? `${user.daysLeft} days` : '—'}
              </dd>
            </div>
            <div className="py-2.5 flex justify-between gap-2">
              <dt className="text-slate-400">Expires</dt>
              <dd className="font-mono text-slate-300">
                {user.expiresAt ? new Date(user.expiresAt).toLocaleDateString() : '—'}
              </dd>
            </div>
          </dl>

          {whatsappHref && (
            <a
              href={whatsappHref}
              target="_blank"
              rel="noreferrer"
              className="min-h-[44px] w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded bg-emerald-500 hover:bg-emerald-400 text-[#07110D] text-xs font-semibold transition-colors"
            >
              <MessageCircle className="w-4 h-4" />
              Renew Subscription via WhatsApp
            </a>
          )}
        </section>

        {/* Security & Cloud */}
        <section className="bg-[#0E131D] border border-white/10 rounded-lg p-4 sm:p-6 space-y-4">
          <h2 className="text-sm font-semibold uppercase tracking-wider text-[#D4A853]">
            Security &amp; Account Backup
          </h2>

          <div className="space-y-3">
            <PWAInstallButton />

            {onOpenNotifications && (
              <button
                type="button"
                onClick={onOpenNotifications}
                className="min-h-[44px] w-full flex items-center justify-center gap-2 px-4 py-2.5 rounded border border-white/15 bg-white/[0.03] hover:bg-white/[0.07] text-xs font-medium text-slate-200 transition-colors"
              >
                <Bell className="w-4 h-4 text-[#D4A853]" />
                View Signal Alerts &amp; Announcements
              </button>
            )}

            <button
              type="button"
              onClick={onOpenChangePin}
              className="min-h-[44px] w-full flex items-center justify-center gap-2 px-4 py-2.5 rounded border border-white/15 bg-white/[0.03] hover:bg-white/[0.07] text-xs font-medium text-slate-200 transition-colors"
            >
              <KeyRound className="w-4 h-4 text-[#D4A853]" />
              Change Account PIN
            </button>

            <button
              type="button"
              onClick={onLinkGoogle}
              className="min-h-[44px] w-full flex items-center justify-center gap-2 px-4 py-2.5 rounded border border-white/15 bg-white/[0.03] hover:bg-white/[0.07] text-xs font-medium text-slate-200 transition-colors"
            >
              <Cloud className="w-4 h-4 text-sky-400" />
              {firebaseEmail ? `Linked: ${firebaseEmail}` : 'Link Google Cloud Backup'}
            </button>

            <button
              type="button"
              onClick={onLogout}
              className="min-h-[44px] w-full flex items-center justify-center gap-2 px-4 py-2.5 rounded border border-rose-500/35 bg-rose-500/10 hover:bg-rose-500/20 text-xs font-semibold text-rose-300 transition-colors"
            >
              Sign Out
            </button>
          </div>
        </section>
      </div>
    </div>
  );
}
