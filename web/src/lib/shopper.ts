/**
 * Shopping pages: a store (/s/<slug>/…, or a store's own domain) and the
 * buyer's /me. Everything else is Woriki itself: the seller dashboard,
 * Woriki Control, the home page. Each side has its own sign-in (lib/supabase).
 */
export function isShopperPath(path: string, host = typeof window === 'undefined' ? '' : window.location.hostname): boolean {
  if (/^\/(s\/[a-z0-9-]+|me)(\/|$)/.test(path)) return true;
  // A store's own domain is all store.
  return host !== '' && !/^(localhost|127\.0\.0\.1|\[::1\])$|(^|\.)woriki\.(pages\.dev|com|app)$|\.(localhost|test)$/.test(host.toLowerCase());
}
