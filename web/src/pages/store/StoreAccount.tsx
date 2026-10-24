import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { BadgeCheck, LogOut, Package, RotateCcw } from 'lucide-react';
import { buyer as supabase } from '../../lib/supabase';
import { signOut, useBuyerSession } from '../../lib/auth';
import { naira } from '../../lib/money';
import TrackForm from '../../components/TrackForm';
import BuyerSignIn, { storeReturn } from '../../components/BuyerSignIn';
import { useStore } from './context';
import { useT } from '../../lib/i18n';

type MyOrder = {
  reference: string; tracking_token: string; status: string; subtotal_kobo: number; created_at: string; merchant_slug: string;
  items: { variant_id: string; name: string; label: string; quantity: number }[];
};
const STATUS: Record<string, string> = {
  pending_payment: 'Waiting for payment', paid: 'Paid', packaged: 'Packed', dispatched: 'On the way', arrived: 'At the park',
  delivered: 'Delivered', expired: 'Expired', refund_due: 'Refund on the way', refunded: 'Refunded', cancelled: 'Cancelled',
};
// Orders that can be placed again: anything that was paid for.
const REORDER = new Set(['paid', 'packaged', 'dispatched', 'arrived', 'delivered']);

/**
 * "My account" inside a store. Buyers sign in with a one-time code; behind
 * the scenes it is one secure account, but everything they see here is this
 * store: its name, its orders, its wholesale status.
 */
