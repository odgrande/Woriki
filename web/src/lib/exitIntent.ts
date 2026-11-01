import { useEffect, useRef } from 'react';
import { readBuyer, readSeller } from './sellerHint';

// "Before you go": noticing a visitor about to leave, the same way on every page.
// Computers: the mouse heads for the tabs or the address bar. Phones: a quick flick
// back up towards the address bar after reading, or a long look without acting.
// At most once per visit (shared by every popup), never in the first 10 seconds, and
// never for anyone signed in (sellers and buyers are already with us).
const SHOWN = 'woriki-exit-shown';

export function exitAllowed() {
  try { if (sessionStorage.getItem(SHOWN) === '1') return false; } catch { /* storage blocked: still once per page */ }
  return !readSeller() && !readBuyer();
}

export function useExitIntent(onExit: () => void, enabled = true) {
  const cb = useRef(onExit);
  cb.current = onExit;
  useEffect(() => {
    if (!enabled || !exitAllowed()) return;
    const start = Date.now();
    const coarse = window.matchMedia('(pointer: coarse)').matches;
    let fired = false;
    const fire = () => {
      if (fired || Date.now() - start < 10_000 || !exitAllowed()) return;
      fired = true;
      try { sessionStorage.setItem(SHOWN, '1'); } catch { /* fine */ }
      cb.current();
    };
    const leave = (e: MouseEvent) => { if (e.clientY <= 0 && !e.relatedTarget) fire(); };
    let maxY = window.scrollY, lastY = window.scrollY, lastT = performance.now();
    const scroll = () => {
      const y = window.scrollY, t = performance.now();
      maxY = Math.max(maxY, y);
      const upSpeed = (lastY - y) / Math.max(1, t - lastT); // pixels per millisecond, upwards
      if (coarse && maxY > 600 && upSpeed > 1.2 && y < maxY - 300) fire();
      lastY = y; lastT = t;
    };
    const timer = window.setTimeout(() => { if (coarse && maxY > 400) fire(); }, 40_000);
    document.addEventListener('mouseout', leave);
    window.addEventListener('scroll', scroll, { passive: true });
    return () => { document.removeEventListener('mouseout', leave); window.removeEventListener('scroll', scroll); window.clearTimeout(timer); };
  }, [enabled]);
}
