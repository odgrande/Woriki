import { useEffect } from 'react';
import { useNavigate } from 'react-router-dom';

// Where a sign-in started, so the email link can bring the person back there
// even when it lands somewhere else (for example the home page).
const KEY = 'woriki-auth-return';
const safe = (p: string | null) => (p && p.startsWith('/') && !p.startsWith('//') && !p.includes('\\') ? p : null);

export function rememberReturn(path: string) {
  try { localStorage.setItem(KEY, JSON.stringify({ path, at: Date.now() })); } catch { /* the link still signs in */ }
}

function takeReturn(): string | null {
  try {
    const v = JSON.parse(localStorage.getItem(KEY) ?? 'null') as { path?: string; at?: number } | null;
    localStorage.removeItem(KEY);
    return v?.at && Date.now() - v.at < 2 * 36e5 ? safe(v.path ?? null) : null;
  } catch { return null; }
}

/**
 * Catches a sign-in link on whatever page it opens: lets the database client
 * read the token from the address, then returns to where the sign-in began.
 * Without this, a link that lands on a page that never loads the client
 * (the home page) would sign nobody in.
 */
let handled = false; // once per page load, even when React runs effects twice

export default function AuthReturn() {
  const navigate = useNavigate();
  useEffect(() => {
    const { hash, search, pathname } = window.location;
    const hasToken = /access_token=|refresh_token=/.test(hash) || /[?&]code=/.test(search);
    const hasError = /error_description=|error_code=/.test(hash + search);
    if ((!hasToken && !hasError) || handled) return;
    handled = true;
    import('../lib/supabase').then(async ({ supabase, buyer, isShopperPath }) => {
      // A store page's link signs in the shopper; anything else, the seller.
      const client = isShopperPath(pathname) ? buyer : supabase;
      if (!client) return;
      const { data } = await client.auth.getSession();
      const back = takeReturn();
      if (data.session) {
        if (back && back !== pathname) navigate(back, { replace: true });
        else window.history.replaceState(null, '', pathname + (search.includes('code=') ? '' : search));
      } else if (hasError) {
        navigate(`${back ?? '/login'}${(back ?? '/login').includes('?') ? '&' : '?'}link=expired`, { replace: true });
      }
    });
  }, [navigate]);
  return null;
}
