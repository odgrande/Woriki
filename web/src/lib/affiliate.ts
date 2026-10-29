// Who sent this visitor (woriki.app/a/CODE), remembered on this device for 30 days.
export const AFF_KEY = 'woriki-aff';
export function saveAffiliate(code: string, now = Date.now()) {
  try { localStorage.setItem(AFF_KEY, JSON.stringify({ code: code.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 12), at: now })); } catch { /* fine */ }
}
/** The affiliate code a new store should be credited to, if the visit was in the last 30 days. */
export function readAffiliate(now = Date.now()): string | null {
  try { const v = JSON.parse(localStorage.getItem(AFF_KEY) ?? 'null') as { code?: string; at?: number } | null; return v?.code && v.at && now - v.at < 30 * 864e5 ? v.code : null; } catch { return null; }
}
export function clearAffiliate() { try { localStorage.removeItem(AFF_KEY); } catch { /* fine */ } }
