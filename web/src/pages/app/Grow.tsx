import { useEffect, useState, type FormEvent, type ReactNode } from 'react';
import { Bell, Check, Copy, Globe, Instagram, Lock, MapPin, Store as StoreIcon } from 'lucide-react';
import { supabase } from '../../lib/supabase';
import { useMerchant, type Alerts } from '../../lib/merchant';
import { friendlyError } from '../../lib/auth';
import { CATEGORIES, KINDS, type Kind } from '../../lib/directory';
import { PageHead } from './AppLayout';

const SUPABASE_URL = import.meta.env.VITE_SUPABASE_URL as string | undefined;

// Market listing (free) and the Pro tools: own domain, Instagram/Facebook
// catalogue, alerts.
export default function Grow() {
  const { current } = useMerchant();
  if (!current) return null;
  const owner = current.role === 'owner';
  const pro = current.plan === 'pro';
  return (
    <>
      <PageHead title="Market & Pro" sub="Get found by new buyers, and the tools for stores that are growing.">
        <span className={`label text-[10px] border-2 px-2 py-1 ${pro ? 'border-signal text-signal' : 'border-ink'}`}>{pro ? 'Pro plan' : 'Free plan'}</span>
      </PageHead>
      <Listing owner={owner} />
      <Upgrade owner={owner} />
      <Domain owner={owner} pro={pro} />
      <Catalogue pro={pro} />
      <AlertsForm owner={owner} pro={pro} />
    </>
  );
}

const input = 'border-beam bg-paper px-4 py-3 font-tech text-sm w-full disabled:opacity-60';

function Section({ icon, title, sub, pro, children }: { icon: ReactNode; title: string; sub: string; pro?: boolean; children: ReactNode }) {
  return (
    <section className="p-5 lg:p-8 max-w-3xl grid gap-4 border-beam-b">
      <div>
        <h2 className="text-xl font-extrabold uppercase tracking-tight flex items-center gap-2">{icon} {title}
          {pro !== undefined && <span className={`label text-[9px] border-2 px-1.5 py-0.5 ${pro ? 'border-signal text-signal' : 'border-ink'}`}>{pro ? 'Pro' : <><Lock className="w-3 h-3 inline -mt-0.5" /> Pro</>}</span>}
        </h2>
        <p className="text-sm opacity-70 max-w-[62ch]">{sub}</p>
      </div>
      {children}
    </section>
  );
}

