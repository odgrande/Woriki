import { useEffect, useState, type FormEvent, type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { ArrowLeft, ChevronDown, CreditCard, Lock, ShieldCheck, Store as StoreIcon, Truck } from 'lucide-react';
import { supabase } from '../../lib/supabase';
import { useSession } from '../../lib/auth';
import { naira } from '../../lib/money';
import { useStore } from './context';
import { STATES, Thumb } from './ui';
import { rememberHeld } from './Held';
import { useT } from '../../lib/i18n';
import Couriers, { quoteFresh, type Quote } from './Couriers';

type Details = { name: string; phone: string; email: string; address: string; city: string; state: string };
const SAVED = 'woriki-buyer-details';
const blank: Details = { name: '', phone: '', email: '', address: '', city: '', state: 'Lagos' };
function loadSaved(): Details {
  try { return { ...blank, ...(JSON.parse(localStorage.getItem(SAVED) ?? '{}') as Partial<Details>) }; } catch { return blank; }
}

/**
 * Checkout, like a good shop's: your details, how you get it, then the
 * secure payment page. The order summary sits beside the form on big
 * screens and folds up above it on phones.
 */
export default function Checkout() {
  const { slug, base, head, lines, total, count } = useStore();
  const session = useSession();
  const { t } = useT();
  const pickups = (head?.locations ?? []).filter((l) => l.pickup);
  const [d, setD] = useState<Details>(loadSaved);
  const [remember, setRemember] = useState(true);
  const [agreed, setAgreed] = useState(false);
  const [method, setMethod] = useState<'delivery' | 'pickup'>('delivery');
  const [pickup, setPickup] = useState('');
  const [note, setNote] = useState('');
  const [state, setState] = useState<{ kind: 'idle' | 'sending' } | { kind: 'error'; message: string }>({ kind: 'idle' });
  const [showSummary, setShowSummary] = useState(false);
  const digitalOnly = lines.length > 0 && lines.every((l) => l.product.digital);
  // Woriki Delivery: the buyer picks a courier and pays its price with the goods.
  const wd = Boolean(head?.woriki_delivery) && !digitalOnly && method === 'delivery';
  const [quote, setQuote] = useState<Quote | null>(null);
  const [courierId, setCourierId] = useState<string | null>(null);
  const courier = quote?.couriers.find((c) => c.courier_id === courierId) ?? null;
  const fee = wd && courier ? courier.fee_kobo : 0;
  const grand = total + fee;
  const askReady = wd && d.name.trim().length >= 2 && /^\+?\d{10,14}$/.test(d.phone.replace(/[\s().-]/g, '')) && d.address.trim().length >= 5 && d.city.trim().length >= 2;
  useEffect(() => { if (head) document.title = `Checkout · ${head.name}`; window.scrollTo(0, 0); }, [head]);
  useEffect(() => { if (session?.user.email && !d.email) setD((x) => ({ ...x, email: session.user.email ?? '' })); }, [session]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { if (pickups[0] && !pickup) setPickup(pickups[0].name); }, [pickups, pickup]);
  const set = (k: keyof Details) => (e: { target: { value: string } }) => setD((x) => ({ ...x, [k]: e.target.value }));

  if (lines.length === 0 && state.kind !== 'sending') {
    return (
      <div className="max-w-xl mx-auto px-4 py-20 grid gap-5 text-center justify-items-center">
        <p className="label text-[var(--accent)]">{t('Checkout')}</p>
        <h1 className="text-4xl font-extrabold uppercase tracking-tightest leading-[0.9]">{t('Your cart is empty')}</h1>
        <p className="opacity-70">{t('Add something you like, then come back here to pay.')}</p>
        <Link to={`${base}/`} className="bg-black text-white px-8 py-4 font-bold uppercase hover:bg-[var(--accent)]">{t('Shop now')}</Link>
      </div>
    );
  }

  async function pay(e: FormEvent) {
    e.preventDefault();
    if (!supabase || lines.length === 0) return;
    const phone = d.phone.replace(/[\s().-]/g, '');
    if (!agreed) return setState({ kind: 'error', message: t('Tick the box to agree to the terms before paying.') });
    if (d.name.trim().length < 2) return setState({ kind: 'error', message: t('Enter your full name.') });
    if (!/^\+?\d{10,14}$/.test(phone)) return setState({ kind: 'error', message: t('Enter a phone number like 0803 123 4567.') });
    if (!digitalOnly && method === 'delivery' && (!d.address.trim() || !d.city.trim())) return setState({ kind: 'error', message: t('Add your delivery address and city or area.') });
    if (wd && (!quote || !courier)) return setState({ kind: 'error', message: t('Choose a courier for your delivery.') });
    if (wd && !quoteFresh(quote)) { setQuote(null); return setState({ kind: 'error', message: t('Delivery prices have expired. Check the courier prices again.') }); }
    const delivery = digitalOnly ? undefined : method === 'pickup'
      ? { method, pickup: pickup || pickups[0]?.name || '' }
      : { method, address: d.address.trim(), city: d.city.trim(), state: d.state, note: note.trim() };
    try { if (remember) localStorage.setItem(SAVED, JSON.stringify(d)); else localStorage.removeItem(SAVED); } catch { /* private mode */ }
    setState({ kind: 'sending' });
    const { data: res, error } = await supabase.functions.invoke('create-checkout', {
      body: {
        merchant: slug, name: d.name.trim(), phone, email: d.email.trim() || undefined,
        items: lines.map((l) => ({ variant_id: l.v.variant_id, quantity: l.q })), delivery,
        courier: wd && quote && courier ? { quote_id: quote.id, courier_id: courier.courier_id } : undefined,
      },
    });
    if (error || !res?.checkout_url) {
      let message = 'Could not open the payment page. Nothing was charged. Try again.';
      let code = '';
      try { const body = await (error as { context?: Response })?.context?.json(); if (body?.error) message = body.error; code = body?.code ?? ''; } catch { /* keep default */ }
      if (code === 'quote_expired') setQuote(null);
      setState({ kind: 'error', message });
      return;
    }
    // The cart stays until the payment lands, so a buyer whose hold runs out can try again.
    const token = String(res.tracking_url ?? '').split('/t/')[1];
    if (token) rememberHeld(slug, token);
    window.location.href = res.checkout_url;
  }

  const field = 'w-full h-12 border-2 border-black bg-concrete px-4 font-tech text-sm outline-none focus:border-[var(--accent)] placeholder:opacity-40';
  const busy = state.kind === 'sending';
  // Downloads only: no address, no courier.
  const stepPay = digitalOnly ? 2 : 3;
  return (
    <div className="max-w-6xl mx-auto px-4 sm:px-6 py-8 lg:py-12">
      <Link to={`${base}/`} className="font-tech text-[10px] uppercase opacity-70 hover:opacity-100 inline-flex items-center gap-2 mb-5"><ArrowLeft className="w-4 h-4" /> {t('Keep shopping')}</Link>
      <h1 className="text-4xl sm:text-5xl font-extrabold uppercase tracking-tightest leading-[0.9] mb-6 lg:mb-10">{t('Checkout')}</h1>

      {/* Phones: the summary folds up above the form. */}
      <div className="lg:hidden border-beam mb-6">
        <button onClick={() => setShowSummary(!showSummary)} aria-expanded={showSummary} className="w-full flex items-center justify-between gap-3 px-4 h-14">
          <span className="label text-[11px] flex items-center gap-2">{t(showSummary ? 'Hide order' : 'Show order')} · {t('{n} pieces', { n: count })} <ChevronDown className={`w-4 h-4 transition-transform ${showSummary ? 'rotate-180' : ''}`} /></span>
          <span className="text-xl font-extrabold tabular-nums">{naira(grand)}</span>
        </button>
        {showSummary && <div className="border-beam-t"><Summary wd={wd} fee={courier ? fee : null} courier={courier?.name ?? null} /></div>}
      </div>

      <div className="grid lg:grid-cols-[1.2fr_1fr] gap-8 lg:gap-12 items-start">
        <form id="checkout" onSubmit={pay} className="grid gap-8" noValidate>
          <Step n={1} title={t('Your details')}>
            <label className="grid gap-1.5"><span className="label text-[10px]">{t('Full name')}</span>
              <input value={d.name} onChange={set('name')} required maxLength={80} autoComplete="name" placeholder="Ada Okafor" className={field} /></label>
            <div className="grid sm:grid-cols-2 gap-3">
              <label className="grid gap-1.5"><span className="label text-[10px]">{t('Phone · for delivery')}</span>
                <input value={d.phone} onChange={set('phone')} required inputMode="tel" autoComplete="tel" placeholder="0803 123 4567" className={field} /></label>
              <label className="grid gap-1.5"><span className="label text-[10px]">{t('Email · for your receipt')}</span>
                <input value={d.email} onChange={set('email')} type="email" autoComplete="email" placeholder="you@example.com" className={field} /></label>
            </div>
          </Step>

          {!digitalOnly && (<Step n={2} title={t('How you get it')}>
            <div className={`grid gap-0.5 bg-black border-2 border-black ${pickups.length ? 'sm:grid-cols-2' : ''}`} role="radiogroup" aria-label="How you get it">
              <Option on={method === 'delivery'} onClick={() => setMethod('delivery')} icon={<Truck className="w-5 h-5" />} title={t('Deliver to me')} body={head?.woriki_delivery ? t('Anywhere in Nigeria. Pick a courier and see the price before you pay.') : t('Anywhere in Nigeria. The store confirms the courier and fee with you.')} />
              {pickups.length > 0 && <Option on={method === 'pickup'} onClick={() => setMethod('pickup')} icon={<StoreIcon className="w-5 h-5" />} title={t('Pick up')} body={t('Free. Collect from {place}.', { place: pickups.length === 1 ? pickups[0].name : t('one of our shops') })} />}
            </div>
            {method === 'delivery' ? (
              <div className="grid gap-3 fade-in">
                <label className="grid gap-1.5"><span className="label text-[10px]">{t('Street address and landmark')}</span>
                  <input value={d.address} onChange={set('address')} required autoComplete="street-address" placeholder="14 Martins Street, opposite the bank" className={field} /></label>
                <div className="grid grid-cols-2 gap-3">
                  <label className="grid gap-1.5"><span className="label text-[10px]">{t('City or area')}</span>
                    <input value={d.city} onChange={set('city')} required autoComplete="address-level2" placeholder="Ikeja" className={field} /></label>
                  <label className="grid gap-1.5"><span className="label text-[10px]">{t('State')}</span>
                    <select value={d.state} onChange={set('state')} className={field}>{STATES.map((s) => <option key={s}>{s}</option>)}</select></label>
                </div>
                <label className="grid gap-1.5"><span className="label text-[10px]">{t('Note for the delivery')} <span className="opacity-50">{t('(optional)')}</span></span>
                  <input value={note} onChange={(e) => setNote(e.target.value)} maxLength={200} placeholder="Call when you are at the gate" className={field} /></label>
                {wd && (
                  <Couriers ready={askReady} quote={quote} setQuote={setQuote} chosen={courierId} setChosen={setCourierId}
                    ask={{ merchant: slug, name: d.name, phone: d.phone.replace(/[\s().-]/g, ''), email: d.email, address: d.address, city: d.city, state: d.state,
                      items: lines.map((l) => ({ variant_id: l.v.variant_id, quantity: l.q })) }} />
                )}
              </div>
            ) : (
              <label className="grid gap-1.5 fade-in"><span className="label text-[10px]">{t('Pick up from')}</span>
                <select value={pickup} onChange={(e) => setPickup(e.target.value)} className={field}>
                  {pickups.map((p) => <option key={p.name} value={p.name}>{p.name} · {p.area}{p.hours ? ` · ${p.hours}` : ''}</option>)}
                </select></label>
            )}
          </Step>)}

          <Step n={stepPay} title={t('Payment')}>
            <div className="border-2 border-black p-4 grid gap-2">
              <p className="flex items-center gap-2 font-bold uppercase text-sm"><CreditCard className="w-5 h-5" /> {t('Card or bank transfer')}</p>
              <p className="text-sm opacity-75">{t('Next you go to a secure payment page. Your pieces are held for you for {n} minutes while you pay.', { n: head?.hold_minutes ?? 15 })}</p>
            </div>
            <label className="flex items-center gap-3 font-tech text-[11px] uppercase cursor-pointer">
              <input type="checkbox" checked={remember} onChange={(e) => setRemember(e.target.checked)} className="w-4 h-4 accent-black" />
              {t('Remember my details on this device')}
            </label>
          </Step>

          <div className="grid gap-3">
            <label className="flex items-start gap-3 border-2 border-black p-3 cursor-pointer">
              <input type="checkbox" required checked={agreed} onChange={(e) => setAgreed(e.target.checked)} className="mt-0.5 w-5 h-5 shrink-0 accent-black" />
              <span className="text-sm leading-snug">{t('I agree to the terms')}: <Link to={`${base}/policies#shipping`} className="underline">{t('Shipping & delivery')}</Link> · <Link to={`${base}/policies#returns`} className="underline">{t('Returns & refunds')}</Link> · <Link to={`${base}/policies#privacy`} className="underline">{t('Privacy')}</Link> · <a href="https://woriki.pages.dev/terms" target="_blank" rel="noreferrer" className="underline">{t('Woriki terms of use')}</a></span>
            </label>
            <button disabled={busy} className="bg-[var(--accent)] text-white h-14 font-bold uppercase text-base flex items-center justify-center gap-3 hover:bg-black disabled:opacity-60">
              <Lock className="w-4 h-4" /> {busy ? t('Holding your items…') : t('Pay {price}', { price: naira(grand) })}
            </button>
            {state.kind === 'error' && <p role="alert" className="font-tech text-xs uppercase text-[var(--accent)] border-l-4 border-[var(--accent)] pl-3">{state.message}</p>}
            <p className="font-tech text-[10px] uppercase opacity-60 leading-relaxed">{t('If an item sells out before your payment lands, you get a full refund.')}</p>
          </div>
        </form>

        <aside className="hidden lg:block sticky top-24 border-beam" aria-label="Order summary"><Summary wd={wd} fee={courier ? fee : null} courier={courier?.name ?? null} /></aside>
      </div>
    </div>
  );
}

function Step({ n, title, children }: { n: number; title: string; children: ReactNode }) {
  return (
    <section className="grid gap-4">
      <h2 className="flex items-center gap-3 text-xl font-extrabold uppercase tracking-tight">
        <span className="w-8 h-8 grid place-items-center bg-black text-white font-tech text-sm">{n}</span>{title}
      </h2>
      {children}
    </section>
  );
}

function Option({ on, onClick, icon, title, body }: { on: boolean; onClick: () => void; icon: ReactNode; title: string; body: string }) {
  return (
    <button type="button" role="radio" aria-checked={on} onClick={onClick}
      className={`text-left p-4 grid grid-cols-[auto_1fr] gap-x-3 gap-y-1 ${on ? 'bg-black text-white' : 'bg-concrete hover:bg-slab'}`}>
      <span className={on ? 'text-[var(--accent)]' : ''}>{icon}</span>
      <span className="font-bold uppercase text-sm">{title}</span>
      <span className="col-start-2 text-xs opacity-75 leading-snug">{body}</span>
    </button>
  );
}

function Summary({ wd = false, fee = null, courier = null }: { wd?: boolean; fee?: number | null; courier?: string | null }) {
  const { head, lines, total } = useStore();
  const { t } = useT();
  const saved = lines.reduce((s, l) => s + (l.wholesale ? (l.v.retail_price_kobo - l.unit) * l.q : 0), 0);
  const place = [head?.market, head?.city].filter(Boolean).join(', ');
  const pickups = (head?.locations ?? []).filter((l) => l.pickup);
  return (
    <div className="grid">
      <p className="label text-[11px] px-5 py-4 border-beam-b">{t('Your order from {store}', { store: head?.name ?? '' })}</p>
      <ul className="divide-y-2 divide-black/10 max-h-[46vh] overflow-y-auto">
        {lines.map((l) => (
          <li key={l.v.variant_id} className="px-5 py-3 flex items-center gap-3">
            <span className="relative">
              <Thumb src={l.v.image_url} swatch={l.v.swatch_hex} size="w-14 h-14" />
              <span className="absolute -top-2 -right-2 bg-black text-white font-tech text-[10px] min-w-5 h-5 px-1 grid place-items-center tabular-nums">{l.q}</span>
            </span>
            <span className="flex-1 min-w-0">
              <span className="block font-bold uppercase text-xs leading-tight line-clamp-2">{l.product.name}</span>
              <span className="block font-tech text-[10px] uppercase opacity-60">{l.v.label}{l.wholesale ? ` · ${t('Wholesale price')}` : ''}</span>
            </span>
            <span className="font-bold tabular-nums text-sm">{naira(l.unit * l.q)}</span>
          </li>
        ))}
      </ul>
      <dl className="border-beam-t px-5 py-4 grid gap-2 font-tech text-xs uppercase">
        <div className="flex justify-between"><dt className="opacity-70">{t('Subtotal')}</dt><dd className="tabular-nums">{naira(total)}</dd></div>
        <div className="flex justify-between gap-3"><dt className="opacity-70">{t('Delivery')}{wd && courier ? ` · ${courier}` : ''}</dt>
          <dd className="tabular-nums text-right">{wd ? (fee !== null ? naira(fee) : t('Choose a courier')) : t(lines.every((l) => l.product.digital) ? 'Instant download' : 'Confirmed by the store')}</dd></div>
      </dl>
      <div className="border-beam-t px-5 py-4 flex items-baseline justify-between">
        <span className="label">{t('Total')}</span>
        <span className="text-3xl font-extrabold tracking-tightest tabular-nums">{naira(total + (wd && fee ? fee : 0))}</span>
      </div>
      {saved > 0 && <p className="px-5 pb-4 -mt-2 font-tech text-[10px] uppercase text-[var(--accent)]">{t('Wholesale prices save you {price} on this order', { price: naira(saved) })}</p>}
      <div className="border-beam-t px-5 py-4 grid gap-1.5 font-tech text-[10px] uppercase">
        <p><span className="opacity-60">{t('Sold by')}</span> <b>{head?.name}</b>{place ? ` · ${place}` : ''}</p>
        {pickups.length > 0 && <p><span className="opacity-60">{t('Pick up free at')}</span> {pickups.map((p) => `${p.name} (${p.area})`).join(', ')}</p>}
        <p className="opacity-60">{t('Delivery anywhere in Nigeria, with a tracking link')}</p>
      </div>
      <ul className="border-beam-t px-5 py-4 grid gap-2 font-tech text-[10px] uppercase opacity-80">
        <li className="flex items-center gap-2"><Lock className="w-3.5 h-3.5" /> {t('Card details never reach this store')}</li>
        <li className="flex items-center gap-2"><ShieldCheck className="w-3.5 h-3.5" /> {t('Full refund if an item sells out')}</li>
        <li className="flex items-center gap-2"><Truck className="w-3.5 h-3.5" /> {t('Tracking link for every step')}</li>
      </ul>
    </div>
  );
}
