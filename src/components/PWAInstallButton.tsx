import { useState } from 'react';
import { Download, Smartphone } from 'lucide-react';
import { usePWAInstall } from '../hooks/usePWAInstall';

export function PWAInstallButton() {
  const { canInstall, isInstalled, isIos, promptInstall } = usePWAInstall();
  const [showIosGuide, setShowIosGuide] = useState(false);

  if (isInstalled) return null;

  if (canInstall) {
    return (
      <button
        type="button"
        onClick={() => void promptInstall()}
        className="min-h-[44px] w-full flex items-center justify-center gap-2 px-4 py-2.5 rounded bg-[#D4A853] hover:bg-[#E0B866] text-[#0B0F17] text-xs font-bold transition-colors"
      >
        <Download className="w-4 h-4" />
        Install Gold AI Trader App
      </button>
    );
  }

  if (isIos) {
    return (
      <div className="space-y-2">
        <button
          type="button"
          onClick={() => setShowIosGuide((v) => !v)}
          className="min-h-[44px] w-full flex items-center justify-center gap-2 px-4 py-2.5 rounded border border-[#D4A853]/40 bg-[#D4A853]/10 text-[#E5B85C] text-xs font-semibold transition-colors"
        >
          <Smartphone className="w-4 h-4" />
          Add to Home Screen (iOS)
        </button>
        {showIosGuide && (
          <p className="text-[11px] text-slate-300 bg-[#0B0F17] border border-white/10 rounded p-2.5 leading-relaxed">
            In Safari, tap the <strong>Share</strong> icon and choose <strong>Add to Home Screen</strong> to install Gold AI Trader.
          </p>
        )}
      </div>
    );
  }

  return (
    <div className="flex items-center gap-2 text-[11px] text-slate-400 px-3 py-2 rounded border border-white/10 bg-[#0B0F17]">
      <Smartphone className="w-4 h-4 text-[#D4A853] shrink-0" />
      <span>
        Open this app in Chrome on Android and tap the browser menu → <strong>Install app</strong> for instant mobile access.
      </span>
    </div>
  );
}
