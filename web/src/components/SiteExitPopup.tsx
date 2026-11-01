import { useEffect, useState } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { ArrowRight, Check, X } from 'lucide-react';
import StoreSignup from './StoreSignup';
import { START_URL } from './SiteHeader';
import { useExitIntent } from '../lib/exitIntent';
import { useSiteLang } from '../lib/siteLang';

// "Before you go" on Woriki's public pages (/start has its own). Two honest choices:
// open a store now, or leave a number and we set it up with you. No countdowns.
const SKIP = /^\/(login|me|unsubscribe|test|track|t|report|join|terms|privacy|cookies|shipping|refunds)(\/|$)/;

export default function SiteExitPopup() {
  const { pathname } = useLocation();
  const { t } = useSiteLang();
  const [open, setOpen] = useState(false);
  useExitIntent(() => setOpen(true), !SKIP.test(pathname));
  useEffect(() => {
    if (!open) return;
    const esc = (e: KeyboardEvent) => { if (e.key === 'Escape') setOpen(false); };
    window.addEventListener('keydown', esc);
    return () => window.removeEventListener('keydown', esc);
  }, [open]);
  if (!open) return null;
  return (
    <div className="fixed inset-0 z-[70] bg-black/70 grid place-items-center p-4" onClick={() => setOpen(false)}>
      <div role="dialog" aria-modal="true" aria-labelledby="exit-title" onClick={(e) => e.stopPropagation()}
        className="w-full max-w-2xl max-h-[92vh] overflow-y-auto grid md:grid-cols-[1fr_1.2fr] border-2 border-black shadow-[8px_8px_0_#000]">
        <div className="bg-signal text-white p-6 grid gap-3 content-start">
          <p className="label text-[10px]">{t('Before you go')}</p>
          <p id="exit-title" className="text-3xl font-extrabold uppercase tracking-tightest leading-[0.9]">{t('Your store, open today. Free.')}</p>
          <ul className="grid gap-2 text-sm">
            {['Free forever, no card', 'One stock count for WhatsApp, website and stall', 'Your money goes straight to you'].map((x) => <li key={x} className="flex gap-2"><Check className="w-4 h-4 shrink-0 mt-0.5" />{t(x)}</li>)}
          </ul>
          <Link to={START_URL} onClick={() => setOpen(false)} className="justify-self-start mt-2 flex items-center gap-2 bg-white text-black px-5 py-3 font-bold uppercase hover:bg-black hover:text-white">{t('Start free')} <ArrowRight className="w-4 h-4" /></Link>
        </div>
        <div className="bg-black text-concrete p-6 grid gap-4 content-start relative">
          <button onClick={() => setOpen(false)} aria-label={t('Close')} className="absolute top-3 right-3 p-1 opacity-70 hover:opacity-100"><X className="w-5 h-5" /></button>
          <h2 className="text-xl font-extrabold uppercase tracking-tight pr-8">{t('Rather we set it up with you?')}</h2>
          <StoreSignup />
          <button onClick={() => setOpen(false)} className="justify-self-start font-tech text-[10px] uppercase underline opacity-70">{t('No thanks, keep reading')}</button>
        </div>
      </div>
    </div>
  );
}
