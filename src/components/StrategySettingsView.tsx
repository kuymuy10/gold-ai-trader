import { useState, useEffect, useRef } from 'react';
import {
  Save,
  RotateCcw,
  Plus,
  Trash2,
  SlidersHorizontal,
  CalendarClock,
  Crosshair,
  CheckCircle2,
  ShieldCheck,
  History,
  Bell,
  Send,
} from 'lucide-react';
import type {
  ConnectionSnapshot,
  DaySessionLevels,
  EmaStochasticProConfig,
  StochasticFilterMode,
  StrategyFilterSwitches,
  StrategySettings,
  TradingMode,
  UsdNewsEvent,
} from '../types/connectivity';
import { DEFAULT_STRATEGY_SETTINGS } from '../utils/strategyEngine';
import {
  DEFAULT_BACKTEST_FILTER_SWITCHES,
  DEFAULT_EMA_PRO_CONFIG,
  mergeEmaProConfig,
  mergeFilterSwitches,
} from '../utils/emaStochasticPro';

interface StrategySettingsViewProps {
  snapshot: ConnectionSnapshot;
  onSaveSettings: (
    settings: StrategySettings
  ) => Promise<{ ok: boolean; error?: string } | void>;
  onSaveLevels: (
    payload: Partial<DaySessionLevels> & { reset?: boolean }
  ) => Promise<{ ok: boolean; error?: string } | void>;
}

function hydrateSettings(src: StrategySettings): StrategySettings {
  return {
    ...DEFAULT_STRATEGY_SETTINGS,
    ...src,
    strategyMode: 'EMA_STOCHASTIC_PRO',
    emaPro: mergeEmaProConfig(src.emaPro),
  };
}

function settingsSignature(s: StrategySettings): string {
  return JSON.stringify(hydrateSettings(s));
}

function levelsSignature(l?: DaySessionLevels | null): string {
  if (!l) return '';
  return `${l.pdh ?? ''}|${l.pdl ?? ''}|${l.prevDayDate ?? ''}`;
}

