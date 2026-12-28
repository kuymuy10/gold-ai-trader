/**
 * Formats an ISO timestamp into both UTC and Africa/Lusaka (CAT, UTC+2) strings
 * so every published signal and update displays clear dual-timezone timestamps.
 */
export function formatUtcTimestamp(iso: string | null | undefined): string {
  if (!iso) return '—';
  const ms = Date.parse(iso);
  if (!Number.isFinite(ms)) return '—';
  const d = new Date(ms);
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())} ${pad(d.getUTCHours())}:${pad(d.getUTCMinutes())} UTC`;
}

export function formatLusakaTimestamp(iso: string | null | undefined): string {
  if (!iso) return '—';
  const ms = Date.parse(iso);
  if (!Number.isFinite(ms)) return '—';
  const d = new Date(ms + 2 * 60 * 60 * 1000);
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())} ${pad(d.getUTCHours())}:${pad(d.getUTCMinutes())} CAT`;
}

export function formatDualTimestamp(iso: string | null | undefined): string {
  if (!iso) return '—';
  const ms = Date.parse(iso);
  if (!Number.isFinite(ms)) return '—';
  const dUtc = new Date(ms);
  const dCat = new Date(ms + 2 * 60 * 60 * 1000);
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${dCat.getUTCFullYear()}-${pad(dCat.getUTCMonth() + 1)}-${pad(dCat.getUTCDate())} ${pad(dCat.getUTCHours())}:${pad(dCat.getUTCMinutes())} CAT (${pad(dUtc.getUTCHours())}:${pad(dUtc.getUTCMinutes())} UTC)`;
}

export function isGoldInstrument(instrument: string): boolean {
  const upper = (instrument || '').trim().toUpperCase();
  return upper.includes('XAU') || upper === 'GOLD' || upper.startsWith('GOLD');
}
