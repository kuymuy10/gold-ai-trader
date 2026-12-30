import { useCallback, useEffect, useState } from 'react';
import {
  Ban,
  CheckCircle2,
  Edit3,
  Eye,
  Megaphone,
  Play,
  Radio,
  RefreshCw,
  RotateCcw,
  Save,
  Send,
  X,
} from 'lucide-react';
import type {
  CentralMonitoringState,
  CentralNotificationRecord,
  CentralPerformanceStats,
  CentralSignalConfig,
  CentralSignalRecord,
  ScheduledPerformanceReport,
  ScheduledReportPeriod,
  SignalDeliveryLogEntry,
  StrategyMode,
  StrategyModeChangeRecord,
  TelegramChannelPublicConfig,
} from '../types/connectivity';
import { AdminDistributionPanel } from './AdminDistributionPanel';
import { formatDualTimestamp } from '../utils/timeFormat';

interface AdminSignalsResponse {
  ok: boolean;
  activeMode?: StrategyMode;
  strategyModeHistory?: StrategyModeChangeRecord[];
  reports?: ScheduledPerformanceReport[];
  config: CentralSignalConfig;
  monitoring: CentralMonitoringState;
  performance: CentralPerformanceStats;
  signals: CentralSignalRecord[];
  notifications: CentralNotificationRecord[];
  telegramChannel?: TelegramChannelPublicConfig;
  deliveryLogs?: SignalDeliveryLogEntry[];
}

