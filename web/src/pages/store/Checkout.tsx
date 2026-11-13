import { useEffect, useRef, useState, type FormEvent, type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { ArrowLeft, Bus, ChevronDown, CreditCard, Lock, MessageCircle, ShieldCheck, Store as StoreIcon, Truck, UserRound } from 'lucide-react';
import { waLink } from '../../lib/whatsapp';
import { buyer as supabase } from '../../lib/supabase';
import { signOut, useBuyerSession } from '../../lib/auth';
import BuyerSignIn, { storeReturn } from '../../components/BuyerSignIn';
import { naira } from '../../lib/money';
import { useStore } from './context';
import { STATES, Thumb } from './ui';
import { rememberHeld } from './Held';
import { useT } from '../../lib/i18n';
import Couriers, { quoteFresh, type Quote } from './Couriers';
import { useHumanCheck, WAIT_FOR_CHECK } from '../../lib/humanCheck';
import { isTestMode, usePublicSettings } from '../../lib/settings';
import { payExact } from '../../lib/payAlert';

type Details = { name: string; phone: string; email: string; address: string; city: string; state: string };
/** What this store offers at checkout: its own courier prices, bus parks, and a bus fee (0: paid at the park). */
type Options = { courier_prices: boolean; park: boolean; park_fee_kobo: number };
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
  const { slug, base, head, lines, total, count, short, bundleLines, orderItems, pieces, noOnlinePay, clearCart } = useStore();
  // No active Bachs account for this store: the order goes to the store on WhatsApp and the buyer pays the store directly.
  const direct = head?.pays_online === false;
  const testing = isTestMode(usePublicSettings());
  // A WhatsApp order Woriki saved: its number, tracking link and the message for the store.
  const [placed, setPlaced] = useState<{ ref: string; track: string; until: string; wa: string; exact: number } | null>(null);
  const session = useBuyerSession();
  const { t } = useT();
  const pickups = (head?.locations ?? []).filter((l) => l.pickup);
  const [d, setD] = useState<Details>(loadSaved);
  const [remember, setRemember] = useState(true);
  const [agreed, setAgreed] = useState(false);
  const [method, setMethod] = useState<'delivery' | 'pickup' | 'park'>('delivery');
  const [opts, setOpts] = useState<Options | null>(null);
  // Bus park: the park the buyer collects from (town and state are the address fields) and the bus company they like.
  const [park, setPark] = useState('');
  const [company, setCompany] = useState('');
  const [pickup, setPickup] = useState('');
  const [note, setNote] = useState('');
  const [state, setState] = useState<{ kind: 'idle' | 'sending' } | { kind: 'error'; message: string }>({ kind: 'idle' });
  // This phone already has an unpaid order here (say, one the store sent on WhatsApp): asked before a second one.
  const [askSecond, setAskSecond] = useState(false);
  const second = useRef(false);
  const human = useHumanCheck();
  const [showSummary, setShowSummary] = useState(false);
  // Guest checkout or sign in. Either way the order is on the buyer's email, so it is on their account.
  const [acct, setAcct] = useState<'guest' | 'signin'>('guest');
  const [known, setKnown] = useState<string | null>(null); // an email that has bought here before
  const [dismissed, setDismissed] = useState(false);
  const digitalOnly = lines.length > 0 && bundleLines.length === 0 && lines.every((l) => l.product.digital);
  // Woriki Delivery: the buyer picks a courier and pays its price with the goods.
  const wd = Boolean(head?.woriki_delivery) && !direct && !digitalOnly && method === 'delivery';
  // The store's own courier account: the same choice, at the courier's own price, paid to the store (online or on WhatsApp).
  const sc = !wd && Boolean(opts?.courier_prices) && !digitalOnly && method === 'delivery';
  const [quote, setQuote] = useState<Quote | null>(null);
  const [courierId, setCourierId] = useState<string | null>(null);
  // No prices for this address (the store confirms delivery instead): only with the store's own courier.
  const [noPrices, setNoPrices] = useState(false);
  // Bumped to make the courier list ask for fresh prices (an expired quote).
  const [reprice, setReprice] = useState(0);
  const courier = quote?.couriers.find((c) => c.courier_id === courierId) ?? null;
  const parkFee = method === 'park' && !digitalOnly ? opts?.park_fee_kobo ?? 0 : 0;
  const fee = (wd || sc) && courier ? courier.fee_kobo : parkFee;
  const grand = total + fee;
  const askReady = (wd || sc) && d.name.trim().length >= 2 && /^\+?\d{10,14}$/.test(d.phone.replace(/[\s().-]/g, '')) && d.address.trim().length >= 5 && d.city.trim().length >= 2;
  useEffect(() => { if (head) document.title = `Checkout · ${head.name}`; window.scrollTo(0, 0); }, [head]);
  useEffect(() => { if (session?.user.email && !d.email) setD((x) => ({ ...x, email: session.user.email ?? '' })); }, [session]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { if (pickups[0] && !pickup) setPickup(pickups[0].name); }, [pickups, pickup]);
  useEffect(() => {
    supabase?.rpc('store_delivery_options', { p_slug: slug }).then(({ data }) => { if (data) setOpts(data as Options); });
  }, [slug]);
  useEffect(() => {
    if (!session || !supabase) return;
    setAcct('guest'); setKnown(null);
    supabase.rpc('my_checkout_details', { p_merchant_slug: slug }).then(({ data }) => {
      const p = data as { name?: string; phone?: string; delivery?: { address?: string; city?: string; state?: string } | null } | null;
      if (!p) return;
      setD((x) => ({
        ...x, name: x.name || p.name || '', phone: x.phone || p.phone || '',
        address: x.address || p.delivery?.address || '', city: x.city || p.delivery?.city || '', state: p.delivery?.state && !x.address ? p.delivery.state : x.state,
      }));
    });
  }, [session, slug]);
  // A returning buyer typed their email: offer to sign in (asked once per email).
  async function checkKnown() {
    const email = d.email.trim().toLowerCase();
    if (session || !supabase || !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email) || email === known) return;
    const { data } = await supabase.rpc('store_account_hint', { p_merchant_slug: slug, p_email: email });
    if (data === true) { setKnown(email); setDismissed(false); }
  }
  const set = (k: keyof Details) => (e: { target: { value: string } }) => setD((x) => ({ ...x, [k]: e.target.value }));

  if (placed) {
    return (
      <div className="max-w-xl mx-auto px-4 py-16 grid gap-5">
        <p className="label text-[var(--accent)]">{t('Order {ref} saved', { ref: placed.ref })}</p>
        <h1 className="text-4xl sm:text-5xl font-extrabold uppercase tracking-tightest leading-[0.9]">{t('Now send it on WhatsApp')}</h1>
        <p className="opacity-80">{t('Your pieces are held for you until {time}. Send the order to {store}: they confirm the delivery and tell you how to pay them. You pay the store directly; Woriki does not take or hold this payment.', { time: placed.until, store: head?.name ?? '' })}</p>
        <div className="bg-black text-white p-4 grid gap-1">
          <span className="text-2xl sm:text-3xl font-extrabold tabular-nums">{t('Pay exactly {amount}', { amount: naira(placed.exact) })}</span>
          <span className="text-xs opacity-80">{t('Add any delivery fee {store} tells you. The last naira help {store} find your payment fast.', { store: head?.name ?? '' })}</span>
        </div>
        <a href={placed.wa} target="_blank" rel="noreferrer" className="bg-[#25D366] text-black border-2 border-black h-14 font-bold uppercase text-base flex items-center justify-center gap-3 hover:bg-black hover:text-white"><MessageCircle className="w-5 h-5" /> {t('Send order on WhatsApp')}</a>
        <a href={placed.track} className="border-2 border-black h-12 font-bold uppercase text-sm grid place-items-center hover:bg-black hover:text-white">{t('Track your order')}</a>
        <p className="font-tech text-[10px] uppercase opacity-60">{t('The tracking page moves on by itself when the store confirms your payment, packs and sends it.')}</p>
      </div>
    );
  }

  if (lines.length === 0 && bundleLines.length === 0 && state.kind !== 'sending') {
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
    if (!supabase || orderItems.length === 0) return;
    const phone = d.phone.replace(/[\s().-]/g, '');
    if (short.length) return setState({ kind: 'error', message: t('This store sells wholesale only: reach the minimum for each product to check out.') });
    if (!agreed) return setState({ kind: 'error', message: t('Tick the box to agree to the terms before paying.') });
    if (d.name.trim().length < 2) return setState({ kind: 'error', message: t('Enter your full name.') });
    if (!/^\+?\d{10,14}$/.test(phone)) return setState({ kind: 'error', message: t('Enter a phone number like 0803 123 4567.') });
    if (!direct && !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(d.email.trim())) return setState({ kind: 'error', message: t('Enter your email: your receipt and your account use it.') });
    if (!digitalOnly && method === 'delivery' && (!d.address.trim() || !d.city.trim())) return setState({ kind: 'error', message: t('Add your delivery address and city or area.') });
    // Couriers price only a full address (the same rule as the courier list).
    if ((wd || sc) && !askReady) return setState({ kind: 'error', message: t('Add your full street address so couriers can price it.') });
    if (!digitalOnly && method === 'park' && (park.trim().length < 3 || d.city.trim().length < 2)) return setState({ kind: 'error', message: t('Enter the bus park and the town you collect from.') });
    if (wd && (!quote || !courier)) return setState({ kind: 'error', message: t('Choose a courier for your delivery.') });
    if (sc && !noPrices && (!quote || !courier)) return setState({ kind: 'error', message: t(quote ? 'Choose a courier for your delivery.' : 'Wait for the courier prices, then pay.') });
    if ((wd || (sc && quote)) && !quoteFresh(quote)) { setQuote(null); setReprice((n) => n + 1); return setState({ kind: 'error', message: t('Delivery prices have expired. Fresh prices are loading: check them, then pay.') }); }
    const delivery = digitalOnly ? undefined : method === 'pickup'
      ? { method, pickup: pickup || pickups[0]?.name || '' }
      : method === 'park'
        ? { method, park: park.trim(), company: company.trim(), city: d.city.trim(), state: d.state, note: note.trim() }
        : { method, address: d.address.trim(), city: d.city.trim(), state: d.state, note: note.trim() };
    try { if (remember) localStorage.setItem(SAVED, JSON.stringify(d)); else localStorage.removeItem(SAVED); } catch { /* private mode */ }
    setState({ kind: 'sending' });
    const humanToken = await human.wait();
    if (humanToken === null) return setState({ kind: 'error', message: t(WAIT_FOR_CHECK) });
    const { data: res, error } = await supabase.functions.invoke('create-checkout', {
      body: {
        merchant: slug, name: d.name.trim(), phone, email: d.email.trim(),
        items: orderItems, delivery,
        courier: (wd || sc) && quote && courier ? { quote_id: quote.id, courier_id: courier.courier_id } : undefined,
        human: humanToken || undefined,
        ...(second.current ? { second: true } : {}),
      },
    });
    human.reset();   // a check works once; a retry gets a fresh one
    if (!error && res?.direct) {
      const paidFee = Number(res.delivery_fee_kobo ?? 0);
      // Saved and held. The buyer sends it to the store on WhatsApp and pays the store directly.
      const where = digitalOnly ? '' : method === 'pickup' ? `Pick up: ${pickup || pickups[0]?.name || ''}`
        : method === 'park' ? `Send to bus park: ${[park.trim(), d.city.trim(), d.state].filter(Boolean).join(', ')}${company.trim() ? ` (bus: ${company.trim()})` : ''}${note.trim() ? ` · ${note.trim()}` : ''}`
        : `Deliver to: ${[d.address.trim(), d.city.trim(), d.state].filter(Boolean).join(', ')}${note.trim() ? ` (${note.trim()})` : ''}`;
      const until = new Date(res.hold_expires_at).toLocaleString('en-NG', { weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
      const text = [
        `Hello ${head?.name ?? ''}, this is my order ${res.order_reference}:`,
        ...lines.map((l) => `• ${l.q} × ${l.product.name}${l.v.label ? ` (${l.v.label})` : ''}: ${naira(l.unit * l.q)}`),
        ...bundleLines.map(({ b, q }) => `• ${q} × ${b.name} (bundle): ${naira(b.price_kobo * q)}`),
        ...(paidFee > 0 ? [`Delivery${courier && sc ? ` (${courier.name})` : method === 'park' ? ' (bus fee)' : ''}: ${naira(paidFee)}`] : []),
        `Total: ${naira(Number(res.subtotal_kobo ?? total) + paidFee)}`,
        // The total is final (no delivery fee to agree): the exact amount, tag included, so the store finds the payment at once.
        ...(paidFee > 0 || method === 'park' || method === 'pickup' || digitalOnly ? [`I will pay exactly: ${naira(payExact(Number(res.subtotal_kobo ?? total) + paidFee, res.order_reference))}`] : []),
        '',
        `Name: ${d.name.trim()}`, `Phone: ${phone}`, ...(where ? [where] : []),
        ...(method === 'park' && paidFee === 0 ? ['I will pay the bus fee at the park.'] : []),
        '',
        paidFee > 0 || method === 'park' || digitalOnly ? 'Please confirm how to pay you.' : 'Please confirm the delivery fee and how to pay you.',
        `Track it: ${res.tracking_url}`,
      ].join('\n');
      noOnlinePay();
      const token = String(res.tracking_url ?? '').split('/t/')[1];
      if (token) rememberHeld(slug, token);
      clearCart();
      setPlaced({ ref: res.order_reference, track: String(res.tracking_url ?? ''), until, wa: waLink(res.whatsapp_phone ?? head?.whatsapp_phone ?? '', text), exact: payExact(Number(res.subtotal_kobo ?? total) + paidFee, res.order_reference) });
      setState({ kind: 'idle' });
      window.scrollTo(0, 0);
      return;
    }
    if (error || !res?.checkout_url) {
      let message = 'Could not open the payment page. Nothing was charged. Try again.';
      let code = '';
      try { const body = await (error as { context?: Response })?.context?.json(); if (body?.error) message = body.error; code = body?.code ?? ''; } catch { /* keep default */ }
      if (code === 'quote_expired') { setQuote(null); setReprice((n) => n + 1); }
      if (code === 'pay_on_whatsapp') { noOnlinePay(); setState({ kind: 'idle' }); return; }
      if (code === 'open_order') { setAskSecond(true); setState({ kind: 'idle' }); return; }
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
  // The summary's delivery line: what it is, and its price or words.
  const deliveryLine: [string, string] = digitalOnly ? [t('Delivery'), t('Instant download')]
    : method === 'pickup' ? [t('Delivery'), t('Free pickup')]
    : method === 'park' ? [`${t('Delivery')} · ${t('Bus park')}`, parkFee > 0 ? naira(parkFee) : t('Pay at the park')]
    : (wd || sc) && courier ? [`${t('Delivery')} · ${courier.name}`, naira(courier.fee_kobo)]
    : wd || (sc && !noPrices) ? [t('Delivery'), t('Choose a courier')]
    : [t('Delivery'), t('Confirmed by the store')];
  const ways = 1 + (pickups.length > 0 ? 1 : 0) + (opts?.park ? 1 : 0);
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
        {showSummary && <div className="border-beam-t"><Summary fee={fee} line={deliveryLine} direct={direct} /></div>}
      </div>

      <div className="grid lg:grid-cols-[1.2fr_1fr] gap-8 lg:gap-12 items-start">
        <form id="checkout" onSubmit={pay} className="grid gap-8" noValidate>
          <Step n={1} title={t('Your details')}>
            {session ? (
              <div className="border-2 border-black p-3 flex flex-wrap items-center justify-between gap-2">
                <p className="text-sm flex items-center gap-2 min-w-0"><UserRound className="w-4 h-4 shrink-0" /> <span className="truncate">{t('Signed in as {email}', { email: session.user.email ?? '' })}</span></p>
                <button type="button" onClick={() => signOut(supabase)} className="font-tech text-[10px] uppercase underline opacity-70">{t('Not you? Sign out')}</button>
              </div>
            ) : (
              <div className="border-2 border-black grid">
                <div className="grid grid-cols-2 gap-0.5 bg-black" role="radiogroup" aria-label={t('How you check out')}>
                  {([['guest', t('Guest checkout')], ['signin', t('Sign in or create account')]] as const).map(([k, label]) => (
                    <button key={k} type="button" role="radio" aria-checked={acct === k} onClick={() => setAcct(k)}
                      className={`px-3 py-3 text-left font-bold uppercase text-xs leading-tight ${acct === k ? 'bg-black text-white' : 'bg-concrete hover:bg-slab'}`}>{label}</button>
                  ))}
                </div>
                <div className="p-3">
                  {acct === 'signin'
                    ? <BuyerSignIn back={storeReturn(base, slug, '/checkout')} email={d.email} submitLabel={t('Email me a code')} onDone={() => setAcct('guest')} />
                    : <p className="text-xs opacity-75 leading-snug">{t('No account needed. Your order is saved to your email either way, so you can sign in at {store} later to track it and order again.', { store: head?.name ?? '' })}</p>}
                </div>
              </div>
            )}
            {!session && known && !dismissed && acct === 'guest' && (
              <div role="status" className="border-2 border-[var(--accent)] p-3 grid gap-2 fade-in">
                <p className="font-bold uppercase text-sm">{t('Welcome back')}</p>
                <p className="text-sm opacity-80">{t('There is an account on {email} at {store}. Sign in with a code to fill in your details and keep this order with your others.', { email: known, store: head?.name ?? '' })}</p>
                <div className="flex flex-wrap gap-2">
                  <button type="button" onClick={() => setAcct('signin')} className="bg-black text-white px-4 py-2.5 label text-[11px] hover:bg-[var(--accent)]">{t('Sign in')}</button>
                  <button type="button" onClick={() => setDismissed(true)} className="border-2 border-black px-4 py-2.5 label text-[11px] hover:bg-black hover:text-white">{t('Continue as guest')}</button>
                </div>
              </div>
            )}
            <label className="grid gap-1.5"><span className="label text-[10px]">{t('Full name')}</span>
              <input value={d.name} onChange={set('name')} required maxLength={80} autoComplete="name" placeholder="Ada Okafor" className={field} /></label>
            <div className="grid sm:grid-cols-2 gap-3">
              <label className="grid gap-1.5"><span className="label text-[10px]">{t('Phone · for delivery')}</span>
                <input value={d.phone} onChange={set('phone')} required inputMode="tel" autoComplete="tel" placeholder="0803 123 4567" className={field} /></label>
              <label className="grid gap-1.5"><span className="label text-[10px]">{direct ? <>{t('Email')} <span className="opacity-50">{t('(optional)')}</span></> : t('Email · receipt and account')}</span>
                <input value={d.email} onChange={set('email')} onBlur={checkKnown} type="email" required={!direct} autoComplete="email" placeholder="you@example.com" className={field} /></label>
            </div>
          </Step>

          {!digitalOnly && (<Step n={2} title={t('How you get it')}>
            <div className={`grid gap-0.5 bg-black border-2 border-black ${ways === 3 ? 'sm:grid-cols-3' : ways === 2 ? 'sm:grid-cols-2' : ''}`} role="radiogroup" aria-label={t('How you get it')}>
              <Option on={method === 'delivery'} onClick={() => setMethod('delivery')} icon={<Truck className="w-5 h-5" />} title={t('Deliver to me')} body={head?.woriki_delivery || opts?.courier_prices ? t('Anywhere in Nigeria. Pick a courier and see the price before you pay.') : t('Anywhere in Nigeria. The store confirms the courier and fee with you.')} />
              {opts?.park && <Option on={method === 'park'} onClick={() => setMethod('park')} icon={<Bus className="w-5 h-5" />} title={t('Send to a bus park')} body={opts.park_fee_kobo > 0 ? t('For buyers in other states. Bus fee {fee}, paid with your order.', { fee: naira(opts.park_fee_kobo) }) : t('For buyers in other states. You pay the bus fee when you collect.')} />}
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
                {(wd || sc) && (
                  <Couriers by={wd ? 'woriki' : 'store'} onNoPrices={setNoPrices} reprice={reprice} ready={askReady} quote={quote} setQuote={setQuote} chosen={courierId} setChosen={setCourierId}
                    ask={{ merchant: slug, name: d.name, phone: d.phone.replace(/[\s().-]/g, ''), email: d.email, address: d.address, city: d.city, state: d.state,
                      items: pieces }} />
                )}
              </div>
            ) : method === 'park' ? (
              <div className="grid gap-3 fade-in">
                <label className="grid gap-1.5"><span className="label text-[10px]">{t('Bus park you collect from')}</span>
                  <input value={park} onChange={(e) => setPark(e.target.value)} required maxLength={80} placeholder="Ajilosun Motor Park" className={field} /></label>
                <div className="grid grid-cols-2 gap-3">
                  <label className="grid gap-1.5"><span className="label text-[10px]">{t('Town')}</span>
                    <input value={d.city} onChange={set('city')} required autoComplete="address-level2" placeholder="Ado-Ekiti" className={field} /></label>
                  <label className="grid gap-1.5"><span className="label text-[10px]">{t('State')}</span>
                    <select value={d.state} onChange={set('state')} className={field}>{STATES.map((x) => <option key={x}>{x}</option>)}</select></label>
                </div>
                <label className="grid gap-1.5"><span className="label text-[10px]">{t('Bus company you like')} <span className="opacity-50">{t('(optional)')}</span></span>
                  <input value={company} onChange={(e) => setCompany(e.target.value)} maxLength={60} placeholder={t('Any bus, or a company you trust')} className={field} /></label>
                <label className="grid gap-1.5"><span className="label text-[10px]">{t('Note for the store')} <span className="opacity-50">{t('(optional)')}</span></span>
                  <input value={note} onChange={(e) => setNote(e.target.value)} maxLength={200} placeholder={t('Call me when the bus leaves')} className={field} /></label>
                <p className="font-tech text-[10px] uppercase opacity-60 leading-relaxed">{t('The store puts your goods on a bus to that park and sends you the waybill number. Collect them at the park with the waybill and your phone.')}</p>
              </div>
            ) : (
              <label className="grid gap-1.5 fade-in"><span className="label text-[10px]">{t('Pick up from')}</span>
                <select value={pickup} onChange={(e) => setPickup(e.target.value)} className={field}>
                  {pickups.map((p) => <option key={p.name} value={p.name}>{p.name} · {p.area}{p.hours ? ` · ${p.hours}` : ''}</option>)}
                </select></label>
            )}
          </Step>)}

          <Step n={stepPay} title={t('Payment')}>
            {direct ? (
              <div className="border-2 border-black p-4 grid gap-2">
                <p className="flex items-center gap-2 font-bold uppercase text-sm"><MessageCircle className="w-5 h-5" /> {t('Order on WhatsApp, pay the store')}</p>
                <p className="text-sm opacity-75">{t('{store} takes payment directly. We save your order and hold your pieces, then you send it to them on WhatsApp; they confirm the delivery and tell you how to pay them. Woriki does not take or hold this payment.', { store: head?.name ?? '' })}</p>
              </div>
            ) : (
            <div className="border-2 border-black p-4 grid gap-2">
              <p className="flex items-center gap-2 font-bold uppercase text-sm"><CreditCard className="w-5 h-5" /> {t('Card or bank transfer')}</p>
              <p className="text-sm opacity-75">{t('Next you go to a secure payment page. Your pieces are held for you for {n} minutes while you pay.', { n: head?.hold_minutes ?? 15 })}</p>
            </div>
            )}
            <label className="flex items-center gap-3 font-tech text-[11px] uppercase cursor-pointer">
              <input type="checkbox" checked={remember} onChange={(e) => setRemember(e.target.checked)} className="w-4 h-4 accent-black" />
              {t('Remember my details on this device')}
            </label>
          </Step>

          <div className="grid gap-3">
            <label className="flex items-start gap-3 border-2 border-black p-3 cursor-pointer">
              <input type="checkbox" required checked={agreed} onChange={(e) => setAgreed(e.target.checked)} className="mt-0.5 w-5 h-5 shrink-0 accent-black" />
              <span className="text-sm leading-snug">{t('I agree to the terms')}: <Link to={`${base}/policies#shipping`} className="underline">{t('Shipping & delivery')}</Link> · <Link to={`${base}/policies#returns`} className="underline">{t('Returns & refunds')}</Link> · <Link to={`${base}/policies#privacy`} className="underline">{t('Privacy')}</Link> · <a href="https://woriki.app/terms" target="_blank" rel="noreferrer" className="underline">{t('Woriki terms of use')}</a></span>
            </label>
            {short.length > 0 && (
              <p role="alert" className="border-2 border-[var(--accent)] p-3 text-sm">{t('This store sells wholesale only: reach the minimum for each product to check out.')} {short.map((x) => `${x.product.name}: ${x.have} of ${x.need}`).join(' · ')}. <Link to={`${base}/`} className="underline">{t('Keep shopping')}</Link></p>
            )}
            {human.node}
            {askSecond && (
              <div role="alert" className="border-2 border-black p-3 grid gap-2 text-sm">
                <p>{t('This phone number already has an order waiting for payment at this store. Check your WhatsApp or email for its link, or place this order too.')}</p>
                <button type="submit" onClick={() => { second.current = true; }} className="justify-self-start border-2 border-black px-4 py-2 font-bold uppercase text-xs hover:bg-black hover:text-white">{t('Place this order too')}</button>
              </div>
            )}
            {!direct && testing && <p role="note" className="keep-light bg-black text-white p-3 text-sm font-bold">{t('Test mode: no real money is taken. On the payment page, use the Test cards panel.')}</p>}
            {direct ? (
              <button disabled={busy || short.length > 0} className="bg-[#25D366] text-black border-2 border-black h-14 font-bold uppercase text-base flex items-center justify-center gap-3 hover:bg-black hover:text-white disabled:opacity-60">
                <MessageCircle className="w-5 h-5" /> {busy ? t('Holding your items…') : t('Hold my order and send it on WhatsApp')}
              </button>
            ) : (
            <button disabled={busy || short.length > 0} className="bg-[var(--accent)] text-white h-14 font-bold uppercase text-base flex items-center justify-center gap-3 hover:bg-black disabled:opacity-60">
              <Lock className="w-4 h-4" /> {busy ? t('Holding your items…') : t('Pay {price}', { price: naira(grand) })}
            </button>
            )}
            {state.kind === 'error' && <p role="alert" className="font-tech text-xs uppercase text-[var(--accent)] border-l-4 border-[var(--accent)] pl-3">{state.message}</p>}
            {!direct && <p className="font-tech text-[10px] uppercase opacity-60 leading-relaxed">{t('If an item sells out before your payment lands, you get a full refund.')}</p>}
          </div>
        </form>

        <aside className="hidden lg:block sticky top-24 border-beam" aria-label="Order summary"><Summary fee={fee} line={deliveryLine} direct={direct} /></aside>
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

function Summary({ fee = 0, line, direct = false }: { fee?: number; line: [string, string]; direct?: boolean }) {
  const { head, lines, total, bundleLines } = useStore();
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
        {bundleLines.map(({ b, q }) => (
          <li key={b.id} className="px-5 py-3 flex items-center gap-3">
            <span className="relative">
              <Thumb src={b.image_url} swatch={null} size="w-14 h-14" />
              <span className="absolute -top-2 -right-2 bg-black text-white font-tech text-[10px] min-w-5 h-5 px-1 grid place-items-center tabular-nums">{q}</span>
            </span>
            <span className="flex-1 min-w-0">
              <span className="block font-bold uppercase text-xs leading-tight line-clamp-2">{b.name}</span>
              <span className="block font-tech text-[10px] uppercase opacity-60">{t('Bundle')} · {b.items.map((i) => `${i.quantity} × ${i.product}`).join(', ')}</span>
            </span>
            <span className="font-bold tabular-nums text-sm">{naira(b.price_kobo * q)}</span>
          </li>
        ))}
      </ul>
      <dl className="border-beam-t px-5 py-4 grid gap-2 font-tech text-xs uppercase">
        <div className="flex justify-between"><dt className="opacity-70">{t('Subtotal')}</dt><dd className="tabular-nums">{naira(total)}</dd></div>
        <div className="flex justify-between gap-3"><dt className="opacity-70">{line[0]}</dt>
          <dd className="tabular-nums text-right">{line[1]}</dd></div>
      </dl>
      <div className="border-beam-t px-5 py-4 flex items-baseline justify-between">
        <span className="label">{t('Total')}</span>
        <span className="text-3xl font-extrabold tracking-tightest tabular-nums">{naira(total + fee)}</span>
      </div>
      {saved > 0 && <p className="px-5 pb-4 -mt-2 font-tech text-[10px] uppercase text-[var(--accent)]">{t('Wholesale prices save you {price} on this order', { price: naira(saved) })}</p>}
      <div className="border-beam-t px-5 py-4 grid gap-1.5 font-tech text-[10px] uppercase">
        <p><span className="opacity-60">{t('Sold by')}</span> <b>{head?.name}</b>{place ? ` · ${place}` : ''}</p>
        {head?.verified && <p className="flex items-center gap-1.5"><ShieldCheck className="w-3.5 h-3.5 text-[var(--accent)]" /> {t('Verified seller · identity checked')}</p>}
        {pickups.length > 0 && <p><span className="opacity-60">{t('Pick up free at')}</span> {pickups.map((p) => `${p.name} (${p.area})`).join(', ')}</p>}
        <p className="opacity-60">{t(direct ? 'Delivery anywhere in Nigeria, arranged with the store' : 'Delivery anywhere in Nigeria, with a tracking link')}</p>
      </div>
      {direct ? (
        <ul className="border-beam-t px-5 py-4 grid gap-2 font-tech text-[10px] uppercase opacity-80">
          <li className="flex items-center gap-2"><MessageCircle className="w-3.5 h-3.5" /> {t('Agree stock, delivery and payment with the store on WhatsApp')}</li>
          <li className="flex items-center gap-2"><ShieldCheck className="w-3.5 h-3.5" /> {t('You pay the store directly; Woriki does not hold this payment')}</li>
        </ul>
      ) : (
      <ul className="border-beam-t px-5 py-4 grid gap-2 font-tech text-[10px] uppercase opacity-80">
        <li className="flex items-center gap-2"><Lock className="w-3.5 h-3.5" /> {t('Card details never reach this store')}</li>
        <li className="flex items-center gap-2"><ShieldCheck className="w-3.5 h-3.5" /> {t('Full refund if an item sells out')}</li>
        <li className="flex items-center gap-2"><Truck className="w-3.5 h-3.5" /> {t('Tracking link for every step')}</li>
      </ul>
      )}
    </div>
  );
}
