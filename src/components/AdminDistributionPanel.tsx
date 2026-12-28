import { useEffect, useState } from 'react';
import {
  CheckCircle2,
  MessageSquare,
  RotateCcw,
  Save,
  Send,
  ShieldCheck,
  Trash2,
} from 'lucide-react';
import type {
  CentralSignalRecord,
  SignalDeliveryLogEntry,
  TelegramChannelPublicConfig,
} from '../types/connectivity';

interface AdminDistributionPanelProps {
  telegramChannel: TelegramChannelPublicConfig | null;
  signals: CentralSignalRecord[];
  deliveryLogs: SignalDeliveryLogEntry[];
  onRefresh: () => Promise<void>;
}

export function AdminDistributionPanel({
  telegramChannel,
  signals,
  deliveryLogs,
  onRefresh,
}: AdminDistributionPanelProps) {
  const [botTokenInput, setBotTokenInput] = useState('');
  const [channelIdInput, setChannelIdInput] = useState(telegramChannel?.channelId ?? '');
  const [channelEnabled, setChannelEnabled] = useState(Boolean(telegramChannel?.enabled));
  const [busy, setBusy] = useState(false);
  const [feedback, setFeedback] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [fullTestResult, setFullTestResult] = useState<{
    ok: boolean;
    botTokenConfigured: boolean;
    channelIdConfigured: boolean;
    botVerified: boolean;
    channelAccessible: boolean;
    messageDelivered: boolean;
    botUsername: string | null;
    channelTitle: string | null;
    messageId: string | null;
    deliveredAt: string | null;
    error: string | null;
  } | null>(null);

  const syncChannelInputsFromProps = (cfg: TelegramChannelPublicConfig) => {
    setChannelIdInput(cfg.channelId);
    setChannelEnabled(cfg.enabled);
  };

  useEffect(() => {
    if (telegramChannel) {
      setChannelIdInput(telegramChannel.channelId);
      setChannelEnabled(telegramChannel.enabled);
    }
  }, [telegramChannel?.channelId, telegramChannel?.enabled]);

  // Delivery monitoring counters strictly for Telegram
  const publishedSignals = signals.filter((s) => s.published);
  const sentCount = publishedSignals.filter((s) => s.telegramDelivery?.status === 'SENT').length;
  const pendingCount = publishedSignals.filter((s) => s.telegramDelivery?.status === 'PENDING').length;
  const retryingCount = publishedSignals.filter((s) => s.telegramDelivery?.status === 'RETRYING').length;
  const failedCount = publishedSignals.filter(
    (s) =>
      s.telegramDelivery?.status === 'FAILED' ||
      s.telegramDelivery?.status === 'UNCONFIGURED' ||
      s.telegramDelivery?.status === 'DISABLED'
  ).length;
  const tgLogs = deliveryLogs.filter((l) => l.channel === 'TELEGRAM');

  const handleSaveTelegram = async () => {
    setBusy(true);
    setFeedback(null);
    setError(null);
    try {
      const res = await fetch('/api/admin/telegram-channel/config', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          ...(botTokenInput.trim() ? { botToken: botTokenInput.trim() } : {}),
          channelId: channelIdInput.trim(),
          enabled: channelEnabled,
        }),
      });
      const json = (await res.json().catch(() => ({}))) as {
        ok?: boolean;
        error?: string;
        config?: TelegramChannelPublicConfig;
      };
      if (!res.ok || !json.ok) {
        setError(json.error || 'Could not save Telegram channel settings.');
        return;
      }
      setBotTokenInput('');
      if (json.config) syncChannelInputsFromProps(json.config);
      setFeedback('Telegram signals channel configuration saved.');
      await onRefresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Network error saving Telegram config.');
    } finally {
      setBusy(false);
    }
  };

  const handleTogglePublishing = async (nextEnabled: boolean) => {
    setChannelEnabled(nextEnabled);
    setBusy(true);
    setFeedback(null);
    setError(null);
    try {
      const res = await fetch('/api/admin/telegram-channel/config', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ enabled: nextEnabled }),
      });
      const json = (await res.json().catch(() => ({}))) as {
        ok?: boolean;
        error?: string;
        config?: TelegramChannelPublicConfig;
      };
      if (!res.ok || !json.ok) {
        setChannelEnabled(!nextEnabled);
        setError(json.error || 'Could not update publishing status.');
        return;
      }
      if (json.config) syncChannelInputsFromProps(json.config);
      setFeedback(nextEnabled ? 'Automatic Telegram publishing enabled.' : 'Automatic Telegram publishing paused.');
      await onRefresh();
    } catch {
      setChannelEnabled(!nextEnabled);
      setError('Network error updating publishing status.');
    } finally {
      setBusy(false);
    }
  };

  const handleClearBotToken = async () => {
    setBusy(true);
    setFeedback(null);
    setError(null);
    try {
      const res = await fetch('/api/admin/telegram-channel/config', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ clearBotToken: true, enabled: false }),
      });
      const json = (await res.json().catch(() => ({}))) as { ok?: boolean; error?: string };
      if (!res.ok || !json.ok) {
        setError(json.error || 'Could not clear Bot Token.');
        return;
      }
      setChannelEnabled(false);
      setFeedback('Saved Telegram Bot Token cleared.');
      await onRefresh();
    } catch {
      setError('Network error clearing Bot Token.');
    } finally {
      setBusy(false);
    }
  };

  const handleFullTelegramTest = async () => {
    setBusy(true);
    setFeedback(null);
    setError(null);
    setFullTestResult(null);
    try {
      const res = await fetch('/api/admin/telegram-channel/test-full', { method: 'POST' });
      const json = (await res.json().catch(() => ({}))) as {
        ok?: boolean;
        botTokenConfigured?: boolean;
        channelIdConfigured?: boolean;
        botVerified?: boolean;
        channelAccessible?: boolean;
        messageDelivered?: boolean;
        botUsername?: string | null;
        channelTitle?: string | null;
        messageId?: string | null;
        deliveredAt?: string | null;
        error?: string | null;
      };
      const normalized = {
        ok: Boolean(json.ok && json.messageDelivered && json.messageId),
        botTokenConfigured: Boolean(json.botTokenConfigured),
        channelIdConfigured: Boolean(json.channelIdConfigured),
        botVerified: Boolean(json.botVerified),
        channelAccessible: Boolean(json.channelAccessible),
        messageDelivered: Boolean(json.messageDelivered && json.messageId),
        botUsername: json.botUsername ?? null,
        channelTitle: json.channelTitle ?? null,
        messageId: json.messageId ?? null,
        deliveredAt: json.deliveredAt ?? null,
        error: json.error ?? null,
      };
      setFullTestResult(normalized);
      if (!res.ok || !normalized.ok) {
        setError(normalized.error || 'Telegram did not confirm message delivery.');
      } else {
        setFeedback(
          `Confirmed by Telegram! Message #${normalized.messageId} delivered to "${normalized.channelTitle ?? channelIdInput}".`
        );
      }
      await onRefresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Network error running Telegram connection test.');
    } finally {
      setBusy(false);
    }
  };

  const handleTestAccessOnly = async () => {
    setBusy(true);
    setFeedback(null);
    setError(null);
    try {
      const res = await fetch('/api/admin/telegram-channel/test-connection', { method: 'POST' });
      const json = (await res.json().catch(() => ({}))) as {
        ok?: boolean;
        error?: string;
        botUsername?: string | null;
        channelTitle?: string | null;
      };
      if (!res.ok || !json.ok) {
        setError(json.error || 'Telegram access check failed.');
        await onRefresh();
        return;
      }
      setFeedback(`Connected! Bot @${json.botUsername ?? 'bot'} can access "${json.channelTitle ?? channelIdInput}".`);
      await onRefresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Telegram access check failed.');
    } finally {
      setBusy(false);
    }
  };

  const handleRetryFailed = async () => {
    setBusy(true);
    setFeedback(null);
    setError(null);
    try {
      const res = await fetch('/api/admin/telegram-channel/retry-failed', { method: 'POST' });
      const json = (await res.json().catch(() => ({}))) as {
        ok?: boolean;
        queued?: number;
        sent?: number;
        failed?: number;
        error?: string;
      };
      if (!res.ok || !json.ok) {
        setError(json.error || 'Could not retry failed Telegram messages.');
        return;
      }
      if ((json.queued ?? 0) === 0) {
        setFeedback('No failed or pending Telegram messages are waiting to retry.');
      } else {
        setFeedback(
          `Retried ${json.queued} signal(s): ${json.sent ?? 0} delivered, ${json.failed ?? 0} failed.`
        );
      }
      await onRefresh();
    } catch {
      setError('Network error retrying failed Telegram messages.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-5 pt-4 border-t border-white/10">
      {feedback && (
        <div className="p-3 rounded border border-emerald-500/35 bg-emerald-950/25 text-xs text-emerald-200">
          {feedback}
        </div>
      )}
      {error && (
        <div className="p-3 rounded border border-red-500/35 bg-red-950/25 text-xs text-red-200">
          {error}
        </div>
      )}

      {/* Telegram-Only Signals Channel Publisher */}
      <div className="p-4 rounded-lg bg-[#0B0F17] border border-white/10 space-y-4">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h3 className="text-xs font-semibold uppercase tracking-wider text-[#E5B85C] flex items-center gap-1.5">
              <MessageSquare className="w-3.5 h-3.5" />
              Telegram Signals Channel Distribution (Telegram-Only)
            </h3>
            <p className="text-[11px] text-slate-400 mt-0.5">
              Continuous backend Bot API publishing for confirmed BUY/SELL signals and TP1/TP2/TP3, Stop Loss, invalidation, and cancellation updates. No dashboard session required.
            </p>
          </div>
          <span
            className={`text-[10px] font-mono font-bold px-2 py-0.5 rounded border ${
              telegramChannel?.connectionStatus === 'CONNECTED'
                ? 'border-emerald-500/40 bg-emerald-500/10 text-emerald-300'
                : telegramChannel?.connectionStatus === 'ERROR'
                  ? 'border-rose-500/40 bg-rose-500/10 text-rose-300'
                  : 'border-amber-500/40 bg-amber-500/10 text-amber-300'
            }`}
          >
            {telegramChannel?.connectionStatus ?? 'UNCONFIGURED'}
          </span>
        </div>

        {/* Delivery Monitoring Summary */}
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 text-center font-mono">
          <div className="rounded bg-[#111722] border border-white/8 p-2.5">
            <div className="text-[10px] uppercase text-slate-400">Sent</div>
            <div className="text-base font-bold text-emerald-400 mt-0.5">{sentCount}</div>
          </div>
          <div className="rounded bg-[#111722] border border-white/8 p-2.5">
            <div className="text-[10px] uppercase text-slate-400">Pending</div>
            <div className="text-base font-bold text-sky-300 mt-0.5">{pendingCount}</div>
          </div>
          <div className="rounded bg-[#111722] border border-white/8 p-2.5">
            <div className="text-[10px] uppercase text-slate-400">Retrying</div>
            <div className="text-base font-bold text-amber-300 mt-0.5">{retryingCount}</div>
          </div>
          <div className="rounded bg-[#111722] border border-white/8 p-2.5">
            <div className="text-[10px] uppercase text-slate-400">Failed / Held</div>
            <div className="text-base font-bold text-rose-400 mt-0.5">{failedCount}</div>
          </div>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          {/* Status & Credentials */}
          <div className="space-y-2.5 text-xs">
            <div className="text-[11px] text-slate-300 space-y-1 bg-[#111722] rounded p-2.5 border border-white/8">
              <div className="flex justify-between gap-2">
                <span className="text-slate-400">Bot Token</span>
                <span className="font-mono">
                  {telegramChannel?.hasBotToken
                    ? `Saved (••••${telegramChannel.botTokenLast4}) [${telegramChannel.botTokenSource}]`
                    : 'Not set'}
                </span>
              </div>
              {telegramChannel?.botUsername && (
                <div className="flex justify-between gap-2">
                  <span className="text-slate-400">Bot Handle</span>
                  <span className="font-mono text-emerald-300">@{telegramChannel.botUsername}</span>
                </div>
              )}
              <div className="flex justify-between gap-2">
                <span className="text-slate-400">Channel</span>
                <span className="truncate font-mono">
                  {telegramChannel?.channelTitle || telegramChannel?.channelId || 'Not set'}
                </span>
              </div>
              <div className="flex justify-between gap-2">
                <span className="text-slate-400">Publishing</span>
                <span className={channelEnabled ? 'text-emerald-300 font-semibold' : 'text-amber-300 font-semibold'}>
                  {channelEnabled ? 'ENABLED' : 'PAUSED'}
                </span>
              </div>
              <div className="flex justify-between gap-2">
                <span className="text-slate-400">Last Published</span>
                <span className="font-mono">
                  {telegramChannel?.lastPublishedAt
                    ? new Date(telegramChannel.lastPublishedAt).toLocaleString()
                    : 'Never'}
                </span>
              </div>
              {telegramChannel?.lastError && (
                <div className="text-rose-300 pt-1 break-words">
                  Last Error: {telegramChannel.lastError}
                </div>
              )}
            </div>

            <label className="inline-flex items-center gap-2 min-h-[36px] text-slate-200 cursor-pointer">
              <input
                type="checkbox"
                checked={channelEnabled}
                disabled={busy}
                onChange={(e) => void handleTogglePublishing(e.target.checked)}
                className="accent-[#D4A853]"
              />
              Enable automatic Telegram signal publishing
            </label>
          </div>

          {/* Update Inputs */}
          <div className="space-y-2.5 text-xs">
            <label className="block">
              <span className="text-slate-400">Telegram Bot Token (stored encrypted server-side)</span>
              <div className="mt-1 flex gap-2">
                <input
                  type="password"
                  autoComplete="new-password"
                  placeholder={telegramChannel?.hasBotToken ? 'Leave blank to keep saved token' : 'Paste token from @BotFather'}
                  value={botTokenInput}
                  onChange={(e) => setBotTokenInput(e.target.value)}
                  className="flex-1 min-w-0 px-2.5 py-2 rounded bg-[#111722] border border-white/12 text-white font-mono"
                />
                {telegramChannel?.hasBotToken && telegramChannel.botTokenSource === 'ADMIN' && (
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => void handleClearBotToken()}
                    title="Clear saved token"
                    className="px-2.5 rounded border border-rose-500/35 text-rose-300 hover:bg-rose-500/15"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                )}
              </div>
            </label>
            <label className="block">
              <span className="text-slate-400">Channel ID or @username (e.g. -1001234567890)</span>
              <input
                type="text"
                placeholder="@your_signals_channel or -100..."
                value={channelIdInput}
                onChange={(e) => setChannelIdInput(e.target.value)}
                className="mt-1 w-full px-2.5 py-2 rounded bg-[#111722] border border-white/12 text-white font-mono"
              />
            </label>
          </div>
        </div>

        {/* Admin Actions */}
        <div className="flex flex-wrap gap-2 pt-1">
          <button
            type="button"
            disabled={busy}
            onClick={() => void handleSaveTelegram()}
            className="min-h-[38px] inline-flex items-center gap-1.5 px-3 py-1.5 rounded bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-semibold disabled:opacity-50"
          >
            <Save className="w-3.5 h-3.5" /> Save Config
          </button>
          <button
            type="button"
            disabled={busy}
            onClick={() => void handleTestAccessOnly()}
            className="min-h-[38px] inline-flex items-center gap-1.5 px-3 py-1.5 rounded border border-white/15 bg-[#111722] text-xs text-slate-200 hover:border-[#D4A853]/50 disabled:opacity-50"
          >
            <ShieldCheck className="w-3.5 h-3.5" /> Check Access
          </button>
          <button
            type="button"
            disabled={busy}
            onClick={() => void handleFullTelegramTest()}
            className="min-h-[38px] inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded bg-[#D4A853] hover:bg-[#E0B866] text-[#0B0F17] text-xs font-bold disabled:opacity-50"
          >
            <Send className="w-3.5 h-3.5" /> TEST TELEGRAM CONNECTION
          </button>
          <button
            type="button"
            disabled={busy}
            onClick={() => void handleRetryFailed()}
            className="min-h-[38px] inline-flex items-center gap-1.5 px-3 py-1.5 rounded border border-amber-500/40 bg-amber-500/10 hover:bg-amber-500/20 text-amber-200 text-xs font-semibold disabled:opacity-50"
          >
            <RotateCcw className="w-3.5 h-3.5" /> Retry Failed Messages
          </button>
        </div>

        {fullTestResult && (
          <div className="p-3 rounded border border-white/10 bg-[#111722] text-[11px] space-y-1.5">
            <div className="font-semibold uppercase tracking-wider text-slate-300">
              Verification &amp; Delivery Status
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-x-4 gap-y-1 font-mono">
              <div className="flex justify-between gap-2">
                <span className="text-slate-400">Bot Token</span>
                <span className={fullTestResult.botTokenConfigured ? 'text-emerald-300' : 'text-rose-300'}>
                  {fullTestResult.botTokenConfigured ? 'CONFIGURED' : 'MISSING'}
                </span>
              </div>
              <div className="flex justify-between gap-2">
                <span className="text-slate-400">Channel ID</span>
                <span className={fullTestResult.channelIdConfigured ? 'text-emerald-300' : 'text-rose-300'}>
                  {fullTestResult.channelIdConfigured ? 'CONFIGURED' : 'MISSING'}
                </span>
              </div>
              <div className="flex justify-between gap-2">
                <span className="text-slate-400">Bot Verified</span>
                <span className={fullTestResult.botVerified ? 'text-emerald-300' : 'text-rose-300'}>
                  {fullTestResult.botVerified
                    ? `OK${fullTestResult.botUsername ? ` (@${fullTestResult.botUsername})` : ''}`
                    : 'NOT VERIFIED'}
                </span>
              </div>
              <div className="flex justify-between gap-2">
                <span className="text-slate-400">Channel Access</span>
                <span className={fullTestResult.channelAccessible ? 'text-emerald-300' : 'text-rose-300'}>
                  {fullTestResult.channelAccessible ? 'OK' : 'NOT ACCESSIBLE'}
                </span>
              </div>
              <div className="flex justify-between gap-2 sm:col-span-2">
                <span className="text-slate-400">Message Delivery</span>
                <span className={fullTestResult.messageDelivered ? 'text-emerald-300' : 'text-rose-300'}>
                  {fullTestResult.messageDelivered
                    ? `CONFIRMED (msg #${fullTestResult.messageId})`
                    : 'NOT DELIVERED'}
                </span>
              </div>
            </div>
            {fullTestResult.deliveredAt && fullTestResult.messageDelivered && (
              <div className="text-slate-400 font-mono text-[10px]">
                Confirmed at: {new Date(fullTestResult.deliveredAt).toLocaleString()}
              </div>
            )}
            {fullTestResult.error && (
              <div className="text-rose-300 break-words pt-1">
                Error: {fullTestResult.error}
              </div>
            )}
          </div>
        )}

        {telegramChannel && telegramChannel.setupChecklist.length > 0 && (
          <ul className="text-[11px] text-amber-200/90 space-y-1 pt-2 border-t border-white/8 list-disc list-inside">
            {telegramChannel.setupChecklist.map((item) => (
              <li key={item}>{item}</li>
            ))}
          </ul>
        )}
      </div>

      {/* Recent Telegram Delivery Logs */}
      <div className="space-y-2">
        <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-300">
          Telegram Delivery &amp; Error Logs ({tgLogs.length})
        </h3>
        {tgLogs.length === 0 ? (
          <p className="text-xs text-slate-400">No Telegram delivery attempts recorded yet.</p>
        ) : (
          <div className="overflow-x-auto max-h-60 overflow-y-auto rounded border border-white/10 bg-[#0B0F17]">
            <table className="w-full text-left text-[11px] font-mono border-collapse">
              <thead className="sticky top-0 bg-[#111722] border-b border-white/10 text-slate-400 uppercase">
                <tr>
                  <th className="px-2.5 py-2">Time (CAT)</th>
                  <th className="px-2.5 py-2">Signal</th>
                  <th className="px-2.5 py-2">Event</th>
                  <th className="px-2.5 py-2">Status</th>
                  <th className="px-2.5 py-2">Detail / Error</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-white/6">
                {tgLogs.slice(0, 50).map((log) => (
                  <tr key={log.id}>
                    <td className="px-2.5 py-1.5 whitespace-nowrap text-slate-400">{log.lusakaTime}</td>
                    <td className="px-2.5 py-1.5 whitespace-nowrap text-slate-200">{log.signalId ?? '—'}</td>
                    <td className="px-2.5 py-1.5 whitespace-nowrap text-slate-300">{log.eventKey}</td>
                    <td className="px-2.5 py-1.5 whitespace-nowrap">
                      <span
                        className={
                          log.status === 'SENT'
                            ? 'text-emerald-400'
                            : log.status === 'FAILED'
                              ? 'text-rose-400'
                              : log.status === 'RETRYING'
                                ? 'text-amber-300'
                                : 'text-slate-400'
                        }
                      >
                        {log.status === 'SENT' && <CheckCircle2 className="inline w-3 h-3 mr-1 -mt-0.5" />}
                        {log.status}
                      </span>
                    </td>
                    <td className="px-2.5 py-1.5 text-slate-300 max-w-md truncate" title={log.error || log.detail}>
                      {log.error ? `${log.detail} — ${log.error}` : log.detail}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}
