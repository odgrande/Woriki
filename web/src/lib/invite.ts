// Remembers an invite code from a /join/CODE link until the store is opened,
// so the welcome discount survives the sign-in emails. Kept for 60 days.

const KEY = 'woriki-invite';
const DAYS = 60;

export const cleanCode = (c: string) => c.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 12);

export function saveInvite(code: string, now = Date.now()) {
  const c = cleanCode(code);
  if (c.length < 4) return;
  try { localStorage.setItem(KEY, JSON.stringify({ code: c, at: now })); } catch { /* private mode: the link still works if they sign up now */ }
}

export function readInvite(now = Date.now()): string | null {
  try {
    const v = JSON.parse(localStorage.getItem(KEY) ?? 'null') as { code?: string; at?: number } | null;
    if (!v?.code || !v.at || now - v.at > DAYS * 864e5) return null;
    return cleanCode(v.code);
  } catch { return null; }
}

export function clearInvite() {
  try { localStorage.removeItem(KEY); } catch { /* fine */ }
}
