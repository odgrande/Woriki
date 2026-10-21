import { useEffect, useState, type FormEvent } from 'react';
import { Link } from 'react-router-dom';
import { LogOut, Package } from 'lucide-react';
import { supabase } from '../../lib/supabase';
import { friendlyError, signOut, useSession } from '../../lib/auth';
import { naira } from '../../lib/money';
import { useStore } from './context';

type MyOrder = { reference: string; tracking_token: string; status: string; subtotal_kobo: number; created_at: string; merchant_slug: string; items: { name: string; label: string; quantity: number }[] };
const STATUS: Record<string, string> = {
  pending_payment: 'Waiting for payment', paid: 'Paid', packaged: 'Packed', dispatched: 'On the way', arrived: 'Ready to collect',
  delivered: 'Delivered', expired: 'Expired', refund_due: 'Refund on the way', refunded: 'Refunded', cancelled: 'Cancelled',
};

/**
 * "My account" inside a store. Buyers sign in with a one-time code; behind
 * the scenes it is one secure account, but everything they see here is this
 * store: its name, its orders, its wholesale status.
 */
export default function StoreAccount() {
  const session = useSession();
  const { head, slug, base, wholesaler } = useStore();
  const [orders, setOrders] = useState<MyOrder[] | null>(null);
  useEffect(() => { if (head) document.title = `My account · ${head.name}`; }, [head]);
  useEffect(() => {
    if (!session || !supabase) return;
    supabase.rpc('my_orders').then(({ data }) => setOrders(((data ?? []) as MyOrder[]).filter((o) => o.merchant_slug === slug)));
  }, [session, slug]);

  if (session === undefined) return <p className="py-24 text-center text-neutral-500">Loading…</p>;
  if (!session) {
    return (
      <div className="max-w-md mx-auto px-4 py-16 grid gap-6">
        <div className="grid gap-2 text-center">
          <h1 className="text-3xl font-bold tracking-tight">Sign in to {head?.name}</h1>
          <p className="text-neutral-600">See your orders, track deliveries and, if you resell, your wholesale prices.</p>
        </div>
        <StoreSignIn />
        <p className="text-sm text-center text-neutral-500">Bought without an account? <Link to={`${base}/track`} className="underline">Track with your order number</Link></p>
      </div>
    );
  }

  return (
    <div className="max-w-4xl mx-auto px-4 sm:px-6 py-12 grid gap-10">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-3xl font-bold tracking-tight">My account</h1>
          <p className="text-neutral-500 text-sm mt-1">{session.user.email}</p>
        </div>
        <button onClick={() => signOut()} className="text-sm flex items-center gap-2 border border-neutral-300 px-4 py-2 hover:border-neutral-900"><LogOut className="w-4 h-4" /> Sign out</button>
      </div>
      <div className="bg-neutral-50 p-6 text-sm flex flex-wrap items-center justify-between gap-3">
        {wholesaler
          ? <p><b>You get wholesale prices</b> at {head?.name} on every order, at any quantity.</p>
          : <><p>Buying to resell? Ask {head?.name} for wholesale prices.</p><Link to={`${base}/wholesale`} className="bg-neutral-900 text-white px-4 py-2">Apply</Link></>}
      </div>
      <section className="grid gap-4">
        <h2 className="text-xl font-semibold">Your orders</h2>
        {orders === null && <p className="text-neutral-500">Loading…</p>}
        {orders?.length === 0 && <p className="text-neutral-500">No orders with this account yet. <Link to={`${base}/`} className="underline text-neutral-900">Start shopping</Link></p>}
        <ul className="divide-y divide-neutral-200 border-y border-neutral-200">
          {orders?.map((o) => (
            <li key={o.reference}>
              <Link to={`/t/${o.tracking_token}`} className="flex flex-wrap items-center justify-between gap-4 py-5 hover:bg-neutral-50 px-2">
                <span className="flex items-center gap-4 min-w-0">
                  <Package className="w-5 h-5 text-neutral-400 shrink-0" />
                  <span className="min-w-0">
                    <span className="block font-medium">{o.reference} · {STATUS[o.status] ?? o.status}</span>
                    <span className="block text-sm text-neutral-500 truncate">{new Date(o.created_at).toLocaleDateString('en-NG', { day: 'numeric', month: 'short', year: 'numeric' })} · {o.items.map((i) => `${i.quantity} × ${i.name}`).join(', ')}</span>
                  </span>
                </span>
                <span className="font-semibold tabular-nums">{naira(o.subtotal_kobo)}</span>
              </Link>
            </li>
          ))}
        </ul>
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
  const field = 'w-full border border-neutral-300 px-4 py-3 outline-none focus:border-neutral-900';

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
      <button disabled={busy} className="bg-neutral-900 text-white py-3.5 font-medium disabled:opacity-60">{busy ? 'Sending…' : 'Email me a sign-in code'}</button>
      {err && <p role="alert" className="text-sm text-red-600">{err}</p>}
    </form>
  ) : (
    <form onSubmit={verify} className="grid gap-3">
      <p className="text-sm text-neutral-600">We sent a code to <b>{email}</b>. Type it here, or tap the link in the email.</p>
      <input required inputMode="numeric" autoComplete="one-time-code" maxLength={10} value={code} onChange={(e) => setCode(e.target.value.replace(/\D/g, ''))} placeholder="6-digit code" className={`${field} tracking-[0.4em] text-center text-lg`} />
      <button disabled={busy} className="bg-neutral-900 text-white py-3.5 font-medium disabled:opacity-60">{busy ? 'Checking…' : 'Sign in'}</button>
      <button type="button" onClick={() => { setSent(false); setCode(''); }} className="text-sm underline text-neutral-600">Use a different email</button>
      {err && <p role="alert" className="text-sm text-red-600">{err}</p>}
    </form>
  );
}
