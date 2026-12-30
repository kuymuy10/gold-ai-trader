import type {
  CentralSignalRecord,
  ScheduledPerformanceReport,
  ScheduledReportPeriod,
  StrategyMode,
} from '../src/types/connectivity.ts';
import { getLusakaClock, round2 } from '../src/utils/strategyEngine.ts';
import {
  computeModePerformanceSummary,
  getSignalAchievedRr,
  getSignalPlannedRr,
} from './centralSignalEngine.ts';
import { publishTelegramTextMessage } from './telegramChannelPublisher.ts';

/**
 * Helper to format a YYYY-MM-DD date string shifted by `deltaDays` purely in calendar space.
 */
export function addCalendarDays(dateStr: string, deltaDays: number): string {
  const [y, m, d] = dateStr.split('-').map(Number);
  const dt = new Date(Date.UTC(y, (m || 1) - 1, (d || 1) + deltaDays));
  const yy = dt.getUTCFullYear();
  const mm = String(dt.getUTCMonth() + 1).padStart(2, '0');
  const dd = String(dt.getUTCDate()).padStart(2, '0');
  return `${yy}-${mm}-${dd}`;
}

export function getMonthLabel(year: number, monthIndex0: number): string {
  const dt = new Date(Date.UTC(year, monthIndex0, 1));
  return dt.toLocaleString('en-US', { month: 'long', year: 'numeric', timeZone: 'UTC' });
}

export function getPreviousWeekRangeLusaka(dateLusaka: string): {
  startDate: string;
  endDate: string;
  periodKey: string;
  periodLabel: string;
} {
  const [y, m, d] = dateLusaka.split('-').map(Number);
  const utc = new Date(Date.UTC(y, (m || 1) - 1, d || 1));
  // 0=Sun, 1=Mon, ..., 6=Sat -> days since Monday of current week
  const dow = utc.getUTCDay();
  const daysSinceMonday = dow === 0 ? 6 : dow - 1;
  const endDate = addCalendarDays(dateLusaka, -daysSinceMonday - 1); // previous Sunday
  const startDate = addCalendarDays(endDate, -6); // previous Monday
  return {
    startDate,
    endDate,
    periodKey: `WEEKLY:${startDate}_${endDate}`,
    periodLabel: `${startDate} to ${endDate}`,
  };
}

export function getMonthRange(year: number, monthIndex0: number): {
  startDate: string;
  endDate: string;
  periodKey: string;
  periodLabel: string;
} {
  const start = new Date(Date.UTC(year, monthIndex0, 1));
  const end = new Date(Date.UTC(year, monthIndex0 + 1, 0));
  const yy = start.getUTCFullYear();
  const mm = String(start.getUTCMonth() + 1).padStart(2, '0');
  const ddEnd = String(end.getUTCDate()).padStart(2, '0');
  return {
    startDate: `${yy}-${mm}-01`,
    endDate: `${yy}-${mm}-${ddEnd}`,
    periodKey: `MONTHLY:${yy}-${mm}`,
    periodLabel: getMonthLabel(yy, start.getUTCMonth()),
  };
}

export function getPreviousMonthRangeLusaka(dateLusaka: string): {
  startDate: string;
  endDate: string;
  periodKey: string;
  periodLabel: string;
  prevYear: number;
  prevMonth0: number;
} {
  const [y, m] = dateLusaka.split('-').map(Number);
  const prevMonthDate = new Date(Date.UTC(y, (m || 1) - 2, 1));
  const prevYear = prevMonthDate.getUTCFullYear();
  const prevMonth0 = prevMonthDate.getUTCMonth();
  const r = getMonthRange(prevYear, prevMonth0);
  return { ...r, prevYear, prevMonth0 };
}

function getSignalLusakaDate(sig: CentralSignalRecord): string {
  if (sig.lusakaDate && /^\d{4}-\d{2}-\d{2}$/.test(sig.lusakaDate)) {
    return sig.lusakaDate;
  }
  const ms = Date.parse(sig.generatedAt);
  return getLusakaClock(Number.isFinite(ms) ? ms : Date.now()).dateLusaka;
}

