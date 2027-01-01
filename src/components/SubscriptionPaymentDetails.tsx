import { useState } from 'react';
import { Check, Copy, MessageCircle, Wallet } from 'lucide-react';
import { SUB_PLANS, type SubPaymentSettingsPublic } from '../types/subscription';

interface SubscriptionPaymentDetailsProps {
  settings: SubPaymentSettingsPublic;
  userEmail?: string;
  userPhone?: string;
  userName?: string;
  showPlanCards?: boolean;
}

function CopyRow({
  label,
  value,
  subLabel,
  mono = true,
}: {
  label: string;
  value: string;
  subLabel?: string;
  mono?: boolean;
}) {
  const [copied, setCopied] = useState(false);

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(value);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1800);
    } catch {
      // Fallback ignored cleanly
    }
  };

  if (!value.trim()) return null;

  return (
    <div className="rounded-lg border border-white/10 bg-[#0B0F17] p-3 flex items-center justify-between gap-3">
      <div className="min-w-0">
        <div className="text-[10px] uppercase tracking-wider text-slate-400 font-semibold">
          {label}
        </div>
        <div className={`text-xs sm:text-sm text-white break-all mt-0.5 ${mono ? 'font-mono' : 'font-medium'}`}>
          {value}
        </div>
        {subLabel && (
          <div className="text-[11px] text-[#E5B85C] mt-0.5 truncate">{subLabel}</div>
        )}
      </div>
      <button
        type="button"
        onClick={() => void handleCopy()}
        className="shrink-0 min-h-[36px] inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded border border-white/15 bg-white/[0.04] hover:bg-white/[0.09] text-[11px] font-medium text-slate-200 transition-colors"
      >
        {copied ? (
          <>
            <Check className="w-3.5 h-3.5 text-emerald-400" />
            <span className="text-emerald-300">Copied</span>
          </>
        ) : (
          <>
            <Copy className="w-3.5 h-3.5 text-[#D4A853]" />
            <span>Copy</span>
          </>
        )}
      </button>
    </div>
  );
}

export function SubscriptionPaymentDetails({
  settings,
  userEmail,
  userPhone,
  userName,
  showPlanCards = true,
}: SubscriptionPaymentDetailsProps) {
  const waDigits = (settings.adminWhatsappNumber || '').replace(/\D/g, '');
  const waHref = waDigits
    ? `https://wa.me/${waDigits}?text=${encodeURIComponent(
        `Hello Admin, I would like to subscribe/renew my Gold AI Trader plan.${
          userName ? ` Name: ${userName}.` : ''
        }${userEmail ? ` Email: ${userEmail}.` : ''}${userPhone ? ` Phone: ${userPhone}.` : ''}`
      )}`
    : null;

  const hasAnyMethod = Boolean(
    settings.mtnNumber.trim() ||
      settings.airtelNumber.trim() ||
      settings.zamtelNumber.trim() ||
      settings.binanceUid.trim() ||
      settings.binanceUsdtAddress.trim() ||
      settings.adminWhatsappNumber.trim()
  );

  return (
    <div className="space-y-4">
      {showPlanCards && (
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          {([SUB_PLANS.PREMIUM, SUB_PLANS.AUTO_TRADING] as const).map((p) => (
            <div
              key={p.id}
              className="rounded-lg border border-[#D4A853]/35 bg-[#111722] p-4 space-y-2"
            >
              <div className="flex items-center justify-between gap-2">
                <span className="text-sm font-bold text-white">{p.label}</span>
                <span className="text-[10px] font-mono uppercase px-2 py-0.5 rounded bg-[#D4A853]/15 text-[#E5B85C] border border-[#D4A853]/30">
                  {p.durationDays} days
                </span>
              </div>
              <div className="font-mono text-xl font-bold text-[#E5B85C]">
                {p.priceDisplay}
              </div>
              <ul className="space-y-1 text-[11px] text-slate-300">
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
      )}

      <div className="rounded-lg border border-white/10 bg-[#111722] p-4 space-y-3">
        <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-[#E5B85C]">
          <Wallet className="w-4 h-4 text-[#D4A853]" />
          Payment Details
        </div>

        {!hasAnyMethod ? (
          <p className="text-xs text-slate-400">
            Admin has not configured payment details yet. Please check back shortly or contact support.
          </p>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5">
            <CopyRow
              label="MTN Mobile Money"
              value={settings.mtnNumber}
              subLabel={settings.mtnName ? `Name: ${settings.mtnName}` : undefined}
            />
            <CopyRow
              label="Airtel Money"
              value={settings.airtelNumber}
              subLabel={settings.airtelName ? `Name: ${settings.airtelName}` : undefined}
            />
            <CopyRow
              label="Zamtel Money"
              value={settings.zamtelNumber}
              subLabel={settings.zamtelName ? `Name: ${settings.zamtelName}` : undefined}
            />
            <CopyRow label="Binance UID" value={settings.binanceUid} />
            <div className="md:col-span-2">
              <CopyRow
                label={`Binance USDT (${settings.binanceUsdtNetwork || 'TRC20'})`}
                value={settings.binanceUsdtAddress}
                subLabel={
                  settings.binanceUsdtAddress.trim()
                    ? `Network: ${settings.binanceUsdtNetwork || 'TRC20'}`
                    : undefined
                }
              />
            </div>
            <div className="md:col-span-2">
              <CopyRow
                label="Admin WhatsApp Number"
                value={settings.adminWhatsappNumber}
              />
            </div>
          </div>
        )}

        {settings.paymentInstructions.trim() && (
          <div className="rounded-lg border border-[#D4A853]/25 bg-[#0B0F17] p-3 text-xs text-slate-300 leading-relaxed whitespace-pre-line">
            <div className="text-[10px] uppercase tracking-wider text-[#E5B85C] font-semibold mb-1">
              Payment Instructions
            </div>
            {settings.paymentInstructions}
          </div>
        )}

        {waHref && (
          <a
            href={waHref}
            target="_blank"
            rel="noreferrer"
            className="min-h-[44px] w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-lg bg-emerald-500 hover:bg-emerald-400 text-[#07110D] text-xs font-bold transition-colors"
          >
            <MessageCircle className="w-4 h-4" />
            Send Payment Proof on WhatsApp
          </a>
        )}
      </div>
    </div>
  );
}