export default function StoreAccount() {
  const session = useBuyerSession();
  const { head, slug, base, wholesaler, products, cart, setQty, setCartOpen } = useStore();
  const { t } = useT();
  const [orders, setOrders] = useState<MyOrder[] | null>(null);
  const [note, setNote] = useState<string | null>(null);
  useEffect(() => { if (head) document.title = `My account · ${head.name}`; }, [head]);
  useEffect(() => {
    if (!session || !supabase) return;
    supabase.rpc('my_orders').then(({ data }) => setOrders(((data ?? []) as MyOrder[]).filter((o) => o.merchant_slug === slug)));
  }, [session, slug]);

  // Order again: the same pieces go back in the cart at today's prices, as far as stock allows.
  function reorder(o: MyOrder) {
    const stock = new Map(products.flatMap((p) => p.variants.map((v) => [v.variant_id, v.available] as const)));
    let added = 0, missing = 0;
    for (const i of o.items) {
      const left = stock.get(i.variant_id) ?? 0;
      const want = (cart[i.variant_id] ?? 0) + i.quantity;
      if (left <= 0) { missing++; continue; }
      setQty(i.variant_id, want, left);
      added++;
      if (want > left) missing++;
    }
    setNote(added === 0 ? 'None of those pieces are in stock right now.' : missing ? 'Added to your cart. Some pieces are low or sold out, so check the quantities.' : null);
    if (added) setCartOpen(true);
  }

  if (session === undefined) return <p className="py-24 text-center font-tech text-xs uppercase">Loading…</p>;
  if (!session) {
    return (
      <div className="max-w-2xl mx-auto px-4 py-10 grid gap-12">
        <div className="grid gap-6">
          <div>
            <p className="label text-[var(--accent)] mb-2">{head?.name} · {t('My account')}</p>
            <h1 className="text-4xl sm:text-5xl font-extrabold uppercase tracking-tightest leading-[0.9] mb-3">{t('Sign in')}</h1>
            <p className="opacity-70">{t('See your orders, order again in one tap and, if you resell, your wholesale prices. No password.')}</p>
            <p className="text-sm opacity-70 mt-2">{t('Bought here before as a guest? Use the same email: your orders are already on it.')}</p>
          </div>
          {new URLSearchParams(window.location.search).get('link') === 'expired' && <p role="alert" className="font-tech text-xs uppercase text-[var(--accent)] border-l-4 border-[var(--accent)] pl-3">{t('That sign-in link has expired or was already used. Send a new one below.')}</p>}
          <div className="max-w-md"><StoreSignIn /></div>
        </div>
        <section className="grid gap-4 border-t-2 border-black pt-8">
          <h2 className="text-2xl font-extrabold uppercase tracking-tight">{t('Bought without an account?')}</h2>
          <TrackForm />
        </section>
      </div>
    );
  }

  return (
    <div className="max-w-3xl mx-auto px-4 py-10 grid gap-10">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <p className="label text-[var(--accent)] mb-2">{head?.name} · {t('My account')}</p>
          <h1 className="text-4xl sm:text-5xl font-extrabold uppercase tracking-tightest leading-[0.9]">{t('My orders')}</h1>
          <p className="font-tech text-[10px] uppercase opacity-60 mt-2">{session.user.email}</p>
        </div>
        <button onClick={() => signOut(supabase)} className="border-beam px-4 py-2.5 label text-[11px] flex items-center gap-2 hover:bg-black hover:text-white"><LogOut className="w-4 h-4" /> {t('Sign out')}</button>
      </div>

      <div className="border-beam p-5 flex flex-wrap items-center justify-between gap-3">
        {wholesaler
          ? <p className="flex items-center gap-2 font-bold"><BadgeCheck className="w-5 h-5 text-[var(--accent)]" /> {t('You get wholesale prices at {store}, at any quantity.', { store: head?.name ?? '' })}</p>
          : <><p>{t('Buying to resell? Ask {store} for wholesale prices.', { store: head?.name ?? '' })}</p><Link to={`${base}/wholesale`} className="bg-black text-white px-5 py-2.5 label text-[11px] hover:bg-[var(--accent)]">{t('Apply')}</Link></>}
      </div>

      <section className="grid gap-4">
        {note && <p role="status" className="font-tech text-xs uppercase border-l-4 border-[var(--accent)] pl-3">{note}</p>}
        {orders === null && <p className="font-tech text-xs uppercase opacity-60">Loading…</p>}
        {orders?.length === 0 && <p className="opacity-70">{t('No orders with this account yet.')} <Link to={`${base}/`} className="underline">{t('Start shopping')}</Link></p>}
        {!!orders?.length && (
          <ul className="border-beam divide-y-2 divide-black">
            {orders.map((o) => (
              <li key={o.reference} className="p-4 sm:p-5 grid sm:grid-cols-[1fr_auto] gap-3 sm:items-center">
                <Link to={`/t/${o.tracking_token}`} className="min-w-0 group flex gap-4 items-start">
                  <Package className="w-5 h-5 shrink-0 mt-0.5 opacity-50" />
                  <span className="min-w-0">
                    <span className="block font-tech text-[10px] uppercase opacity-60">{o.reference} · {new Date(o.created_at).toLocaleDateString('en-NG', { day: 'numeric', month: 'short', year: 'numeric' })}</span>
                    <span className="block font-bold uppercase group-hover:text-[var(--accent)]">{t(STATUS[o.status] ?? o.status)} · {naira(o.subtotal_kobo)}</span>
                    <span className="block text-sm opacity-70 truncate">{o.items.map((i) => `${i.quantity} × ${i.name}${i.label ? ` (${i.label})` : ''}`).join(', ')}</span>
                  </span>
                </Link>
                {REORDER.has(o.status) && (
                  <button onClick={() => reorder(o)} className="justify-self-start border-beam px-4 py-2.5 label text-[11px] flex items-center gap-2 hover:bg-black hover:text-white">
                    <RotateCcw className="w-4 h-4" /> {t('Order again')}
                  </button>
                )}
              </li>
            ))}
          </ul>
        )}
      </section>

      <section className="grid gap-4 border-t-2 border-black pt-8">
        <h2 className="text-2xl font-extrabold uppercase tracking-tight">{t('Track another order')}</h2>
        <p className="opacity-70 -mt-2">{t('Have an order number from a receipt or a message? Track it here.')}</p>
        <TrackForm />
      </section>
    </div>
  );
}

/** The store's sign-in: the shopper side only, and back to this page in this store. */
export function StoreSignIn({ onDone }: { onDone?: () => void }) {
  const { base, slug } = useStore();
  const here = window.location.pathname.slice(base.length) || '/account';
  return <BuyerSignIn back={storeReturn(base, slug, here)} onDone={onDone} />;
}
