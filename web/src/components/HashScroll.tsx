import { useEffect, useRef } from 'react';
import { useLocation, useNavigationType } from 'react-router-dom';

// Links to a section (/app/grow#invite, /terms#woriki-affiliate, /s/shop/#about) land
// on that section on every page. Pages load their content a moment later and push the
// section down, so the scroll is re-aimed a few times while things settle. It stops as
// soon as the visitor scrolls, taps or types, so it never fights them.
const TRIES = [60, 250, 600, 1100, 1800, 2800];

export default function HashScroll() {
  const { pathname, hash } = useLocation();
  const how = useNavigationType();
  const lastPath = useRef<string | null>(null);
  useEffect(() => {
    let id = hash.slice(1);
    try { id = decodeURIComponent(id); } catch { /* a malformed hash: use it as it is */ }
    const newPage = lastPath.current !== null && lastPath.current !== pathname;
    lastPath.current = pathname;
    // A new page starts at the top; Back and Forward keep where the visitor was; filters on the same page never jump.
    if (!id) { if (newPage && how !== 'POP') window.scrollTo(0, 0); return; }
    let stopped = false;
    const stop = () => { stopped = true; };
    const events = ['wheel', 'touchstart', 'keydown', 'mousedown'] as const;
    events.forEach((e) => window.addEventListener(e, stop, { passive: true, once: true }));
    const timers = TRIES.map((ms) => window.setTimeout(() => {
      if (stopped) return;
      document.getElementById(id)?.scrollIntoView({ block: 'start' });
    }, ms));
    return () => { timers.forEach((t) => window.clearTimeout(t)); events.forEach((e) => window.removeEventListener(e, stop)); };
  }, [pathname, hash]); // eslint-disable-line react-hooks/exhaustive-deps
  return null;
}
