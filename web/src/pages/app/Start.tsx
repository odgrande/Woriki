import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react';
import BankDetails from '../../components/BankDetails';
import { Navigate, useNavigate, useSearchParams } from 'react-router-dom';
import { Check, Copy, MessageCircle, PartyPopper } from 'lucide-react';
import { LogoC } from '../../components/Logo';
import { supabase } from '../../lib/supabase';
import { friendlyError, signOut } from '../../lib/auth';
import { useMerchant, type Merchant } from '../../lib/merchant';
import { Photos, PriceList } from './Switch';
import ProductForm, { blankVariant } from './ProductForm';
import { clearInvite, readInvite } from '../../lib/invite';
import { clearAffiliate, readAffiliate } from '../../lib/affiliate';

// Opening a store, as easy as ABC: A, tell us about the store; B, bring in
// products (an example does it in two taps); C, go live and share the link.
const STEPS = [['A', 'Your store'], ['B', 'Your products'], ['C', 'Go live']] as const;

export default function Start() {
  const { merchants, current, reload, choose } = useMerchant();
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const [hadStore] = useState(() => (merchants?.length ?? 0) > 0);
  const [step, setStep] = useState(0);
  useEffect(() => { window.scrollTo(0, 0); }, [step]);
  if (hadStore && params.get('new') !== '1') return <Navigate to="/app" replace />;

  return (
    <div className="min-h-screen flex flex-col">
      <header className="border-beam-b flex items-center justify-between gap-4 px-4 lg:px-8 py-3">
        <LogoC merchant={current?.name ?? 'New store'} />
        <button onClick={() => signOut()} className="label text-[10px] underline">Sign out</button>
      </header>
      <ol className="grid grid-cols-3 border-beam-b" aria-label="Setup steps">
        {STEPS.map(([letter, s], i) => (
          <li key={s} aria-current={i === step ? 'step' : undefined}
            className={`px-3 sm:px-4 py-3 flex items-center gap-2 sm:gap-3 min-w-0 ${i < 2 ? 'border-r-2 border-ink' : ''} ${i === step ? 'bg-ink text-concrete' : i < step ? 'text-signal' : 'opacity-60'}`}>
            <span className={`w-8 h-8 shrink-0 grid place-items-center border-2 font-extrabold text-lg ${i < step ? 'bg-signal border-signal text-white' : 'border-current'}`}>{i < step ? <Check className="w-4 h-4" /> : letter}</span>
            <span className="label text-[10px] truncate">{s}</span>
          </li>
        ))}
      </ol>
      <main className="flex-1 px-4 lg:px-8 py-8 lg:py-12">
        <div className="max-w-4xl mx-auto">
          {step === 0 && <StoreStep onDone={async (id) => { await reload(); choose(id); setStep(1); }} />}
          {step > 0 && !current && <Opening reload={reload} />}
          {step === 1 && current && <FirstProducts merchant={current} onDone={() => setStep(2)} />}
          {step === 2 && current && <GoLiveStep merchant={current} onDone={() => navigate('/app', { replace: true })} />}
        </div>
      </main>
    </div>
  );
}

/** The store was made but is not loaded yet: keep trying, and let the seller try too. */
function Opening({ reload }: { reload: () => Promise<void> }) {
  const [tries, setTries] = useState(0);
  useEffect(() => {
    if (tries >= 10) return;
    const id = window.setTimeout(async () => { await reload(); setTries((n) => n + 1); }, 2500);
    return () => window.clearTimeout(id);
  }, [tries, reload]);
  return (
    <div role="status" className="grid gap-4">
      <p className="label text-signal">Your store is made</p>
      <h1 className="text-3xl lg:text-4xl font-extrabold uppercase tracking-tightest leading-[0.95]">Opening your store…</h1>
      <p className="opacity-75">{tries < 3 ? 'One moment.' : 'This is taking longer than usual: the network may be slow. Your store is saved, nothing is lost.'}</p>
      {tries >= 3 && <button onClick={async () => { await reload(); setTries((n) => n + 1); }} className="justify-self-start bg-ink text-concrete px-6 py-3 label hover:bg-signal">Try again</button>}
    </div>
  );
}

