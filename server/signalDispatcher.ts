import type {
  CentralSignalRecord,
  ChannelDeliveryState,
  SignalAuditEntry,
  SignalDeliveryEventKey,
} from '../src/types/connectivity.ts';
import { getLusakaClock } from '../src/utils/strategyEngine.ts';
import { calculateSignalRiskReward } from '../src/utils/riskReward.ts';
import { appendSignalDeliveryLog, getCentralStoreSlice, saveStoreNow } from './businessStore.ts';
import { publishTelegramSignalEvent } from './telegramChannelPublisher.ts';

const MAX_DELIVERY_ATTEMPTS = 5;
const BACKOFF_MS = [30_000, 2 * 60_000, 5 * 60_000, 15 * 60_000, 30 * 60_000];

export function createEmptyChannelDeliveryState(): ChannelDeliveryState {
  return {
    status: 'IDLE',
    attempts: 0,
    maxAttempts: MAX_DELIVERY_ATTEMPTS,
    nextRetryAt: null,
    lastAttemptAt: null,
    lastSentAt: null,
    lastError: null,
    messageId: null,
    deliveredEvents: [],
    pendingEvents: [],
    lastEventRecipients: null,
    lastEventFailures: null,
  };
}

export function ensureSignalDeliveryFields(signal: CentralSignalRecord): void {
  if (!signal.telegramDelivery) signal.telegramDelivery = createEmptyChannelDeliveryState();
  if (!Array.isArray(signal.auditLog)) signal.auditLog = [];
}

export function appendSignalAudit(
  signal: CentralSignalRecord,
  entry: Omit<SignalAuditEntry, 'id' | 'timestampUtc' | 'lusakaTime'>,
  nowMs = Date.now()
): SignalAuditEntry {
  ensureSignalDeliveryFields(signal);
  const clk = getLusakaClock(nowMs);
  const full: SignalAuditEntry = {
    id: `saud-${nowMs}-${Math.random().toString(36).slice(2, 7)}`,
    timestampUtc: new Date(nowMs).toISOString(),
    lusakaTime: clk.timeLusaka,
    ...entry,
  };
  signal.auditLog!.unshift(full);
  if (signal.auditLog!.length > 50) signal.auditLog!.length = 50;
  return full;
}

/**
 * Enqueues an event strictly for Telegram channel publishing.
 * Guarantees idempotency: already-delivered or already-queued events are never duplicated.
 */
export function enqueueSignalDeliveryEvent(
  signal: CentralSignalRecord,
  eventKey: SignalDeliveryEventKey,
  note?: string,
  nowMs = Date.now(),
  opts?: { allowRepeat?: boolean }
): { telegramQueued: boolean } {
  if (!signal.published) return { telegramQueued: false };
  ensureSignalDeliveryFields(signal);
  const nowIso = new Date(nowMs).toISOString();
  let telegramQueued = false;

  const tg = signal.telegramDelivery!;
  const alreadyTg =
    !opts?.allowRepeat &&
    (tg.deliveredEvents.includes(eventKey) || tg.pendingEvents.some((e) => e.eventKey === eventKey));
  if (!alreadyTg) {
    tg.pendingEvents.push({ eventKey, note, enqueuedAt: nowIso });
    tg.status = 'PENDING';
    tg.nextRetryAt = nowIso;
    telegramQueued = true;
  }

  return { telegramQueued };
}

