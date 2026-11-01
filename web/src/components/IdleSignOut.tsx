import { useEffect, useState } from 'react';
import { signOut } from '../lib/auth';

// Signs out after a long time without activity (a shared shop phone, a laptop left open).
// A minute before, it asks "Still there?" with Stay signed in or Sign out. Activity in any
// Woriki tab counts, so a seller working in another tab is not signed out.
const KEY = 'woriki-last-active';
const WARN_SECONDS = 60;

const now = () => Date.now();
const read = () => { try { return Number(localStorage.getItem(KEY)) || now(); } catch { return now(); } };
const write = (t: number) => { try { localStorage.setItem(KEY, String(t)); } catch { /* storage blocked: this tab still counts */ } };

export default function IdleSignOut({ minutes }: { minutes: number }) {
  const limit = minutes * 60_000;
  const [left, setLeft] = useState<number | null>(null);

  useEffect(() => {
    let last = now();
    write(last);
    const active = () => {
      // Writes at most every 20 seconds. Any activity also closes the warning.
      if (now() - last > 20_000) { last = now(); write(last); }
    };
    const events = ['pointerdown', 'keydown', 'scroll', 'wheel', 'touchstart', 'mousemove'] as const;
    events.forEach((e) => window.addEventListener(e, active, { passive: true, capture: true }));
    let warnedAt: number | null = null;
    const tick = window.setInterval(() => {
      // Offline (stall sales waiting to sync): never sign out; the queue must reach Woriki first.
      if (!navigator.onLine) { setLeft(null); return; }
      const idle = now() - Math.max(read(), last);
      if (idle < limit - WARN_SECONDS * 1000) { warnedAt = null; setLeft(null); return; }
      // Always a full minute's warning first, even after a laptop wakes from sleep.
      if (warnedAt === null) warnedAt = now();
      const remaining = WARN_SECONDS - Math.floor((now() - warnedAt) / 1000);
      if (remaining <= 0) { window.clearInterval(tick); signOut(undefined, 'local'); return; }
      setLeft(remaining);
    }, 1000);
    return () => { window.clearInterval(tick); events.forEach((e) => window.removeEventListener(e, active, { capture: true })); };
  }, [limit]);

  if (left === null) return null;
  const stay = () => { write(now()); setLeft(null); };
  return (
    <div className="fixed inset-0 z-[90] bg-black/60 grid place-items-center p-4">
      <div role="alertdialog" aria-modal="true" aria-labelledby="idle-title" className="w-full max-w-sm bg-concrete text-rebar border-2 border-ink shadow-[6px_6px_0_#FF3300] grid">
        <p className="px-5 py-3 label text-[11px] bg-ink text-concrete">Still there?</p>
        <div className="p-5 grid gap-4">
          <p id="idle-title" className="text-sm">For your safety, you will be signed out in <b className="tabular-nums">{left}</b> second{left === 1 ? '' : 's'} because nothing has happened for a while.</p>
          <div className="flex gap-2 justify-end">
            <button onClick={() => signOut(undefined, 'local')} className="btn">Sign out</button>
            <button onClick={stay} className="btn btn-accent" autoFocus>Stay signed in</button>
          </div>
        </div>
      </div>
    </div>
  );
}
