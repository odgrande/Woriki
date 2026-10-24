import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react';
import { Navigate, useNavigate, useSearchParams } from 'react-router-dom';
import { Check, Copy, MessageCircle } from 'lucide-react';
import { LogoC } from '../../components/Logo';
import { supabase } from '../../lib/supabase';
import { friendlyError, signOut } from '../../lib/auth';
import { useMerchant, type Merchant } from '../../lib/merchant';
import { Photos, PriceList } from './Switch';
import ProductForm, { blankVariant } from './ProductForm';
import { clearInvite, readInvite } from '../../lib/invite';

// Three steps, one screen each: name the store, add one product, share the link.
const STEPS = ['Your store', 'First 3 products', 'Share'];

export default function Start() {
  const { merchants, current, reload, choose } = useMerchant();
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const [hadStore] = useState(() => (merchants?.length ?? 0) > 0);
  const [step, setStep] = useState(0);
  if (hadStore && params.get('new') !== '1') return <Navigate to="/app" replace />;

  return (
    <div className="min-h-screen flex flex-col">
      <header className="border-beam-b flex items-center justify-between gap-4 px-4 lg:px-8 py-3">
        <LogoC merchant={current?.name ?? 'New store'} />
        <button onClick={() => signOut()} className="label text-[10px] underline">Sign out</button>
      </header>
      <ol className="grid grid-cols-3 border-beam-b" aria-label="Setup steps">
        {STEPS.map((s, i) => (
          <li key={s} className={`px-4 py-3 label text-[10px] flex items-center gap-2 ${i < 2 ? 'border-r-2 border-ink' : ''} ${i === step ? 'bg-ink text-concrete' : i < step ? 'text-signal' : 'opacity-60'}`}>
            <span className={`w-5 h-5 grid place-items-center border-2 ${i < step ? 'bg-signal border-signal text-white' : 'border-current'}`}>{i < step ? <Check className="w-3 h-3" /> : i + 1}</span>
            <span className="truncate">{s}</span>
          </li>
        ))}
      </ol>
      <main className="flex-1 px-4 lg:px-8 py-8 lg:py-12">
        <div className="max-w-4xl mx-auto">
          {step === 0 && <StoreStep onDone={async (id) => { await reload(); choose(id); setStep(1); }} />}
          {step === 1 && current && <FirstProducts merchant={current} onDone={() => setStep(2)} />}
          {step === 2 && current && <ShareStep slug={current.slug} name={current.name} onDone={() => navigate('/app', { replace: true })} />}
        </div>
      </main>
    </div>
  );
}