export function applySignalCorrection(
  signal: CentralSignalRecord,
  patch: {
    entryPrice?: number | null;
    entryZoneMin?: number | null;
    entryZoneMax?: number | null;
    stopLoss?: number | null;
    tp1?: number | null;
    tp2?: number | null;
    tp3?: number | null;
    rationale?: string;
    invalidationReason?: string | null;
  },
  reason: string,
  actor = 'Admin',
  nowMs = Date.now()
): CentralSignalRecord {
  const before = {
    entryPrice: signal.entryPrice,
    entryZoneMin: signal.entryZoneMin,
    entryZoneMax: signal.entryZoneMax,
    stopLoss: signal.stopLoss,
    tp1: signal.tp1,
    tp2: signal.tp2,
    tp3: signal.tp3,
    rationale: signal.rationale,
    invalidationReason: signal.invalidationReason,
  };

  if (patch.entryPrice !== undefined) signal.entryPrice = patch.entryPrice;
  if (patch.entryZoneMin !== undefined) signal.entryZoneMin = patch.entryZoneMin;
  if (patch.entryZoneMax !== undefined) signal.entryZoneMax = patch.entryZoneMax;
  if (patch.stopLoss !== undefined) {
    signal.stopLoss = patch.stopLoss;
    signal.invalidationLevel = patch.stopLoss;
  }
  if (patch.tp1 !== undefined) signal.tp1 = patch.tp1;
  if (patch.tp2 !== undefined) signal.tp2 = patch.tp2;
  if (patch.tp3 !== undefined) signal.tp3 = patch.tp3;
  if (typeof patch.rationale === 'string' && patch.rationale.trim()) {
    signal.rationale = patch.rationale.trim();
  }
  if (patch.invalidationReason !== undefined) {
    signal.invalidationReason = patch.invalidationReason;
  }

  const recalculatedRr = calculateSignalRiskReward({
    direction: signal.direction,
    entryPrice: signal.entryPrice,
    stopLoss: signal.stopLoss,
    tp1: signal.tp1,
    tp2: signal.tp2,
    tp3: signal.tp3,
    actualEntryPrice: signal.entryFilledPrice ?? signal.entryPrice,
    actualExitPrice: signal.exitPrice ?? null,
    transactionCostPoints: signal.riskReward?.transactionCostPoints ?? null,
    minRrConfig: getCentralStoreSlice().centralSignalConfig.minRrConfig,
  });
  signal.riskReward = recalculatedRr;
  signal.rrRatio = recalculatedRr.plannedRr;
  if (recalculatedRr.achievedRr !== null) {
    signal.achievedR = recalculatedRr.achievedRr;
  }

  const after = {
    entryPrice: signal.entryPrice,
    entryZoneMin: signal.entryZoneMin,
    entryZoneMax: signal.entryZoneMax,
    stopLoss: signal.stopLoss,
    tp1: signal.tp1,
    tp2: signal.tp2,
    tp3: signal.tp3,
    rationale: signal.rationale,
    invalidationReason: signal.invalidationReason,
  };

  appendSignalAudit(
    signal,
    {
      actor,
      action: 'CORRECTED',
      reason: reason.trim() || 'Admin correction',
      before,
      after,
    },
    nowMs
  );

  const clk = getLusakaClock(nowMs);
  signal.statusHistory.push({
    status: signal.status,
    timestamp: new Date(nowMs).toISOString(),
    lusakaTime: clk.timeLusaka,
    price: signal.lastMonitoredPrice,
    note: `Correction by ${actor}: ${reason.trim() || 'Updated signal levels'}`,
  });

  if (signal.published) {
    enqueueSignalDeliveryEvent(signal, 'CORRECTED', reason.trim() || 'Updated signal levels', nowMs, {
      allowRepeat: true,
    });
  }
  return signal;
}

let dispatchInFlight = false;

