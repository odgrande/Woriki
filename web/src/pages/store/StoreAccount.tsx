import { useEffect, useState, type FormEvent } from 'react';
import { Link } from 'react-router-dom';
import { BadgeCheck, LogOut, Package, RotateCcw } from 'lucide-react';
import { supabase } from '../../lib/supabase';
import { friendlyError, signOut, useSession } from '../../lib/auth';
import { naira } from '../../lib/money';
import TrackForm from '../../components/TrackForm';
import { useStore } from './context';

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
  const session = useSession();
  const { head, slug, base, wholesaler, products, cart, setQty, setCartOpen } = useStore();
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
            <p className="label text-[var(--accent)] mb-2">{head?.name} · My account</p>
            <h1 className="text-4xl sm:text-5xl font-extrabold uppercase tracking-tightest leading-[0.9] mb-3">Sign in</h1>
            <p className="opacity-70">See your orders, order again in one tap and, if you resell, your wholesale prices. No password.</p>
          </div>
          <div className="max-w-md"><StoreSignIn /></div>
        </div>
        <section className="grid gap-4 border-t-2 border-black pt-8">
          <h2 className="text-2xl font-extrabold uppercase tracking-tight">Bought without an account?</h2>
          <TrackForm />
        </section>
      </div>
    );
  }

  return (
    <div className="max-w-3xl mx-auto px-4 py-10 grid gap-10">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <p className="label text-[var(--accent)] mb-2">{head?.name} · My account</p>
          <h1 className="text-4xl sm:text-5xl font-extrabold uppercase tracking-tightest leading-[0.9]">My orders</h1>
          <p className="font-tech text-[10px] uppercase opacity-60 mt-2">{session.user.email}</p>
        </div>
        <button onClick={() => signOut()} className="border-beam px-4 py-2.5 label text-[11px] flex items-center gap-2 hover:bg-black hover:text-white"><LogOut className="w-4 h-4" /> Sign out</button>
      </div>

      <div className="border-beam p-5 flex flex-wrap items-center justify-between gap-3">
        {wholesaler
          ? <p className="flex items-center gap-2 font-bold"><BadgeCheck className="w-5 h-5 text-[var(--accent)]" /> You get wholesale prices at {head?.name}, at any quantity.</p>
          : <><p>Buying to resell? Ask {head?.name} for wholesale prices.</p><Link to={`${base}/wholesale`} className="bg-black text-white px-5 py-2.5 label text-[11px] hover:bg-[var(--accent)]">Apply</Link></>}
      </div>

      <section className="grid gap-4">
        {note && <p role="status" className="font-tech text-xs uppercase border-l-4 border-[var(--accent)] pl-3">{note}</p>}
        {orders === null && <p className="font-tech text-xs uppercase opacity-60">Loading…</p>}
        {orders?.length === 0 && <p className="opacity-70">No orders with this account yet. <Link to={`${base}/`} className="underline">Start shopping</Link></p>}
        {!!orders?.length && (
          <ul className="border-beam divide-y-2 divide-black">
            {orders.map((o) => (
              <li key={o.reference} className="p-4 sm:p-5 grid sm:grid-cols-[1fr_auto] gap-3 sm:items-center">
                <Link to={`/t/${o.tracking_token}`} className="min-w-0 group flex gap-4 items-start">
                  <Package className="w-5 h-5 shrink-0 mt-0.5 opacity-50" />
                  <span className="min-w-0">
                    <span className="block font-tech text-[10px] uppercase opacity-60">{o.reference} · {new Date(o.created_at).toLocaleDateString('en-NG', { day: 'numeric', month: 'short', year: 'numeric' })}</span>
                    <span className="block font-bold uppercase group-hover:text-[var(--accent)]">{STATUS[o.status] ?? o.status} · {naira(o.subtotal_kobo)}</span>
                    <span className="block text-sm opacity-70 truncate">{o.items.map((i) => `${i.quantity} × ${i.name}${i.label ? ` (${i.label})` : ''}`).join(', ')}</span>
                  </span>
                </Link>
                {REORDER.has(o.status) && (
                  <button onClick={() => reorder(o)} className="justify-self-start border-beam px-4 py-2.5 label text-[11px] flex items-center gap-2 hover:bg-black hover:text-white">
                    <RotateCcw className="w-4 h-4" /> Order again
                  </button>
                )}
              </li>
            ))}
          </ul>
        )}
      </section>

      <section className="grid gap-4 border-t-2 border-black pt-8">
        <h2 className="text-2xl font-extrabold uppercase tracking-tight">Track another order</h2>
        <p className="opacity-70 -mt-2">Have an order number from a receipt or a message? Track it here.</p>
        <TrackForm />
      </section>
    </div>
  );
}

/** Sign in with a 6-digit code sent by email. Stays inside the store the whole time. */
export function StoreSignIn() {
  const { base } = useStore();
  const [email, setEmail] = useState('');
  const [sent, setSent] = useState(false);
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const field = 'w-full border-beam bg-concrete px-4 py-3 font-tech text-sm outline-none focus:border-[var(--accent)]';

  async function send(e: FormEvent) {
    e.preventDefault();
    if (!supabase) return;
    setBusy(true); setErr(null);
    const { error } = await supabase.auth.signInWithOtp({ email: email.trim(), options: { shouldCreateUser: true, emailRedirectTo: `${window.location.origin}${base}/account` } });
    setBusy(false);
    if (error) setErr(friendlyError(error.message)); else setSent(true);
  }
  async function verify(e: FormEvent) {
    e.preventDefault();
    if (!supabase) return;
    setBusy(true); setErr(null);
    const { error } = await supabase.auth.verifyOtp({ email: email.trim(), token: code.trim(), type: 'email' });
    setBusy(false);
    if (error) setErr('That code did not work. Check the latest email, or send a new code.');
  }

  return !sent ? (
    <form onSubmit={send} className="grid gap-3">
      <input type="email" required value={email} onChange={(e) => setEmail(e.target.value)} placeholder="Email address" autoComplete="email" className={field} />
      <button disabled={busy} className="bg-black text-white py-4 font-bold uppercase hover:bg-[var(--accent)] disabled:opacity-60">{busy ? 'Sending…' : 'Email me a sign-in code'}</button>
      {err && <p role="alert" className="font-tech text-xs uppercase text-[var(--accent)]">{err}</p>}
    </form>
  ) : (
    <form onSubmit={verify} className="grid gap-3">
      <p className="text-sm opacity-80">We sent a code to <b>{email}</b>. Type it here, or tap the link in the email.</p>
      <input required inputMode="numeric" autoComplete="one-time-code" maxLength={10} value={code} onChange={(e) => setCode(e.target.value.replace(/\D/g, ''))} placeholder="6-digit code" className={`${field} tracking-[0.4em] text-center text-lg`} />
      <button disabled={busy} className="bg-black text-white py-4 font-bold uppercase hover:bg-[var(--accent)] disabled:opacity-60">{busy ? 'Checking…' : 'Sign in'}</button>
      <button type="button" onClick={() => { setSent(false); setCode(''); }} className="font-tech text-[10px] uppercase underline opacity-70">Use a different email</button>
      {err && <p role="alert" className="font-tech text-xs uppercase text-[var(--accent)]">{err}</p>}
    </form>
  );
}
