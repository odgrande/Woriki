import { useEffect, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { ArrowRight, Lock } from 'lucide-react';
import { LogoA } from '../components/Logo';

type EmailOtpType = 'email' | 'magiclink' | 'signup' | 'invite' | 'recovery' | 'email_change';
const TYPES: EmailOtpType[] = ['email', 'magiclink', 'signup', 'invite', 'recovery', 'email_change'];

/** Only paths on this site: from a full link back to Woriki, keep the path. */
function safePath(next: string | null): string {
  if (!next) return '/app';
  try {
    const u = new URL(next, window.location.origin);
    if (u.origin !== window.location.origin) return /^\/(s\/|me(\/|$))/.test(u.pathname) ? u.pathname + u.search : '/app';
    const p = u.pathname + u.search + u.hash;
    return p.startsWith('/') && !p.startsWith('//') && !p.includes('\\') ? p : '/app';
  } catch { return '/app'; }
}

/**
 * /auth/confirm: where the sign-in email's button lands. Nothing happens
 * until the person taps "Sign in", so link scanners and email-app previews
 * that open the link first cannot use it up.
 */
export default function AuthConfirm() {
  const [params] = useSearchParams();
  const navigate = useNavigate();
  const tokenHash = params.get('token_hash') ?? '';
  const type = (TYPES.find((t) => t === params.get('type')) ?? 'email') as EmailOtpType;
  const next = safePath(params.get('next'));
  const [store, setStore] = useState<string | null>(null);
  const [state, setState] = useState<'idle' | 'busy' | 'used'>('idle');
  useEffect(() => { document.title = 'Sign in · Woriki'; }, []);
  // Signing in to a store: name it, so the buyer knows where they are going.
  useEffect(() => {
    const slug = next.match(/^\/s\/([a-z0-9-]+)/)?.[1];
    if (!slug) return;
    import('../lib/supabase').then(({ supabase }) => supabase?.rpc('storefront_merchant', { p_merchant_slug: slug })
      .then(({ data }) => setStore((data as { name: string }[] | null)?.[0]?.name ?? null)));
  }, [next]);

  async function signIn() {
    setState('busy');
    const { supabase, buyer, isShopperPath } = await import('../lib/supabase');
    // Going back to a store (or /me): the shopper signs in, never the seller dashboard.
    const client = isShopperPath(next, '') ? buyer : supabase;
    if (!client || !tokenHash) { setState('used'); return; }
    const { error } = await client.auth.verifyOtp({ token_hash: tokenHash, type });
    if (error) { setState('used'); return; }
    navigate(next, { replace: true });
  }

  return (
    <div className="min-h-screen grid place-items-center bg-concrete p-6">
      <div className="w-full max-w-md border-beam bg-concrete shadow-[6px_6px_0_#000] grid">
        <div className="border-beam-b px-5 py-4 flex items-center justify-between">
          <LogoA className="w-24 text-[11px]" />
          <span className="font-tech text-[10px] uppercase opacity-60 flex items-center gap-1.5"><Lock className="w-3 h-3" /> Secure sign-in</span>
        </div>
        <div className="p-6 grid gap-5">
          {state === 'used' || !tokenHash ? (
            <>
              <h1 className="text-3xl font-extrabold uppercase tracking-tightest leading-[0.9]">{tokenHash ? 'This link has been used' : 'This link is not complete'}</h1>
              <p className="opacity-80">Sign-in links work once and expire after an hour. Ask for a new one and tap it straight away.</p>
              <Link to={/^\/(s\/|me(\/|$))/.test(next) ? next.replace(/\?.*$/, '') : `/login?next=${encodeURIComponent(next)}`} className="bg-black text-white h-12 grid place-items-center font-bold uppercase hover:bg-signal">Send a new code</Link>
            </>
          ) : (
            <>
              <div>
                <p className="label text-signal mb-2">{store ?? 'Woriki'}</p>
                <h1 className="text-3xl font-extrabold uppercase tracking-tightest leading-[0.9]">Tap to sign in</h1>
              </div>
              <p className="opacity-80">You asked to sign in{store ? ` to ${store}` : ''}. Tap the button and you are in, on this device.</p>
              <button onClick={signIn} disabled={state === 'busy'} className="bg-signal text-white h-14 font-bold uppercase flex items-center justify-center gap-3 hover:bg-black disabled:opacity-60">
                {state === 'busy' ? 'Signing in…' : <>Sign in <ArrowRight className="w-4 h-4" /></>}
              </button>
              <p className="font-tech text-[10px] uppercase opacity-60">Did not ask for this? Close the page; nothing happens.</p>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
