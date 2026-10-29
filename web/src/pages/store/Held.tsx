import { useCallback, useEffect, useState } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { Clock, X } from 'lucide-react';
import { buyer as supabase } from '../../lib/supabase';
import { mmss, useSecondsLeft } from '../../components/Countdown';
import { useStore } from './context';
import { useT } from '../../lib/i18n';

// After "Pay", the store remembers the order on this device, so the buyer
// sees the real hold counting down on every page until they pay or it ends.
const key = (slug: string) => `woriki-held-${slug}`;
export function rememberHeld(slug: string, token: string) {
  try { localStorage.setItem(key(slug), JSON.stringify({ token, at: Date.now() })); } catch { /* private mode: the tracking page still shows it */ }
}
const forget = (slug: string) => { try { localStorage.removeItem(key(slug)); } catch { /* fine */ } };

type Held = { reference: string; status: string; hold_expires_at: string | null; payment_url: string | null; items: { quantity: number }[]; direct?: boolean; merchant?: string };

export default function HeldBar() {
  const { slug, base, clearCart } = useStore();
  const { t } = useT();
  const { pathname } = useLocation();
  const [token, setToken] = useState<string | null>(null);
  const [o, setO] = useState<Held | null>(null);
  useEffect(() => {
    try { const v = JSON.parse(localStorage.getItem(key(slug)) ?? 'null') as { token?: string; at?: number } | null; setToken(v?.token && v.at && Date.now() - v.at < 7 * 864e5 ? v.token : null); } catch { setToken(null); }
  }, [slug]);
  const load = useCallback(() => {
    if (!token || !supabase) return;
    supabase.rpc('order_tracking', { p_tracking_token: token }).then(({ data }) => setO((data as Held) ?? null));
  }, [token]);
  useEffect(() => {
    load();
    if (!token) return;
    const id = window.setInterval(() => { if (document.visibilityState === 'visible') load(); }, 20_000);
    return () => window.clearInterval(id);
  }, [load, token]);
  const left = useSecondsLeft(o?.status === 'pending_payment' ? o.hold_expires_at : null);
  const close = () => { forget(slug); setToken(null); setO(null); };
  // Paid: the cart that became this order is done.
  const paid = !!o && !['pending_payment', 'expired', 'cancelled'].includes(o.status);
  useEffect(() => { if (paid) clearCart(); }, [paid]); // eslint-disable-line react-hooks/exhaustive-deps

  // The tracking page shows the same thing in full.
  if (!o || !token || pathname.startsWith('/t/')) return null;
  const pieces = o.items.reduce((s, i) => s + i.quantity, 0);
  const bar = 'border-beam-b flex flex-wrap items-center gap-x-4 gap-y-2 px-4 lg:px-6 py-3';

  // A WhatsApp order: held for hours while the store confirms, not minutes.
  if (o.status === 'pending_payment' && left > 0 && o.direct) {
    const until = new Date(o.hold_expires_at ?? '').toLocaleString('en-NG', { weekday: 'short', hour: '2-digit', minute: '2-digit' });
    return (
      <div role="status" className={`${bar} bg-black text-white`}>
        <span className="flex items-center gap-2 font-tech text-xs uppercase"><Clock className="w-4 h-4" /> {t('Held until {time}', { time: until })}</span>
        <span className="text-sm flex-1 min-w-[200px]">{t('Order {ref} is with {store} on WhatsApp. Pay the store directly as you agree.', { ref: o.reference, store: o.merchant ?? '' })}</span>
        <Link to={`/t/${token}`} className="font-tech text-[10px] uppercase underline">{t('Track your order')}</Link>
      </div>
    );
  }
  if (o.status === 'pending_payment' && left > 0) {
    return (
      <div role="status" className={`${bar} bg-[var(--accent)] text-white`}>
        <span className="flex items-center gap-2 font-tech text-xs uppercase"><Clock className="w-4 h-4" /> {t('Held for you')}</span>
        <span className="font-extrabold text-2xl tabular-nums leading-none">{mmss(left)}</span>
        <span className="text-sm flex-1 min-w-[200px]">{t('Your {n} pieces are held. Pay before the time runs out or they go back on sale.', { n: pieces })}</span>
        {o.payment_url && <a href={o.payment_url} className="bg-black text-white px-5 h-10 grid place-items-center label text-[11px] hover:bg-white hover:text-black">{t('Pay now')}</a>}
        <Link to={`/t/${token}`} className="font-tech text-[10px] uppercase underline">{t('Order {ref}', { ref: o.reference })}</Link>
      </div>
    );
  }
  if (o.status === 'cancelled') {
    return (
      <div role="status" className={`${bar} bg-black text-white`}>
        <span className="flex-1 text-sm">{t('Order {ref} was cancelled, and its pieces went back on sale.', { ref: o.reference })}</span>
        <Link to={`/t/${token}`} onClick={close} className="label text-[11px] underline">{t('See why')}</Link>
        <button onClick={close} aria-label="Close" className="p-1"><X className="w-4 h-4" /></button>
      </div>
    );
  }
  if (o.status === 'pending_payment' || o.status === 'expired') {
    return (
      <div role="status" className={`${bar} bg-black text-white`}>
        <span className="flex-1 text-sm">{t('The hold on order {ref} ended, so the pieces went back on sale. Your cart is still here: check out again to hold them.', { ref: o.reference })}</span>
        <Link to={`${base}/`} onClick={close} className="label text-[11px] underline">{t('Shop again')}</Link>
        <button onClick={close} aria-label="Close" className="p-1"><X className="w-4 h-4" /></button>
      </div>
    );
  }
  return (
    <div role="status" className={`${bar} bg-black text-white`}>
      <span className="flex-1 text-sm">{t(o.direct ? 'The store confirmed your payment for order {ref}. Thank you!' : 'Payment received for order {ref}. Thank you!', { ref: o.reference })}</span>
      <Link to={`/t/${token}`} onClick={close} className="label text-[11px] underline">{t('Track your order')}</Link>
      <button onClick={close} aria-label="Close" className="p-1"><X className="w-4 h-4" /></button>
    </div>
  );
}