function Listing({ owner }: { owner: boolean }) {
  const { current, reload } = useMerchant();
  const [listed, setListed] = useState(false);
  const [kind, setKind] = useState<Kind>('both');
  const [category, setCategory] = useState('');
  const [city, setCity] = useState('');
  const [tagline, setTagline] = useState('');
  const [msg, setMsg] = useState<string | null>(null);
  useEffect(() => {
    if (!current) return;
    setListed(current.listed); setKind(current.kind); setCategory(current.category ?? '');
    setCity(current.city ?? ''); setTagline(current.tagline ?? '');
  }, [current]);
  if (!current) return null;

  async function save(e: FormEvent) {
    e.preventDefault();
    const { error } = await supabase!.from('merchants').update({
      listed, kind, category: category || null, city: city.trim() || null, tagline: tagline.trim() || null,
    }).eq('id', current!.id);
    setMsg(error ? friendlyError(error.message) : listed ? 'Saved. Your store shows on Woriki Market once it has at least one product.' : 'Saved. Your store is not on Woriki Market.');
    if (!error) reload();
  }

  const place = [current.market, city].filter(Boolean).join(', ');
  return (
    <Section icon={<StoreIcon className="w-5 h-5" />} title="Woriki Market" sub="A free page where buyers find stores by market and by what they sell. Top stores are ranked by real paid orders, so selling well moves you up.">
      <form onSubmit={save} className="grid gap-4">
        <label className="flex items-start gap-3 border-beam bg-paper p-4">
          <input type="checkbox" disabled={!owner} checked={listed} onChange={(e) => setListed(e.target.checked)} className="mt-1 w-5 h-5 accent-[#FF3300]" />
          <span><span className="font-bold block">Show my store on Woriki Market</span>
            <span className="text-sm opacity-70">Buyers see your name, logo, market, what you sell and how many paid orders you have had. Never your phone number or stock.</span></span>
        </label>
        <div className="grid sm:grid-cols-2 gap-4">
          <label className="grid gap-1"><span className="label text-[10px]">I sell as</span>
            <select disabled={!owner} value={kind} onChange={(e) => setKind(e.target.value as Kind)} className={input}>
              {Object.entries(KINDS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
            </select></label>
          <label className="grid gap-1"><span className="label text-[10px]">What you sell</span>
            <select disabled={!owner} value={category} onChange={(e) => setCategory(e.target.value)} className={input}>
              <option value="">Choose…</option>
              {CATEGORIES.map((c) => <option key={c}>{c}</option>)}
            </select></label>
          <label className="grid gap-1"><span className="label text-[10px]">City or area</span>
            <input disabled={!owner} value={city} maxLength={60} onChange={(e) => setCity(e.target.value)} placeholder="Lagos Island" className={input} /></label>
          <label className="grid gap-1"><span className="label text-[10px]">One line about you</span>
            <input disabled={!owner} value={tagline} maxLength={120} onChange={(e) => setTagline(e.target.value)} placeholder="Beads and hoops by the dozen, sent nationwide" className={input} /></label>
        </div>
        <div className="border-beam bg-concrete p-4 grid gap-1 max-w-sm" aria-label="Preview of your Market card">
          <span className="label text-[9px] opacity-60">Preview</span>
          <span className="font-tech text-[9px] uppercase border-2 border-ink px-1.5 py-0.5 justify-self-start">{KINDS[kind]}</span>
          <span className="font-extrabold uppercase tracking-tight text-lg">{current.name}</span>
          {place && <span className="font-tech text-[10px] uppercase opacity-70 flex items-center gap-1"><MapPin className="w-3 h-3" /> {place}</span>}
          {tagline && <span className="text-sm">{tagline}</span>}
          <span className="font-tech text-[10px] uppercase opacity-60">{category || 'General goods'}</span>
        </div>
        <p className="text-sm opacity-70">The market name comes from Store settings. Running an advert? Link it to <b className="font-tech break-all">woriki.pages.dev/market?loc={encodeURIComponent(current.market ?? 'Balogun')}</b> so buyers land on your area.</p>
        {msg && <p role="status" className="font-tech text-xs">{msg}</p>}
        {owner && <button className="justify-self-start bg-signal text-white px-8 py-3.5 font-bold uppercase hover:bg-ink hover:text-concrete">Save listing</button>}
      </form>
    </Section>
  );
}

function Domain({ owner, pro }: { owner: boolean; pro: boolean }) {
  const { current, reload } = useMerchant();
  const [domain, setDomain] = useState('');
  const [msg, setMsg] = useState<string | null>(null);
  useEffect(() => { setDomain(current?.custom_domain ?? ''); }, [current]);
  if (!current) return null;

  async function save(e: FormEvent) {
    e.preventDefault();
    const d = domain.trim().toLowerCase().replace(/^https?:\/\//, '').replace(/\/.*$/, '') || null;
    const { error } = await supabase!.from('merchants').update({ custom_domain: d }).eq('id', current!.id);
    if (error) setMsg(error.message.includes('pro_only') ? 'Your own domain is part of Woriki Pro.' : error.message.includes('custom_domain') ? 'Enter a domain like shop.yourname.com' : friendlyError(error.message));
    else { setMsg(d ? 'Saved. We have been told, and we connect it within a day.' : 'Removed.'); reload(); }
  }

  const status = current.domain_status;
  return (
    <Section icon={<Globe className="w-5 h-5" />} pro={pro} title="Your own web address" sub="Buyers type your own address, like shop.adabeads.com, and see your store. Same stock, same checkout, same tracking.">
      <form onSubmit={save} className="grid gap-4">
        <div className="flex flex-wrap gap-2">
          <input disabled={!owner || !pro} value={domain} onChange={(e) => setDomain(e.target.value)} placeholder="shop.yourname.com" aria-label="Your domain"
            className={`${input} flex-1 min-w-[220px] w-auto`} />
          {owner && <button disabled={!pro} className="bg-ink text-concrete px-5 py-3 label hover:bg-signal hover:text-white disabled:opacity-50">Save</button>}
        </div>
        {current.custom_domain && (
          <p className="font-tech text-xs uppercase">Status: <b className={status === 'active' ? 'text-signal' : ''}>{status === 'active' ? 'Live' : 'Waiting for us to connect it'}</b></p>
        )}
        <ol className="grid gap-2 text-sm list-decimal pl-5">
          <li>Buy a domain anywhere (for example from a Nigerian .ng registrar). A sub-address like <b>shop.</b>yourname.com works best.</li>
          <li>In your domain's DNS settings, add a <b>CNAME</b> record: name <b className="font-tech">shop</b>, value <b className="font-tech">woriki.pages.dev</b>.</li>
          <li>Type the address above and save. We connect it and add the padlock (HTTPS) for you, usually within a day.</li>
        </ol>
        {msg && <p role="status" className="font-tech text-xs">{msg}</p>}
      </form>
    </Section>
  );
}

function Catalogue({ pro }: { pro: boolean }) {
  const { current } = useMerchant();
  const [copied, setCopied] = useState(false);
  if (!current) return null;
  const feed = `${SUPABASE_URL ?? ''}/functions/v1/catalog-feed?store=${current.slug}`;
  const copy = async () => { try { await navigator.clipboard.writeText(feed); setCopied(true); setTimeout(() => setCopied(false), 2000); } catch { /* no clipboard */ } };
  return (
    <Section icon={<Instagram className="w-5 h-5" />} pro={pro} title="Instagram & Facebook shop" sub="Tag your products in Instagram posts and stories. Meta reads your Woriki products from one link, so prices and sold-out items stay right.">
      <div className="flex flex-wrap gap-2">
        <code className={`border-beam bg-paper px-4 py-3 font-tech text-xs flex-1 min-w-[220px] break-all ${pro ? '' : 'opacity-50 select-none'}`}>{pro ? feed : 'Your catalogue link appears here on Pro'}</code>
        <button type="button" disabled={!pro} onClick={copy} className="bg-ink text-concrete px-5 py-3 label hover:bg-signal hover:text-white disabled:opacity-50 inline-flex items-center gap-2">
          {copied ? <><Check className="w-4 h-4" /> Copied</> : <><Copy className="w-4 h-4" /> Copy</>}
        </button>
      </div>
      <ol className="grid gap-2 text-sm list-decimal pl-5">
        <li>Open <b>Meta Commerce Manager</b> (business.facebook.com/commerce) with the Facebook account that manages your Instagram.</li>
        <li>Create a catalogue, choose <b>Data feed</b>, then <b>Scheduled feed</b>, and paste the link above. Choose daily updates.</li>
        <li>In Instagram, go to Settings, Business, <b>Shopping</b>, and pick that catalogue. Meta reviews new shops, which can take a few days.</li>
        <li>Tag products in your posts. Buyers tap the tag and land on your Woriki store to pay.</li>
      </ol>
      <p className="text-sm opacity-70">Your Instagram, TikTok and Facebook handles also show on your store. Add them in Store settings.</p>
    </Section>
  );
}

function AlertsForm({ owner, pro }: { owner: boolean; pro: boolean }) {
  const { current, reload } = useMerchant();
  const [a, setA] = useState<Alerts>({});
  const [msg, setMsg] = useState<string | null>(null);
  useEffect(() => { setA(current?.alerts ?? {}); }, [current]);
  if (!current) return null;
  const off = !owner || !pro;

  async function save(e: FormEvent) {
    e.preventDefault();
    const at = Math.max(0, Math.min(999, Math.floor(Number(a.low_stock_at ?? 3)) || 0));
    const { error } = await supabase!.from('merchants').update({ alerts: { low_stock: a.low_stock !== false, low_stock_at: at, daily_summary: a.daily_summary !== false } }).eq('id', current!.id);
    setMsg(error ? friendlyError(error.message) : 'Saved.');
    if (!error) reload();
  }

  return (
    <Section icon={<Bell className="w-5 h-5" />} pro={pro} title="Alerts" sub="Emails to you and your staff. Every plan gets an email for each paid order and wholesaler request; Pro adds these.">
      <form onSubmit={save} className="grid gap-3">
        <label className="flex items-start gap-3 border-beam bg-paper p-4">
          <input type="checkbox" disabled={off} checked={a.low_stock !== false} onChange={(e) => setA({ ...a, low_stock: e.target.checked })} className="mt-1 w-5 h-5 accent-[#FF3300]" />
          <span className="grid gap-2"><span><span className="font-bold block">Running low</span>
            <span className="text-sm opacity-70">One email the moment an item drops to your number, counting website, WhatsApp and stall sales together.</span></span>
            <span className="flex items-center gap-2 text-sm">Tell me at
              <input disabled={off} inputMode="numeric" value={a.low_stock_at ?? 3} onChange={(e) => setA({ ...a, low_stock_at: Number(e.target.value.replace(/\D/g, '') || 0) })}
                className="border-beam bg-concrete px-2 py-1 font-tech text-sm w-16 disabled:opacity-60" aria-label="Low stock number" /> pieces or fewer</span></span>
        </label>
        <label className="flex items-start gap-3 border-beam bg-paper p-4">
          <input type="checkbox" disabled={off} checked={a.daily_summary !== false} onChange={(e) => setA({ ...a, daily_summary: e.target.checked })} className="mt-1 w-5 h-5 accent-[#FF3300]" />
          <span><span className="font-bold block">Daily summary at 7pm</span>
            <span className="text-sm opacity-70">Today's paid orders and sales, what still needs sending, what is running low, and wholesalers waiting for you.</span></span>
        </label>
        {msg && <p role="status" className="font-tech text-xs">{msg}</p>}
        {owner && <button disabled={!pro} className="justify-self-start bg-signal text-white px-8 py-3.5 font-bold uppercase hover:bg-ink hover:text-concrete disabled:opacity-50">Save alerts</button>}
      </form>
    </Section>
  );
}

/** Pro: pay in naira for a month or a year. Paying switches Pro on by itself. */
function Upgrade({ owner }: { owner: boolean }) {
  const { current, reload } = useMerchant();
  const [busy, setBusy] = useState<string | null>(null);
  const [msg, setMsg] = useState<string | null>(null);
  // Back from the payment page: Pro switches on as soon as the payment lands.
  useEffect(() => {
    if (!new URLSearchParams(window.location.search).has('pro')) return;
    setMsg('Payment received. Pro switches on within a minute.');
    const id = window.setInterval(() => reload(), 5000);
    const stop = window.setTimeout(() => window.clearInterval(id), 60_000);
    return () => { window.clearInterval(id); window.clearTimeout(stop); };
  }, [reload]);
  if (!current) return null;
  const pro = current.plan === 'pro';
  const until = current.pro_until ? new Date(current.pro_until) : null;

  async function pay(period: 'month' | 'year') {
    setBusy(period); setMsg(null);
    const { data, error } = await supabase!.functions.invoke('billing', { body: { merchant_id: current!.id, period } });
    if (error || !data?.checkout_url) {
      let m = 'Could not open the payment page. Try again.';
      try { const b = await (error as { context?: Response }).context?.json(); if (b?.error) m = b.error; } catch { /* keep */ }
      setBusy(null); setMsg(m); return;
    }
    window.location.href = data.checkout_url;
  }

  return (
    <section className="mx-5 lg:mx-8 mt-8 max-w-3xl border-beam bg-ink text-concrete p-5 lg:p-6 grid gap-4">
      <div className="flex flex-wrap items-baseline justify-between gap-3">
        <p className="label text-signal">Woriki Pro</p>
        {pro && <p className="font-tech text-[10px] uppercase opacity-80">{current.enterprise ? 'Enterprise' : until ? `Active until ${until.toLocaleDateString('en-NG', { day: 'numeric', month: 'long', year: 'numeric' })}` : 'Active'}</p>}
      </div>
      <p className="text-sm opacity-90">Courier booking with live tracking, bulk order tools, ad images and QR cards, Instagram shop, alerts, 5 shops, your own address and no Woriki line.</p>
      {owner && !current.enterprise ? (
        <div className="grid sm:grid-cols-2 gap-0.5 bg-concrete/20 border-2 border-concrete/30">
          <button disabled={!!busy} onClick={() => pay('month')} className="bg-ink p-4 text-left hover:bg-signal disabled:opacity-60">
            <span className="block font-tech text-[10px] uppercase opacity-70">{pro ? 'Add a month' : 'Monthly'}</span>
            <span className="text-2xl font-extrabold">₦25,000</span><span className="opacity-70"> / month</span>
          </button>
          <button disabled={!!busy} onClick={() => pay('year')} className="bg-ink p-4 text-left hover:bg-signal disabled:opacity-60">
            <span className="block font-tech text-[10px] uppercase opacity-70">{pro ? 'Add a year' : 'Yearly'} · save ₦60,000</span>
            <span className="text-2xl font-extrabold">₦20,000</span><span className="opacity-70"> / month · ₦240,000 a year</span>
          </button>
        </div>
      ) : !owner ? <p className="text-sm opacity-80">The store owner manages the plan.</p> : null}
      <p className="text-xs opacity-70">{busy ? 'Opening the payment page…' : 'Pay by card or bank transfer. Pro switches on as soon as the payment lands; renewing early adds to your end date.'}</p>
      {msg && <p role="status" className="font-tech text-xs">{msg}</p>}
    </section>
  );
}