export function buildScheduledReport(params: {
  period: ScheduledReportPeriod;
  signals: CentralSignalRecord[];
  startDateLusaka: string;
  endDateLusaka: string;
  periodKey: string;
  periodLabel: string;
  previousMonthRange?: { startDate: string; endDate: string; periodLabel: string } | null;
  nowMs?: number;
}): ScheduledPerformanceReport {
  const nowMs = params.nowMs ?? Date.now();
  const clk = getLusakaClock(nowMs);
  const nowIso = new Date(nowMs).toISOString();

  const matching = params.signals.filter((s) => {
    if (!s.published) return false;
    if (s.direction !== 'BUY' && s.direction !== 'SELL') return false;
    const d = getSignalLusakaDate(s);
    return d >= params.startDateLusaka && d <= params.endDateLusaka;
  });

  const strict = computeModePerformanceSummary(matching, 'STRICT');
  const balanced = computeModePerformanceSummary(matching, 'BALANCED');
  const easy = computeModePerformanceSummary(matching, 'EASY');

  const totalSignals = matching.length;
  const winningSignals = strict.winningSignals + balanced.winningSignals + easy.winningSignals;
  const losingSignals = strict.losingSignals + balanced.losingSignals + easy.losingSignals;
  const breakevenSignals = strict.breakevenSignals + balanced.breakevenSignals + easy.breakevenSignals;
  const pendingSignals = strict.pendingSignals + balanced.pendingSignals + easy.pendingSignals;
  const expiredSignals = strict.expiredSignals + balanced.expiredSignals + easy.expiredSignals;
  const cancelledSignals = strict.cancelledSignals + balanced.cancelledSignals + easy.cancelledSignals;
  const tp1Hits = strict.tp1Hits + balanced.tp1Hits + easy.tp1Hits;
  const tp2Hits = strict.tp2Hits + balanced.tp2Hits + easy.tp2Hits;
  const tp3Hits = strict.tp3Hits + balanced.tp3Hits + easy.tp3Hits;
  const slHits = strict.slHits + balanced.slHits + easy.slHits;

  const completedSignals = winningSignals + losingSignals + breakevenSignals;
  const decisive = winningSignals + losingSignals;
  const winRatePct = completedSignals > 0 ? round2((winningSignals / completedSignals) * 100) : 0;
  const decisiveWinRatePct = decisive > 0 ? round2((winningSignals / decisive) * 100) : 0;

  const plannedRrs: number[] = [];
  const achievedRrs: number[] = [];
  const realizedRrs: number[] = [];
  for (const s of matching) {
    const pRr = getSignalPlannedRr(s);
    if (pRr !== null) plannedRrs.push(pRr);
    const closed =
      s.closedOutcome === 'BREAKEVEN' ||
      s.closedOutcome === 'LOSS_SL' ||
      s.closedOutcome === 'WIN_TP1' ||
      s.closedOutcome === 'WIN_TP2' ||
      s.closedOutcome === 'WIN_TP3' ||
      s.status === 'STOP_LOSS_HIT' ||
      Boolean(s.tp1HitAt || s.tp2HitAt || s.tp3HitAt);
    if (closed) {
      const a = getSignalAchievedRr(s);
      if (a.achieved !== null) achievedRrs.push(a.achieved);
      if (a.realized !== null) realizedRrs.push(a.realized);
    }
  }
  const avg = (arr: number[]) => (arr.length > 0 ? round2(arr.reduce((x, y) => x + y, 0) / arr.length) : 0);
  const pctHit = (count: number) => (completedSignals > 0 ? round2((count / completedSignals) * 100) : 0);
  const averagePlannedRr = avg(plannedRrs);
  const averageAchievedRr = avg(achievedRrs);
  const averageRealizedRr = avg(realizedRrs);
  const tp1HitPct = pctHit(tp1Hits);
  const tp2HitPct = pctHit(tp2Hits);
  const tp3HitPct = pctHit(tp3Hits);

  let previousMonthComparison: ScheduledPerformanceReport['previousMonthComparison'] = null;
  if (params.period === 'MONTHLY' && params.previousMonthRange) {
    const prevRows = params.signals.filter((s) => {
      if (!s.published || (s.direction !== 'BUY' && s.direction !== 'SELL')) return false;
      const d = getSignalLusakaDate(s);
      return d >= params.previousMonthRange!.startDate && d <= params.previousMonthRange!.endDate;
    });
    const ps = computeModePerformanceSummary(prevRows, 'STRICT');
    const pb = computeModePerformanceSummary(prevRows, 'BALANCED');
    const pe = computeModePerformanceSummary(prevRows, 'EASY');
    const prevWins = ps.winningSignals + pb.winningSignals + pe.winningSignals;
    const prevCompleted = ps.completedSignals + pb.completedSignals + pe.completedSignals;
    const prevWinRate = prevCompleted > 0 ? round2((prevWins / prevCompleted) * 100) : 0;
    previousMonthComparison = {
      previousPeriodLabel: params.previousMonthRange.periodLabel,
      previousCompletedSignals: prevCompleted,
      previousWinRatePct: prevWinRate,
      winRateDeltaPct: round2(winRatePct - prevWinRate),
      totalSignalsDelta: totalSignals - prevRows.length,
    };
  }

  return {
    id: `rpt-${params.period.toLowerCase()}-${nowMs}-${Math.random().toString(36).slice(2, 7)}`,
    period: params.period,
    periodKey: params.periodKey,
    periodLabel: params.periodLabel,
    startDateLusaka: params.startDateLusaka,
    endDateLusaka: params.endDateLusaka,
    generatedAtUtc: nowIso,
    generatedAtLusaka: `${clk.dateLusaka} ${clk.timeLusaka} CAT`,
    totalSignals,
    completedSignals,
    winningSignals,
    losingSignals,
    breakevenSignals,
    pendingSignals,
    expiredSignals,
    cancelledSignals,
    tp1Hits,
    tp2Hits,
    tp3Hits,
    slHits,
    tp1HitPct,
    tp2HitPct,
    tp3HitPct,
    averagePlannedRr,
    averageAchievedRr,
    averageRealizedRr,
    winRatePct,
    decisiveWinRatePct,
    byMode: {
      STRICT: strict,
      BALANCED: balanced,
      EASY: easy,
    },
    previousMonthComparison,
    contributingSignalIds: matching.map((s) => s.id),
    telegramSent: false,
    telegramMessageId: null,
    telegramSentAt: null,
    telegramError: null,
  };
}

