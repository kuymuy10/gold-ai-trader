import { Bell, Cloud, KeyRound, MessageCircle, ShieldCheck } from 'lucide-react';
import type { PublicBusinessConfig, UserPublicProfile } from '../types/connectivity';
import { PWAInstallButton } from './PWAInstallButton';

interface AccountSubscriptionViewProps {
  user: UserPublicProfile;
  publicConfig: PublicBusinessConfig | null;
  firebaseEmail: string | null;
  onOpenChangePin: () => void;
  onLinkGoogle: () => void;
  onOpenNotifications?: () => void;
  onLogout: () => void;
}

export function AccountSubscriptionView({
  user,
  publicConfig,
  firebaseEmail,
  onOpenChangePin,
  onLinkGoogle,
  onOpenNotifications,
  onLogout,
}: AccountSubscriptionViewProps) {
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
            Gold AI Trader no longer connects to subscriber MT5 accounts or places automated trades. You never need to share XM, Weltrade, or any broker login, trading password, or investor password. Execute signals manually in your preferred MT5 app.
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
