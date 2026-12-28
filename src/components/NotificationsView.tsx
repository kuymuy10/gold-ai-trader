import { useState } from 'react';
import { Bell, Megaphone, Send } from 'lucide-react';
import type { CentralNotificationRecord } from '../types/connectivity';
import { formatDualTimestamp } from '../utils/timeFormat';

interface NotificationsViewProps {
  notifications: CentralNotificationRecord[];
  isLoading: boolean;
}

type NotifFilter = 'ALL' | 'NEW' | 'TP' | 'SL' | 'STATUS' | 'ADMIN';

export function NotificationsView({ notifications, isLoading }: NotificationsViewProps) {
  const [filter, setFilter] = useState<NotifFilter>('ALL');

  const filtered = notifications.filter((n) => {
    if (filter === 'ALL') return true;
    if (filter === 'NEW') return n.type === 'NEW_BUY' || n.type === 'NEW_SELL';
    if (filter === 'TP') return n.type === 'TP1_HIT' || n.type === 'TP2_HIT' || n.type === 'TP3_HIT';
    if (filter === 'SL') return n.type === 'STOP_LOSS_HIT';
    if (filter === 'STATUS') {
      return (
        n.type === 'ENTRY_REACHED' ||
        n.type === 'EXPIRED' ||
        n.type === 'CANCELLED' ||
        n.type === 'INVALIDATED' ||
        n.type === 'REVIEW_REQUIRED'
      );
    }
    return n.type === 'ADMIN_ANNOUNCEMENT';
  });

  const filters: Array<{ id: NotifFilter; label: string }> = [
    { id: 'ALL', label: 'All' },
    { id: 'NEW', label: 'New Signals' },
    { id: 'TP', label: 'TP Hits' },
    { id: 'SL', label: 'SL Hits' },
    { id: 'STATUS', label: 'Status Updates' },
    { id: 'ADMIN', label: 'Announcements' },
  ];

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-xl sm:text-2xl font-semibold text-white tracking-tight">Central Notifications</h1>
        <p className="text-xs sm:text-sm text-slate-400 mt-1">
          Identical signal alerts and administrator announcements delivered simultaneously to every authorized subscriber.
        </p>
      </div>

      {/* Telegram-Only External Distribution Notice */}
      <div className="bg-[#0E131D] border border-[#D4A853]/30 rounded-lg p-4 flex items-start gap-3">
        <Send className="w-5 h-5 text-[#D4A853] shrink-0 mt-0.5" />
        <div className="space-y-1 text-xs">
          <div className="font-semibold text-white">Telegram Signal Channel Delivery</div>
          <p className="text-slate-300 leading-relaxed">
            Confirmed BUY/SELL trading signals and live TP1/TP2/TP3, Stop Loss, invalidation, and cancellation updates are published automatically to the private Gold AI Trader Telegram channel. Execute all trades manually on your own MT5 broker account.
          </p>
        </div>
      </div>

      {/* Alert Feed Filters */}
      <div className="flex flex-wrap gap-2">
        {filters.map((f) => (
          <button
            key={f.id}
            type="button"
            onClick={() => setFilter(f.id)}
            className={`min-h-[44px] px-3.5 py-2 rounded text-xs font-medium border transition-colors whitespace-nowrap shrink-0 ${
              filter === f.id
                ? 'bg-[#D4A853] border-[#D4A853] text-[#0B0F17]'
                : 'bg-[#0E131D] border-white/10 text-slate-300 hover:bg-white/[0.06]'
            }`}
          >
            {f.label}
          </button>
        ))}
      </div>

      {/* Notifications List */}
      <div className="bg-[#0E131D] border border-white/10 rounded-lg divide-y divide-white/8">
        {isLoading ? (
          <div className="p-6 text-sm text-slate-400">Loading notifications...</div>
        ) : filtered.length === 0 ? (
          <div className="p-6 text-sm text-slate-400">No notifications recorded for this filter yet.</div>
        ) : (
          filtered.map((n) => (
            <div key={n.id} className="p-4 flex items-start gap-3">
              {n.type === 'ADMIN_ANNOUNCEMENT' ? (
                <Megaphone className="w-4 h-4 text-[#D4A853] shrink-0 mt-1" />
              ) : (
                <Bell
                  className={`w-4 h-4 shrink-0 mt-1 ${
                    n.severity === 'SUCCESS'
                      ? 'text-emerald-400'
                      : n.severity === 'CRITICAL'
                        ? 'text-rose-400'
                        : n.severity === 'WARNING'
                          ? 'text-amber-400'
                          : 'text-sky-300'
                  }`}
                />
              )}
              <div className="min-w-0 flex-1 space-y-1">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-sm font-semibold text-white">{n.title}</span>
                  <span className="text-[11px] font-mono tabular-nums text-slate-400">
                    {n.instrument} · {n.timestamp ? formatDualTimestamp(n.timestamp) : `${n.lusakaTime} CAT`}
                  </span>
                </div>
                <p className="text-xs text-slate-300 leading-relaxed">{n.message}</p>
              </div>
            </div>
          ))
        )}
      </div>
    </div>
  );
}