export function StoreStep({ onDone }: { onDone: (merchantId: string) => void }) {
  const { merchants, reload } = useMerchant();
  // Details typed on the home page's sign-up come along, so nothing is typed twice.
  const pre = (() => { try { return JSON.parse(sessionStorage.getItem('woriki-signup') ?? '{}') as { business?: string; market?: string; phone?: string; sells?: string; city?: string }; } catch { return {}; } })();
  // Invited by Woriki (woriki.app/join/CODE): linked to the store once it exists.
  const invite = (() => { try { return sessionStorage.getItem('woriki-seller-invite'); } catch { return null; } })();
  const [name, setName] = useState(pre.business ?? '');
  const [slug, setSlug] = useState('');
  // Typed on the home page's sign-up, if they did; otherwise added later in Settings.
  const market = pre.market ?? '';
  const [whatsapp, setWhatsapp] = useState(pre.phone ?? '');
  const [city, setCity] = useState(pre.city ?? '');
  // Where buyers pay: buyers pay stores by bank transfer, so the store opens with it.
  const [pay, setPay] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const timer = useRef<number>();

  // Suggest a free store link as they type the name, until they edit it themselves.
  useEffect(() => {
    if (!supabase || name.trim().length < 3) return;
    window.clearTimeout(timer.current);
    timer.current = window.setTimeout(async () => {
      const { data } = await supabase!.rpc('suggest_slug', { p_name: name });
      if (typeof data === 'string') setSlug(data);
    }, 350);
  }, [name]);

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (!supabase) return;
    const wa = whatsapp.replace(/[\s().-]/g, '');
    if (name.trim().length < 2) { setError('Enter your business name.'); return; }
    if (!/^\+?\d{10,15}$/.test(wa)) { setError('Enter your WhatsApp number, like 0803 123 4567. Buyers and couriers use it.'); return; }
    if (city.trim().length < 2) { setError('Enter the town or city you send orders from.'); return; }
    if (!/ · \d{10} · /.test(pay)) { setError('Add where buyers pay you: pick your bank, the 10-digit account number and the name on the account.'); return; }
    setBusy(true); setError(null);
    // The store link is made from the name in the background.
    let link = slug;
    if (!link) {
      const { data: suggested } = await supabase.rpc('suggest_slug', { p_name: name });
      link = typeof suggested === 'string' ? suggested : '';
    }
    if (!link) { setBusy(false); setError('Check your business name: use letters or numbers.'); return; }
    // Already made on an earlier tap whose answer was lost (a dropped network): carry on with it.
    const made = merchants?.find((m) => m.slug === link);
    if (made) { await supabase.from('merchants').update({ pay_note: pay }).eq('id', made.id); setBusy(false); onDone(made.id); return; }
    const { data, error } = await supabase.rpc('create_merchant', { p_name: name, p_slug: link, p_whatsapp: wa, p_market: market || null, p_referral: readInvite() });
    if (error) {
      // The store may have been made even though the answer did not arrive: look before saying no.
      await reload();
      setBusy(false);
      setError(/fetch|network|failed to fetch|load failed/i.test(error.message)
        ? 'The network dropped. Your store may already be made: tap the button again to carry on.'
        : friendlyError(error.message));
      return;
    }
    clearInvite();
    const aff = readAffiliate();
    if (aff) { await supabase.rpc('attach_affiliate', { p_merchant: (data as { id: string }).id, p_code: aff }); clearAffiliate(); }
    const id = (data as { id: string }).id;
    // Wholesale and retail until the owner says otherwise (Settings); what they sell is picked in Market & Pro.
    await supabase.from('merchants').update({ city: city.trim(), kind: 'both', pay_note: pay }).eq('id', id);
    if (invite) {
      await supabase.rpc('accept_seller_invite', { p_code: invite, p_merchant: id });
      try { sessionStorage.removeItem('woriki-seller-invite'); } catch { /* fine */ }
    }
    setBusy(false);
    onDone(id);
  }

  const input = 'border-beam bg-paper px-4 py-3 font-tech text-sm w-full';
  return (
    <form onSubmit={submit} className="grid gap-6" noValidate>
      <div>
        <p className="label text-signal mb-2">Step A of 3 · about 1 minute</p>
        <h1 className="text-4xl lg:text-5xl font-extrabold uppercase tracking-tightest leading-[0.9] mb-3">Tell us about your store.</h1>
        <p className="opacity-70">{invite ? 'Woriki filled these in from your invite. Check them; you can change any of it later.' : 'Buyers see these. You can change any of it later.'}</p>
        <p className="mt-3 text-sm border-l-4 border-ink pl-3">Only here to shop? Your orders are in <a href="/me" className="underline font-bold">My orders</a>: the same email works for buying and for selling.</p>
      </div>
      <label className="grid gap-1"><span className="label text-[10px]">Business name</span>
        <input id="s-name" required minLength={2} maxLength={80} value={name} onChange={(e) => setName(e.target.value)} placeholder="Ada's Bead House" className={input} />
      </label>
      <div className="grid sm:grid-cols-2 gap-4">
        <label className="grid gap-1"><span className="label text-[10px]">WhatsApp number</span>
          <input id="s-wa" required inputMode="tel" autoComplete="tel" value={whatsapp} onChange={(e) => setWhatsapp(e.target.value)} placeholder="0803 123 4567" className={input} />
        </label>
        <label className="grid gap-1"><span className="label text-[10px]">Town or city you send from</span>
          <input id="s-city" required maxLength={60} list="s-cities" value={city} onChange={(e) => setCity(e.target.value)} placeholder="Lagos Island" className={input} />
          <datalist id="s-cities">{['Lagos Island', 'Ikeja', 'Lekki', 'Yaba', 'Surulere', 'Abuja', 'Ibadan', 'Port Harcourt', 'Kano', 'Onitsha', 'Aba', 'Enugu', 'Benin City', 'Abeokuta'].map((c) => <option key={c} value={c} />)}</datalist>
        </label>
      </div>
      <fieldset className="grid gap-3 border-2 border-ink p-4">
        <legend className="label text-[10px] px-1">Where buyers pay you</legend>
        <p className="text-sm opacity-80">Buyers pay you directly by bank transfer. Your bank details go on every invoice and order message. Woriki never holds your money.</p>
        <BankDetails value={pay} onChange={setPay} input={input} businessName={name} />
      </fieldset>
      <p className="text-sm opacity-80">Woriki makes your store link from your business name. Who you sell to, your market and the rest are in Settings, for when you have a minute.</p>
      {error && <p role="alert" className="font-tech text-xs text-signal">{error}</p>}
      <p className="text-xs opacity-75 -mb-3">By tapping below you agree to Woriki’s <a href="/terms" target="_blank" className="underline">terms of use</a>, <a href="/privacy" target="_blank" className="underline">privacy policy</a> and <a href="/refunds" target="_blank" className="underline">refunds & returns</a> rules, and to describe your goods honestly and deliver what buyers pay for.</p>
      <button disabled={busy} className="w-full sm:w-auto sm:justify-self-start h-14 bg-signal text-white px-8 font-bold uppercase hover:bg-ink hover:text-concrete disabled:opacity-60">
        {busy ? 'Creating…' : 'Agree and open my store'}
      </button>
    </form>
  );
}

