import { useEffect, useRef, useState } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { Check, ShoppingBag } from 'lucide-react';
import { naira } from '../../lib/money';
import { buyer } from '../../lib/supabase';
import { useT } from '../../lib/i18n';
import { useStore } from './context';

/**
 * A big bar at the bottom of every store page while the cart has something in it, so nobody
 * has to find the cart icon: "✓ Added" when something goes in, then "Checkout". Hidden on the
 * checkout and tracking pages. A signed-in buyer's cart is also kept by Woriki, so one
 * reminder email can follow if they leave it (cart recovery).
 */
export default function CartBar() {
  const { base, count, total, cart, head, cartOpen } = useStore();
  const { t } = useT();
  const { pathname } = useLocation();
  const [added, setAdded] = useState(false);
  const last = useRef(count);

  useEffect(() => {
    if (count > last.current) {
      setAdded(true);
      const id = window.setTimeout(() => setAdded(false), 2200);
      last.current = count;
      return () => window.clearTimeout(id);
    }
    last.current = count;
  }, [count]);

  // Cart recovery: a signed-in buyer's cart, kept a few seconds after the last change (bundles stay on this phone only).
  useEffect(() => {
    if (!buyer || !head?.slug) return;
    const items = Object.entries(cart).filter(([id, q]) => q > 0 && !id.startsWith('b:')).map(([variant_id, quantity]) => ({ variant_id, quantity }));
    const id = window.setTimeout(async () => {
      const { data } = await buyer!.auth.getSession();
      if (data.session) await buyer!.rpc('save_cart', { p_merchant_slug: head.slug, p_items: items }).then(() => undefined, () => undefined);
    }, 3000);
    return () => window.clearTimeout(id);
  }, [cart, head?.slug]);

  const hidden = count === 0 || cartOpen || /\/(checkout|t\/|track)/.test(pathname);
  if (hidden) return null;
  return (
    <>
      {/* Room at the bottom of the page, so the bar never covers the footer. */}
      <div className="h-20" aria-hidden />
      <div className="fixed z-[46] left-0 right-0 bottom-0 bg-black text-white border-t-2 border-black shadow-[0_-4px_0_rgba(0,0,0,0.08)] print:hidden" role="region" aria-label={t('Cart')}>
        <div className="max-w-6xl mx-auto px-4 py-3 flex items-center gap-3">
          <span className={`flex items-center gap-2 font-tech text-[11px] sm:text-xs uppercase min-w-0 ${added ? 'text-[var(--accent)]' : ''}`} aria-live="polite">
            {added ? <Check className="w-5 h-5 shrink-0" aria-hidden /> : <ShoppingBag className="w-5 h-5 shrink-0" aria-hidden />}
            <span className="truncate">{added ? t('Added to your cart') : t('{n} in your cart', { n: count })}</span>
            <b className="tabular-nums shrink-0 text-white">· {naira(total)}</b>
          </span>
          <Link to={`${base}/checkout`} className="ml-auto shrink-0 bg-[var(--accent)] text-white px-5 sm:px-8 py-3 font-bold uppercase text-sm hover:bg-white hover:text-black">
            {t('Checkout')} →
          </Link>
        </div>
      </div>
    </>
  );
}
