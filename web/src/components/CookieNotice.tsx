import { useState } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { isWorikiHost } from '../lib/domain';

const KEY = 'woriki-cookie-notice';

function seen(): boolean {
  try { return localStorage.getItem(KEY) === '1'; } catch { return false; }
}

/**
 * A one-line notice, not a consent wall: Woriki only uses storage the site
 * needs (cart, sign-in), which does not require consent. Dismissed once,
 * gone for good on this device.
 */
export default function CookieNotice() {
  const [open, setOpen] = useState(() => !seen());
  const { pathname } = useLocation();
  // Stores show their own notice; the print view and Woriki Control show none.
  if (!open || !isWorikiHost(window.location.hostname) || /^\/(s|t)\//.test(pathname) || pathname === '/app/print' || pathname.startsWith('/admin')) return null;
  const dismiss = () => {
    try { localStorage.setItem(KEY, '1'); } catch { /* still hide for this visit */ }
    setOpen(false);
  };
  return (
    <div role="region" aria-label="Cookie notice"
      className="fixed z-[60] left-3 right-3 sm:right-auto sm:max-w-sm bottom-[calc(12px+env(safe-area-inset-bottom,0px))] bg-ink text-concrete border-2 border-ink shadow-[4px_4px_0_#FF3300] flex items-center gap-3 pl-3 pr-1 py-1">
      <p className="font-tech text-[10px] leading-snug uppercase flex-1">
        We only store what the site needs to work. <Link to="/cookies" className="underline hover:text-signal">Cookie policy</Link>
      </p>
      <button onClick={dismiss} className="bg-signal text-white font-tech text-[10px] uppercase font-bold px-3 py-2 hover:bg-white hover:text-black shrink-0">
        OK
      </button>
    </div>
  );
}
