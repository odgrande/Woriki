import { useEffect, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { BellRing } from 'lucide-react';
import { signOut } from '../lib/auth';
import { supabase } from '../lib/supabase';
import { forgetSellerAlertsMark, pushState, sellerAlertsMarked, turnOffAlerts } from '../lib/push';

/**
 * A seller's Sign out. When their order alerts are on for this phone, it first asks whether
 * to keep them: yes on their own phone, no on a borrowed or shared one, so nobody else sees
 * their orders. (The sign-out after an hour without activity keeps them, so no order is missed.)
 */
export default function SignOutButton({ className, children }: { className?: string; children: ReactNode }) {
  const [ask, setAsk] = useState<string | null>(null);   // the person's id while asking
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  useEffect(() => {
    if (!ask) return;
    const k = (e: KeyboardEvent) => { if (e.key === 'Escape' && !busy) setAsk(null); };
    window.addEventListener('keydown', k);
    return () => window.removeEventListener('keydown', k);
  }, [ask, busy]);

  async function start() {
    const uid = (await supabase?.auth.getSession())?.data.session?.user.id ?? null;
    const here = uid && sellerAlertsMarked(uid) ? await pushState().catch(() => 'off') : 'off';
    if (uid && here === 'on') { setErr(null); setAsk(uid); return; }
    signOut();
  }

  async function turnOffThenSignOut() {
    if (!ask || !supabase) return;
    setBusy(true); setErr(null);
    try {
      await turnOffAlerts(supabase);   // while still signed in: it needs the account
      forgetSellerAlertsMark(ask);
      await signOut();
    } catch {
      setErr('Could not turn off alerts. Check your connection and try again.');
    }
    setBusy(false);
  }

  return (
    <>
      <button type="button" onClick={start} className={className}>{children}</button>
      {ask && createPortal(
        <div className="fixed inset-0 z-[90] bg-black/60 grid place-items-center p-4" onClick={(e) => { if (e.target === e.currentTarget && !busy) setAsk(null); }}>
          <div role="alertdialog" aria-modal="true" aria-labelledby="signout-title" aria-describedby="signout-body"
            className="w-full max-w-sm bg-concrete text-rebar border-2 border-ink shadow-[6px_6px_0_#FF3300] grid">
            <p className="px-5 py-3 label text-[11px] bg-ink text-concrete flex items-center gap-2"><BellRing className="w-3.5 h-3.5" aria-hidden /> Signing out</p>
            <div className="p-5 grid gap-4">
              <p id="signout-title" className="text-lg font-extrabold uppercase tracking-tight leading-tight">Keep order alerts on this phone?</p>
              <p id="signout-body" className="text-sm opacity-80">
                <b>Your own phone:</b> keep them, so you never miss an order. <b>A phone you borrowed or share:</b> turn them off, so nobody else sees your orders.
              </p>
              {err && <p role="alert" className="text-sm text-signal font-bold">{err}</p>}
              <div className="grid grid-cols-2 gap-2">
                <button type="button" onClick={turnOffThenSignOut} disabled={busy} className="btn justify-center">{busy ? 'One moment…' : 'Turn off alerts'}</button>
                <button type="button" onClick={() => signOut()} disabled={busy} className="btn btn-accent justify-center" autoFocus>Keep alerts</button>
              </div>
              <button type="button" onClick={() => setAsk(null)} disabled={busy} className="justify-self-start label text-[10px] underline opacity-70 hover:opacity-100">Cancel, stay signed in</button>
            </div>
          </div>
        </div>,
        document.body,
      )}
    </>
  );
}