function fmtModeRate(m: { completedSignals: number; winRatePct: number; winningSignals: number; losingSignals: number }): string {
  if (m.completedSignals === 0) return '0.0% (0W / 0L)';
  return `${m.winRatePct.toFixed(1)}% (${m.winningSignals}W / ${m.losingSignals}L)`;
}

export function formatTelegramPerformanceReport(report: ScheduledPerformanceReport): string {
  const header =
    report.period === 'DAILY'
      ? 'DAILY PERFORMANCE REPORT'
      : report.period === 'WEEKLY'
        ? 'WEEKLY PERFORMANCE REPORT'
        : 'MONTHLY PERFORMANCE REPORT';

  const dateLine =
    report.period === 'DAILY'
      ? `DATE: ${report.startDateLusaka}`
      : report.period === 'WEEKLY'
        ? `PERIOD: ${report.startDateLusaka} to ${report.endDateLusaka}`
        : `MONTH: ${report.periodLabel}`;

  const lines = [
    'GOLD AI TRADER',
    '',
    header,
    '',
    dateLine,
    '',
    `TOTAL SIGNALS: ${report.totalSignals}`,
    '',
    `COMPLETED SIGNALS: ${report.completedSignals}`,
    '',
    `WINNING SIGNALS: ${report.winningSignals}`,
    '',
    `LOSING SIGNALS: ${report.losingSignals}`,
    '',
    `BREAKEVEN SIGNALS: ${report.breakevenSignals}`,
    '',
    `WIN RATE: ${report.winRatePct.toFixed(1)}%`,
  ];

  if (report.breakevenSignals > 0) {
    lines.push(`DECISIVE WIN RATE: ${report.decisiveWinRatePct.toFixed(1)}%`);
  }

  lines.push(
    '',
    `TP1 HITS: ${report.tp1Hits} (${(report.tp1HitPct ?? 0).toFixed(1)}%)`,
    '',
    `TP2 HITS: ${report.tp2Hits} (${(report.tp2HitPct ?? 0).toFixed(1)}%)`,
    '',
    `TP3 HITS: ${report.tp3Hits} (${(report.tp3HitPct ?? 0).toFixed(1)}%)`,
    '',
    `SL HITS: ${report.slHits}`,
    '',
    `AVG PLANNED RR: ${(report.averagePlannedRr ?? 0) > 0 ? `1:${(report.averagePlannedRr ?? 0).toFixed(2)}` : '—'}`,
    `AVG ACHIEVED RR: ${report.completedSignals > 0 ? `${(report.averageAchievedRr ?? 0) >= 0 ? '+' : ''}${(report.averageAchievedRr ?? 0).toFixed(2)}R` : '—'}`,
    `AVG REALIZED RR: ${report.completedSignals > 0 ? `${(report.averageRealizedRr ?? 0) >= 0 ? '+' : ''}${(report.averageRealizedRr ?? 0).toFixed(2)}R` : '—'}`,
    '',
    `PENDING SIGNALS: ${report.pendingSignals}`,
    '',
    'MODE PERFORMANCE:',
    '',
    `STRICT: ${fmtModeRate(report.byMode.STRICT)}`,
    '',
    `BALANCED: ${fmtModeRate(report.byMode.BALANCED)}`,
    '',
    `EASY: ${fmtModeRate(report.byMode.EASY)}`
  );

  if (report.period === 'MONTHLY' && report.previousMonthComparison) {
    const cmp = report.previousMonthComparison;
    const sign = cmp.winRateDeltaPct >= 0 ? '+' : '';
    const sigSign = cmp.totalSignalsDelta >= 0 ? '+' : '';
    lines.push(
      '',
      `PREVIOUS MONTH (${cmp.previousPeriodLabel}):`,
      `WIN RATE: ${cmp.previousWinRatePct.toFixed(1)}% (${sign}${cmp.winRateDeltaPct.toFixed(1)}%)`,
      `SIGNAL CHANGE: ${sigSign}${cmp.totalSignalsDelta}`
    );
  }

  return lines.join('\n');
}