function StoreStep({ onDone }: { onDone: (merchantId: string) => void }) {
  // Details typed on the home page's sign-up come along, so nothing is typed twice.
  const pre = (() => { try { return JSON.parse(sessionStorage.getItem('woriki-signup') ?? '{}') as { business?: string; market?: string; phone?: string }; } catch { return {}; } })();
  const [name, setName] = useState(pre.business ?? '');
  const [slug, setSlug] = useState('');
  const [slugEdited, setSlugEdited] = useState(false);
  const [market, setMarket] = useState(pre.market ?? '');
  const [whatsapp, setWhatsapp] = useState(pre.phone ?? '');
  const [city, setCity] = useState('');
  const [busy, setBusy] = useState(false);
  const [agreed, setAgreed] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const timer = useRef<number>();

  // Suggest a free store link as they type the name, until they edit it themselves.
  useEffect(() => {
    if (slugEdited || !supabase || name.trim().length < 3) return;
    window.clearTimeout(timer.current);
    timer.current = window.setTimeout(async () => {
      const { data } = await supabase!.rpc('suggest_slug', { p_name: name });
      if (typeof data === 'string') setSlug(data);
    }, 350);
  }, [name, slugEdited]);

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (!supabase) return;
    const wa = whatsapp.replace(/[\s().-]/g, '');
    if (!/^\+?\d{10,15}$/.test(wa)) { setError('Enter your WhatsApp number, like 0803 123 4567. Buyers and couriers use it.'); return; }
    if (city.trim().length < 2) { setError('Enter the town or city you send orders from.'); return; }
    if (!agreed) { setError('Tick the box to agree to the seller terms first.'); return; }
    setBusy(true); setError(null);
    const { data, error } = await supabase.rpc('create_merchant', { p_name: name, p_slug: slug, p_whatsapp: wa, p_market: market || null, p_referral: readInvite() });
    setBusy(false);
    if (error) { setError(friendlyError(error.message)); return; }
    clearInvite();
    const id = (data as { id: string }).id;
    await supabase.from('merchants').update({ city: city.trim() }).eq('id', id);
    onDone(id);
  }

  const input = 'border-beam bg-paper px-4 py-3 font-tech text-sm w-full';
  return (
    <form onSubmit={submit} className="grid gap-6 max-w-xl">
      <div>
        <h1 className="text-4xl lg:text-5xl font-extrabold uppercase tracking-tightest leading-[0.9] mb-3">Name your store.</h1>
        <p className="opacity-70">A few quick answers. Buyers see these, and you can change them any time.</p>
      </div>
      <label className="grid gap-1"><span className="label text-[10px]">Business name</span>
        <input id="s-name" required minLength={2} maxLength={80} value={name} onChange={(e) => setName(e.target.value)} placeholder="Ada's Bead House" className={input} />
      </label>
      <label className="grid gap-1"><span className="label text-[10px]">Your store link</span>
        <div className="flex border-beam bg-paper">
          <span className="px-3 py-3 font-tech text-xs opacity-60 border-r-2 border-ink whitespace-nowrap">woriki.app/s/</span>
          <input id="s-slug" required value={slug} onChange={(e) => { setSlugEdited(true); setSlug(e.target.value.toLowerCase().replace(/[^a-z0-9-]/g, '')); }}
            placeholder="adas-bead-house" className="px-3 py-3 font-tech text-sm w-full min-w-0 bg-paper" />
        </div>
      </label>
      <div className="grid sm:grid-cols-2 gap-4">
        <label className="grid gap-1"><span className="label text-[10px]">WhatsApp number</span>
          <input id="s-wa" required inputMode="tel" autoComplete="tel" value={whatsapp} onChange={(e) => setWhatsapp(e.target.value)} placeholder="0803 123 4567" className={input} />
        </label>
        <label className="grid gap-1"><span className="label text-[10px]">Town or city you send from</span>
          <input id="s-city" required maxLength={60} list="s-cities" value={city} onChange={(e) => setCity(e.target.value)} placeholder="Lagos Island" className={input} />
          <datalist id="s-cities">{['Lagos Island', 'Ikeja', 'Lekki', 'Yaba', 'Surulere', 'Abuja', 'Ibadan', 'Port Harcourt', 'Kano', 'Onitsha', 'Aba', 'Enugu', 'Benin City', 'Abeokuta'].map((c) => <option key={c} value={c} />)}</datalist>
        </label>
        <label className="grid gap-1 sm:col-span-2"><span className="label text-[10px]">Market (optional)</span>
          <input id="s-market" maxLength={80} value={market} onChange={(e) => setMarket(e.target.value)} placeholder="Balogun" className={input} />
        </label>
      </div>
      <label className="flex items-start gap-3 border-2 border-ink p-3 cursor-pointer">
        <input type="checkbox" checked={agreed} onChange={(e) => setAgreed(e.target.checked)} className="mt-0.5 w-5 h-5 shrink-0 accent-[#FF3300]" />
        <span className="text-sm leading-snug">I agree to Woriki’s <a href="/terms" target="_blank" className="underline">terms of use</a>, <a href="/privacy" target="_blank" className="underline">privacy policy</a> and <a href="/refunds" target="_blank" className="underline">refunds & returns</a> rules, and to describe my goods honestly and deliver what buyers pay for.</span>
      </label>
      {error && <p role="alert" className="font-tech text-xs text-signal">{error}</p>}
      <button disabled={busy} className="justify-self-start bg-signal text-white px-8 py-3.5 font-bold uppercase hover:bg-ink hover:text-concrete disabled:opacity-60">
        {busy ? 'Creating…' : 'Create my store'}
      </button>
    </form>
  );
}