/**
 * B: three products. The quickest way is the pasted price list (the example
 * fills it in), then photos, then one at a time. When the third product
 * lands, the page says so and points at Continue.
 */
function FirstProducts({ merchant, onDone }: { merchant: Merchant; onDone: () => void }) {
  const [mode, setMode] = useState<'list' | 'photos' | 'one'>('list');
  const [count, setCount] = useState(0);
  const [added, setAdded] = useState(false);
  const [formKey, setFormKey] = useState(0);
  const top = useRef<HTMLDivElement>(null);
  const refresh = useCallback(async (fromAdd = false) => {
    const { count: n } = await supabase!.from('products').select('id', { count: 'exact', head: true })
      .eq('merchant_id', merchant.id).eq('is_active', true).is('archived_at', null);
    setCount(n ?? 0);
    if (fromAdd) { setAdded(true); top.current?.scrollIntoView({ behavior: 'smooth', block: 'start' }); }
  }, [merchant.id]);
  useEffect(() => { refresh(); }, [refresh]);
  const enough = count >= 3;
  const tabs = [['list', 'Paste a price list (fastest)'], ['photos', 'From phone photos'], ['one', 'One at a time']] as const;
  return (
    <div className="grid gap-6">
      <div ref={top} className="scroll-mt-4">
        <p className="label text-signal mb-2">Step B of 3 · 2 minutes</p>
        <h1 className="text-4xl lg:text-5xl font-extrabold uppercase tracking-tightest leading-[0.9] mb-3">Add your first 3 products.</h1>
        <p className="opacity-70 max-w-[62ch]">Paste the price list you already send on WhatsApp, or pick photos from your gallery: all your products are made at once. Not ready? Tap “Try the example” to see how it works.</p>
      </div>
      <div className={`border-beam p-4 flex flex-wrap items-center gap-4 ${enough && added ? 'bg-ink text-concrete' : ''}`}>
        <div className="flex gap-1" aria-label={`${Math.min(count, 3)} of 3 products`}>
          {[0, 1, 2].map((i) => <span key={i} className={`w-10 h-3 ${i < count ? 'bg-signal' : enough && added ? 'bg-concrete/25' : 'bg-ink/15'}`} />)}
        </div>
        <span className="font-tech text-xs uppercase flex items-center gap-2" role="status">
          {enough ? <>{added && <PartyPopper className="w-4 h-4 text-signal" />} Done: {count} product{count === 1 ? '' : 's'} added. Tap Continue.</> : `${count} of 3 · ${3 - count} to go`}
        </span>
        {enough && <button onClick={onDone} className="ml-auto bg-signal text-white px-7 py-3.5 font-bold uppercase hover:bg-concrete hover:text-ink">Continue to C →</button>}
      </div>
      <div className="flex flex-wrap border-beam" role="tablist">
        {tabs.map(([k, label], i) => (
          <button key={k} role="tab" aria-selected={mode === k} onClick={() => setMode(k)}
            className={`flex-1 min-w-[150px] px-4 py-3 label text-[11px] ${i ? 'border-l-2 border-ink' : ''} ${mode === k ? 'bg-ink text-concrete' : 'hover:bg-paper'}`}>{label}</button>
        ))}
      </div>
      {mode === 'list' && <PriceList merchant={merchant} onDone={() => refresh(true)} />}
      {mode === 'photos' && <Photos merchant={merchant} onDone={() => refresh(true)} />}
      {mode === 'one' && (
        <ProductForm key={formKey} merchant={merchant} initial={{ name: '', description: '', moq: '12', variants: [blankVariant('')] }}
          submitLabel="Save product" onSaved={() => { setFormKey((k) => k + 1); refresh(true); }} />
      )}
      <button onClick={onDone} className="justify-self-start label text-[10px] underline">{enough ? 'Continue' : 'Skip for now (buyers see your store once it has 3 products)'}</button>
    </div>
  );
}