export function AdminCentralSignalsPanel() {
  const [data, setData] = useState<AdminSignalsResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [feedback, setFeedback] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  // Editable config state
  const [enabled, setEnabled] = useState(true);
  const [autoPublish, setAutoPublish] = useState(true);
  const [instrumentsText, setInstrumentsText] = useState('XAUUSD');
  const [defaultTimeframe, setDefaultTimeframe] = useState('M5 / M15 / H1');
  const [expiryMinutes, setExpiryMinutes] = useState('15');
  const [emaFast, setEmaFast] = useState('9');
  const [emaMid, setEmaMid] = useState('21');
  const [emaInt, setEmaInt] = useState('50');
  const [emaMajor, setEmaMajor] = useState('200');
  const [stochK, setStochK] = useState('14');
  const [stochD, setStochD] = useState('3');
  const [aiThreshold, setAiThreshold] = useState('70');
  const [useGeminiOnEval, setUseGeminiOnEval] = useState(true);
  const [minTp1Rr, setMinTp1Rr] = useState('1');
  const [minTp2Rr, setMinTp2Rr] = useState('2');
  const [minTp3Rr, setMinTp3Rr] = useState('3');
  const [enforceMinRr, setEnforceMinRr] = useState(true);
  const [txCostPts, setTxCostPts] = useState('');

  // Broadcast announcement state
  const [announceTitle, setAnnounceTitle] = useState('');
  const [announceMessage, setAnnounceMessage] = useState('');
  const [cancelReason, setCancelReason] = useState('Invalidated by market structure change');

  // Filter & modal state
  const [filterDate, setFilterDate] = useState('');
  const [filterInstrument, setFilterInstrument] = useState('ALL');
  const [filterDirection, setFilterDirection] = useState('ALL');
  const [filterStatus, setFilterStatus] = useState('ALL');
  const [filterDelivery, setFilterDelivery] = useState('ALL');
  const [detailSignal, setDetailSignal] = useState<CentralSignalRecord | null>(null);
  const [correctSignal, setCorrectSignal] = useState<CentralSignalRecord | null>(null);
  const [corrEntry, setCorrEntry] = useState('');
  const [corrSl, setCorrSl] = useState('');
  const [corrTp1, setCorrTp1] = useState('');
  const [corrTp2, setCorrTp2] = useState('');
  const [corrTp3, setCorrTp3] = useState('');
  const [corrReason, setCorrReason] = useState('');

  const hydrateConfig = (cfg: CentralSignalConfig) => {
    setEnabled(cfg.enabled);
    setAutoPublish(cfg.autoPublish);
    setInstrumentsText(cfg.instruments.join(', '));
    setDefaultTimeframe(cfg.defaultTimeframe);
    setExpiryMinutes(String(cfg.signalExpiryMinutes));
    const emaPro = cfg.strategySettings.emaPro;
    if (emaPro) {
      setEmaFast(String(emaPro.emaFast));
      setEmaMid(String(emaPro.emaMid));
      setEmaInt(String(emaPro.emaIntermediate));
      setEmaMajor(String(emaPro.emaMajor));
      setStochK(String(emaPro.stochK));
      setStochD(String(emaPro.stochD));
      setAiThreshold(String(emaPro.aiConfidenceThreshold));
    }
    if (cfg.minRrConfig) {
      setMinTp1Rr(String(cfg.minRrConfig.minTp1Rr ?? 1));
      setMinTp2Rr(String(cfg.minRrConfig.minTp2Rr ?? 2));
      setMinTp3Rr(String(cfg.minRrConfig.minTp3Rr ?? 3));
      setEnforceMinRr(cfg.minRrConfig.enforceMinimumRr !== false);
      setTxCostPts(
        typeof cfg.minRrConfig.transactionCostPoints === 'number'
          ? String(cfg.minRrConfig.transactionCostPoints)
          : ''
      );
    }
  };

  const loadData = useCallback(async () => {
    setError(null);
    try {
      const res = await fetch('/api/admin/signals', { cache: 'no-store' });
      const json = (await res.json().catch(() => ({}))) as Partial<AdminSignalsResponse> & { error?: string };
      if (!res.ok || !json.ok || !json.config) {
        setError(json.error || `Failed to load central signals (${res.status})`);
        return;
      }
      setData(json as AdminSignalsResponse);
      hydrateConfig(json.config);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to reach admin signals endpoint');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  const handleSaveConfig = async () => {
    setBusy(true);
    setFeedback(null);
    setError(null);
    try {
      const instruments = instrumentsText
        .split(',')
        .map((s) => s.trim().toUpperCase())
        .filter(Boolean);
      const res = await fetch('/api/admin/signals/config', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          enabled,
          autoPublish,
          instruments: instruments.length > 0 ? instruments : ['XAUUSD'],
          defaultTimeframe: defaultTimeframe.trim() || 'M5 / M15 / H1',
          signalExpiryMinutes: Number(expiryMinutes) || 15,
          strategySettings: {
            emaPro: {
              emaFast: Number(emaFast) || 9,
              emaMid: Number(emaMid) || 21,
              emaIntermediate: Number(emaInt) || 50,
              emaMajor: Number(emaMajor) || 200,
              stochK: Number(stochK) || 14,
              stochD: Number(stochD) || 3,
              aiConfidenceThreshold: Number(aiThreshold) || 70,
            },
          },
        }),
      });
      const json = (await res.json().catch(() => ({}))) as { ok?: boolean; error?: string };
      if (!res.ok || !json.ok) {
        setError(json.error || 'Could not save central config');
        return;
      }
      setFeedback('Central signal configuration saved.');
      await loadData();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Error saving central config');
    } finally {
      setBusy(false);
    }
  };

  const handleEvaluateNow = async () => {
    setBusy(true);
    setFeedback(null);
    setError(null);
    try {
      const res = await fetch('/api/admin/signals/evaluate-now', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ useGeminiAi: useGeminiOnEval }),
      });
      const json = (await res.json().catch(() => ({}))) as {
        ok?: boolean;
        error?: string;
        outcome?: string;
        reason?: string;
      };
      if (!res.ok || !json.ok) {
        setError(json.error || 'Evaluation failed');
        return;
      }
      setFeedback(`Evaluation finished: ${json.outcome ?? 'DONE'}${json.reason ? ` — ${json.reason}` : ''}`);
      await loadData();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Error running evaluation');
    } finally {
      setBusy(false);
    }
  };

  const handleSignalAction = async (id: string, action: 'publish' | 'cancel') => {
    setBusy(true);
    setFeedback(null);
    setError(null);
    try {
      const res = await fetch(`/api/admin/signals/${encodeURIComponent(id)}/${action}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(action === 'cancel' ? { reason: cancelReason } : {}),
      });
      const json = (await res.json().catch(() => ({}))) as { ok?: boolean; error?: string };
      if (!res.ok || !json.ok) {
        setError(json.error || `Failed to ${action} signal`);
        return;
      }
      setFeedback(`Signal ${action === 'publish' ? 'published' : 'cancelled'} successfully.`);
      await loadData();
    } catch (err) {
      setError(err instanceof Error ? err.message : `Error trying to ${action} signal`);
    } finally {
      setBusy(false);
    }
  };

  const handleRepublishTelegram = async (id: string) => {
    setBusy(true);
    setFeedback(null);
    setError(null);
    try {
      const res = await fetch(`/api/admin/signals/${encodeURIComponent(id)}/republish-telegram`, {
        method: 'POST',
      });
      const json = (await res.json().catch(() => ({}))) as {
        ok?: boolean;
        error?: string;
        signal?: CentralSignalRecord;
      };
      if (!res.ok || !json.ok) {
        setError(json.error || 'Failed to republish signal to Telegram.');
        return;
      }
      const tg = json.signal?.telegramDelivery;
      if (tg?.status === 'SENT') {
        setFeedback(`Delivered to Telegram${tg.messageId ? ` (msg #${tg.messageId})` : ''}.`);
      } else if (tg?.status === 'UNCONFIGURED' || tg?.status === 'DISABLED') {
        setError(tg.lastError || `Telegram delivery is ${tg.status.toLowerCase()}.`);
      } else if (tg?.status === 'FAILED' || tg?.status === 'RETRYING') {
        setError(tg.lastError || `Telegram delivery ${tg.status.toLowerCase()}.`);
      } else {
        setFeedback(`Telegram delivery status: ${tg?.status ?? 'PENDING'}.`);
      }
      await loadData();
    } catch {
      setError('Network error during Telegram republish.');
    } finally {
      setBusy(false);
    }
  };

  const openCorrectionModal = (sig: CentralSignalRecord) => {
    setCorrectSignal(sig);
    setCorrEntry(sig.entryPrice !== null ? String(sig.entryPrice) : '');
    setCorrSl(sig.stopLoss !== null ? String(sig.stopLoss) : '');
    setCorrTp1(sig.tp1 !== null ? String(sig.tp1) : '');
    setCorrTp2(sig.tp2 !== null ? String(sig.tp2) : '');
    setCorrTp3(sig.tp3 !== null ? String(sig.tp3) : '');
    setCorrReason('');
  };

  const handleSubmitCorrection = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!correctSignal || !corrReason.trim()) return;
    setBusy(true);
    setFeedback(null);
    setError(null);
    try {
      const res = await fetch(`/api/admin/signals/${encodeURIComponent(correctSignal.id)}/correct`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          reason: corrReason.trim(),
          entryPrice: corrEntry ? Number(corrEntry) : null,
          stopLoss: corrSl ? Number(corrSl) : null,
          tp1: corrTp1 ? Number(corrTp1) : null,
          tp2: corrTp2 ? Number(corrTp2) : null,
          tp3: corrTp3 ? Number(corrTp3) : null,
        }),
      });
      const json = (await res.json().catch(() => ({}))) as { ok?: boolean; error?: string };
      if (!res.ok || !json.ok) {
        setError(json.error || 'Could not save signal correction.');
        return;
      }
      setCorrectSignal(null);
      setFeedback('Signal correction saved to audit trail and queued for distribution.');
      await loadData();
    } catch {
      setError('Network error saving correction.');
    } finally {
      setBusy(false);
    }
  };

  const handleBroadcast = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!announceTitle.trim() || !announceMessage.trim()) return;
    setBusy(true);
    setFeedback(null);
    setError(null);
    try {
      const res = await fetch('/api/admin/signals/broadcast-notification', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          title: announceTitle.trim(),
          message: announceMessage.trim(),
          severity: 'INFO',
        }),
      });
      const json = (await res.json().catch(() => ({}))) as { ok?: boolean; error?: string };
      if (!res.ok || !json.ok) {
        setError(json.error || 'Failed to broadcast announcement');
        return;
      }
      setAnnounceTitle('');
      setAnnounceMessage('');
      setFeedback('Announcement broadcast to all subscribers.');
      await loadData();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Error broadcasting announcement');
    } finally {
      setBusy(false);
    }
  };

  const handleSwitchMode = async (mode: StrategyMode) => {
    setBusy(true);
    setFeedback(null);
    setError(null);
    try {
      const res = await fetch('/api/admin/strategy-mode', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ mode }),
      });
      const json = (await res.json().catch(() => ({}))) as {
        ok?: boolean;
        activeMode?: StrategyMode;
        changed?: boolean;
        error?: string;
      };
      if (!res.ok || !json.ok) {
        setError(json.error || `Failed to switch strategy mode to ${mode}`);
        return;
      }
      setFeedback(
        json.changed
          ? `Global trading strategy mode switched to ${mode} MODE. All subscriber dashboards and future signals updated.`
          : `Global trading strategy mode is already ${mode} MODE.`
      );
      await loadData();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to switch strategy mode');
    } finally {
      setBusy(false);
    }
  };

  const handleGenerateReport = async (period: ScheduledReportPeriod, sendToTelegram: boolean) => {
    setBusy(true);
    setFeedback(null);
    setError(null);
    try {
      const res = await fetch('/api/admin/reports/generate', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ period, sendToTelegram }),
      });
      const json = (await res.json().catch(() => ({}))) as {
        ok?: boolean;
        error?: string;
        report?: ScheduledPerformanceReport;
      };
      if (!res.ok || !json.ok || !json.report) {
        setError(json.error || `Failed to generate ${period} report`);
        return;
      }
      const tgNote = sendToTelegram
        ? json.report.telegramSent
          ? ` Sent to Telegram (msg #${json.report.telegramMessageId}).`
          : ` Telegram send failed: ${json.report.telegramError || 'not sent'}.`
        : ' Saved in report history.';
      setFeedback(`${period} performance report generated (${json.report.totalSignals} signals, ${json.report.winRatePct.toFixed(1)}% win rate).${tgNote}`);
      await loadData();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to generate performance report');
    } finally {
      setBusy(false);
    }
  };

  const handleSaveRrConfig = async () => {
    setFeedback(null);
    setError(null);
    const r1 = Number(minTp1Rr);
    const r2 = Number(minTp2Rr);
    const r3 = Number(minTp3Rr);
    if (!Number.isFinite(r1) || r1 < 0.25 || r1 > 20 || !Number.isFinite(r2) || r2 < 0.25 || r2 > 20 || !Number.isFinite(r3) || r3 < 0.25 || r3 > 20) {
      setError('Minimum RR values must be numbers between 0.25 and 20.');
      return;
    }
    if (r1 > r2 || r2 > r3) {
      setError('Minimum RR ratios must be in ascending order (TP1 ≤ TP2 ≤ TP3).');
      return;
    }
    const costTrim = txCostPts.trim();
    let parsedCost: number | null = null;
    if (costTrim !== '') {
      const c = Number(costTrim);
      if (!Number.isFinite(c) || c < 0 || c > 50) {
        setError('Transaction cost points must be a non-negative number (0–50) or left blank.');
        return;
      }
      parsedCost = c;
    }
    setBusy(true);
    try {
      const res = await fetch('/api/admin/rr-config', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          minTp1Rr: r1,
          minTp2Rr: r2,
          minTp3Rr: r3,
          enforceMinimumRr: enforceMinRr,
          transactionCostPoints: parsedCost,
        }),
      });
      const json = (await res.json().catch(() => ({}))) as { ok?: boolean; error?: string };
      if (!res.ok || !json.ok) {
        setError(json.error || 'Could not save minimum RR rules');
        return;
      }
      setFeedback('Minimum Risk-to-Reward rules saved for all future signals.');
      await loadData();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to save RR rules');
    } finally {
      setBusy(false);
    }
  };

  const activeMode: StrategyMode = data?.activeMode || data?.config?.activeMode || 'BALANCED';
  const modeOptions: Array<{ mode: StrategyMode; label: string; desc: string }> = [
    {
      mode: 'STRICT',
      label: 'STRICT MODE',
      desc: 'High selectivity. SMC + EMA 9/21 alignment + Stochastic + H1/M15/M5 agreement all compulsory.',
    },
    {
      mode: 'BALANCED',
      label: 'BALANCED MODE',
      desc: 'Initial default. SMC + Stochastic compulsory. EMA 9/21 supporting only (does not block valid setups).',
    },
    {
      mode: 'EASY',
      label: 'EASY MODE',
      desc: 'Flexible. SMC + Stochastic compulsory. EMA 9/21 completely excluded from entry qualification.',
    },
  ];

  return (
    <section className="bg-[#111722] border border-[#D4A853]/35 rounded-lg p-4 sm:p-6 space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-white/10 pb-4">
        <div>
          <h2 className="text-base font-display font-bold text-[#E5B85C]">
            Central Signals-Only Engine Control
          </h2>
          <p className="text-xs text-slate-400 mt-0.5">
            Automated broker execution is permanently disabled. Manage the single central signal feed delivered identically to all subscribers.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => void loadData()}
            disabled={loading || busy}
            className="min-h-[40px] inline-flex items-center gap-1.5 px-3 py-1.5 rounded border border-white/15 bg-[#0B0F17] text-xs text-slate-200 hover:border-[#D4A853]/50"
          >
            <RefreshCw className="w-3.5 h-3.5" /> Refresh
          </button>
          <label className="inline-flex items-center gap-1.5 text-xs text-slate-300 px-2">
            <input
              type="checkbox"
              checked={useGeminiOnEval}
              onChange={(e) => setUseGeminiOnEval(e.target.checked)}
              className="accent-[#D4A853]"
            />
            Gemini AI
          </label>
          <button
            type="button"
            onClick={() => void handleEvaluateNow()}
            disabled={busy}
            className="min-h-[40px] inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded bg-[#D4A853] hover:bg-[#E0B866] text-[#0B0F17] text-xs font-bold disabled:opacity-50"
          >
            <Play className="w-3.5 h-3.5" /> Evaluate Now
          </button>
        </div>
      </div>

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

      {/* Dedicated Administrator Trading Strategy Mode Control */}
      <div className="rounded-lg border border-[#D4A853]/40 bg-[#0B0F17] p-4 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="text-sm font-display font-bold uppercase tracking-wider text-[#E5B85C]">
              Trading Strategy Mode
            </h3>
            <p className="text-xs text-slate-400 mt-0.5">
              Changes apply globally to all subsequent signal generation, subscriber dashboards, and Telegram labels. Historical signals keep their original mode.
            </p>
          </div>
          <span className="px-2.5 py-1 rounded text-xs font-mono font-bold border border-[#D4A853]/50 bg-[#D4A853]/15 text-[#E5B85C]">
            ACTIVE: {activeMode} MODE
          </span>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
          {modeOptions.map((opt) => {
            const isActive = activeMode === opt.mode;
            return (
              <button
                key={opt.mode}
                type="button"
                disabled={busy}
                onClick={() => void handleSwitchMode(opt.mode)}
                className={`text-left p-3.5 rounded-lg border transition-colors ${
                  isActive
                    ? 'border-[#D4A853] bg-[#D4A853]/15 text-white'
                    : 'border-white/12 bg-[#111722] text-slate-300 hover:border-[#D4A853]/45'
                } disabled:opacity-50`}
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-bold tracking-wider">{opt.label}</span>
                  {isActive && (
                    <span className="text-[10px] font-mono uppercase px-1.5 py-0.5 rounded bg-emerald-500/20 text-emerald-300 border border-emerald-500/35">
                      Selected
                    </span>
                  )}
                </div>
                <p className="mt-1.5 text-[11px] text-slate-400 leading-relaxed">{opt.desc}</p>
              </button>
            );
          })}
        </div>

        {data?.strategyModeHistory && data.strategyModeHistory.length > 0 && (
          <div className="border-t border-white/8 pt-3 space-y-2">
            <div className="text-[11px] uppercase tracking-wider text-slate-400 font-semibold">
              Mode Change Audit Log
            </div>
            <div className="max-h-36 overflow-y-auto space-y-1.5 text-[11px] font-mono">
              {data.strategyModeHistory.slice(0, 10).map((entry) => (
                <div
                  key={entry.id}
                  className="flex flex-wrap items-center justify-between gap-2 px-2.5 py-1.5 rounded bg-[#111722] border border-white/6 text-slate-300"
                >
                  <span>
                    <strong className="text-slate-400">{entry.previousMode}</strong> →{' '}
                    <strong className="text-[#E5B85C]">{entry.newMode}</strong>
                  </span>
                  <span className="text-slate-400">by {entry.changedBy}</span>
                  <span className="text-slate-500">{entry.changedAtLusaka}</span>
                </div>
              ))}
            </div>
          </div>
        )}
      </div>

      {/* Scheduled Performance Reports Quick Trigger (Africa/Lusaka) */}
      <div className="rounded-lg border border-white/10 bg-[#0B0F17] p-4 flex flex-wrap items-center justify-between gap-3">
        <div>
          <div className="text-xs font-semibold uppercase tracking-wider text-slate-200">
            Automated Telegram Performance Reports (Africa/Lusaka)
          </div>
          <p className="text-[11px] text-slate-400 mt-0.5">
            Runs automatically: Daily 23:55 CAT · Weekly Monday 08:00 CAT · Monthly 1st 08:00 CAT. Trigger manually anytime below:
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          {(['DAILY', 'WEEKLY', 'MONTHLY'] as ScheduledReportPeriod[]).map((period) => (
            <button
              key={period}
              type="button"
              disabled={busy}
              onClick={() => void handleGenerateReport(period, true)}
              className="min-h-[36px] inline-flex items-center gap-1.5 px-3 py-1.5 rounded border border-white/15 bg-[#111722] hover:border-[#D4A853]/50 text-[11px] font-semibold text-slate-200 disabled:opacity-50"
            >
              <Send className="w-3 h-3 text-[#D4A853]" /> Send {period}
            </button>
          ))}
        </div>
      </div>

      {/* Admin Minimum Risk-to-Reward Configuration */}
      <div className="rounded-lg border border-white/10 bg-[#0B0F17] p-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <div className="text-xs font-semibold uppercase tracking-wider text-slate-200">
              Minimum Risk-to-Reward (RR) Requirements
            </div>
            <p className="text-[11px] text-slate-400 mt-0.5">
              Signals are never artificially stretched past structure. When enforcement is on, setups below these ratios are rejected.
            </p>
          </div>
          <button
            type="button"
            disabled={busy}
            onClick={() => void handleSaveRrConfig()}
            className="min-h-[36px] inline-flex items-center gap-1.5 px-3 py-1.5 rounded bg-[#D4A853] hover:bg-[#E0B866] text-[#0B0F17] text-[11px] font-bold disabled:opacity-50"
          >
            <Save className="w-3.5 h-3.5" /> Save RR Rules
          </button>
        </div>
        <div className="grid grid-cols-2 sm:grid-cols-5 gap-3 text-xs">
          <label className="space-y-1">
            <span className="text-[10px] uppercase tracking-wider text-slate-400">Min TP1 RR</span>
            <input
              type="number"
              min="0.25"
              max="20"
              step="0.25"
              value={minTp1Rr}
              onChange={(e) => setMinTp1Rr(e.target.value)}
              className="w-full min-h-[38px] px-2.5 rounded bg-[#111722] border border-white/15 font-mono text-white"
            />
          </label>
          <label className="space-y-1">
            <span className="text-[10px] uppercase tracking-wider text-slate-400">Min TP2 RR</span>
            <input
              type="number"
              min="0.25"
              max="20"
              step="0.25"
              value={minTp2Rr}
              onChange={(e) => setMinTp2Rr(e.target.value)}
              className="w-full min-h-[38px] px-2.5 rounded bg-[#111722] border border-white/15 font-mono text-white"
            />
          </label>
          <label className="space-y-1">
            <span className="text-[10px] uppercase tracking-wider text-slate-400">Min TP3 RR</span>
            <input
              type="number"
              min="0.25"
              max="20"
              step="0.25"
              value={minTp3Rr}
              onChange={(e) => setMinTp3Rr(e.target.value)}
              className="w-full min-h-[38px] px-2.5 rounded bg-[#111722] border border-white/15 font-mono text-white"
            />
          </label>
          <label className="space-y-1">
            <span className="text-[10px] uppercase tracking-wider text-slate-400">Cost (pts, optional)</span>
            <input
              type="number"
              min="0"
              max="50"
              step="0.05"
              placeholder="None"
              value={txCostPts}
              onChange={(e) => setTxCostPts(e.target.value)}
              className="w-full min-h-[38px] px-2.5 rounded bg-[#111722] border border-white/15 font-mono text-white"
            />
          </label>
          <label className="flex items-center gap-2 pt-4 text-slate-300 col-span-2 sm:col-span-1">
            <input
              type="checkbox"
              checked={enforceMinRr}
              onChange={(e) => setEnforceMinRr(e.target.checked)}
              className="accent-[#D4A853]"
            />
            <span className="text-[11px]">Reject below min RR</span>
          </label>
        </div>
      </div>

      {data && (
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 text-xs font-mono tabular-nums">
          <div className="p-3 rounded bg-[#0B0F17] border border-white/8">
            <div className="text-slate-400 font-sans">TickerAll Feed</div>
            <div
              className={`mt-1 font-semibold flex items-center gap-1.5 ${
                data.monitoring.feedState === 'LIVE' || data.monitoring.feedConnected
                  ? 'text-emerald-400'
                  : data.monitoring.feedState === 'MARKET_CLOSED' || data.monitoring.feedState === 'CACHED'
                    ? 'text-sky-300'
                    : 'text-amber-400'
              }`}
            >
              <Radio className="w-3.5 h-3.5" />
              {data.monitoring.feedState ?? (data.monitoring.feedConnected ? 'LIVE' : 'OFFLINE')}
            </div>
            {(data.monitoring.lastTickAt || data.monitoring.lastCheckedAt) && (
              <div className="text-[10px] text-slate-500 mt-0.5 truncate">
                {new Date(data.monitoring.lastTickAt ?? data.monitoring.lastCheckedAt!).toLocaleString(undefined, {
                  month: 'short',
                  day: 'numeric',
                  hour: '2-digit',
                  minute: '2-digit',
                })}
              </div>
            )}
          </div>
          <div className="p-3 rounded bg-[#0B0F17] border border-white/8">
            <div className="text-slate-400 font-sans">Published / Actionable</div>
            <div className="mt-1 text-white font-semibold">
              {data.performance.totalPublishedSignals} / {data.performance.actionableSignals}
            </div>
          </div>
          <div className="p-3 rounded bg-[#0B0F17] border border-white/8">
            <div className="text-slate-400 font-sans">Win Rate (W/L)</div>
            <div className="mt-1 text-[#E5B85C] font-semibold">
              {data.performance.winningSignals + data.performance.losingSignals > 0
                ? `${data.performance.winRatePct.toFixed(1)}% (${data.performance.winningSignals}/${data.performance.losingSignals})`
                : 'No closed W/L'}
            </div>
          </div>
          <div className="p-3 rounded bg-[#0B0F17] border border-white/8">
            <div className="text-slate-400 font-sans">Active Signals</div>
            <div className="mt-1 text-sky-300 font-semibold">
              {data.performance.activeOrPendingSignals}
            </div>
          </div>
        </div>
      )}

      {/* Strategy & Engine Config */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6 pt-2 border-t border-white/8">
        <div className="space-y-3">
          <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-300">
            Central Engine Parameters
          </h3>
          <div className="flex flex-wrap gap-4 text-xs text-slate-200">
            <label className="inline-flex items-center gap-2 min-h-[36px]">
              <input type="checkbox" checked={enabled} onChange={(e) => setEnabled(e.target.checked)} className="accent-[#D4A853]" />
              Engine Enabled
            </label>
            <label className="inline-flex items-center gap-2 min-h-[36px]">
              <input type="checkbox" checked={autoPublish} onChange={(e) => setAutoPublish(e.target.checked)} className="accent-[#D4A853]" />
              Auto-Publish Signals
            </label>
          </div>
          <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5 text-xs">
            <label className="col-span-2">
              <span className="text-slate-400">Instruments (comma separated)</span>
              <input
                type="text"
                value={instrumentsText}
                onChange={(e) => setInstrumentsText(e.target.value)}
                className="mt-1 w-full px-2.5 py-2 rounded bg-[#0B0F17] border border-white/12 text-white font-mono"
              />
            </label>
            <label>
              <span className="text-slate-400">Expiry (mins)</span>
              <input
                type="number"
                value={expiryMinutes}
                onChange={(e) => setExpiryMinutes(e.target.value)}
                className="mt-1 w-full px-2.5 py-2 rounded bg-[#0B0F17] border border-white/12 text-white font-mono"
              />
            </label>
            <label>
              <span className="text-slate-400">EMA Fast</span>
              <input type="number" value={emaFast} onChange={(e) => setEmaFast(e.target.value)} className="mt-1 w-full px-2.5 py-2 rounded bg-[#0B0F17] border border-white/12 text-white font-mono" />
            </label>
            <label>
              <span className="text-slate-400">EMA Mid</span>
              <input type="number" value={emaMid} onChange={(e) => setEmaMid(e.target.value)} className="mt-1 w-full px-2.5 py-2 rounded bg-[#0B0F17] border border-white/12 text-white font-mono" />
            </label>
            <label>
              <span className="text-slate-400">EMA Interm.</span>
              <input type="number" value={emaInt} onChange={(e) => setEmaInt(e.target.value)} className="mt-1 w-full px-2.5 py-2 rounded bg-[#0B0F17] border border-white/12 text-white font-mono" />
            </label>
            <label>
              <span className="text-slate-400">EMA Major</span>
              <input type="number" value={emaMajor} onChange={(e) => setEmaMajor(e.target.value)} className="mt-1 w-full px-2.5 py-2 rounded bg-[#0B0F17] border border-white/12 text-white font-mono" />
            </label>
            <label>
              <span className="text-slate-400">Stoch %K / %D</span>
              <div className="mt-1 flex gap-1.5">
                <input type="number" value={stochK} onChange={(e) => setStochK(e.target.value)} className="w-1/2 px-2 py-2 rounded bg-[#0B0F17] border border-white/12 text-white font-mono" />
                <input type="number" value={stochD} onChange={(e) => setStochD(e.target.value)} className="w-1/2 px-2 py-2 rounded bg-[#0B0F17] border border-white/12 text-white font-mono" />
              </div>
            </label>
            <label>
              <span className="text-slate-400">Min AI Score</span>
              <input type="number" value={aiThreshold} onChange={(e) => setAiThreshold(e.target.value)} className="mt-1 w-full px-2.5 py-2 rounded bg-[#0B0F17] border border-white/12 text-white font-mono" />
            </label>
          </div>
          <label className="block text-xs">
            <span className="text-slate-400">Default Timeframe Label</span>
            <input
              type="text"
              value={defaultTimeframe}
              onChange={(e) => setDefaultTimeframe(e.target.value)}
              className="mt-1 w-full px-2.5 py-2 rounded bg-[#0B0F17] border border-white/12 text-white font-mono"
            />
          </label>
          <button
            type="button"
            onClick={() => void handleSaveConfig()}
            disabled={busy}
            className="min-h-[40px] inline-flex items-center gap-1.5 px-4 py-2 rounded bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-semibold disabled:opacity-50"
          >
            <Save className="w-3.5 h-3.5" /> Save Central Parameters
          </button>
        </div>

        {/* Broadcast Announcement */}
        <form onSubmit={handleBroadcast} className="space-y-3">
          <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-300 flex items-center gap-1.5">
            <Megaphone className="w-3.5 h-3.5 text-[#D4A853]" /> Broadcast Notification to All Subscribers
          </h3>
          <label className="block text-xs">
            <span className="text-slate-400">Announcement Title</span>
            <input
              type="text"
              required
              placeholder="e.g. High-Impact USD News Ahead"
              value={announceTitle}
              onChange={(e) => setAnnounceTitle(e.target.value)}
              className="mt-1 w-full px-3 py-2 rounded bg-[#0B0F17] border border-white/12 text-white"
            />
          </label>
          <label className="block text-xs">
            <span className="text-slate-400">Message</span>
            <textarea
              rows={4}
              required
              placeholder="Write a clear notice that every authorized subscriber will see..."
              value={announceMessage}
              onChange={(e) => setAnnounceMessage(e.target.value)}
              className="mt-1 w-full px-3 py-2 rounded bg-[#0B0F17] border border-white/12 text-white resize-y"
            />
          </label>
          <button
            type="submit"
            disabled={busy}
            className="min-h-[40px] inline-flex items-center gap-1.5 px-4 py-2 rounded bg-[#D4A853] hover:bg-[#E0B866] text-[#0B0F17] text-xs font-bold disabled:opacity-50"
          >
            <Send className="w-3.5 h-3.5" /> Send Broadcast
          </button>
        </form>
      </div>

      {/* Telegram-Only Signal Distribution Controls */}
      <AdminDistributionPanel
        telegramChannel={data?.telegramChannel ?? null}
        signals={data?.signals ?? []}
        deliveryLogs={data?.deliveryLogs ?? []}
        onRefresh={loadData}
      />

      {/* Recent Central Signals Table with Filters & Audit Actions */}
      <div className="pt-3 border-t border-white/8 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-300">
            Signal Management Table ({data?.signals.length ?? 0})
          </h3>
          <input
            type="text"
            placeholder="Default cancel reason..."
            value={cancelReason}
            onChange={(e) => setCancelReason(e.target.value)}
            className="px-2.5 py-1.5 rounded bg-[#0B0F17] border border-white/12 text-xs text-slate-200 w-full sm:w-64"
          />
        </div>

        {/* Filters */}
        <div className="grid grid-cols-2 sm:grid-cols-5 gap-2 text-xs">
          <input
            type="date"
            value={filterDate}
            onChange={(e) => setFilterDate(e.target.value)}
            className="px-2 py-1.5 rounded bg-[#0B0F17] border border-white/12 text-slate-200"
          />
          <select value={filterInstrument} onChange={(e) => setFilterInstrument(e.target.value)} className="px-2 py-1.5 rounded bg-[#0B0F17] border border-white/12 text-slate-200">
            <option value="ALL">All Instruments</option>
            {Array.from(new Set((data?.signals ?? []).map((s) => s.instrument))).map((inst) => (
              <option key={inst} value={inst}>{inst}</option>
            ))}
          </select>
          <select value={filterDirection} onChange={(e) => setFilterDirection(e.target.value)} className="px-2 py-1.5 rounded bg-[#0B0F17] border border-white/12 text-slate-200">
            <option value="ALL">BUY &amp; SELL</option>
            <option value="BUY">BUY only</option>
            <option value="SELL">SELL only</option>
          </select>
          <select value={filterStatus} onChange={(e) => setFilterStatus(e.target.value)} className="px-2 py-1.5 rounded bg-[#0B0F17] border border-white/12 text-slate-200">
            <option value="ALL">All Statuses</option>
            <option value="ACTIVE">Active / Open</option>
            <option value="TP_HIT">TP Hit</option>
            <option value="STOP_LOSS_HIT">SL Hit</option>
            <option value="CANCELLED">Cancelled</option>
            <option value="EXPIRED">Expired</option>
            <option value="REVIEW_REQUIRED">Needs Review</option>
          </select>
          <select value={filterDelivery} onChange={(e) => setFilterDelivery(e.target.value)} className="px-2 py-1.5 rounded bg-[#0B0F17] border border-white/12 text-slate-200">
            <option value="ALL">All Delivery</option>
            <option value="FAILED">Failed / Retrying</option>
            <option value="SENT">Delivered</option>
            <option value="UNCONFIGURED">Unconfigured</option>
          </select>
        </div>

        {!data || data.signals.length === 0 ? (
          <p className="text-xs text-slate-400">No central signals generated yet. Use Evaluate Now when the TickerAll feed is live.</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs border-collapse font-mono tabular-nums">
              <thead>
                <tr className="border-b border-white/10 text-[11px] uppercase tracking-wider text-slate-400">
                  <th className="py-2 pr-3 font-medium">Signal</th>
                  <th className="py-2 pr-3 font-medium">Entry / SL / TP3</th>
                  <th className="py-2 pr-3 font-medium">Status</th>
                  <th className="py-2 pr-3 font-medium">Telegram</th>
                  <th className="py-2 font-medium">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-white/6">
                {data.signals
                  .filter((s) => {
                    if (filterDate && s.lusakaDate !== filterDate) return false;
                    if (filterInstrument !== 'ALL' && s.instrument !== filterInstrument) return false;
                    if (filterDirection !== 'ALL' && s.direction !== filterDirection) return false;
                    if (filterStatus === 'ACTIVE' && !['NEW', 'ACTIVE', 'ENTRY_REACHED', 'PENDING'].includes(s.status)) return false;
                    if (filterStatus === 'TP_HIT' && !['TP1_HIT', 'TP2_HIT', 'TP3_HIT'].includes(s.status)) return false;
                    if (filterStatus !== 'ALL' && filterStatus !== 'ACTIVE' && filterStatus !== 'TP_HIT' && s.status !== filterStatus) return false;
                    if (filterDelivery === 'FAILED' && !['FAILED', 'RETRYING'].includes(s.telegramDelivery?.status || '')) return false;
                    if (filterDelivery === 'SENT' && s.telegramDelivery?.status !== 'SENT') return false;
                    if (filterDelivery === 'UNCONFIGURED' && s.telegramDelivery?.status !== 'UNCONFIGURED' && s.telegramDelivery?.status !== 'DISABLED') return false;
                    return true;
                  })
                  .slice(0, 40)
                  .map((s) => {
                    const tgSt = s.telegramDelivery?.status ?? 'IDLE';
                    const badgeCls = (st: string) =>
                      st === 'SENT'
                        ? 'text-emerald-400'
                        : st === 'FAILED'
                          ? 'text-rose-400'
                          : st === 'RETRYING' || st === 'PENDING'
                            ? 'text-amber-300'
                            : 'text-slate-500';
                    return (
                      <tr key={s.id}>
                        <td className="py-2 pr-3 whitespace-nowrap">
                          <span className={s.direction === 'BUY' ? 'text-emerald-400 font-bold' : s.direction === 'SELL' ? 'text-rose-400 font-bold' : 'text-slate-300'}>
                            {s.instrument} {s.direction}
                          </span>
                          <span className="block text-[10px] text-slate-500">{s.lusakaDate} {s.lusakaTime} CAT</span>
                        </td>
                        <td className="py-2 pr-3 text-slate-300 whitespace-nowrap">
                          {s.entryPrice?.toFixed(2) ?? '—'} / {s.stopLoss?.toFixed(2) ?? '—'} / {s.tp3?.toFixed(2) ?? '—'}
                        </td>
                        <td className="py-2 pr-3 text-slate-200 whitespace-nowrap">
                          <span className={s.status === 'REVIEW_REQUIRED' ? 'text-amber-300 font-bold' : ''}>
                            {s.status.replace(/_/g, ' ')}
                          </span>
                          {!s.published && <span className="ml-1.5 text-[10px] text-amber-300">(DRAFT)</span>}
                        </td>
                        <td className="py-2 pr-3 whitespace-nowrap text-[10px]">
                          <span className={badgeCls(tgSt)}>{tgSt}</span>
                        </td>
                        <td className="py-2 whitespace-nowrap">
                          <div className="flex flex-wrap items-center gap-1">
                            <button
                              type="button"
                              onClick={() => setDetailSignal(s)}
                              className="inline-flex items-center gap-1 px-2 py-1 rounded border border-white/15 text-slate-200 hover:border-[#D4A853]/50"
                            >
                              <Eye className="w-3 h-3" /> View
                            </button>
                            <button
                              type="button"
                              disabled={busy}
                              onClick={() => openCorrectionModal(s)}
                              className="inline-flex items-center gap-1 px-2 py-1 rounded border border-sky-500/40 text-sky-300 hover:bg-sky-500/15"
                            >
                              <Edit3 className="w-3 h-3" /> Edit
                            </button>
                            {!s.published && (
                              <button
                                type="button"
                                disabled={busy}
                                onClick={() => void handleSignalAction(s.id, 'publish')}
                                className="inline-flex items-center gap-1 px-2 py-1 rounded bg-emerald-600/25 border border-emerald-500/40 text-emerald-300 hover:bg-emerald-600/40"
                              >
                                <CheckCircle2 className="w-3 h-3" /> Publish
                              </button>
                            )}
                            {s.published && (
                              <button
                                type="button"
                                disabled={busy}
                                onClick={() => void handleRepublishTelegram(s.id)}
                                className="inline-flex items-center gap-1 px-2 py-1 rounded border border-white/15 text-slate-300 hover:border-[#D4A853]/50"
                                title="Retry / Republish to Telegram channel"
                              >
                                <RotateCcw className="w-3 h-3" /> Retry TG
                              </button>
                            )}
                            {s.status !== 'CANCELLED' && s.status !== 'EXPIRED' && s.status !== 'STOP_LOSS_HIT' && s.status !== 'TP3_HIT' && (
                              <button
                                type="button"
                                disabled={busy}
                                onClick={() => void handleSignalAction(s.id, 'cancel')}
                                className="inline-flex items-center gap-1 px-2 py-1 rounded bg-rose-600/20 border border-rose-500/40 text-rose-300 hover:bg-rose-600/35"
                              >
                                <Ban className="w-3 h-3" /> Cancel
                              </button>
                            )}
                          </div>
                        </td>
                      </tr>
                    );
                  })}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Signal Detail & Audit Trail Modal */}
      {detailSignal && (
        <div className="fixed inset-0 z-50 bg-black/80 flex items-center justify-center p-4" onClick={() => setDetailSignal(null)}>
          <div className="max-w-2xl w-full max-h-[85vh] overflow-y-auto bg-[#111722] border border-white/15 rounded-xl p-5 space-y-4 text-xs" onClick={(e) => e.stopPropagation()}>
            <div className="flex items-start justify-between gap-2 border-b border-white/10 pb-3">
              <div>
                <h4 className="text-sm font-bold text-[#E5B85C]">
                  {detailSignal.instrument} {detailSignal.direction} — {detailSignal.status.replace(/_/g, ' ')}
                </h4>
                <p className="text-[11px] font-mono text-slate-400 mt-0.5">
                  ID: {detailSignal.id} · {formatDualTimestamp(detailSignal.generatedAt)}
                </p>
              </div>
              <button type="button" onClick={() => setDetailSignal(null)} className="text-slate-400 hover:text-white p-1">
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="space-y-2 text-slate-300">
              <p>{detailSignal.rationale}</p>
              <p><strong className="text-white">EMA:</strong> {detailSignal.emaSummary}</p>
              <p><strong className="text-white">SMC:</strong> {detailSignal.smcSummary}</p>
              <p><strong className="text-white">Telegram Delivery:</strong> {detailSignal.telegramDelivery?.status ?? 'IDLE'} {detailSignal.telegramDelivery?.lastError ? `(${detailSignal.telegramDelivery.lastError})` : ''}</p>
              {detailSignal.reviewReason && (
                <p className="text-amber-300"><strong>Review Flag:</strong> {detailSignal.reviewReason}</p>
              )}
            </div>
            <div className="border-t border-white/10 pt-3 space-y-2">
              <h5 className="font-semibold uppercase tracking-wider text-slate-300">Audit Trail ({detailSignal.auditLog?.length ?? 0})</h5>
              {(detailSignal.auditLog ?? []).length === 0 ? (
                <p className="text-slate-500">No audit entries recorded.</p>
              ) : (
                <ul className="space-y-1.5 font-mono text-[11px]">
                  {(detailSignal.auditLog ?? []).map((a) => (
                    <li key={a.id} className="p-2 rounded bg-[#0B0F17] border border-white/8">
                      <span className="text-[#D4A853] font-bold">{a.action}</span> by {a.actor} · {a.lusakaTime} CAT
                      <div className="text-slate-300 mt-0.5 font-sans">{a.reason}</div>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Signal Correction Modal (Immutable Audit Log) */}
      {correctSignal && (
        <div className="fixed inset-0 z-50 bg-black/80 flex items-center justify-center p-4" onClick={() => setCorrectSignal(null)}>
          <form onSubmit={handleSubmitCorrection} className="max-w-md w-full bg-[#111722] border border-white/15 rounded-xl p-5 space-y-3 text-xs" onClick={(e) => e.stopPropagation()}>
            <div className="flex items-center justify-between border-b border-white/10 pb-2">
              <h4 className="text-sm font-bold text-[#E5B85C]">Correct Signal (Logged to Audit Trail)</h4>
              <button type="button" onClick={() => setCorrectSignal(null)} className="text-slate-400 hover:text-white">
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="grid grid-cols-2 gap-2.5">
              <label><span className="text-slate-400">Entry</span><input type="number" step="0.01" value={corrEntry} onChange={(e) => setCorrEntry(e.target.value)} className="mt-1 w-full px-2.5 py-2 rounded bg-[#0B0F17] border border-white/12 text-white font-mono" /></label>
              <label><span className="text-slate-400">Stop Loss</span><input type="number" step="0.01" value={corrSl} onChange={(e) => setCorrSl(e.target.value)} className="mt-1 w-full px-2.5 py-2 rounded bg-[#0B0F17] border border-white/12 text-white font-mono" /></label>
              <label><span className="text-slate-400">TP1</span><input type="number" step="0.01" value={corrTp1} onChange={(e) => setCorrTp1(e.target.value)} className="mt-1 w-full px-2.5 py-2 rounded bg-[#0B0F17] border border-white/12 text-white font-mono" /></label>
              <label><span className="text-slate-400">TP2</span><input type="number" step="0.01" value={corrTp2} onChange={(e) => setCorrTp2(e.target.value)} className="mt-1 w-full px-2.5 py-2 rounded bg-[#0B0F17] border border-white/12 text-white font-mono" /></label>
              <label className="col-span-2"><span className="text-slate-400">TP3</span><input type="number" step="0.01" value={corrTp3} onChange={(e) => setCorrTp3(e.target.value)} className="mt-1 w-full px-2.5 py-2 rounded bg-[#0B0F17] border border-white/12 text-white font-mono" /></label>
            </div>
            <label className="block">
              <span className="text-slate-400">Correction Reason (required)</span>
              <textarea rows={2} required value={corrReason} onChange={(e) => setCorrReason(e.target.value)} placeholder="Explain why this signal was adjusted..." className="mt-1 w-full px-2.5 py-2 rounded bg-[#0B0F17] border border-white/12 text-white" />
            </label>
            <div className="flex justify-end gap-2 pt-1">
              <button type="button" onClick={() => setCorrectSignal(null)} className="px-3 py-2 rounded border border-white/15 text-slate-300">Cancel</button>
              <button type="submit" disabled={busy} className="px-4 py-2 rounded bg-[#D4A853] text-[#0B0F17] font-bold">Save Correction</button>
            </div>
          </form>
        </div>
      )}
    </section>
  );
}