export function buildLivePeriodSnapshots(
  signals: CentralSignalRecord[],
  nowMs = Date.now()
): {
  daily: ScheduledPerformanceReport;
  weekly: ScheduledPerformanceReport;
  monthly: ScheduledPerformanceReport;
} {
  const clk = getLusakaClock(nowMs);
  const [y, m, d] = clk.dateLusaka.split('-').map(Number);
  const utc = new Date(Date.UTC(y, (m || 1) - 1, d || 1));
  const dow = utc.getUTCDay();
  const daysSinceMonday = dow === 0 ? 6 : dow - 1;
  const weekStart = addCalendarDays(clk.dateLusaka, -daysSinceMonday);

  const curMonth = getMonthRange(y, (m || 1) - 1);
  const prevMonth = getPreviousMonthRangeLusaka(clk.dateLusaka);

  return {
    daily: buildScheduledReport({
      period: 'DAILY',
      signals,
      startDateLusaka: clk.dateLusaka,
      endDateLusaka: clk.dateLusaka,
      periodKey: `DAILY:${clk.dateLusaka}`,
      periodLabel: clk.dateLusaka,
      nowMs,
    }),
    weekly: buildScheduledReport({
      period: 'WEEKLY',
      signals,
      startDateLusaka: weekStart,
      endDateLusaka: clk.dateLusaka,
      periodKey: `WEEKLY_LIVE:${weekStart}_${clk.dateLusaka}`,
      periodLabel: `${weekStart} to ${clk.dateLusaka}`,
      nowMs,
    }),
    monthly: buildScheduledReport({
      period: 'MONTHLY',
      signals,
      startDateLusaka: curMonth.startDate,
      endDateLusaka: clk.dateLusaka,
      periodKey: `MONTHLY_LIVE:${curMonth.startDate.slice(0, 7)}`,
      periodLabel: curMonth.periodLabel,
      previousMonthRange: {
        startDate: prevMonth.startDate,
        endDate: prevMonth.endDate,
        periodLabel: prevMonth.periodLabel,
      },
      nowMs,
    }),
  };
}

/**
 * Automated, duplicate-preventing backend scheduler running strictly in Africa/Lusaka (UTC+2).
 * - DAILY report: 23:55 CAT every day
 * - WEEKLY report: Monday 08:00 CAT (previous Mon-Sun)
 * - MONTHLY report: 1st of month 08:00 CAT (previous calendar month + MoM comparison)
 */