export async function processSignalDeliveryQueues(opts?: {
  signalsOverride?: CentralSignalRecord[];
  nowMs?: number;
  telegramSender?: typeof publishTelegramSignalEvent;
  skipPersist?: boolean;
}): Promise<{ processedTelegram: number; sent: number; failed: number }> {
  if (dispatchInFlight && !opts?.signalsOverride) {
    return { processedTelegram: 0, sent: 0, failed: 0 };
  }
  const signals = opts?.signalsOverride ?? getCentralStoreSlice().centralSignals;
  const nowMs = opts?.nowMs ?? Date.now();
  const tgSend = opts?.telegramSender ?? publishTelegramSignalEvent;

  let processedTelegram = 0;
  let sent = 0;
  let failed = 0;
  let dirty = false;

  if (!opts?.signalsOverride) dispatchInFlight = true;
  try {
    for (const signal of signals) {
      if (!signal.published) continue;
      ensureSignalDeliveryFields(signal);

      const tg = signal.telegramDelivery!;
      const tgReady =
        tg.pendingEvents.length > 0 &&
        tg.status !== 'FAILED' &&
        (!tg.nextRetryAt || Date.parse(tg.nextRetryAt) <= nowMs);
      if (!tgReady) continue;

      const nextEvt = tg.pendingEvents[0];
      tg.attempts += 1;
      tg.lastAttemptAt = new Date(nowMs).toISOString();
      const res = await tgSend({
        signal,
        eventKey: nextEvt.eventKey,
        note: nextEvt.note,
      });
      processedTelegram += 1;
      dirty = true;

      if (res.ok && res.status === 'SENT') {
        sent += 1;
        tg.pendingEvents.shift();
        if (!tg.deliveredEvents.includes(nextEvt.eventKey)) {
          tg.deliveredEvents.push(nextEvt.eventKey);
        }
        tg.messageId = res.messageId ?? tg.messageId;
        tg.lastSentAt = new Date(nowMs).toISOString();
        tg.lastError = null;
        tg.attempts = 0;
        tg.status = tg.pendingEvents.length > 0 ? 'PENDING' : 'SENT';
        tg.nextRetryAt = tg.pendingEvents.length > 0 ? new Date(nowMs).toISOString() : null;
        if (!opts?.skipPersist) {
          appendSignalDeliveryLog(
            {
              channel: 'TELEGRAM',
              signalId: signal.id,
              eventKey: nextEvt.eventKey,
              status: 'SENT',
              attempt: 1,
              detail: `Posted to Telegram channel${res.messageId ? ` (msg #${res.messageId})` : ''}.`,
              error: null,
            },
            nowMs
          );
        }
      } else if (res.status === 'DISABLED' || res.status === 'UNCONFIGURED') {
        tg.status = res.status;
        tg.lastError = res.error;
        tg.nextRetryAt = new Date(nowMs + 5 * 60_000).toISOString();
        if (!opts?.skipPersist) {
          appendSignalDeliveryLog(
            {
              channel: 'TELEGRAM',
              signalId: signal.id,
              eventKey: nextEvt.eventKey,
              status: 'UNCONFIGURED',
              attempt: tg.attempts,
              detail:
                res.status === 'DISABLED'
                  ? 'Telegram publishing disabled.'
                  : 'Telegram not configured.',
              error: res.error,
            },
            nowMs
          );
        }
      } else {
        failed += 1;
        tg.lastError = res.error || 'Telegram publish failed';
        if (tg.attempts >= tg.maxAttempts) {
          tg.status = 'FAILED';
          tg.nextRetryAt = null;
        } else {
          const delay = BACKOFF_MS[Math.min(tg.attempts - 1, BACKOFF_MS.length - 1)];
          tg.status = 'RETRYING';
          tg.nextRetryAt = new Date(nowMs + delay).toISOString();
        }
        if (!opts?.skipPersist) {
          appendSignalDeliveryLog(
            {
              channel: 'TELEGRAM',
              signalId: signal.id,
              eventKey: nextEvt.eventKey,
              status: tg.status === 'FAILED' ? 'FAILED' : 'RETRYING',
              attempt: tg.attempts,
              detail: `Telegram delivery attempt ${tg.attempts}/${tg.maxAttempts} failed.`,
              error: tg.lastError,
            },
            nowMs
          );
        }
      }
    }
    if (dirty && !opts?.skipPersist) {
      saveStoreNow();
    }
  } finally {
    if (!opts?.signalsOverride) dispatchInFlight = false;
  }

  return { processedTelegram, sent, failed };
}

export function triggerRepublishTelegram(signal: CentralSignalRecord, actor = 'Admin'): void {
  ensureSignalDeliveryFields(signal);
  const tg = signal.telegramDelivery!;
  tg.status = 'PENDING';
  tg.attempts = 0;
  tg.nextRetryAt = new Date().toISOString();
  const eventKey: SignalDeliveryEventKey =
    signal.status === 'TP1_HIT' ||
    signal.status === 'TP2_HIT' ||
    signal.status === 'TP3_HIT' ||
    signal.status === 'STOP_LOSS_HIT' ||
    signal.status === 'CANCELLED' ||
    signal.status === 'INVALIDATED' ||
    signal.status === 'EXPIRED'
      ? signal.status
      : 'CREATED';
  const remaining = tg.pendingEvents.filter((e) => e.eventKey !== eventKey);
  tg.pendingEvents = [{ eventKey, enqueuedAt: new Date().toISOString() }, ...remaining];
  appendSignalAudit(signal, {
    actor,
    action: 'REPUBLISH_TELEGRAM',
    reason: `Manual Telegram republish requested for event ${eventKey}.`,
  });
}

/**
 * Re-queues all signals whose Telegram delivery is currently FAILED, RETRYING, DISABLED, or UNCONFIGURED
 * so an administrator can retry failed messages in one click after fixing configuration or outages.
 */
export function triggerRetryFailedTelegramQueue(
  signals: CentralSignalRecord[],
  actor = 'Admin',
  nowMs = Date.now()
): number {
  const nowIso = new Date(nowMs).toISOString();
  let queued = 0;
  for (const sig of signals) {
    if (!sig.published) continue;
    ensureSignalDeliveryFields(sig);
    const tg = sig.telegramDelivery!;
    if (
      tg.pendingEvents.length > 0 &&
      (tg.status === 'FAILED' ||
        tg.status === 'RETRYING' ||
        tg.status === 'DISABLED' ||
        tg.status === 'UNCONFIGURED')
    ) {
      tg.status = 'PENDING';
      tg.attempts = 0;
      tg.nextRetryAt = nowIso;
      queued += 1;
      appendSignalAudit(
        sig,
        {
          actor,
          action: 'REPUBLISH_TELEGRAM',
          reason: `Admin triggered retry of pending Telegram event(s): ${tg.pendingEvents.map((e) => e.eventKey).join(', ')}.`,
        },
        nowMs
      );
    }
  }
  return queued;
}
