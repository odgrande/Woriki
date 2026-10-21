import { useEffect, useState, type CSSProperties, type FormEvent } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { ArrowLeft, BadgeCheck, Check } from 'lucide-react';
import { supabase } from '../lib/supabase';
import { friendlyError, useSession } from '../lib/auth';
import { readDesign } from '../lib/design';
import { imageUrl, type StoreHead } from './Store';

/**
 * The link merchants share with resellers: a page of its own, so the reason
 * the reseller came is the first thing they see.
 */
export default function Wholesale() {
  const { slug = '' } = useParams();
  const session = useSession();
  const navigate = useNavigate();
  const [head, setHead] = useState<StoreHead | null | undefined>(undefined);
  const [state, setState] = useState<{ kind: 'idle' | 'sending' | 'done' } | { kind: 'error'; message: string }>({ kind: 'idle' });

  useEffect(() => {
    supabase?.rpc('storefront_merchant', { p_merchant_slug: slug }).then(({ data }) => {
      const h = (data as StoreHead[] | null)?.[0] ?? null;
      setHead(h);
      if (h) document.title = `Wholesale prices · ${h.name}`;
    });
  }, [slug]);

  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (!supabase) return;
    const d = new FormData(e.currentTarget);
    setState({ kind: 'sending' });
    const { error } = await supabase.rpc('register_wholesaler', {
      p_merchant_slug: slug, p_name: String(d.get('name') ?? ''), p_phone: String(d.get('phone') ?? ''), p_business: String(d.get('business') ?? ''),
    });
    setState(error ? { kind: 'error', message: friendlyError(error.message) } : { kind: 'done' });
  }

  if (head === undefined) return <div className="min-h-screen grid place-items-center font-tech text-xs uppercase">Loading…</div>;
  if (head === null) return <div className="min-h-screen grid place-items-center p-6"><p>This store does not exist. <Link to="/" className="underline">Woriki home</Link></p></div>;

  const design = readDesign(head.storefront);
  const logo = imageUrl(head.logo_path);
  const input = 'border-2 border-black bg-white px-4 py-3 font-tech text-sm w-full';

  return (
    <div className="min-h-screen grid lg:grid-cols-2" style={{ '--accent': design.accent } as CSSProperties}>
      <section className="bg-black text-[#E6E6E6] p-6 sm:p-10 lg:p-14 flex flex-col gap-10">
        <Link to={`/s/${slug}`} className="font-tech text-[10px] uppercase flex items-center gap-2 opacity-80 hover:opacity-100"><ArrowLeft className="w-4 h-4" /> Back to {head.name}</Link>
        <div className="flex items-center gap-4">
          {logo && <img src={logo} alt="" className="w-16 h-16 object-cover border-2 border-[#E6E6E6]" />}
          <div>
            <p className="font-extrabold uppercase text-xl leading-tight">{head.name}</p>
            {head.market && <p className="font-tech text-[10px] uppercase opacity-60">{head.market}</p>}
          </div>
        </div>
        <div>
          <p className="font-tech text-[11px] uppercase tracking-widest text-[var(--accent)] mb-3">For resellers</p>
          <h1 className="text-5xl lg:text-6xl font-extrabold uppercase tracking-tightest leading-[0.9]">Buy at wholesale prices.</h1>
        </div>
        <ul className="grid gap-4 text-base">
          {[
            'Register once. The store checks your details and approves you.',
            'Then you see wholesale prices on every order while signed in, even for a few pieces.',
            'Order on the store link, pay by card or transfer, and track your delivery.',
          ].map((t) => <li key={t} className="flex gap-3"><Check className="w-5 h-5 shrink-0 text-[var(--accent)]" />{t}</li>)}
        </ul>
        <p className="border-l-4 border-[var(--accent)] pl-4 text-sm opacity-80 mt-auto">
          Example: hoops are ₦4,500 each, or ₦3,000 wholesale. Approved, you buy 5 for ₦15,000 instead of ₦22,500.
        </p>
      </section>

      <section className="bg-[#E6E6E6] text-[#1A1A1A] p-6 sm:p-10 lg:p-14 flex flex-col justify-center">
        <div className="w-full max-w-md mx-auto grid gap-5">
          {session === undefined ? <p className="font-tech text-xs uppercase">Checking…</p>
            : !session ? (
              <>
                <h2 className="text-3xl font-extrabold uppercase tracking-tight leading-tight">Step 1: sign in</h2>
                <p className="opacity-80">Sign in with your email, so your wholesale prices follow you. It takes a minute, with no password.</p>
                <button onClick={() => navigate(`/login?next=${encodeURIComponent(`/s/${slug}/wholesale`)}`)} className="bg-[var(--accent)] text-white py-4 font-bold uppercase">Sign in to register</button>
              </>
            ) : state.kind === 'done' ? (
              <div className="grid gap-4">
                <BadgeCheck className="w-10 h-10 text-[var(--accent)]" />
                <h2 className="text-3xl font-extrabold uppercase tracking-tight leading-tight">Request sent</h2>
                <p>{head.name} will review your details. Once approved, the store shows you wholesale prices whenever you are signed in.</p>
                <Link to={`/s/${slug}`} className="justify-self-start bg-black text-white px-6 py-3.5 font-bold uppercase">Go to the store</Link>
              </div>
            ) : (
              <form onSubmit={submit} className="grid gap-3">
                <h2 className="text-3xl font-extrabold uppercase tracking-tight leading-tight mb-2">Your details</h2>
                <label className="grid gap-1"><span className="font-tech text-[10px] uppercase">Your name</span><input name="name" required maxLength={80} className={input} /></label>
                <label className="grid gap-1"><span className="font-tech text-[10px] uppercase">Business name (optional)</span><input name="business" maxLength={120} className={input} /></label>
                <label className="grid gap-1"><span className="font-tech text-[10px] uppercase">Phone</span><input name="phone" required inputMode="tel" placeholder="0803 123 4567" className={input} /></label>
                <button disabled={state.kind === 'sending'} className="bg-[var(--accent)] text-white py-4 font-bold uppercase disabled:opacity-60 mt-2">{state.kind === 'sending' ? 'Sending…' : 'Ask for wholesale prices'}</button>
                {state.kind === 'error' && <p role="alert" className="font-tech text-xs text-[var(--accent)]">{state.message}</p>}
                <p className="text-xs opacity-60">Signed in as {session.user.email}. {head.name} sees your name, business and phone.</p>
              </form>
            )}
        </div>
      </section>
    </div>
  );
}