export async function checkAndRunScheduledReports(params: {
  signals: CentralSignalRecord[];
  reports: ScheduledPerformanceReport[];
  nowMs?: number;
  sendTelegram?: (text: string) => Promise<{ ok: boolean; messageId: string | null; error: string | null }>;
}): Promise<{ generated: ScheduledPerformanceReport[]; changed: boolean }> {
  const nowMs = params.nowMs ?? Date.now();
  const clk = getLusakaClock(nowMs);
  const [y, m, d] = clk.dateLusaka.split('-').map(Number);
  const dayOfMonth = d || 1;
  const sender =
    params.sendTelegram ??
    (async (text: string) => {
      const r = await publishTelegramTextMessage({ text });
      return { ok: r.ok, messageId: r.messageId, error: r.error };
    });

  const existingKeys = new Set(params.reports.map((r) => r.periodKey));
  const toGenerate: ScheduledPerformanceReport[] = [];

  // Daily report at 23:55 Zambia time
  if (clk.minutes >= 23 * 60 + 55) {
    const key = `DAILY:${clk.dateLusaka}`;
    if (!existingKeys.has(key)) {
      toGenerate.push(
        buildScheduledReport({
          period: 'DAILY',
          signals: params.signals,
          startDateLusaka: clk.dateLusaka,
          endDateLusaka: clk.dateLusaka,
          periodKey: key,
          periodLabel: clk.dateLusaka,
          nowMs,
        })
      );
    }
  }

  // Weekly report every Monday at 08:00 Zambia time
  if (clk.dayOfWeek === 1 && clk.minutes >= 8 * 60) {
    const range = getPreviousWeekRangeLusaka(clk.dateLusaka);
    if (!existingKeys.has(range.periodKey)) {
      toGenerate.push(
        buildScheduledReport({
          period: 'WEEKLY',
          signals: params.signals,
          startDateLusaka: range.startDate,
          endDateLusaka: range.endDate,
          periodKey: range.periodKey,
          periodLabel: range.periodLabel,
          nowMs,
        })
      );
    }
  }

  // Monthly report on 1st of month at 08:00 Zambia time
  if (dayOfMonth === 1 && clk.minutes >= 8 * 60) {
    const prev = getPreviousMonthRangeLusaka(clk.dateLusaka);
    const twoMonthsBackDate = new Date(Date.UTC(prev.prevYear, prev.prevMonth0 - 1, 1));
    const twoMonthsBack = getMonthRange(
      twoMonthsBackDate.getUTCFullYear(),
      twoMonthsBackDate.getUTCMonth()
    );
    if (!existingKeys.has(prev.periodKey)) {
      toGenerate.push(
        buildScheduledReport({
          period: 'MONTHLY',
          signals: params.signals,
          startDateLusaka: prev.startDate,
          endDateLusaka: prev.endDate,
          periodKey: prev.periodKey,
          periodLabel: prev.periodLabel,
          previousMonthRange: {
            startDate: twoMonthsBack.startDate,
            endDate: twoMonthsBack.endDate,
            periodLabel: twoMonthsBack.periodLabel,
          },
          nowMs,
        })
      );
    }
  }

  if (toGenerate.length === 0) {
    return { generated: [], changed: false };
  }

  for (const report of toGenerate) {
    const text = formatTelegramPerformanceReport(report);
    const res = await sender(text);
    report.telegramSent = res.ok;
    report.telegramMessageId = res.messageId;
    report.telegramSentAt = res.ok ? new Date(nowMs).toISOString() : null;
    report.telegramError = res.ok ? null : res.error;
    params.reports.unshift(report);
  }
  if (params.reports.length > 400) {
    params.reports.length = 400;
  }

  return { generated: toGenerate, changed: true };
}

export async function generateAndOptionallySendReport(params: {
  period: ScheduledReportPeriod;
  signals: CentralSignalRecord[];
  reports: ScheduledPerformanceReport[];
  sendToTelegram: boolean;
  nowMs?: number;
  sendTelegram?: (text: string) => Promise<{ ok: boolean; messageId: string | null; error: string | null }>;
}): Promise<ScheduledPerformanceReport> {
  const nowMs = params.nowMs ?? Date.now();
  const snaps = buildLivePeriodSnapshots(params.signals, nowMs);
  const base =
    params.period === 'DAILY'
      ? snaps.daily
      : params.period === 'WEEKLY'
        ? snaps.weekly
        : snaps.monthly;

  // Give manual admin runs a unique key so they don't block automated scheduled runs
  const report: ScheduledPerformanceReport = {
    ...base,
    periodKey: `MANUAL:${params.period}:${base.startDateLusaka}_${base.endDateLusaka}:${nowMs}`,
  };

  if (params.sendToTelegram) {
    const sender =
      params.sendTelegram ??
      (async (text: string) => {
        const r = await publishTelegramTextMessage({ text });
        return { ok: r.ok, messageId: r.messageId, error: r.error };
      });
    const res = await sender(formatTelegramPerformanceReport(report));
    report.telegramSent = res.ok;
    report.telegramMessageId = res.messageId;
    report.telegramSentAt = res.ok ? new Date(nowMs).toISOString() : null;
    report.telegramError = res.ok ? null : res.error;
  }

  params.reports.unshift(report);
  if (params.reports.length > 400) {
    params.reports.length = 400;
  }
  return report;
}

export const MODE_LABELS: Record<StrategyMode, string> = {
  STRICT: 'STRICT',
  BALANCED: 'BALANCED',
  EASY: 'EASY',
};
