// Who is signed in on the seller side, read from what the browser already
// keeps, so light pages (the home page, the site header) can say "signed in"
// without loading the sign-in code. Only a hint for showing a name and a
// Dashboard button: every real check still happens on the server.
const STORE_KEY = 'woriki-seller-store';

export type SellerHint = { email: string; store: string | null; slug: string | null };

/** The seller sign-in Supabase keeps (sb-<project>-auth-token), if it can still be refreshed. */
export function readSeller(storage: Pick<Storage, 'length' | 'key' | 'getItem'> | null = typeof localStorage === 'undefined' ? null : localStorage): SellerHint | null {
  if (!storage) return null;
  try {
    for (let i = 0; i < storage.length; i++) {
      const k = storage.key(i) ?? '';
      if (!/^sb-[a-z0-9]+-auth-token$/.test(k)) continue;
      const s = JSON.parse(storage.getItem(k) ?? 'null') as { refresh_token?: string; user?: { email?: string } } | null;
      if (!s?.refresh_token || !s.user?.email) return null;
      const st = JSON.parse(storage.getItem(STORE_KEY) ?? 'null') as { name?: string; slug?: string } | null;
      return { email: s.user.email, store: st?.name ?? null, slug: st?.slug ?? null };
    }
  } catch { /* storage blocked or unreadable: show signed out */ }
  return null;
}

/** Remember the store the seller is working in, for the "signed in" hint. */
export function rememberSellerStore(store: { name: string; slug: string } | null) {
  try {
    if (store) localStorage.setItem(STORE_KEY, JSON.stringify({ name: store.name, slug: store.slug }));
    else localStorage.removeItem(STORE_KEY);
  } catch { /* the hint just shows the email */ }
}

export type BuyerHint = { email: string; name: string | null };
/** A buyer signed in on the shopper side (My orders, a store account), from the session the browser keeps. */
export function readBuyer(storage: Pick<Storage, 'getItem'> | null = typeof localStorage === 'undefined' ? null : localStorage): BuyerHint | null {
  if (!storage) return null;
  try {
    const s = JSON.parse(storage.getItem('woriki-buyer-auth') ?? 'null') as { refresh_token?: string; user?: { email?: string; user_metadata?: { name?: string; full_name?: string } } } | null;
    if (!s?.refresh_token || !s.user?.email) return null;
    const name = s.user.user_metadata?.name ?? s.user.user_metadata?.full_name ?? null;
    return { email: s.user.email, name: typeof name === 'string' && name.trim() ? name.trim() : null };
  } catch { return null; }
}

/** Fired when someone signs in or out, so the site header updates without a reload. */
export const AUTH_CHANGED = 'woriki-auth-changed';