function ShareStep({ slug, name, onDone }: { slug: string; name: string; onDone: () => void }) {
  const url = `${window.location.origin}/s/${slug}`;
  const [copied, setCopied] = useState(false);
  const message = `Shop ${name} on Woriki: see what's in stock, pick your colours and pay by card or transfer. ${url}`;
  return (
    <div className="grid gap-6 max-w-xl">
      <h1 className="text-4xl lg:text-5xl font-extrabold uppercase tracking-tightest leading-[0.9]">Share your store.</h1>
      <p className="opacity-70">Share this link in WhatsApp chats, your status and Instagram bio. Buyers do not need an app.</p>
      <div className="border-beam bg-paper p-4 font-tech text-sm break-all">{url}</div>
      <div className="flex flex-wrap gap-2">
        <button onClick={async () => { try { await navigator.clipboard.writeText(url); setCopied(true); } catch { /* select manually */ } }}
          className="border-beam px-5 py-3 label flex items-center gap-2 hover:bg-ink hover:text-concrete"><Copy className="w-4 h-4" /> {copied ? 'Copied' : 'Copy link'}</button>
        <a href={`https://wa.me/?text=${encodeURIComponent(message)}`} target="_blank" rel="noreferrer"
          className="bg-[#25D366] text-black px-5 py-3 label font-bold flex items-center gap-2 hover:bg-ink hover:text-concrete"><MessageCircle className="w-4 h-4" /> Share on WhatsApp</a>
        <a href={url} target="_blank" rel="noreferrer" className="border-beam px-5 py-3 label hover:bg-ink hover:text-concrete">Open my store</a>
      </div>
      <button onClick={onDone} className="justify-self-start bg-signal text-white px-8 py-3.5 font-bold uppercase hover:bg-ink hover:text-concrete">Go to my dashboard</button>
    </div>
  );
}

/**
 * Step 2: the store opens to buyers at 3 products. The quickest ways first:
 * phone photos or a pasted price list make all three in one go.
 */
function FirstProducts({ merchant, onDone }: { merchant: Merchant; onDone: () => void }) {
  const [mode, setMode] = useState<'photos' | 'list' | 'one'>('photos');
  const [count, setCount] = useState(0);
  const [formKey, setFormKey] = useState(0);
  const refresh = useCallback(async () => {
    const { count: n } = await supabase!.from('products').select('id', { count: 'exact', head: true })
      .eq('merchant_id', merchant.id).eq('is_active', true).is('archived_at', null);
    setCount(n ?? 0);
  }, [merchant.id]);
  useEffect(() => { refresh(); }, [refresh]);
  const open = count >= 3;
  const tabs = [['photos', 'From phone photos'], ['list', 'Paste a price list'], ['one', 'One at a time']] as const;
  return (
    <div className="grid gap-6">
      <div>
        <h1 className="text-4xl lg:text-5xl font-extrabold uppercase tracking-tightest leading-[0.9] mb-3">Add your first 3 products.</h1>
        <p className="opacity-70 max-w-[62ch]">Your store opens to buyers when it has 3 products on sale. Pick photos from your gallery or paste the price list you send on WhatsApp, and they are all made at once.</p>
      </div>
      <div className="border-beam p-4 flex flex-wrap items-center gap-4">
        <div className="flex gap-1" aria-label={`${count} of 3 products`}>
          {[0, 1, 2].map((i) => <span key={i} className={`w-10 h-3 ${i < count ? 'bg-signal' : 'bg-ink/15'}`} />)}
        </div>
        <span className="font-tech text-xs uppercase">{open ? 'Your store is open to buyers' : `${count} of 3 · ${3 - count} to go`}</span>
        {open && <button onClick={onDone} className="ml-auto bg-signal text-white px-6 py-3 font-bold uppercase hover:bg-ink hover:text-concrete">Continue</button>}
      </div>
      <div className="flex flex-wrap border-beam" role="tablist">
        {tabs.map(([k, label], i) => (
          <button key={k} role="tab" aria-selected={mode === k} onClick={() => setMode(k)}
            className={`flex-1 min-w-[150px] px-4 py-3 label text-[11px] ${i ? 'border-l-2 border-ink' : ''} ${mode === k ? 'bg-ink text-concrete' : 'hover:bg-paper'}`}>{label}</button>
        ))}
      </div>
      {mode === 'photos' && <Photos merchant={merchant} onDone={() => refresh()} />}
      {mode === 'list' && <PriceList merchant={merchant} onDone={() => refresh()} />}
      {mode === 'one' && (
        <ProductForm key={formKey} merchant={merchant} initial={{ name: '', description: '', moq: '12', variants: [blankVariant('')] }}
          submitLabel="Save product" onSaved={() => { setFormKey((k) => k + 1); refresh(); }} />
      )}
      <button onClick={onDone} className="justify-self-start label text-[10px] underline">{open ? 'Continue' : 'Skip for now (your store stays hidden)'}</button>
    </div>
  );
}
