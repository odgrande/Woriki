import { useEffect, useState, type FormEvent } from 'react';
import { Link } from 'react-router-dom';
import { BadgeCheck, Check } from 'lucide-react';
import { supabase } from '../../lib/supabase';
import { friendlyError, useSession } from '../../lib/auth';
import { naira } from '../../lib/money';
import { useStore } from './context';
import { StoreSignIn } from './StoreAccount';

/** The link merchants send resellers: sign in and apply, without leaving the store. */
export default function StoreWholesale() {
  const session = useSession();
  const { head, slug, base, wholesaler, products, reload } = useStore();
  const [state, setState] = useState<{ kind: 'idle' | 'sending' | 'done' } | { kind: 'error'; message: string }>({ kind: 'idle' });
  useEffect(() => { if (head) document.title = `Wholesale prices · ${head.name}`; }, [head]);

  // A real example from this store's own catalogue.
  const sample = products.flatMap((p) => p.variants.map((v) => ({ p, v }))).find(({ v }) => v.wholesale_price_kobo !== null && v.wholesale_price_kobo < v.retail_price_kobo);

  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (!supabase) return;
    const d = new FormData(e.currentTarget);
    setState({ kind: 'sending' });
    const { error } = await supabase.rpc('register_wholesaler', {
      p_merchant_slug: slug, p_name: String(d.get('name') ?? ''), p_phone: String(d.get('phone') ?? ''), p_business: String(d.get('business') ?? ''),
    });
    setState(error ? { kind: 'error', message: friendlyError(error.message) } : { kind: 'done' });
    if (!error) reload();
  }
  const field = 'w-full border border-neutral-300 px-4 py-3 outline-none focus:border-neutral-900';

  return (
    <div className="max-w-6xl mx-auto px-4 sm:px-6 py-12 lg:py-20 grid lg:grid-cols-2 gap-12">
      <div className="grid gap-6 content-start">
        <p className="text-xs uppercase tracking-[0.2em] text-[var(--accent)] font-semibold">For resellers</p>
        <h1 className="text-4xl sm:text-5xl font-bold tracking-tight leading-[1.05]">Buy from {head?.name} at wholesale prices</h1>
        <ul className="grid gap-4 text-neutral-700">
          {['Apply once. The store checks your details and approves you.',
            'Then every order shows wholesale prices while you are signed in, even for a few pieces.',
            'Order here, pay by card or transfer, and track every delivery.'].map((t) => <li key={t} className="flex gap-3"><Check className="w-5 h-5 shrink-0 text-[var(--accent)]" />{t}</li>)}
        </ul>
        {sample && (
          <p className="bg-neutral-50 p-5 text-sm text-neutral-700">
            Example: <b>{sample.p.name}</b> is {naira(sample.v.retail_price_kobo)} each, or <b>{naira(sample.v.wholesale_price_kobo!)}</b> wholesale.
            Approved, 5 pieces cost {naira(sample.v.wholesale_price_kobo! * 5)} instead of {naira(sample.v.retail_price_kobo * 5)}.
          </p>
        )}
      </div>
      <div className="border border-neutral-200 p-6 sm:p-10 grid gap-5 content-start">
        {wholesaler ? (
          <div className="grid gap-4">
            <BadgeCheck className="w-10 h-10 text-[var(--accent)]" />
            <h2 className="text-2xl font-bold">You already have wholesale prices</h2>
            <Link to={`${base}/`} className="justify-self-start bg-neutral-900 text-white px-6 py-3">Shop now</Link>
          </div>
        ) : session === undefined ? <p className="text-neutral-500">Loading…</p>
          : !session ? (
            <>
              <h2 className="text-2xl font-bold">Step 1 · Sign in</h2>
              <p className="text-neutral-600 text-sm">So your wholesale prices follow you on every visit. No password.</p>
              <StoreSignIn />
            </>
          ) : state.kind === 'done' ? (
            <div className="grid gap-4">
              <BadgeCheck className="w-10 h-10 text-[var(--accent)]" />
              <h2 className="text-2xl font-bold">Request sent</h2>
              <p className="text-neutral-600">{head?.name} will review your details. Once approved, you see wholesale prices whenever you are signed in, and we email you.</p>
              <Link to={`${base}/`} className="justify-self-start bg-neutral-900 text-white px-6 py-3">Back to the shop</Link>
            </div>
          ) : (
            <form onSubmit={submit} className="grid gap-3">
              <h2 className="text-2xl font-bold mb-1">Step 2 · Your details</h2>
              <input name="name" required maxLength={80} placeholder="Your name" autoComplete="name" className={field} />
              <input name="business" maxLength={120} placeholder="Business name (optional)" autoComplete="organization" className={field} />
              <input name="phone" required inputMode="tel" placeholder="Phone (0803 123 4567)" autoComplete="tel" className={field} />
              <button disabled={state.kind === 'sending'} className="bg-[var(--accent)] text-white py-4 font-semibold disabled:opacity-60 mt-1">{state.kind === 'sending' ? 'Sending…' : 'Ask for wholesale prices'}</button>
              {state.kind === 'error' && <p role="alert" className="text-sm text-red-600">{state.message}</p>}
              <p className="text-xs text-neutral-500">Signed in as {session.user.email}. {head?.name} sees your name, business and phone.</p>
            </form>
          )}
      </div>
    </div>
  );
}