export function StrategySettingsView({
  snapshot,
  onSaveSettings,
  onSaveLevels,
}: StrategySettingsViewProps) {
  const serverSettings = snapshot.bot?.settings ?? DEFAULT_STRATEGY_SETTINGS;
  const serverLevels = snapshot.bot?.levels;

  const [form, setForm] = useState<StrategySettings>(() => hydrateSettings(serverSettings));
  const [pdhInput, setPdhInput] = useState(
    serverLevels?.pdh !== null && serverLevels?.pdh !== undefined
      ? String(serverLevels.pdh)
      : ''
  );
  const [pdlInput, setPdlInput] = useState(
    serverLevels?.pdl !== null && serverLevels?.pdl !== undefined
      ? String(serverLevels.pdl)
      : ''
  );
  const [prevDayDateInput, setPrevDayDateInput] = useState(
    serverLevels?.prevDayDate ?? ''
  );

  const [formDirty, setFormDirty] = useState(false);
  const [levelsDirty, setLevelsDirty] = useState(false);
  const lastServerSigRef = useRef<string>(settingsSignature(serverSettings));
  const lastLevelsSigRef = useRef<string>(levelsSignature(serverLevels));

  const [newNewsTitle, setNewNewsTitle] = useState('');
  const [newNewsTime, setNewNewsTime] = useState('15:30');
  const [newNewsImpact, setNewNewsImpact] = useState<'HIGH' | 'MEDIUM'>('HIGH');

  const [emaDrafts, setEmaDrafts] = useState<
    Record<'emaFast' | 'emaMid' | 'emaIntermediate' | 'emaMajor', string>
  >(() => {
    const initial = hydrateSettings(serverSettings).emaPro ?? DEFAULT_EMA_PRO_CONFIG;
    return {
      emaFast: String(initial.emaFast),
      emaMid: String(initial.emaMid),
      emaIntermediate: String(initial.emaIntermediate),
      emaMajor: String(initial.emaMajor),
    };
  });

  const [isSavingSettings, setIsSavingSettings] = useState(false);
  const [isSavingLevels, setIsSavingLevels] = useState(false);
  const [isTestingTelegramPush, setIsTestingTelegramPush] = useState(false);
  const [telegramTestResult, setTelegramTestResult] = useState<{ ok: boolean; text: string } | null>(null);
  const [savedNotice, setSavedNotice] = useState<string | null>(null);
  const [saveError, setSaveError] = useState<string | null>(null);

  useEffect(() => {
    const nextSig = settingsSignature(serverSettings);
    if (!formDirty && nextSig !== lastServerSigRef.current) {
      const hydrated = hydrateSettings(serverSettings);
      setForm(hydrated);
      const nextEma = hydrated.emaPro ?? DEFAULT_EMA_PRO_CONFIG;
      setEmaDrafts({
        emaFast: String(nextEma.emaFast),
        emaMid: String(nextEma.emaMid),
        emaIntermediate: String(nextEma.emaIntermediate),
        emaMajor: String(nextEma.emaMajor),
      });
      lastServerSigRef.current = nextSig;
    }
  }, [serverSettings, formDirty]);

  useEffect(() => {
    if (!serverLevels) return;
    const nextSig = levelsSignature(serverLevels);
    if (!levelsDirty && nextSig !== lastLevelsSigRef.current) {
      setPdhInput(serverLevels.pdh !== null ? String(serverLevels.pdh) : '');
      setPdlInput(serverLevels.pdl !== null ? String(serverLevels.pdl) : '');
      setPrevDayDateInput(serverLevels.prevDayDate ?? '');
      lastLevelsSigRef.current = nextSig;
    }
  }, [serverLevels, levelsDirty]);

  const emaPro = mergeEmaProConfig(form.emaPro);
  const enabledNewsCount = form.newsEvents.filter((ev) => ev.enabled).length;
  const auditLogs = snapshot.bot?.auditLogs ?? [];

  const handleNumChange = (key: keyof StrategySettings, raw: string) => {
    const val = Number(raw);
    setFormDirty(true);
    setForm((prev) => ({
      ...prev,
      [key]: Number.isFinite(val) ? val : 0,
    }));
  };

  const handleEmaNumChange = (key: keyof EmaStochasticProConfig, raw: string) => {
    const val = Number(raw);
    setFormDirty(true);
    setForm((prev) => ({
      ...prev,
      emaPro: {
        ...mergeEmaProConfig(prev.emaPro),
        [key]: Number.isFinite(val) ? val : 0,
      },
    }));
  };

  const handleEmaField = <K extends keyof EmaStochasticProConfig>(
    key: K,
    value: EmaStochasticProConfig[K]
  ) => {
    setFormDirty(true);
    setForm((prev) => ({
      ...prev,
      emaPro: {
        ...mergeEmaProConfig(prev.emaPro),
        [key]: value,
      },
    }));
  };

  const EMA_PERIOD_LIMITS: Record<
    'emaFast' | 'emaMid' | 'emaIntermediate' | 'emaMajor',
    { min: number; max: number }
  > = {
    emaFast: { min: 2, max: 50 },
    emaMid: { min: 5, max: 100 },
    emaIntermediate: { min: 10, max: 200 },
    emaMajor: { min: 50, max: 400 },
  };

  const resolveEmaDraft = (
    key: 'emaFast' | 'emaMid' | 'emaIntermediate' | 'emaMajor',
    raw: string,
    fallback: number
  ): number => {
    const trimmed = raw.trim();
    if (!trimmed) return fallback;
    const parsed = Math.round(Number(trimmed));
    if (!Number.isFinite(parsed)) return fallback;
    const { min, max } = EMA_PERIOD_LIMITS[key];
    return Math.max(min, Math.min(max, parsed));
  };

  const handleEmaDraftChange = (
    key: 'emaFast' | 'emaMid' | 'emaIntermediate' | 'emaMajor',
    raw: string
  ) => {
    const cleaned = raw.replace(/[^\d]/g, '');
    setFormDirty(true);
    setEmaDrafts((prev) => ({ ...prev, [key]: cleaned }));
    if (cleaned !== '') {
      const parsed = Math.round(Number(cleaned));
      const { min, max } = EMA_PERIOD_LIMITS[key];
      if (Number.isFinite(parsed) && parsed >= min && parsed <= max) {
        setForm((prev) => ({
          ...prev,
          emaPro: {
            ...mergeEmaProConfig(prev.emaPro),
            [key]: parsed,
          },
        }));
      }
    }
  };

  const handleEmaDraftBlur = (key: 'emaFast' | 'emaMid' | 'emaIntermediate' | 'emaMajor') => {
    const resolved = resolveEmaDraft(key, emaDrafts[key], emaPro[key]);
    setEmaDrafts((prev) => ({ ...prev, [key]: String(resolved) }));
    if (resolved !== emaPro[key]) {
      handleEmaField(key, resolved);
    }
  };

  const filterSwitches = mergeFilterSwitches(
    emaPro.filterSwitches,
    DEFAULT_BACKTEST_FILTER_SWITCHES
  );

  const handleFilterSwitch = <K extends keyof StrategyFilterSwitches>(
    key: K,
    value: StrategyFilterSwitches[K]
  ) => {
    setFormDirty(true);
    setForm((prev) => {
      const currentCfg = mergeEmaProConfig(prev.emaPro);
      const nextSwitches: StrategyFilterSwitches = {
        ...mergeFilterSwitches(currentCfg.filterSwitches, DEFAULT_BACKTEST_FILTER_SWITCHES),
        [key]: value,
      };
      return {
        ...prev,
        ...(key === 'geminiGateEnabled' ? { aiApproverEnabled: Boolean(value) } : {}),
        emaPro: {
          ...currentCfg,
          filterSwitches: nextSwitches,
        },
      };
    });
  };

  const handleSaveAllSettings = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavedNotice(null);
    setSaveError(null);

    const riskPct = Number(form.riskPercent ?? 0);
    const dailyLossPct = Number(form.dailyGuardPct ?? 0);
    const maxPerDay = Number(form.maxTradesPerDay ?? 0);
    const maxPerSession = Number(emaPro.maxTradesPerSession ?? 0);
    const maxRiskCap = Number(emaPro.maxRiskPercent ?? 0);

    if (!Number.isFinite(dailyLossPct) || !Number.isFinite(riskPct) || dailyLossPct <= riskPct) {
      setSaveError(
        `Validation error: Daily Loss % (${dailyLossPct}%) must be greater than Risk % (${riskPct}%). Settings were not saved.`
      );
      return;
    }
    if (!Number.isFinite(maxPerSession) || !Number.isFinite(maxPerDay) || maxPerSession > maxPerDay) {
      setSaveError(
        `Validation error: Max / Session (${maxPerSession}) must be <= Max Trades / Day (${maxPerDay}). Settings were not saved.`
      );
      return;
    }
    if (!Number.isFinite(maxRiskCap) || maxRiskCap < riskPct) {
      setSaveError(
        `Validation error: Max Risk Cap % (${maxRiskCap}%) must be >= Risk % (${riskPct}%). Settings were not saved.`
      );
      return;
    }

    const committedEma = {
      emaFast: resolveEmaDraft('emaFast', emaDrafts.emaFast, emaPro.emaFast),
      emaMid: resolveEmaDraft('emaMid', emaDrafts.emaMid, emaPro.emaMid),
      emaIntermediate: resolveEmaDraft(
        'emaIntermediate',
        emaDrafts.emaIntermediate,
        emaPro.emaIntermediate
      ),
      emaMajor: resolveEmaDraft('emaMajor', emaDrafts.emaMajor, emaPro.emaMajor),
    };

    setIsSavingSettings(true);
    try {
      const payload: StrategySettings = {
        ...form,
        strategyMode: 'EMA_STOCHASTIC_PRO',
        emaPro: {
          ...emaPro,
          ...committedEma,
          filterSwitches,
        },
      };
      const result = await onSaveSettings(payload);
      if (result && result.ok === false) {
        setSaveError(result.error || 'Failed to save strategy settings.');
        return;
      }
      setEmaDrafts({
        emaFast: String(committedEma.emaFast),
        emaMid: String(committedEma.emaMid),
        emaIntermediate: String(committedEma.emaIntermediate),
        emaMajor: String(committedEma.emaMajor),
      });
      lastServerSigRef.current = settingsSignature(payload);
      setFormDirty(false);
      setSavedNotice('EMA STOCHASTIC PRO rules, filter switches & risk limits saved and synced.');
    } catch (err) {
      setSaveError(err instanceof Error ? err.message : 'Unable to save strategy settings.');
    } finally {
      setIsSavingSettings(false);
    }
  };

  const handleResetDefaults = async () => {
    const defaults: StrategySettings = {
      ...DEFAULT_STRATEGY_SETTINGS,
      strategyMode: 'EMA_STOCHASTIC_PRO',
      emaPro: { ...DEFAULT_EMA_PRO_CONFIG },
      newsEvents: DEFAULT_STRATEGY_SETTINGS.newsEvents.map((ev) => ({ ...ev })),
    };
    setIsSavingSettings(true);
    setSavedNotice(null);
    setSaveError(null);
    try {
      const result = await onSaveSettings(defaults);
      if (result && result.ok === false) {
        setSaveError(result.error || 'Failed to restore default settings.');
        return;
      }
      setForm(defaults);
      setEmaDrafts({
        emaFast: String(DEFAULT_EMA_PRO_CONFIG.emaFast),
        emaMid: String(DEFAULT_EMA_PRO_CONFIG.emaMid),
        emaIntermediate: String(DEFAULT_EMA_PRO_CONFIG.emaIntermediate),
        emaMajor: String(DEFAULT_EMA_PRO_CONFIG.emaMajor),
      });
      lastServerSigRef.current = settingsSignature(defaults);
      setFormDirty(false);
      setSavedNotice('Restored default strategy & risk parameters.');
    } catch (err) {
      setSaveError(err instanceof Error ? err.message : 'Unable to restore default settings.');
    } finally {
      setIsSavingSettings(false);
    }
  };

  const handleAddNewsEvent = () => {
    if (!newNewsTitle.trim()) return;
    const item: UsdNewsEvent = {
      id: `usd-${Date.now()}`,
      title: newNewsTitle.trim(),
      timeLusaka: newNewsTime || '15:30',
      impact: newNewsImpact,
      enabled: true,
    };
    setFormDirty(true);
    setForm((prev) => ({
      ...prev,
      newsEvents: [item, ...prev.newsEvents],
    }));
    setNewNewsTitle('');
  };

  const handleToggleNews = (id: string) => {
    setFormDirty(true);
    setForm((prev) => ({
      ...prev,
      newsEvents: prev.newsEvents.map((ev) =>
        ev.id === id ? { ...ev, enabled: !ev.enabled } : ev
      ),
    }));
  };

  const handleDeleteNews = (id: string) => {
    setFormDirty(true);
    setForm((prev) => ({
      ...prev,
      newsEvents: prev.newsEvents.filter((ev) => ev.id !== id),
    }));
  };

  const handleApplyLevels = async () => {
    setSavedNotice(null);
    setSaveError(null);
    const parsedPdh = pdhInput.trim() ? Number(pdhInput) : null;
    const parsedPdl = pdlInput.trim() ? Number(pdlInput) : null;
    if (
      (parsedPdh !== null && (!Number.isFinite(parsedPdh) || parsedPdh <= 0)) ||
      (parsedPdl !== null && (!Number.isFinite(parsedPdl) || parsedPdl <= 0))
    ) {
      setSaveError('PDH and PDL must be positive valid numbers.');
      return;
    }
    if (parsedPdh !== null && parsedPdl !== null && parsedPdh <= parsedPdl) {
      setSaveError('Previous Day High (PDH) must be higher than Previous Day Low (PDL).');
      return;
    }
    setIsSavingLevels(true);
    try {
      const result = await onSaveLevels({
        pdh: parsedPdh,
        pdl: parsedPdl,
        prevDayDate: prevDayDateInput.trim() || 'Manual',
        manualOverride: true,
      });
      if (result && result.ok === false) {
        setSaveError(result.error || 'Failed to calibrate D1 PDH / PDL levels.');
        return;
      }
      setLevelsDirty(false);
      setSavedNotice('D1 PDH / PDL levels calibrated for today.');
    } catch (err) {
      setSaveError(err instanceof Error ? err.message : 'Unable to save D1 levels.');
    } finally {
      setIsSavingLevels(false);
    }
  };

  const handleResetLevels = async () => {
    setIsSavingLevels(true);
    setSavedNotice(null);
    setSaveError(null);
    try {
      const result = await onSaveLevels({ reset: true });
      if (result && result.ok === false) {
        setSaveError(result.error || 'Failed to reset D1 levels.');
        return;
      }
      setLevelsDirty(false);
      setSavedNotice('Today D1 levels reset to auto-derive from D1 history.');
    } catch (err) {
      setSaveError(err instanceof Error ? err.message : 'Unable to reset D1 levels.');
    } finally {
      setIsSavingLevels(false);
    }
  };

  const handleSendTestTelegramPush = async () => {
    setIsTestingTelegramPush(true);
    setTelegramTestResult(null);
    try {
      const resp = await fetch('/api/telegram/test-notification', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
      });
      const data = (await resp.json().catch(() => ({}))) as { ok?: boolean; error?: string };
      if (!resp.ok || !data.ok) {
        setTelegramTestResult({
          ok: false,
          text: data.error || 'Connect your Telegram account first in the Telegram Signals tab.',
        });
        return;
      }
      setTelegramTestResult({
        ok: true,
        text: 'Test alert sent to your Telegram Saved Messages.',
      });
    } catch (err) {
      setTelegramTestResult({
        ok: false,
        text: err instanceof Error ? err.message : 'Unable to send test Telegram alert.',
      });
    } finally {
      setIsTestingTelegramPush(false);
    }
  };

  const telegramStatus = snapshot.bot?.telegram?.status ?? 'DISCONNECTED';
  const telegramSessionReady =
    telegramStatus === 'CONNECTED' ||
    telegramStatus === 'LISTENING' ||
    Boolean(snapshot.bot?.telegram?.hasSession);

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4 border border-white/8 bg-[#111722] rounded-lg p-5">
        <div>
          <div className="flex items-center gap-2">
            <SlidersHorizontal className="w-4 h-4 text-[#D4A853]" />
            <h1 className="text-base font-display font-bold text-slate-50">
              GOLD AI TRADER · Strategy &amp; Risk Configuration
            </h1>
          </div>
          <p className="mt-1 text-xs text-slate-400">
            Active Engine: EMA STOCHASTIC PRO (H1/M15/M5 + SMC + Gemini AI) · Broker Feed: TickerAll MT5 + Multi-Broker Bridge · Settings v{emaPro.settingsVersion}
          </p>
        </div>

        {savedNotice && (
          <div className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded border border-emerald-500/30 bg-emerald-500/10 text-xs text-emerald-300">
            <CheckCircle2 className="w-3.5 h-3.5" />
            {savedNotice}
          </div>
        )}
        {saveError && (
          <div
            role="alert"
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded border border-red-500/35 bg-red-950/30 text-xs text-red-200"
          >
            {saveError}
          </div>
        )}
      </div>

      <form onSubmit={handleSaveAllSettings} className="space-y-6">
        {/* 1. Strategy Module, Execution Mode & Safety Lock */}
        <div className="border border-white/8 bg-[#111722] rounded-lg p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-white/8 pb-3">
            <div>
              <h2 className="text-sm font-semibold text-[#E5B85C]">
                1. Strategy Engine, Trading Mode &amp; Execution Environment
              </h2>
              <p className="text-xs text-slate-400 mt-0.5">
                Configure active strategy engine, TickerAll symbol mapping, execution mode, and Demo/Live safety controls.
              </p>
            </div>
            <span className="text-[11px] font-mono text-slate-400">
              Version v{emaPro.settingsVersion}
            </span>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            <div className="block text-xs">
              <span className="text-slate-400">Active Strategy Module</span>
              <div className="mt-1 w-full px-3 py-2 rounded bg-[#0B0F17] border border-[#D4A853]/35 text-[#E5B85C] font-mono text-xs font-semibold">
                EMA STOCHASTIC PRO
              </div>
            </div>

            <label className="block text-xs">
              <span className="text-slate-400">Trading Mode</span>
              <select
                value={emaPro.tradingMode}
                onChange={(e) => handleEmaField('tradingMode', e.target.value as TradingMode)}
                className="mt-1 w-full px-3 py-2 rounded bg-[#0B0F17] border border-white/12 text-slate-100 font-mono text-xs focus:outline-none focus:border-[#D4A853]"
              >
                <option value="SIGNALS_ONLY">SIGNALS_ONLY</option>
                <option value="AUTOMATIC_TRADING">AUTOMATIC_TRADING</option>
                <option value="BOTH">BOTH</option>
              </select>
            </label>

            <label className="block text-xs">
              <span className="text-slate-400">MT5 Broker Symbol Mapping</span>
              <input
                type="text"
                value={emaPro.xauusdSymbol}
                onChange={(e) => handleEmaField('xauusdSymbol', e.target.value.toUpperCase())}
                placeholder="XAUUSD, XAUUSDm, or XAUUSDc"
                className="mt-1 w-full px-3 py-2 rounded bg-[#0B0F17] border border-white/12 text-slate-100 font-mono text-xs focus:outline-none focus:border-[#D4A853]"
              />
            </label>

            <label className="block text-xs">
              <span className="text-slate-400">AI Confidence Threshold (/100)</span>
              <input
                type="number"
                step="1"
                min="40"
                max="99"
                value={emaPro.aiConfidenceThreshold}
                onChange={(e) => handleEmaNumChange('aiConfidenceThreshold', e.target.value)}
                className="mt-1 w-full px-3 py-2 rounded bg-[#0B0F17] border border-white/12 text-slate-100 font-mono text-xs focus:outline-none focus:border-[#D4A853]"
              />
            </label>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 pt-2">
            <label className="flex items-center justify-between gap-2 px-3 py-2 rounded bg-[#0B0F17] border border-white/12 text-xs text-slate-200 cursor-pointer">
              <span>Allow BUY Signals</span>
              <input
                type="checkbox"
                checked={emaPro.allowBuy}
                onChange={(e) => handleEmaField('allowBuy', e.target.checked)}
                className="accent-[#D4A853]"
              />
            </label>
            <label className="flex items-center justify-between gap-2 px-3 py-2 rounded bg-[#0B0F17] border border-white/12 text-xs text-slate-200 cursor-pointer">
              <span>Allow SELL Signals</span>
              <input
                type="checkbox"
                checked={emaPro.allowSell}
                onChange={(e) => handleEmaField('allowSell', e.target.checked)}
                className="accent-[#D4A853]"
              />
            </label>
            <label className="flex items-center justify-between gap-2 px-3 py-2 rounded bg-[#0B0F17] border border-sky-500/30 text-xs text-sky-200 cursor-pointer">
              <span>Demo-Only Safety Lock</span>
              <input
                type="checkbox"
                checked={emaPro.demoOnlyMode}
                onChange={(e) => handleEmaField('demoOnlyMode', e.target.checked)}
                className="accent-sky-400"
              />
            </label>
            <label className="flex items-center justify-between gap-2 px-3 py-2 rounded bg-[#0B0F17] border border-amber-500/35 text-xs text-amber-200 cursor-pointer">
              <span>Authorize Live Trading</span>
              <input
                type="checkbox"
                checked={emaPro.liveTradingAuthorized}
                onChange={(e) => handleEmaField('liveTradingAuthorized', e.target.checked)}
                className="accent-amber-400"
              />
            </label>
          </div>

          {emaPro.liveTradingAuthorized && (
            <div className="p-2.5 rounded border border-amber-500/40 bg-amber-950/25 text-[11px] text-amber-200 flex items-center gap-2">
              <ShieldCheck className="w-4 h-4 shrink-0" />
              Live Trading Authorization enabled: real MT5 bridge orders can execute whenever Demo-Only Safety Lock is unchecked or account is verified Live.
            </div>
          )}
        </div>

        {/* 2. EMA + Stochastic + SMC + ATR Parameters */}
        <div className="border border-white/8 bg-[#111722] rounded-lg p-5 space-y-4">
          <div className="border-b border-white/8 pb-3 flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="text-sm font-semibold text-slate-100">
                2. EMA, Stochastic, SMC &amp; ATR Engine Parameters
              </h2>
              <p className="text-xs text-slate-400 mt-0.5">
                Multi-timeframe EMA (9/21/50/200), Stochastic (14,3,3), SMC swing lookback, ATR SL buffer, and M1 entry refinement.
              </p>
            </div>
            <label className="inline-flex items-center gap-2 px-3 py-1.5 rounded bg-[#0B0F17] border border-white/12 text-xs text-slate-200 cursor-pointer">
              <span>M1 Entry Refinement</span>
              <input
                type="checkbox"
                checked={emaPro.m1RefinementEnabled}
                onChange={(e) => handleEmaField('m1RefinementEnabled', e.target.checked)}
                className="accent-[#D4A853]"
              />
            </label>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-6 gap-3">
            <label className="block text-xs">
              <span className="text-slate-400">EMA Fast</span>
              <input
                type="text"
                inputMode="numeric"
                placeholder="9"
                value={emaDrafts.emaFast}
                onFocus={(e) => e.currentTarget.select()}
                onChange={(e) => handleEmaDraftChange('emaFast', e.target.value)}
                onBlur={() => handleEmaDraftBlur('emaFast')}
                className="mt-1 w-full px-3 py-2 rounded bg-[#0B0F17] border border-white/12 text-slate-100 font-mono text-xs focus:outline-none focus:border-[#D4A853]"
              />
            </label>
            <label className="block text-xs">
              <span className="text-slate-400">EMA Mid</span>
              <input
                type="text"
                inputMode="numeric"
                placeholder="21"
                value={emaDrafts.emaMid}
                onFocus={(e) => e.currentTarget.select()}
                onChange={(e) => handleEmaDraftChange('emaMid', e.target.value)}
                onBlur={() => handleEmaDraftBlur('emaMid')}
                className="mt-1 w-full px-3 py-2 rounded bg-[#0B0F17] border border-white/12 text-slate-100 font-mono text-xs focus:outline-none focus:border-[#D4A853]"
              />
            </label>
            <label className="block text-xs">
              <span className="text-slate-400">EMA Intermediate</span>
              <input
                type="text"
                inputMode="numeric"
                placeholder="50"
                value={emaDrafts.emaIntermediate}
                onFocus={(e) => e.currentTarget.select()}
                onChange={(e) => handleEmaDraftChange('emaIntermediate', e.target.value)}
                onBlur={() => handleEmaDraftBlur('emaIntermediate')}
                className="mt-1 w-full px-3 py-2 rounded bg-[#0B0F17] border border-white/12 text-slate-100 font-mono text-xs focus:outline-none focus:border-[#D4A853]"
              />
            </label>
            <label className="block text-xs">
              <span className="text-slate-400">EMA Major</span>
              <input
                type="text"
                inputMode="numeric"
                placeholder="200"
                value={emaDrafts.emaMajor}
                onFocus={(e) => e.currentTarget.select()}
                onChange={(e) => handleEmaDraftChange('emaMajor', e.target.value)}
                onBlur={() => handleEmaDraftBlur('emaMajor')}
                className="mt-1 w-full px-3 py-2 rounded bg-[#0B0F17] border border-white/12 text-slate-100 font-mono text-xs focus:outline-none focus:border-[#D4A853]"
              />
            </label>
            <label className="block text-xs">
              <span className="text-slate-400">Stoch %K</span>
              <input
                type="number"
                min="3"
                max="50"
                value={emaPro.stochK}
                onChange={(e) => handleEmaNumChange('stochK', e.target.value)}
                className="mt-1 w-full px-3 py-2 rounded bg-[#0B0F17] border border-white/12 text-slate-100 font-mono text-xs focus:outline-none focus:border-[#D4A853]"
              />
            </label>
            <label className="block text-xs">
              <span className="text-slate-400">Stoch %D / Slow</span>
              <div className="mt-1 grid grid-cols-2 gap-1.5">
                <input
                  type="number"
                  min="1"
                  max="20"
                  value={emaPro.stochD}
                  onChange={(e) => handleEmaNumChange('stochD', e.target.value)}
                  className="w-full px-2 py-2 rounded bg-[#0B0F17] border border-white/12 text-slate-100 font-mono text-xs focus:outline-none focus:border-[#D4A853]"
                />
                <input
                  type="number"
                  min="1"
                  max="20"
                  value={emaPro.stochSlowing}
                  onChange={(e) => handleEmaNumChange('stochSlowing', e.target.value)}
                  className="w-full px-2 py-2 rounded bg-[#0B0F17] border border-white/12 text-slate-100 font-mono text-xs focus:outline-none focus:border-[#D4A853]"
                />
              </div>
            </label>

            <label className="block text-xs">
              <span className="text-slate-400">Overbought / Oversold</span>
              <div className="mt-1 grid grid-cols-2 gap-1.5">
                <input
                  type="number"
                  min="60"
                  max="95"
                  value={emaPro.stochOverbought}
                  onChange={(e) => handleEmaNumChange('stochOverbought', e.target.value)}
                  className="w-full px-2 py-2 rounded bg-[#0B0F17] border border-white/12 text-slate-100 font-mono text-xs focus:outline-none focus:border-[#D4A853]"
                />
                <input
                  type="number"
                  min="5"
                  max="40"
                  value={emaPro.stochOversold}
                  onChange={(e) => handleEmaNumChange('stochOversold', e.target.value)}
                  className="w-full px-2 py-2 rounded bg-[#0B0F17] border border-white/12 text-slate-100 font-mono text-xs focus:outline-none focus:border-[#D4A853]"
                />
              </div>
            </label>
            <label className="block text-xs">
              <span className="text-slate-400">ATR Period</span>
              <input
                type="number"
                min="5"
                max="50"
                value={emaPro.atrPeriod}
                onChange={(e) => handleEmaNumChange('atrPeriod', e.target.value)}
                className="mt-1 w-full px-3 py-2 rounded bg-[#0B0F17] border border-white/12 text-slate-100 font-mono text-xs focus:outline-none focus:border-[#D4A853]"
              />
            </label>
            <label className="block text-xs">
              <span className="text-slate-400">ATR SL Multiplier</span>
              <input
                type="number"
                step="0.1"
                min="0.5"
                max="4.0"
                value={emaPro.atrSlMultiplier}
                onChange={(e) => handleEmaNumChange('atrSlMultiplier', e.target.value)}
                className="mt-1 w-full px-3 py-2 rounded bg-[#0B0F17] border border-white/12 text-slate-100 font-mono text-xs focus:outline-none focus:border-[#D4A853]"
              />
            </label>
            <label className="block text-xs">
              <span className="text-slate-400">SMC Lookback Bars</span>
              <input
                type="number"
                min="30"
                max="250"
                value={emaPro.smcLookbackBars}
                onChange={(e) => handleEmaNumChange('smcLookbackBars', e.target.value)}
                className="mt-1 w-full px-3 py-2 rounded bg-[#0B0F17] border border-white/12 text-slate-100 font-mono text-xs focus:outline-none focus:border-[#D4A853]"
              />
            </label>
            <label className="block text-xs">
              <span className="text-slate-400">Swing Strength</span>
              <input
                type="number"
                min="1"
                max="5"
                value={emaPro.swingStrength}
                onChange={(e) => handleEmaNumChange('swingStrength', e.target.value)}
                className="mt-1 w-full px-3 py-2 rounded bg-[#0B0F17] border border-white/12 text-slate-100 font-mono text-xs focus:outline-none focus:border-[#D4A853]"
              />
            </label>
            <label className="block text-xs">
              <span className="text-slate-400">Stoch Midpoint</span>
              <input
                type="number"
                min="30"
                max="70"
                value={emaPro.stochMidpoint}
                onChange={(e) => handleEmaNumChange('stochMidpoint', e.target.value)}
                className="mt-1 w-full px-3 py-2 rounded bg-[#0B0F17] border border-white/12 text-slate-100 font-mono text-xs focus:outline-none focus:border-[#D4A853]"
              />
            </label>
          </div>
        </div>

        {/* 2B. All Filter ON/OFF Switches (Backtest & Strategy Controls) */}
        <div className="border border-[#D4A853]/30 bg-[#111722] rounded-lg p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-white/8 pb-3">
            <div>
              <h2 className="text-sm font-semibold text-[#E5B85C]">
                Strategy &amp; Backtest Filter Switches (ON / OFF)
              </h2>
              <p className="text-xs text-slate-400 mt-0.5">
                Toggle any filter ON or OFF and save. Default backtest profile keeps only EMA ON; Gemini Gate, USD News Window, and Session Filter are automatically OFF in Backtest Mode.
              </p>
            </div>
            <span className="text-[11px] font-mono text-slate-300">
              Backtest Default: EMA ON · Others OFF
            </span>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3">
            {/* 1. EMA Filter */}
            <div className="flex items-center justify-between gap-3 p-3.5 rounded-md border border-white/10 bg-[#0B0F17]">
              <div className="min-w-0">
                <div className="text-xs font-semibold text-slate-100">
                  1. EMA Filter (9-21-50-200)
                </div>
                <p className="text-[11px] text-slate-400 mt-0.5">
                  Trend stack &amp; pullback signal trigger. Default ON.
                </p>
              </div>
              <button
                type="button"
                role="switch"
                aria-checked={filterSwitches.emaEnabled}
                aria-label="Toggle EMA Filter (9-21-50-200)"
                onClick={() => handleFilterSwitch('emaEnabled', !filterSwitches.emaEnabled)}
                className={`relative inline-flex h-6 w-11 shrink-0 items-center rounded-full border transition-colors ${
                  filterSwitches.emaEnabled
                    ? 'bg-[#D4A853] border-[#E5B85C]'
                    : 'bg-slate-800 border-white/15'
                }`}
              >
                <span
                  className={`inline-block h-4 w-4 transform rounded-full transition-transform ${
                    filterSwitches.emaEnabled
                      ? 'translate-x-6 bg-[#0B0F17]'
                      : 'translate-x-1 bg-slate-300'
                  }`}
                />
              </button>
            </div>

            {/* 2. Stochastic Filter + Strict/Normal */}
            <div className="flex items-center justify-between gap-3 p-3.5 rounded-md border border-white/10 bg-[#0B0F17]">
              <div className="min-w-0 flex-1">
                <div className="text-xs font-semibold text-slate-100">
                  2. Stochastic Filter (14,3,3)
                </div>
                <div className="mt-1.5 flex items-center gap-2">
                  <select
                    aria-label="Stochastic Filter Mode"
                    value={filterSwitches.stochMode}
                    onChange={(e) =>
                      handleFilterSwitch('stochMode', e.target.value as StochasticFilterMode)
                    }
                    className="px-2 py-1 rounded bg-[#111722] border border-white/15 text-[11px] font-mono text-slate-100 focus:outline-none focus:border-[#D4A853]"
                  >
                    <option value="STRICT">STRICT (&lt;=20 / &gt;=80)</option>
                    <option value="NORMAL">NORMAL (%K/%D Cross)</option>
                  </select>
                </div>
              </div>
              <button
                type="button"
                role="switch"
                aria-checked={filterSwitches.stochEnabled}
                aria-label="Toggle Stochastic Filter (14,3,3)"
                onClick={() => handleFilterSwitch('stochEnabled', !filterSwitches.stochEnabled)}
                className={`relative inline-flex h-6 w-11 shrink-0 items-center rounded-full border transition-colors ${
                  filterSwitches.stochEnabled
                    ? 'bg-[#D4A853] border-[#E5B85C]'
                    : 'bg-slate-800 border-white/15'
                }`}
              >
                <span
                  className={`inline-block h-4 w-4 transform rounded-full transition-transform ${
                    filterSwitches.stochEnabled
                      ? 'translate-x-6 bg-[#0B0F17]'
                      : 'translate-x-1 bg-slate-300'
                  }`}
                />
              </button>
            </div>

            {/* 3. SMC Filter */}
            <div className="flex items-center justify-between gap-3 p-3.5 rounded-md border border-white/10 bg-[#0B0F17]">
              <div className="min-w-0">
                <div className="text-xs font-semibold text-slate-100">
                  3. SMC Filter (Non-Repainting)
                </div>
                <p className="text-[11px] text-slate-400 mt-0.5">
                  BOS/CHoCH, OB/FVG &amp; premium/discount guard.
                </p>
              </div>
              <button
                type="button"
                role="switch"
                aria-checked={filterSwitches.smcEnabled}
                aria-label="Toggle SMC Filter (Non-Repainting)"
                onClick={() => handleFilterSwitch('smcEnabled', !filterSwitches.smcEnabled)}
                className={`relative inline-flex h-6 w-11 shrink-0 items-center rounded-full border transition-colors ${
                  filterSwitches.smcEnabled
                    ? 'bg-[#D4A853] border-[#E5B85C]'
                    : 'bg-slate-800 border-white/15'
                }`}
              >
                <span
                  className={`inline-block h-4 w-4 transform rounded-full transition-transform ${
                    filterSwitches.smcEnabled
                      ? 'translate-x-6 bg-[#0B0F17]'
                      : 'translate-x-1 bg-slate-300'
                  }`}
                />
              </button>
            </div>

            {/* 4. Multi-Timeframe Agreement */}
            <div className="flex items-center justify-between gap-3 p-3.5 rounded-md border border-white/10 bg-[#0B0F17]">
              <div className="min-w-0">
                <div className="text-xs font-semibold text-slate-100">
                  4. Multi-Timeframe Agreement (H1 + M15)
                </div>
                <p className="text-[11px] text-slate-400 mt-0.5">
                  Requires H1 and M15 EMA trends to agree.
                </p>
              </div>
              <button
                type="button"
                role="switch"
                aria-checked={filterSwitches.mtfAgreementEnabled}
                aria-label="Toggle Multi-Timeframe Agreement (H1 + M15)"
                onClick={() =>
                  handleFilterSwitch('mtfAgreementEnabled', !filterSwitches.mtfAgreementEnabled)
                }
                className={`relative inline-flex h-6 w-11 shrink-0 items-center rounded-full border transition-colors ${
                  filterSwitches.mtfAgreementEnabled
                    ? 'bg-[#D4A853] border-[#E5B85C]'
                    : 'bg-slate-800 border-white/15'
                }`}
              >
                <span
                  className={`inline-block h-4 w-4 transform rounded-full transition-transform ${
                    filterSwitches.mtfAgreementEnabled
                      ? 'translate-x-6 bg-[#0B0F17]'
                      : 'translate-x-1 bg-slate-300'
                  }`}
                />
              </button>
            </div>

            {/* 5. Gemini AI Gate */}
            <div className="flex items-center justify-between gap-3 p-3.5 rounded-md border border-white/10 bg-[#0B0F17]">
              <div className="min-w-0">
                <div className="text-xs font-semibold text-slate-100">
                  5. Gemini AI Gate ({emaPro.aiConfidenceThreshold}%)
                </div>
                <p className="text-[11px] text-slate-400 mt-0.5">
                  Live only if enabled · Auto-OFF in Backtest.
                </p>
              </div>
              <button
                type="button"
                role="switch"
                aria-checked={form.aiApproverEnabled !== false}
                aria-label="Toggle Gemini AI Gate (75%)"
                onClick={() =>
                  handleFilterSwitch('geminiGateEnabled', form.aiApproverEnabled === false)
                }
                className={`relative inline-flex h-6 w-11 shrink-0 items-center rounded-full border transition-colors ${
                  form.aiApproverEnabled !== false
                    ? 'bg-[#D4A853] border-[#E5B85C]'
                    : 'bg-slate-800 border-white/15'
                }`}
              >
                <span
                  className={`inline-block h-4 w-4 transform rounded-full transition-transform ${
                    form.aiApproverEnabled !== false
                      ? 'translate-x-6 bg-[#0B0F17]'
                      : 'translate-x-1 bg-slate-300'
                  }`}
                />
              </button>
            </div>

            {/* 6. USD News Window */}
            <div className="flex items-center justify-between gap-3 p-3.5 rounded-md border border-white/10 bg-[#0B0F17]">
              <div className="min-w-0">
                <div className="text-xs font-semibold text-slate-100">
                  6. USD News Window ({form.newsClearanceMins} min)
                </div>
                <p className="text-[11px] text-slate-400 mt-0.5">
                  Auto-OFF in Backtest · Live blackout guard.
                </p>
              </div>
              <button
                type="button"
                role="switch"
                aria-checked={filterSwitches.newsWindowEnabled}
                aria-label="Toggle USD News Window (60 min)"
                onClick={() =>
                  handleFilterSwitch('newsWindowEnabled', !filterSwitches.newsWindowEnabled)
                }
                className={`relative inline-flex h-6 w-11 shrink-0 items-center rounded-full border transition-colors ${
                  filterSwitches.newsWindowEnabled
                    ? 'bg-[#D4A853] border-[#E5B85C]'
                    : 'bg-slate-800 border-white/15'
                }`}
              >
                <span
                  className={`inline-block h-4 w-4 transform rounded-full transition-transform ${
                    filterSwitches.newsWindowEnabled
                      ? 'translate-x-6 bg-[#0B0F17]'
                      : 'translate-x-1 bg-slate-300'
                  }`}
                />
              </button>
            </div>

            {/* 7. Session Filter */}
            <div className="flex items-center justify-between gap-3 p-3.5 rounded-md border border-white/10 bg-[#0B0F17]">
              <div className="min-w-0">
                <div className="text-xs font-semibold text-slate-100">
                  7. Session Filter (London / New York)
                </div>
                <p className="text-[11px] text-slate-400 mt-0.5">
                  Auto-OFF in Backtest · Live session window.
                </p>
              </div>
              <button
                type="button"
                role="switch"
                aria-checked={filterSwitches.sessionFilterEnabled}
                aria-label="Toggle Session Filter (London / New York)"
                onClick={() =>
                  handleFilterSwitch('sessionFilterEnabled', !filterSwitches.sessionFilterEnabled)
                }
                className={`relative inline-flex h-6 w-11 shrink-0 items-center rounded-full border transition-colors ${
                  filterSwitches.sessionFilterEnabled
                    ? 'bg-[#D4A853] border-[#E5B85C]'
                    : 'bg-slate-800 border-white/15'
                }`}
              >
                <span
                  className={`inline-block h-4 w-4 transform rounded-full transition-transform ${
                    filterSwitches.sessionFilterEnabled
                      ? 'translate-x-6 bg-[#0B0F17]'
                      : 'translate-x-1 bg-slate-300'
                  }`}
                />
              </button>
            </div>

            {/* 8. Risk Management (Backtest Toggle) */}
            <div className="flex items-center justify-between gap-3 p-3.5 rounded-md border border-white/10 bg-[#0B0F17]">
              <div className="min-w-0">
                <div className="text-xs font-semibold text-slate-100">
                  8. Risk Management (Risk %, Daily Loss, Max Trades)
                </div>
                <p className="text-[11px] text-slate-400 mt-0.5">
                  When OFF in backtest: fixed 1% risk, ignores Daily Loss.
                </p>
              </div>
              <button
                type="button"
                role="switch"
                aria-checked={filterSwitches.riskManagementEnabled}
                aria-label="Toggle Risk Management for Backtest"
                onClick={() =>
                  handleFilterSwitch(
                    'riskManagementEnabled',
                    !filterSwitches.riskManagementEnabled
                  )
                }
                className={`relative inline-flex h-6 w-11 shrink-0 items-center rounded-full border transition-colors ${
                  filterSwitches.riskManagementEnabled
                    ? 'bg-[#D4A853] border-[#E5B85C]'
                    : 'bg-slate-800 border-white/15'
                }`}
              >
                <span
                  className={`inline-block h-4 w-4 transform rounded-full transition-transform ${
                    filterSwitches.riskManagementEnabled
                      ? 'translate-x-6 bg-[#0B0F17]'
                      : 'translate-x-1 bg-slate-300'
                  }`}
                />
              </button>
            </div>

            {/* 9. ATR Stop Loss */}
            <div className="flex items-center justify-between gap-3 p-3.5 rounded-md border border-white/10 bg-[#0B0F17]">
              <div className="min-w-0">
                <div className="text-xs font-semibold text-slate-100">
                  9. ATR Stop Loss
                </div>
                <p className="text-[11px] text-slate-400 mt-0.5">
                  When OFF: uses fixed {form.slPips ?? 15}p Manual SL distance.
                </p>
              </div>
              <button
                type="button"
                role="switch"
                aria-checked={filterSwitches.atrStopLossEnabled}
                aria-label="Toggle ATR Stop Loss"
                onClick={() =>
                  handleFilterSwitch('atrStopLossEnabled', !filterSwitches.atrStopLossEnabled)
                }
                className={`relative inline-flex h-6 w-11 shrink-0 items-center rounded-full border transition-colors ${
                  filterSwitches.atrStopLossEnabled
                    ? 'bg-[#D4A853] border-[#E5B85C]'
                    : 'bg-slate-800 border-white/15'
                }`}
              >
                <span
                  className={`inline-block h-4 w-4 transform rounded-full transition-transform ${
                    filterSwitches.atrStopLossEnabled
                      ? 'translate-x-6 bg-[#0B0F17]'
                      : 'translate-x-1 bg-slate-300'
                  }`}
                />
              </button>
            </div>
          </div>
        </div>

        {/* 3. Trading Sessions & 3-TP Trailing Rules */}
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          <div className="border border-white/8 bg-[#111722] rounded-lg p-5 space-y-4">
            <div className="border-b border-white/8 pb-3">
              <h2 className="text-sm font-semibold text-slate-100">
                3. All-Session Schedule &amp; Reference Windows (Lusaka / GMT+2)
              </h2>
              <p className="text-xs text-slate-400 mt-0.5">
                All open XM XAUUSD weekday sessions execute (Asian, London, New York &amp; Off-Peak). Windows below track per-session metrics only; closed weekends only.
              </p>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <label className="block text-xs">
                <span className="text-slate-400">Asian Start (Lusaka)</span>
                <input
                  type="time"
                  value={form.asianStart}
                  onChange={(e) => {
                    setFormDirty(true);
                    setForm({ ...form, asianStart: e.target.value });
                  }}
                  className="mt-1 w-full px-3 py-2 rounded bg-[#0B0F17] border border-white/12 text-slate-100 font-mono text-xs focus:outline-none focus:border-[#D4A853]"
                />
              </label>
              <label className="block text-xs">
                <span className="text-slate-400">Asian End (Lusaka)</span>
                <input
                  type="time"
                  value={form.asianEnd}
                  onChange={(e) => {
                    setFormDirty(true);
                    setForm({ ...form, asianEnd: e.target.value });
                  }}
                  className="mt-1 w-full px-3 py-2 rounded bg-[#0B0F17] border border-white/12 text-slate-100 font-mono text-xs focus:outline-none focus:border-[#D4A853]"
                />
              </label>
              <label className="block text-xs">
                <span className="text-slate-400">London Start (Lusaka)</span>
                <input
                  type="time"
                  value={form.londonStart}
                  onChange={(e) => {
                    setFormDirty(true);
                    setForm({ ...form, londonStart: e.target.value });
                  }}
                  className="mt-1 w-full px-3 py-2 rounded bg-[#0B0F17] border border-white/12 text-slate-100 font-mono text-xs focus:outline-none focus:border-[#D4A853]"
                />
              </label>
              <label className="block text-xs">
                <span className="text-slate-400">London End / Cutoff</span>
                <input
                  type="time"
                  value={form.londonEnd}
                  onChange={(e) => {
                    setFormDirty(true);
                    setForm({ ...form, londonEnd: e.target.value });
                  }}
                  className="mt-1 w-full px-3 py-2 rounded bg-[#0B0F17] border border-white/12 text-slate-100 font-mono text-xs focus:outline-none focus:border-[#D4A853]"
                />
              </label>
            </div>
          </div>

          <div className="border border-white/8 bg-[#111722] rounded-lg p-5 space-y-4">
            <div className="border-b border-white/8 pb-3">
              <h2 className="text-sm font-semibold text-[#E5B85C]">
                4. 2-TP Targets, Breakeven Trail &amp; Entry Slippage Guards
              </h2>
              <p className="text-xs text-slate-400 mt-0.5">
                TP1 = 1:1.5 (50% partial close + moves SL to Breakeven), TP2 = 1:2.5 (final exit). Never widens SL.
              </p>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <label className="block text-xs">
                <span className="text-slate-400">Min R:R Ratio</span>
                <input
                  type="number"
                  step="0.1"
                  min="1.0"
                  max="5.0"
                  value={emaPro.minRewardRisk}
                  onChange={(e) => handleEmaNumChange('minRewardRisk', e.target.value)}
                  className="mt-1 w-full px-3 py-2 rounded bg-[#0B0F17] border border-white/12 text-slate-100 font-mono text-xs focus:outline-none focus:border-[#D4A853]"
                />
              </label>
              <label className="block text-xs">
                <span className="text-slate-400">TP1 R:R (50% Partial + BE)</span>
                <input
                  type="number"
                  step="0.1"
                  min="0.5"
                  max="3.0"
                  value={emaPro.tp1Rr}
                  onChange={(e) => handleEmaNumChange('tp1Rr', e.target.value)}
                  className="mt-1 w-full px-3 py-2 rounded bg-[#0B0F17] border border-white/12 text-slate-100 font-mono text-xs focus:outline-none focus:border-[#D4A853]"
                />
              </label>
              <label className="block text-xs">
                <span className="text-slate-400">TP2 R:R (Final Exit)</span>
                <input
                  type="number"
                  step="0.1"
                  min="1.0"
                  max="5.0"
                  value={emaPro.tp2Rr}
                  onChange={(e) => handleEmaNumChange('tp2Rr', e.target.value)}
                  className="mt-1 w-full px-3 py-2 rounded bg-[#0B0F17] border border-white/12 text-slate-100 font-mono text-xs focus:outline-none focus:border-[#D4A853]"
                />
              </label>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
              <label className="block text-xs">
                <span className="text-slate-400">Commission ($/Lot)</span>
                <input
                  type="number"
                  step="0.5"
                  min="0"
                  max="50"
                  value={emaPro.commissionPerLot}
                  onChange={(e) => handleEmaNumChange('commissionPerLot', e.target.value)}
                  className="mt-1 w-full px-3 py-2 rounded bg-[#0B0F17] border border-white/12 text-slate-100 font-mono text-xs focus:outline-none focus:border-[#D4A853]"
                />
              </label>
              <label className="block text-xs">
                <span className="text-slate-400">Est. Slippage (Pts)</span>
                <input
                  type="number"
                  step="1"
                  min="0"
                  max="50"
                  value={emaPro.estimatedSlippagePoints}
                  onChange={(e) => handleEmaNumChange('estimatedSlippagePoints', e.target.value)}
                  className="mt-1 w-full px-3 py-2 rounded bg-[#0B0F17] border border-white/12 text-slate-100 font-mono text-xs focus:outline-none focus:border-[#D4A853]"
                />
              </label>
              <label className="block text-xs">
                <span className="text-slate-400">Signal Expiry (Min)</span>
                <input
                  type="number"
                  min="1"
                  max="60"
                  value={emaPro.signalExpiryMinutes}
                  onChange={(e) => handleEmaNumChange('signalExpiryMinutes', e.target.value)}
                  className="mt-1 w-full px-3 py-2 rounded bg-[#0B0F17] border border-white/12 text-slate-100 font-mono text-xs focus:outline-none focus:border-[#D4A853]"
                />
              </label>
              <label className="block text-xs">
                <span className="text-slate-400">Max Deviation (Pts)</span>
                <input
                  type="number"
                  min="1"
                  max="100"
                  value={emaPro.maxEntryDeviationPips}
                  onChange={(e) => handleEmaNumChange('maxEntryDeviationPips', e.target.value)}
                  className="mt-1 w-full px-3 py-2 rounded bg-[#0B0F17] border border-white/12 text-slate-100 font-mono text-xs focus:outline-none focus:border-[#D4A853]"
                />
              </label>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 pt-1">
              <label className="flex items-center justify-between gap-2 px-2.5 py-2 rounded bg-[#0B0F17] border border-white/12 text-[11px] text-slate-200 cursor-pointer">
                <span>Partial Profit (50% at TP1)</span>
                <input
                  type="checkbox"
                  checked={emaPro.partialProfitEnabled}
                  onChange={(e) => handleEmaField('partialProfitEnabled', e.target.checked)}
                  className="accent-[#D4A853]"
                />
              </label>
              <label className="flex items-center justify-between gap-2 px-2.5 py-2 rounded bg-[#0B0F17] border border-white/12 text-[11px] text-slate-200 cursor-pointer">
                <span>TP1 Hit → SL to Breakeven</span>
                <input
                  type="checkbox"
                  checked={emaPro.moveSlToTp1OnTp1}
                  onChange={(e) => handleEmaField('moveSlToTp1OnTp1', e.target.checked)}
                  className="accent-[#D4A853]"
                />
              </label>
            </div>
          </div>
        </div>

        {/* 5. Hard Risk Management & Daily Caps */}
        <div className="border border-white/8 bg-[#111722] rounded-lg p-5">
          <h2 className="text-sm font-semibold text-slate-100 pb-3 border-b border-white/8">
            5. Risk Management &amp; Hard Safety Guards
          </h2>
          <div className="mt-4 grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-6 gap-4">
            <label className="block text-xs">
              <span className="text-slate-400">Risk % / Trade</span>
              <input
                type="number"
                step="0.1"
                min="0.1"
                max="5"
                placeholder="0.5"
                value={form.riskPercent ?? 0.5}
                onChange={(e) => handleNumChange('riskPercent', e.target.value)}
                className="mt-1 w-full px-3 py-2 rounded bg-[#0B0F17] border border-white/12 text-slate-100 font-mono text-xs focus:outline-none focus:border-[#D4A853]"
              />
            </label>
            <label className="block text-xs">
              <span className="text-slate-400">Max Risk Cap %</span>
              <input
                type="number"
                step="0.1"
                min="0.1"
                max="5"
                placeholder="1.0"
                value={emaPro.maxRiskPercent}
                onChange={(e) => handleEmaNumChange('maxRiskPercent', e.target.value)}
                className="mt-1 w-full px-3 py-2 rounded bg-[#0B0F17] border border-white/12 text-slate-100 font-mono text-xs focus:outline-none focus:border-[#D4A853]"
              />
            </label>
            <label className="block text-xs">
              <span className="text-slate-400">Max Open Positions</span>
              <input
                type="number"
                step="1"
                min="1"
                max="10"
                placeholder="1"
                value={emaPro.maxSimultaneousPositions}
                onChange={(e) => handleEmaNumChange('maxSimultaneousPositions', e.target.value)}
                className="mt-1 w-full px-3 py-2 rounded bg-[#0B0F17] border border-white/12 text-slate-100 font-mono text-xs focus:outline-none focus:border-[#D4A853]"
              />
            </label>
            <label className="block text-xs">
              <span className="text-slate-400">Max Trades / Day</span>
              <input
                type="number"
                step="1"
                min="1"
                max="30"
                placeholder="10"
                value={form.maxTradesPerDay ?? 10}
                onChange={(e) => handleNumChange('maxTradesPerDay', e.target.value)}
                className="mt-1 w-full px-3 py-2 rounded bg-[#0B0F17] border border-white/12 text-slate-100 font-mono text-xs focus:outline-none focus:border-[#D4A853]"
              />
            </label>
            <label className="block text-xs">
              <span className="text-slate-400">Max / Session</span>
              <input
                type="number"
                step="1"
                min="1"
                max="20"
                placeholder="5"
                value={emaPro.maxTradesPerSession}
                onChange={(e) => handleEmaNumChange('maxTradesPerSession', e.target.value)}
                className="mt-1 w-full px-3 py-2 rounded bg-[#0B0F17] border border-white/12 text-slate-100 font-mono text-xs focus:outline-none focus:border-[#D4A853]"
              />
            </label>
            <label className="block text-xs">
              <span className="text-slate-400">Max Daily Loss %</span>
              <input
                type="number"
                step="0.5"
                min="0.5"
                max="25"
                placeholder="5"
                value={form.dailyGuardPct ?? 5}
                onChange={(e) => handleNumChange('dailyGuardPct', e.target.value)}
                className="mt-1 w-full px-3 py-2 rounded bg-[#0B0F17] border border-white/12 text-slate-100 font-mono text-xs focus:outline-none focus:border-[#D4A853]"
              />
            </label>

            <label className="block text-xs">
              <span className="text-slate-400">Pause Consecutive Losses</span>
              <input
                type="number"
                step="1"
                min="1"
                max="10"
                placeholder="3"
                value={form.maxConsecutiveLosses ?? 3}
                onChange={(e) => handleNumChange('maxConsecutiveLosses', e.target.value)}
                className="mt-1 w-full px-3 py-2 rounded bg-[#0B0F17] border border-white/12 text-slate-100 font-mono text-xs focus:outline-none focus:border-[#D4A853]"
              />
            </label>
            <label className="block text-xs">
              <span className="text-slate-400">Max Auto Lot Cap</span>
              <input
                type="number"
                step="0.01"
                min="0.01"
                max="50.0"
                value={form.maxAutoLotCap ?? 0.5}
                onChange={(e) => handleNumChange('maxAutoLotCap', e.target.value)}
                className="mt-1 w-full px-3 py-2 rounded bg-[#0B0F17] border border-white/12 text-slate-100 font-mono text-xs focus:outline-none focus:border-[#D4A853]"
              />
            </label>
            <label className="block text-xs">
              <span className="text-slate-400">USD News Window (±m)</span>
              <input
                type="number"
                step="5"
                min="0"
                value={form.newsClearanceMins ?? 60}
                onChange={(e) => handleNumChange('newsClearanceMins', e.target.value)}
                className="mt-1 w-full px-3 py-2 rounded bg-[#0B0F17] border border-white/12 text-slate-100 font-mono text-xs focus:outline-none focus:border-[#D4A853]"
              />
            </label>
            <label className="block text-xs">
              <span className="text-slate-400">Manual SL Buffer (Pips)</span>
              <input
                type="number"
                step="1"
                min="5"
                max="100"
                value={form.slPips ?? 15}
                onChange={(e) => handleNumChange('slPips', e.target.value)}
                className="mt-1 w-full px-3 py-2 rounded bg-[#0B0F17] border border-white/12 text-slate-100 font-mono text-xs focus:outline-none focus:border-[#D4A853]"
              />
            </label>
            <label className="block text-xs">
              <span className="text-slate-400">Manual Max SL Cap (Pips)</span>
              <input
                type="number"
                step="1"
                min="15"
                max="150"
                value={form.maxSlPips ?? 25}
                onChange={(e) => handleNumChange('maxSlPips', e.target.value)}
                className="mt-1 w-full px-3 py-2 rounded bg-[#0B0F17] border border-white/12 text-slate-100 font-mono text-xs focus:outline-none focus:border-[#D4A853]"
              />
            </label>
            <div className="flex items-end">
              <label
                className={`w-full flex items-center justify-between gap-2 px-3 py-2 rounded bg-[#0B0F17] border border-white/12 text-xs ${
                  snapshot.bot?.isWeekend
                    ? 'text-slate-500 cursor-not-allowed'
                    : 'text-slate-200 cursor-pointer'
                }`}
              >
                <span>{snapshot.bot?.isWeekend ? 'AUTO (Closed)' : 'Auto-Log Signals'}</span>
                <input
                  type="checkbox"
                  disabled={Boolean(snapshot.bot?.isWeekend)}
                  checked={Boolean(form.autoLogSignals && !snapshot.bot?.isWeekend)}
                  onChange={(e) => {
                    setFormDirty(true);
                    setForm({ ...form, autoLogSignals: e.target.checked });
                  }}
                  className="accent-[#D4A853] disabled:opacity-40"
                />
              </label>
            </div>
          </div>

          <div className="mt-4 pt-4 border-t border-white/8 flex flex-wrap items-center justify-between gap-3">
            <div>
              <div className="text-xs font-semibold text-slate-100">
                Gemini AI Trade Confirmation Gate (Threshold {emaPro.aiConfidenceThreshold}%)
              </div>
              <div className="text-[11px] text-slate-400 mt-0.5">
                Independent AI gate audits all EMA, Stochastic, SMC, volatility, timeframe/news, and R:R conditions before approval. Never overrides hard risk limits.
              </div>
            </div>
            <label className="inline-flex items-center gap-2.5 px-3.5 py-2 rounded bg-[#0B0F17] border border-white/12 text-xs text-slate-100 cursor-pointer shrink-0">
              <span>{form.aiApproverEnabled !== false ? 'Enabled (Live Only)' : 'Disabled'}</span>
              <input
                type="checkbox"
                checked={form.aiApproverEnabled !== false}
                onChange={(e) => handleFilterSwitch('geminiGateEnabled', e.target.checked)}
                className="accent-[#D4A853]"
              />
            </label>
          </div>
        </div>

        {/* 6. Telegram Push Notifications */}
        <div className="border border-white/8 bg-[#111722] rounded-lg p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3 pb-3 border-b border-white/8">
            <div className="flex items-center gap-2">
              <Bell className="w-4 h-4 text-[#D4A853]" />
              <div>
                <h2 className="text-sm font-semibold text-slate-100">
                  6. Telegram Push Notifications
                </h2>
                <p className="text-xs text-slate-400 mt-0.5">
                  Push real-time trade alerts directly to your connected Telegram account (Saved Messages).
                </p>
              </div>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <span
                className={`px-2 py-1 rounded border text-[11px] font-mono ${
                  telegramStatus === 'LISTENING' || telegramStatus === 'CONNECTED'
                    ? 'border-emerald-500/30 bg-emerald-500/10 text-emerald-300'
                    : telegramSessionReady
                      ? 'border-amber-500/30 bg-amber-500/10 text-amber-200'
                      : 'border-white/12 bg-[#0B0F17] text-slate-400'
                }`}
              >
                Telegram: {telegramStatus}
              </span>
              <button
                type="button"
                onClick={handleSendTestTelegramPush}
                disabled={isTestingTelegramPush}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded border border-white/15 bg-[#0E131D] text-xs font-medium text-slate-200 hover:text-white hover:border-[#D4A853]/50 disabled:opacity-50 transition-colors"
              >
                <Send className="w-3.5 h-3.5 text-[#D4A853]" />
                {isTestingTelegramPush ? 'Sending...' : 'Send Test Alert'}
              </button>
            </div>
          </div>

          {telegramTestResult && (
            <div
              className={`px-3 py-2 rounded border text-xs ${
                telegramTestResult.ok
                  ? 'border-emerald-500/30 bg-emerald-500/10 text-emerald-300'
                  : 'border-red-500/30 bg-red-500/10 text-red-300'
              }`}
            >
              {telegramTestResult.text}
            </div>
          )}

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div className="flex items-center justify-between gap-4 p-4 rounded-md border border-white/10 bg-[#0B0F17]">
              <div className="min-w-0">
                <div className="text-xs font-semibold text-slate-100">
                  Trade Execution Alerts
                </div>
                <p className="text-[11px] text-slate-400 mt-1">
                  Send a Telegram push notification whenever a BUY/SELL trade opens (Auto EMA, Telegram signal auto-trade, or Manual execution).
                </p>
              </div>
              <button
                type="button"
                role="switch"
                aria-checked={emaPro.telegramNotifyExecutions}
                aria-label="Toggle Telegram Trade Execution Alerts"
                onClick={() =>
                  handleEmaField('telegramNotifyExecutions', !emaPro.telegramNotifyExecutions)
                }
                className={`relative inline-flex h-6 w-11 shrink-0 items-center rounded-full border transition-colors focus:outline-none focus:ring-2 focus:ring-[#D4A853]/50 ${
                  emaPro.telegramNotifyExecutions
                    ? 'bg-[#D4A853] border-[#E5B85C]'
                    : 'bg-slate-800 border-white/15'
                }`}
              >
                <span
                  className={`inline-block h-4 w-4 transform rounded-full transition-transform ${
                    emaPro.telegramNotifyExecutions
                      ? 'translate-x-6 bg-[#0B0F17]'
                      : 'translate-x-1 bg-slate-300'
                  }`}
                />
              </button>
            </div>

            <div className="flex items-center justify-between gap-4 p-4 rounded-md border border-white/10 bg-[#0B0F17]">
              <div className="min-w-0">
                <div className="text-xs font-semibold text-slate-100">
                  TP &amp; SL Hit Alerts
                </div>
                <p className="text-[11px] text-slate-400 mt-1">
                  Send a Telegram push notification when TP1, TP2/Final TP, Breakeven, or Stop Loss triggers, including realized P&amp;L and updated balance.
                </p>
              </div>
              <button
                type="button"
                role="switch"
                aria-checked={emaPro.telegramNotifyTpSl}
                aria-label="Toggle Telegram TP and SL Hit Alerts"
                onClick={() =>
                  handleEmaField('telegramNotifyTpSl', !emaPro.telegramNotifyTpSl)
                }
                className={`relative inline-flex h-6 w-11 shrink-0 items-center rounded-full border transition-colors focus:outline-none focus:ring-2 focus:ring-[#D4A853]/50 ${
                  emaPro.telegramNotifyTpSl
                    ? 'bg-[#D4A853] border-[#E5B85C]'
                    : 'bg-slate-800 border-white/15'
                }`}
              >
                <span
                  className={`inline-block h-4 w-4 transform rounded-full transition-transform ${
                    emaPro.telegramNotifyTpSl
                      ? 'translate-x-6 bg-[#0B0F17]'
                      : 'translate-x-1 bg-slate-300'
                  }`}
                />
              </button>
            </div>
          </div>

          {(saveError || savedNotice) && (
            <div
              role={saveError ? 'alert' : 'status'}
              className={`px-3.5 py-2.5 rounded border text-xs ${
                saveError
                  ? 'border-red-500/35 bg-red-950/30 text-red-200'
                  : 'border-emerald-500/30 bg-emerald-500/10 text-emerald-300'
              }`}
            >
              {saveError || savedNotice}
            </div>
          )}

          <div className="flex flex-wrap items-center justify-between gap-3 pt-4 border-t border-white/8">
            <p className="text-[11px] text-slate-400">
              Click &quot;Save Strategy Settings&quot; to apply changes live.
            </p>
            <div className="flex flex-wrap items-center gap-3">
              <button
                type="button"
                onClick={handleResetDefaults}
                disabled={isSavingSettings}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium rounded-md border border-white/15 bg-[#0E131D] text-slate-300 hover:text-white transition-colors"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                Reset Defaults
              </button>
              <button
                type="submit"
                disabled={isSavingSettings}
                className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold rounded-md bg-[#D4A853] text-[#0B0F17] hover:bg-[#E0B866] disabled:opacity-50 transition-colors"
              >
                <Save className="w-3.5 h-3.5" />
                {isSavingSettings ? 'Saving...' : 'Save Strategy Settings'}
              </button>
            </div>
          </div>
        </div>
      </form>

      {/* USD High-Impact News Calendar + D1 PDH / PDL Calibration */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <div className="border border-white/8 bg-[#111722] rounded-lg p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-white/8 pb-3">
            <div className="flex items-center gap-2">
              <CalendarClock className="w-4 h-4 text-[#D4A853]" />
              <div>
                <h2 className="text-sm font-semibold text-slate-100">
                  High-Impact USD News Filter (±{form.newsClearanceMins}m Before &amp; After)
                </h2>
                <p className="text-xs text-slate-400">
                  Manual / configured USD economic event blackout windows (CPI, NFP, FOMC, Rate, GDP, Retail, PPI).
                </p>
              </div>
            </div>
            <span
              className={`px-2 py-0.5 rounded border text-[10px] font-mono ${
                enabledNewsCount > 0
                  ? 'border-emerald-500/30 bg-emerald-500/10 text-emerald-300'
                  : 'border-amber-500/35 bg-amber-500/10 text-amber-200'
              }`}
            >
              {enabledNewsCount > 0 ? `${enabledNewsCount} ACTIVE` : 'NEWS_DATA_UNAVAILABLE'}
            </span>
          </div>

          <div className="flex flex-wrap gap-2">
            <input
              type="text"
              placeholder="e.g. US CPI / NFP / FOMC / PPI"
              value={newNewsTitle}
              onChange={(e) => setNewNewsTitle(e.target.value)}
              className="flex-1 min-w-[160px] px-3 py-2 rounded bg-[#0B0F17] border border-white/12 text-xs text-slate-100 focus:outline-none focus:border-[#D4A853]"
            />
            <input
              type="time"
              value={newNewsTime}
              onChange={(e) => setNewNewsTime(e.target.value)}
              className="px-3 py-2 rounded bg-[#0B0F17] border border-white/12 text-xs font-mono text-slate-100 focus:outline-none focus:border-[#D4A853]"
            />
            <select
              value={newNewsImpact}
              onChange={(e) => setNewNewsImpact(e.target.value as 'HIGH' | 'MEDIUM')}
              className="px-3 py-2 rounded bg-[#0B0F17] border border-white/12 text-xs text-slate-100 focus:outline-none focus:border-[#D4A853]"
            >
              <option value="HIGH">HIGH (Red Folder)</option>
              <option value="MEDIUM">MEDIUM</option>
            </select>
            <button
              type="button"
              onClick={handleAddNewsEvent}
              className="inline-flex items-center gap-1 px-3 py-2 rounded bg-white/10 hover:bg-white/15 text-xs font-medium text-slate-100 transition-colors"
            >
              <Plus className="w-3.5 h-3.5" />
              Add
            </button>
          </div>

          <div className="space-y-2 max-h-[240px] overflow-y-auto">
            {form.newsEvents.length === 0 ? (
              <p className="text-xs text-amber-200/80 font-mono py-3">
                NEWS_DATA_UNAVAILABLE — No live economic calendar feed wired. Add USD events above and click Save Strategy Settings.
              </p>
            ) : (
              form.newsEvents.map((ev) => (
                <div
                  key={ev.id}
                  className="flex items-center justify-between gap-3 px-3 py-2 rounded border border-white/8 bg-[#0B0F17]"
                >
                  <label className="flex items-center gap-2.5 min-w-0 flex-1 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={ev.enabled}
                      onChange={() => handleToggleNews(ev.id)}
                      className="accent-[#D4A853]"
                    />
                    <span className="font-mono text-xs text-[#E5B85C] shrink-0">
                      {ev.timeLusaka}
                    </span>
                    <span className="text-xs text-slate-200 truncate">
                      {ev.title}
                    </span>
                  </label>
                  <div className="flex items-center gap-2 shrink-0">
                    <span
                      className={`px-1.5 py-0.5 rounded border text-[10px] font-mono ${
                        ev.impact === 'HIGH'
                          ? 'border-red-500/30 bg-red-500/10 text-red-300'
                          : 'border-amber-500/30 bg-amber-500/10 text-amber-300'
                      }`}
                    >
                      {ev.impact}
                    </span>
                    <button
                      type="button"
                      aria-label="Delete news event"
                      onClick={() => handleDeleteNews(ev.id)}
                      className="p-1 text-slate-500 hover:text-red-400"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              ))
            )}
          </div>
          <p className="text-[11px] text-slate-500">
            Click &quot;Save Strategy Settings&quot; above after adding or toggling news events so the live evaluator updates immediately.
          </p>
        </div>

        {/* Manual D1 PDH / PDL Level Calibration (Liquidity Reference) */}
        <div className="border border-white/8 bg-[#111722] rounded-lg p-5 space-y-4">
          <div className="flex items-center gap-2 border-b border-white/8 pb-3">
            <Crosshair className="w-4 h-4 text-[#D4A853]" />
            <div>
              <h2 className="text-sm font-semibold text-slate-100">
                Daily D1 Level Calibration (PDH &amp; PDL — Liquidity Reference)
              </h2>
              <p className="text-xs text-slate-400">
                Auto-derived from OANDA/TickerAll D1 candles when available, or set Previous Day High &amp; Low manually here.
              </p>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <label className="block text-xs">
              <span className="text-slate-400">PDH — Prev Day High ($)</span>
              <input
                type="number"
                step="0.01"
                placeholder="e.g. 3892.50"
                value={pdhInput}
                onChange={(e) => {
                  setLevelsDirty(true);
                  setPdhInput(e.target.value);
                }}
                className="mt-1 w-full px-3 py-2 rounded bg-[#0B0F17] border border-white/12 text-slate-100 font-mono text-xs focus:outline-none focus:border-[#D4A853]"
              />
            </label>
            <label className="block text-xs">
              <span className="text-slate-400">PDL — Prev Day Low ($)</span>
              <input
                type="number"
                step="0.01"
                placeholder="e.g. 3864.20"
                value={pdlInput}
                onChange={(e) => {
                  setLevelsDirty(true);
                  setPdlInput(e.target.value);
                }}
                className="mt-1 w-full px-3 py-2 rounded bg-[#0B0F17] border border-white/12 text-slate-100 font-mono text-xs focus:outline-none focus:border-[#D4A853]"
              />
            </label>
            <label className="block text-xs">
              <span className="text-slate-400">Prev D1 Date</span>
              <input
                type="text"
                placeholder="YYYY-MM-DD"
                value={prevDayDateInput}
                onChange={(e) => {
                  setLevelsDirty(true);
                  setPrevDayDateInput(e.target.value);
                }}
                className="mt-1 w-full px-3 py-2 rounded bg-[#0B0F17] border border-white/12 text-slate-100 font-mono text-xs focus:outline-none focus:border-[#D4A853]"
              />
            </label>
          </div>

          <div className="flex flex-wrap items-center justify-end gap-3 pt-2">
            <button
              type="button"
              onClick={handleResetLevels}
              disabled={isSavingLevels}
              className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium rounded-md border border-white/15 bg-[#0E131D] text-slate-300 hover:text-white transition-colors"
            >
              Auto-Derive D1
            </button>
            <button
              type="button"
              onClick={handleApplyLevels}
              disabled={isSavingLevels}
              className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold rounded-md bg-[#D4A853] text-[#0B0F17] hover:bg-[#E0B866] disabled:opacity-50 transition-colors"
            >
              Apply PDH / PDL
            </button>
          </div>
        </div>
      </div>

      {/* Settings Audit Trail */}
      <section className="border border-white/8 bg-[#111722] rounded-lg p-5 space-y-3">
        <div className="flex items-center gap-2 border-b border-white/8 pb-3">
          <History className="w-4 h-4 text-[#D4A853]" />
          <h2 className="text-sm font-semibold text-slate-100">
            Settings &amp; Control Audit Log ({auditLogs.length})
          </h2>
        </div>
        {auditLogs.length === 0 ? (
          <p className="text-xs text-slate-500 font-mono">
            No settings revisions recorded yet.
          </p>
        ) : (
          <div className="space-y-1.5 max-h-[220px] overflow-y-auto">
            {auditLogs.slice(0, 20).map((log) => (
              <div
                key={log.id}
                className="px-3 py-2 rounded border border-white/6 bg-[#0B0F17] flex flex-wrap items-center justify-between gap-2 text-xs font-mono"
              >
                <div className="flex items-center gap-2 min-w-0">
                  <span className="px-1.5 py-0.5 rounded bg-[#D4A853]/15 text-[#E5B85C] text-[10px]">
                    v{log.version}
                  </span>
                  <span className="text-slate-100 font-semibold">{log.action}</span>
                  <span className="text-slate-400 truncate">{log.detail}</span>
                </div>
                <span className="text-[11px] text-slate-500 shrink-0">
                  {log.actor} · {new Date(log.timestamp).toLocaleString()}
                </span>
              </div>
            ))}
          </div>
        )}
      </section>
    </div>
  );
}
