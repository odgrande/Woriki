import { useEffect, useState, type FormEvent } from 'react';
import { Link } from 'react-router-dom';
import { BadgeCheck, Check } from 'lucide-react';
import { buyer as supabase } from '../../lib/supabase';
import { friendlyError, useBuyerSession } from '../../lib/auth';
import { naira } from '../../lib/money';
import { useStore } from './context';
import { StoreSignIn } from './StoreAccount';
import { useT } from '../../lib/i18n';

/**
 * The link merchants share with resellers: the reason the reseller came is the
 * first thing they see, and they sign in and apply without leaving the store.
 */
export default function StoreWholesale() {
  const session = useBuyerSession();
  const { t } = useT();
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
  const input = 'border-2 border-black bg-concrete px-4 py-3 font-tech text-sm w-full outline-none focus:border-[var(--accent)]';

  return (
    <div className="grid lg:grid-cols-2 min-h-[calc(100vh-4rem)] [&>*]:min-w-0">
      <section className="bg-black text-[#E6E6E6] p-6 sm:p-10 lg:p-14 flex flex-col gap-10">
        <div>
          <p className="font-tech text-[11px] uppercase tracking-widest opacity-60 mb-3">{t('For resellers')}</p>
          <h1 className="text-[11vw] sm:text-5xl lg:text-6xl font-extrabold uppercase tracking-tightest leading-[0.9]">{t('Buy at wholesale prices.')}</h1>
        </div>
        <ul className="grid gap-4 text-base">
          {[
            'Register once. The store checks your details and approves you.',
            'Then you see wholesale prices on every order while signed in, even for a few pieces.',
            head?.pays_online === false ? 'Order here and send it to the store on WhatsApp; you pay the store directly.' : 'Order here, pay by card or transfer, and track your delivery.',
          ].map((t) => <li key={t} className="flex gap-3"><Check className="w-5 h-5 shrink-0" />{t}</li>)}
        </ul>
        {sample && (
          <p className="border-l-4 border-white/40 pl-4 text-sm opacity-80 mt-auto">
            Example: {sample.p.name} is {naira(sample.v.retail_price_kobo)} each, or {naira(sample.v.wholesale_price_kobo!)} wholesale.
            Approved, you buy 5 for {naira(sample.v.wholesale_price_kobo! * 5)} instead of {naira(sample.v.retail_price_kobo * 5)}.
          </p>
        )}
      </section>

      <section className="bg-concrete p-6 sm:p-10 lg:p-14 flex flex-col justify-center">
        <div className="w-full max-w-md mx-auto grid gap-5">
          {wholesaler ? (
            <div className="grid gap-4">
              <BadgeCheck className="w-10 h-10 text-[var(--accent)]" />
              <h2 className="text-3xl font-extrabold uppercase tracking-tight leading-tight">{t('You have wholesale prices')}</h2>
              <p className="opacity-80">Every item already shows your price while you are signed in.</p>
              <Link to={`${base}/`} className="justify-self-start bg-black text-white px-6 py-3.5 font-bold uppercase hover:bg-[var(--accent)]">Shop now</Link>
            </div>
          ) : session === undefined ? <p className="font-tech text-xs uppercase">Checking…</p>
            : !session ? (
              <>
                <h2 className="text-3xl font-extrabold uppercase tracking-tight leading-tight">Step 1: sign in</h2>
                <p className="opacity-80">Sign in with your email, so your wholesale prices follow you. It takes a minute, with no password.</p>
                <StoreSignIn />
              </>
            ) : state.kind === 'done' ? (
              <div className="grid gap-4">
                <BadgeCheck className="w-10 h-10 text-[var(--accent)]" />
                <h2 className="text-3xl font-extrabold uppercase tracking-tight leading-tight">{t('Request sent')}</h2>
                <p>{head?.name} will review your details. Once approved, you see wholesale prices whenever you are signed in, and we email you.</p>
                <Link to={`${base}/`} className="justify-self-start bg-black text-white px-6 py-3.5 font-bold uppercase hover:bg-[var(--accent)]">Back to the shop</Link>
              </div>
            ) : (
              <form onSubmit={submit} className="grid gap-3">
                <h2 className="text-3xl font-extrabold uppercase tracking-tight leading-tight mb-2">Step 2: your details</h2>
                <label className="grid gap-1"><span className="font-tech text-[10px] uppercase">{t('Your name')}</span><input name="name" required maxLength={80} autoComplete="name" className={input} /></label>
                <label className="grid gap-1"><span className="font-tech text-[10px] uppercase">Business name (optional)</span><input name="business" maxLength={120} autoComplete="organization" className={input} /></label>
                <label className="grid gap-1"><span className="font-tech text-[10px] uppercase">{t('Phone')}</span><input name="phone" required inputMode="tel" placeholder="0803 123 4567" autoComplete="tel" className={input} /></label>
                <button disabled={state.kind === 'sending'} className="bg-[var(--accent)] text-white py-4 font-bold uppercase disabled:opacity-60 mt-2">{state.kind === 'sending' ? t('Sending…') : t('Ask for wholesale prices')}</button>
                {state.kind === 'error' && <p role="alert" className="font-tech text-xs text-[var(--accent)]">{state.message}</p>}
                <p className="text-xs opacity-60">Signed in as {session.user.email}. {head?.name} sees your name, business and phone.</p>
              </form>
            )}
        </div>
      </section>
    </div>
  );
}