/** C: the link, what happens next (Woriki's check), and sharing. */
function GoLiveStep({ merchant, onDone }: { merchant: Merchant; onDone: () => void }) {
  const url = `${window.location.origin}/s/${merchant.slug}`;
  const [copied, setCopied] = useState(false);
  const message = `Shop ${merchant.name} on Woriki: see what's in stock, pick your colours and pay by card or transfer. ${url}`;
  return (
    <div className="grid gap-6">
      <div>
        <p className="label text-signal mb-2">Step C of 3 · almost done</p>
        <h1 className="text-4xl lg:text-5xl font-extrabold uppercase tracking-tightest leading-[0.9]">Your store is set up.</h1>
      </div>
      <ol className="border-beam bg-paper divide-y-2 divide-ink/10">
        {[
          ['Your store link is ready', url],
          ['Your store opens at once', 'As soon as it has 3 products, your WhatsApp number and your town. Woriki also looks at every new store and emails you if anything needs fixing.'],
          ['Share it now', 'Buyers who open the link before then see “coming soon”, so nobody lands on an empty page.'],
        ].map(([h, b], i) => (
          <li key={h} className="p-4 grid grid-cols-[auto_1fr] gap-3">
            <span className="w-7 h-7 grid place-items-center bg-ink text-concrete font-extrabold text-sm">{i + 1}</span>
            <span className="min-w-0"><b className="block">{h}</b><span className="text-sm opacity-75 break-all">{b}</span></span>
          </li>
        ))}
      </ol>
      <div className="flex flex-wrap gap-2">
        <button onClick={async () => { try { await navigator.clipboard.writeText(url); setCopied(true); } catch { /* select manually */ } }}
          className="border-beam px-5 py-3 label flex items-center gap-2 hover:bg-ink hover:text-concrete"><Copy className="w-4 h-4" /> {copied ? 'Copied' : 'Copy link'}</button>
        <a href={`https://wa.me/?text=${encodeURIComponent(message)}`} target="_blank" rel="noreferrer"
          className="bg-[#25D366] text-black px-5 py-3 label font-bold flex items-center gap-2 hover:bg-ink hover:text-concrete"><MessageCircle className="w-4 h-4" /> Share on WhatsApp</a>
        <a href={url} target="_blank" rel="noreferrer" className="border-beam px-5 py-3 label hover:bg-ink hover:text-concrete">See my store</a>
      </div>
      <button onClick={onDone} className="justify-self-start bg-signal text-white px-8 py-4 font-bold uppercase hover:bg-ink hover:text-concrete">Go to my dashboard</button>
    </div>
  );
}
