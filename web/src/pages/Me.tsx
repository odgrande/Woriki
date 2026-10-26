import { useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { Package, RotateCcw } from 'lucide-react';
import PageShell from '../components/PageShell';
import { buyer as supabase } from '../lib/supabase';
import { signOut, useBuyerSession } from '../lib/auth';
import BuyerSignIn from '../components/BuyerSignIn';
import { naira } from '../lib/money';
import TrackForm from '../components/TrackForm';
import Announcements from '../components/Announcements';
import BuyerMessages from '../components/BuyerMessages';
import { NewsSetting } from '../components/NewsConsent';

const REORDER = new Set(['paid', 'packaged', 'dispatched', 'arrived', 'delivered']);

type MyOrder = {
  reference: string; tracking_token: string; status: string; subtotal_kobo: number; created_at: string;
  merchant: string; merchant_slug: string;
  items: { variant_id: string; quantity: number; name: string; label: string; unit_price_kobo: number }[];
};

const label: Record<string, string> = {
  pending_payment: 'Waiting for payment', paid: 'Paid', packaged: 'Packaged', dispatched: 'On the way',
  arrived: 'At the park', delivered: 'Delivered', expired: 'Time ran out', cancelled: 'Cancelled',
  refund_due: 'Refund on the way', refunded: 'Refunded',
};

/** A buyer's account: every order from every Woriki store, with tracking and one-tap reorder. */
export default function Me() {
  const session = useBuyerSession();
  const navigate = useNavigate();
  const [orders, setOrders] = useState<MyOrder[] | null>(null);

  useEffect(() => {
    if (!session || !supabase) return;
    supabase.rpc('my_orders').then(({ data }) => setOrders((data as MyOrder[]) ?? []));
  }, [session]);

  if (session === undefined) return null;
  // Shoppers sign in here, not on the seller sign-in page: the two never mix.
  if (!session) {
    return (
      <PageShell title="My orders." kicker="Buyers · every Woriki store">
        <div className="grid gap-10 max-w-md">
          <div className="grid gap-4">
            <p className="opacity-70">Sign in with the email you used at checkout to see every order, follow deliveries and order again. Bought as a guest? Your orders are already on that email.</p>
            <BuyerSignIn back={`${window.location.origin}/me`} />
          </div>
          <section className="grid gap-4 border-t-2 border-ink pt-8">
            <h2 className="text-2xl font-extrabold uppercase tracking-tight">Track an order number</h2>
            <TrackForm />
          </section>
          <p className="font-tech text-[10px] uppercase opacity-60">Selling on Woriki? <Link to="/login" className="underline">Seller sign-in</Link></p>
        </div>
      </PageShell>
    );
  }

  // Reorder puts the same items back in that store's cart; the store applies today's prices and stock.
  function reorder(o: MyOrder) {
    try {
      const key = `woriki-cart-${o.merchant_slug}`;
      const cart = JSON.parse(localStorage.getItem(key) ?? '{}') as Record<string, number>;
      for (const i of o.items) cart[i.variant_id] = (cart[i.variant_id] ?? 0) + i.quantity;
      localStorage.setItem(key, JSON.stringify(cart));
    } catch { /* storage blocked: the store opens with an empty cart */ }
    navigate(`/s/${o.merchant_slug}`);
  }

  return (
    <PageShell title="My orders." kicker={`Signed in as ${session.user.email ?? 'buyer'}`}>
      <Announcements client={supabase} />
      <div className="grid gap-6">
        <div className="flex flex-wrap gap-3 items-center justify-between">
          <p className="opacity-70 max-w-[60ch]">Every order on this email, from any store on Woriki, including ones you bought as a guest. Tap an order to follow its delivery, or reorder the same items in one tap.</p>
          <div className="flex gap-2">
            <button onClick={() => signOut(supabase)} className="border-beam px-4 py-2.5 label hover:bg-ink hover:text-concrete">Sign out</button>
          </div>
        </div>
        <BuyerMessages />
        {orders === null && <p className="font-tech text-xs uppercase">Loading…</p>}
        {orders?.length === 0 && (
          <div className="border-beam bg-slab p-6 grid gap-2">
            <Package className="w-8 h-8 text-signal" />
            <p className="font-bold uppercase">No orders yet</p>
            <p className="opacity-70">Orders you place with this email at any Woriki store appear here, signed in or not.</p>
          </div>
        )}
        <ul className={`grid gap-0.5 bg-ink ${orders?.length ? "border-beam" : "hidden"}`}>
          {orders?.map((o) => (
            <li key={o.reference} className="bg-concrete p-5 grid sm:grid-cols-[1fr_auto] gap-4 sm:items-center">
              <Link to={`/t/${o.tracking_token}`} className="min-w-0 group">
                <p className="font-tech text-[10px] uppercase opacity-60">{o.merchant} · {o.reference} · {new Date(o.created_at).toLocaleDateString('en-NG', { day: 'numeric', month: 'short' })}</p>
                <p className="font-bold uppercase group-hover:text-signal">{label[o.status] ?? o.status} · {naira(o.subtotal_kobo)}</p>
                <p className="text-sm opacity-70 truncate">{o.items.map((i) => `${i.quantity} × ${i.name} (${i.label})`).join(', ')}</p>
              </Link>
              {REORDER.has(o.status) && (
                <button onClick={() => reorder(o)} className="justify-self-start border-beam px-4 py-2.5 label flex items-center gap-2 hover:bg-ink hover:text-concrete">
                  <RotateCcw className="w-4 h-4" /> Order again
                </button>
              )}
            </li>
          ))}
        </ul>
        <section className="grid gap-4 border-t-2 border-ink pt-8 mt-4">
          <h2 className="text-2xl font-extrabold uppercase tracking-tight">Track an order number</h2>
          <p className="opacity-70 -mt-2">Bought without signing in, or have a number from a receipt? Track any Woriki order here.</p>
          <TrackForm />
        </section>
        <section className="grid gap-4 border-t-2 border-ink pt-8">
          <h2 className="text-2xl font-extrabold uppercase tracking-tight">Emails to you</h2>
          <NewsSetting client={supabase} source="buyer_account" />
        </section>
      </div>
    </PageShell>
  );
}
