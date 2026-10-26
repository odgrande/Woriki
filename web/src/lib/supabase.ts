import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { isShopperPath } from './shopper';

export { isShopperPath };

const url = import.meta.env.VITE_SUPABASE_URL as string | undefined;
const anonKey = import.meta.env.VITE_SUPABASE_ANON_KEY as string | undefined;
/** The email a buyer ticked news and offers for, until their sign-in finishes. */
export const NEWS_PENDING = 'woriki-news-yes';
const here = typeof window === 'undefined' ? '/' : window.location.pathname;

/**
 * Two separate sign-ins in one browser. A buyer signed in to a store is not
 * signed in to the seller dashboard, and a seller looking at their own store
 * sees it as a guest: the two never mix. Each keeps its own session under
 * its own storage key. Only the one that owns the page reads a sign-in
 * token from the address, so a buyer's email link never signs in a seller.
 */
/** The seller side: dashboard, Woriki Control, the Woriki site. */
export const supabase: SupabaseClient | null = url && anonKey
  ? createClient(url, anonKey, { auth: { detectSessionInUrl: !isShopperPath(here) } })
  : null;

/** The shopper side: store pages, checkout, "My account", /me. */
export const buyer: SupabaseClient | null = url && anonKey
  ? createClient(url, anonKey, { auth: { storageKey: 'woriki-buyer-auth', detectSessionInUrl: isShopperPath(here) } })
  : null;

// Tell the site header when either side signs in or out (it reads the browser's notes, not these clients).
if (typeof window !== 'undefined') {
  const tell = () => window.dispatchEvent(new Event('woriki-auth-changed'));
  supabase?.auth.onAuthStateChange((e) => { if (e === 'SIGNED_IN' || e === 'SIGNED_OUT') tell(); });
  buyer?.auth.onAuthStateChange((e, session) => {
    if (e === 'SIGNED_IN' || e === 'SIGNED_OUT') tell();
    // A buyer who ticked news and offers, then tapped the button in the email instead of typing the code.
    if (e === 'SIGNED_IN' && session?.user.email) {
      let pending: string | null = null;
      try { pending = localStorage.getItem(NEWS_PENDING); } catch { /* no storage */ }
      if (pending && pending === session.user.email.toLowerCase()) {
        try { localStorage.removeItem(NEWS_PENDING); } catch { /* no storage */ }
        setTimeout(() => { buyer?.rpc('set_marketing_consent', { p_yes: true, p_source: 'buyer_signup' }); }, 0);
      }
    }
  });
}
