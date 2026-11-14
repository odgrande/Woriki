import { useCallback, useEffect, useState, type FormEvent, type ReactNode } from 'react';
import { soon } from '../../lib/flags';
import { ADDONS, type AddonId } from '../../lib/plan';
import { Bell, Check, Copy, Gift, Globe, Instagram, Lock, MapPin, Store as StoreIcon } from 'lucide-react';
import { supabase } from '../../lib/supabase';
import { useMerchant, type Alerts } from '../../lib/merchant';
import { friendlyError } from '../../lib/auth';
import { KINDS, type Kind } from '../../lib/directory';
import CategoryPicker from '../../components/CategoryPicker';
import { PageHead } from './AppLayout';
import { COMPANY } from '../../lib/company';
import Throne from './Throne';
import Featured from './Featured';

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
      <PageHead title="Market & Pro" sub="Pro for growing wholesalers, invite other sellers, and what is coming next.">
        <span className={`label text-[10px] border-2 px-2 py-1 ${pro ? 'border-signal text-signal' : 'border-ink'}`}>{pro ? 'Pro plan' : 'Free plan'}</span>
      </PageHead>
      {!pro && !current.enterprise && <Upgrade key="upgrade" owner={owner} />}
      {soon('market') ? <MarketSoon /> : <><Listing owner={owner} /><Featured owner={owner} /><Throne owner={owner} /></>}
      {(pro || current.enterprise) && <Upgrade key="upgrade" owner={owner} />}
      <Invite owner={owner} />
      <Domain owner={owner} pro={pro} />
      <Catalogue pro={pro} />
      <AlertsForm owner={owner} pro={pro} />
      <AddOns />
    </>
  );
}

const input = 'border-beam bg-paper px-4 py-3 font-tech text-sm w-full disabled:opacity-60';

function Section({ icon, title, sub, pro, children }: { icon: ReactNode; title: string; sub: string; pro?: boolean; children: ReactNode }) {
  return (
    <section className="p-5 lg:p-8 grid gap-4 border-beam-b">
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
  // Woriki Market lists a store once Woriki has reviewed and approved it, or once it is verified.
  const [verified, setVerified] = useState(true);
  useEffect(() => {
    if (!current || !supabase) return;
    supabase.rpc('market_eligible', { p_merchant: current.id }).then(({ data, error }) => setVerified(error ? true : data === true));
  }, [current?.id]); // eslint-disable-line react-hooks/exhaustive-deps -- only when the store changes, not on every refresh
  const [kind, setKind] = useState<Kind>('both');
  const [category, setCategory] = useState('');
  const [city, setCity] = useState('');
  const [tagline, setTagline] = useState('');
  const [msg, setMsg] = useState<string | null>(null);
  useEffect(() => {
    if (!current) return;
    setListed(current.listed); setKind(current.kind); setCategory(current.category ?? '');
    setCity(current.city ?? ''); setTagline(current.tagline ?? '');
  }, [current?.id]); // eslint-disable-line react-hooks/exhaustive-deps -- only when the store changes, not on every refresh
  if (!current) return null;

  async function save(e: FormEvent) {
    e.preventDefault();
    const { error } = await supabase!.from('merchants').update({
      listed, kind, category: category || null, city: city.trim() || null, tagline: tagline.trim() || null,
    }).eq('id', current!.id);
    setMsg(error ? friendlyError(error.message) : listed ? 'Saved. Your store shows on Woriki Market once it has 3 products on sale.' : 'Saved. Your store is not on Woriki Market.');
    if (!error) reload();
  }

  const place = [current.market, city].filter(Boolean).join(', ');
  return (
    <Section icon={<StoreIcon className="w-5 h-5" />} title="Woriki Market" sub="A free page where buyers find stores by market and by what they sell. Top stores are ranked by real paid orders, so selling well moves you up.">
      <form onSubmit={save} className="grid gap-4">
        <label className="flex items-start gap-3 border-beam bg-paper p-4">
          <input type="checkbox" disabled={!owner || (!verified && !listed)} checked={listed} onChange={(e) => setListed(e.target.checked)} className="mt-1 w-5 h-5 accent-[#FF3300]" />
          <span><span className="font-bold block">Show my store on Woriki Market</span>
            <span className="text-sm opacity-70">Buyers see your name, logo, market, what you sell and how many paid orders you have had. Never your phone number or stock.</span>
            {!verified && <span className="block text-sm font-semibold text-signal mt-1">Woriki looks at every new store, usually within a day of it opening. Once it has, you can show your store here. Questions? Email <a href="mailto:support@woriki.app" className="underline">support@woriki.app</a>.</span>}</span>
        </label>
        <div className="grid sm:grid-cols-2 gap-4">
          <label className="grid gap-1"><span className="label text-[10px]">I sell as</span>
            <select disabled={!owner} value={kind} onChange={(e) => setKind(e.target.value as Kind)} className={input}>
              {Object.entries(KINDS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
            </select></label>
          <div className="grid gap-1 sm:col-span-2"><span className="label text-[10px]">What you sell · up to two, or Other to type it</span>
            <CategoryPicker key={current.id} value={category || null} onChange={(v) => setCategory(v ?? '')} disabled={!owner} /></div>
          <label className="grid gap-1"><span className="label text-[10px]">City or area</span>
            <input disabled={!owner} value={city} maxLength={60} onChange={(e) => setCity(e.target.value)} placeholder="Lagos Island" className={input} /></label>
          <label className="grid gap-1"><span className="label text-[10px]">One line about you</span>
            <input disabled={!owner} value={tagline} maxLength={120} onChange={(e) => setTagline(e.target.value)} placeholder="Beads and earrings by the dozen, sent nationwide" className={input} /></label>
        </div>
        <div className="border-beam bg-concrete p-4 grid gap-1 max-w-sm" aria-label="Preview of your Market card">
          <span className="label text-[9px] opacity-60">Preview</span>
          <span className="font-tech text-[9px] uppercase border-2 border-ink px-1.5 py-0.5 justify-self-start">{KINDS[kind]}</span>
          <span className="font-extrabold uppercase tracking-tight text-lg">{current.name}</span>
          {place && <span className="font-tech text-[10px] uppercase opacity-70 flex items-center gap-1"><MapPin className="w-3 h-3" /> {place}</span>}
          {tagline && <span className="text-sm">{tagline}</span>}
          <span className="font-tech text-[10px] uppercase opacity-60">{category || 'General goods'}</span>
        </div>
        <p className="text-sm opacity-70">The market name comes from Store settings. Running an advert? Link it to <b className="font-tech break-all">woriki.app/market?loc={encodeURIComponent(current.market ?? 'Balogun')}</b> so buyers land on your area.</p>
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
  useEffect(() => { setDomain(current?.custom_domain ?? ''); }, [current?.id]); // eslint-disable-line react-hooks/exhaustive-deps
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
  useEffect(() => { setA(current?.alerts ?? {}); }, [current?.id]); // eslint-disable-line react-hooks/exhaustive-deps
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
type Coupon = { code: string; kind: 'percent_off' | 'free_month'; percent: number | null; reason: string; expires_at: string; used_at: string | null };
type Referral = { code: string; joined: number; paid: number; coupons: Coupon[] };

/** The owner's invite link, counts and coupons. Staff see nothing here. */
function useReferral(owner: boolean) {
  const { current } = useMerchant();
  const [r, setR] = useState<Referral | null>(null);
  const load = useCallback(() => {
    if (!owner || !current || !supabase) return;
    supabase.rpc('referral_summary', { p_merchant: current.id }).then(({ data }) => setR((data as Referral) ?? null));
  }, [owner, current]);
  useEffect(() => { load(); }, [load]);
  return { r, reload: load };
}

const PRICE = { month: 1500000, year: 14400000 };
const fmt = (kobo: number) => `₦${Math.round(kobo / 100).toLocaleString('en-NG')}`;
const usable = (c: Coupon) => !c.used_at && new Date(c.expires_at) > new Date();

function Upgrade({ owner }: { owner: boolean }) {
  const { current, reload } = useMerchant();
  const { r, reload: reloadRef } = useReferral(owner);
  const [busy, setBusy] = useState<string | null>(null);
  const [msg, setMsg] = useState<string | null>(null);
  const [useCoupon, setUseCoupon] = useState(true);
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
  // The Pro offer's coupons come first (one per monthly payment), then an invite discount.
  const pct = (r?.coupons ?? []).filter((c) => c.kind === 'percent_off' && usable(c));
  const discount = pct.find((c) => c.reason === 'launch_offer') ?? pct[0];
  const offerLeft = pct.filter((c) => c.reason === 'launch_offer').length;
  const monthlyOnly = discount?.reason === 'launch_offer';
  const off = discount && useCoupon ? discount.percent ?? 0 : 0;
  const offFor = (p: 'month' | 'year') => (monthlyOnly && p === 'year' ? 0 : off);
  const price = (p: 'month' | 'year') => (PRICE[p] * (100 - offFor(p))) / 100;
  // A trial: Pro that started from "Try Pro free" and has not been paid for since.
  const trial = pro && !!current.pro_trial_used_at && !!until && until.getTime() - Date.parse(current.pro_trial_used_at) <= 30 * 864e5 + 60_000;
  const canTrial = owner && !pro && !current.enterprise && !current.pro_trial_used_at;

  async function startTrial() {
    setBusy('trial'); setMsg(null);
    const { data, error } = await supabase!.rpc('start_pro_trial', { p_merchant: current!.id });
    setBusy(null);
    if (error) { setMsg(error.message.includes('trial_used') ? 'This store or your account has already used its free trial. Pick monthly or yearly below.' : error.message.includes('already_pro') ? 'Pro is already on.' : 'Could not start the trial. Try again.'); return; }
    setMsg(`Pro is on until ${new Date(data as string).toLocaleString('en-NG', { weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })}. Try everything.`);
    reload();
  }

  async function pay(period: 'month' | 'year') {
    setBusy(period); setMsg(null);
    const { data, error } = await supabase!.functions.invoke('billing', { body: { merchant_id: current!.id, period, coupon: offFor(period) ? discount!.code : undefined } });
    if (error || !data?.checkout_url) {
      let m = 'Could not open the payment page. Try again.';
      try { const b = await (error as { context?: Response }).context?.json(); if (b?.error) m = b.error; } catch { /* keep */ }
      setBusy(null); setMsg(m); return;
    }
    window.location.href = data.checkout_url;
  }

  return (
    <section id="upgrade" className="mx-5 lg:mx-8 mt-8 border-beam bg-ink text-concrete p-5 lg:p-6 grid gap-4 scroll-mt-24">
      <div className="flex flex-wrap items-baseline justify-between gap-3">
        <p className="label text-signal">Woriki Pro</p>
        {pro && <p className="font-tech text-[10px] uppercase opacity-80">{current.enterprise ? 'Enterprise' : until ? `Active until ${until.toLocaleDateString('en-NG', { day: 'numeric', month: 'long', year: 'numeric' })}` : 'Active'}</p>}
      </div>
      <p className="text-sm opacity-90"><b>For growing wholesalers:</b> staff accounts with a record of who sold what, up to 5 shops, your own web address, and your business report every evening at 7pm. Also: you plus 2 staff, phone alerts for low stock, wholesaler requests and buyer replies, phone alerts for your buyers on their orders, speak to record stock, bulk order tools, ad images and QR cards, an Instagram and Facebook shop, 5 shops, your own address and no Woriki line. New-order phone alerts and courier booking are free on every plan.</p>
      {trial && until && <p className="border-2 border-signal px-4 py-3 font-tech text-[11px] uppercase">Pro trial · ends {until.toLocaleString('en-NG', { weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })} · then back to Free by itself, unless you pay below</p>}
      {canTrial && (
        <div className="grid gap-2 border-2 border-signal p-4">
          <p className="font-extrabold uppercase tracking-tight">Try Pro free for 30 days</p>
          <p className="text-sm opacity-80">Every Pro feature, no card needed. After 30 days your store goes back to Free by itself; nothing is lost.</p>
          <button disabled={!!busy} onClick={startTrial} className="justify-self-start bg-signal text-white px-5 py-3 label font-bold hover:bg-concrete hover:text-ink disabled:opacity-60">{busy === 'trial' ? 'Starting…' : 'Start my free trial'}</button>
        </div>
      )}
      {discount && owner && !current.enterprise && (
        <label className="flex items-center gap-3 border-2 border-signal px-4 py-3 font-tech text-[11px] uppercase">
          <input type="checkbox" checked={useCoupon} onChange={(e) => setUseCoupon(e.target.checked)} className="w-4 h-4 accent-[#FF3300]" />
          {monthlyOnly
            ? <span>Pro offer: <b className="text-signal">{discount.percent}% off</b> monthly Pro · {offerLeft} discounted month{offerLeft === 1 ? '' : 's'} left · use by {new Date(discount.expires_at).toLocaleDateString('en-NG', { day: 'numeric', month: 'short' })}</span>
            : <span>Invite discount: <b className="text-signal">{discount.percent}% off</b> this payment · until {new Date(discount.expires_at).toLocaleDateString('en-NG', { day: 'numeric', month: 'short' })}</span>}
        </label>
      )}
      {owner && !current.enterprise ? (
        <div className="grid sm:grid-cols-2 gap-0.5 bg-concrete/20 border-2 border-concrete/30">
          <button disabled={!!busy} onClick={() => pay('month')} className="bg-ink p-4 text-left hover:bg-signal disabled:opacity-60">
            <span className="block font-tech text-[10px] uppercase opacity-70">{pro ? 'Add a month' : 'Monthly'}</span>
            {offFor('month') > 0 && <s className="font-tech text-xs opacity-60 mr-2">{fmt(PRICE.month)}</s>}
            <span className="text-2xl font-extrabold">{fmt(price('month'))}</span><span className="opacity-70"> / month</span>
          </button>
          <button disabled={!!busy} onClick={() => pay('year')} className="bg-ink p-4 text-left hover:bg-signal disabled:opacity-60">
            <span className="block font-tech text-[10px] uppercase opacity-70">{pro ? 'Add a year' : 'Yearly'} · save ₦36,000</span>
            {offFor('year') > 0 && <s className="font-tech text-xs opacity-60 mr-2">{fmt(PRICE.year)}</s>}
            <span className="text-2xl font-extrabold">{fmt(price('year'))}</span><span className="opacity-70"> a year</span>
          </button>
        </div>
      ) : !owner ? <p className="text-sm opacity-80">The store owner manages the plan.</p> : null}
      <p className="text-xs opacity-70">{busy ? 'Opening the payment page…' : 'Pay by card or bank transfer. Pro switches on as soon as the payment lands; renewing early adds to your end date.'}</p>
      {msg && <p role="status" className="font-tech text-xs">{msg}</p>}
      {owner && <FreeMonths coupons={r?.coupons ?? []} onUsed={() => { reload(); reloadRef(); }} blocked={current.enterprise || (pro && !until)} />}
      {!current.enterprise && (
        <div id="enterprise" className="border-t-2 border-concrete/30 pt-4 grid gap-2 scroll-mt-24">
          <p className="label text-signal">Enterprise</p>
          <p className="text-sm opacity-90">For big wholesalers: several stores or brands under one team, unlimited staff, up to 50 shops and warehouses, your systems connected, and set-up done with you. Priced for your size.</p>
          <a href={`mailto:${COMPANY.emails.support}?subject=${encodeURIComponent(`Enterprise for ${current.name}`)}&body=${encodeURIComponent(`Store: ${current.name} (woriki.app/s/${current.slug})\nShops or brands: \nStaff: \nWhat we need: \n`)}`}
            className="justify-self-start border-2 border-concrete px-5 py-3 label font-bold hover:bg-concrete hover:text-ink">Ask for Enterprise</a>
          <p className="text-xs opacity-70">Opens an email to the Woriki team with your store filled in. We reply within one working day.</p>
        </div>
      )}
    </section>
  );
}

function FreeMonths({ coupons, onUsed, blocked }: { coupons: Coupon[]; onUsed: () => void; blocked: boolean }) {
  const { current } = useMerchant();
  const [msg, setMsg] = useState<string | null>(null);
  const free = coupons.filter((c) => c.kind === 'free_month' && usable(c));
  if (!free.length || !current) return null;
  async function redeem(code: string) {
    const { data, error } = await supabase!.rpc('redeem_free_month', { p_merchant: current!.id, p_code: code });
    if (error) setMsg(error.message.includes('not_needed') ? 'Your Pro has no end date, so there is nothing to add.' : 'That free month could not be used. Refresh and try again.');
    else { setMsg(`Done. Pro now runs until ${new Date(data as string).toLocaleDateString('en-NG', { day: 'numeric', month: 'long', year: 'numeric' })}.`); onUsed(); }
  }
  return (
    <div className="grid gap-2 border-t-2 border-concrete/20 pt-4">
      <p className="label text-[11px] flex items-center gap-2"><Gift className="w-4 h-4 text-signal" /> {free.length} free month{free.length === 1 ? '' : 's'} of Pro from invites</p>
      <div className="flex flex-wrap gap-2">
        {free.map((c) => (
          <button key={c.code} disabled={blocked} onClick={() => redeem(c.code)} className="border-2 border-concrete/40 px-4 py-2 label text-[10px] hover:bg-signal hover:border-signal disabled:opacity-50">
            Use free month · until {new Date(c.expires_at).toLocaleDateString('en-NG', { day: 'numeric', month: 'short', year: 'numeric' })}
          </button>
        ))}
      </div>
      {msg && <p role="status" className="font-tech text-xs">{msg}</p>}
    </div>
  );
}

/** Invite other sellers: they get 20% off Pro, you get a free month when they go Pro. */
function Invite({ owner }: { owner: boolean }) {
  const { r } = useReferral(owner);
  const [copied, setCopied] = useState(false);
  // Arriving from an email link to #invite: scroll here once the link has loaded.
  if (!owner) return null;
  const link = r ? `${window.location.origin}/join/${r.code}` : '';
  const message = `I run my shop on Woriki: one stock for WhatsApp, my website and the stall, wholesale prices and delivery tracking. Open your free store with my link and get 20% off Pro: ${link}`;
  async function copy() {
    try { await navigator.clipboard.writeText(link); setCopied(true); setTimeout(() => setCopied(false), 1600); } catch { /* the link is on screen to copy by hand */ }
  }
  return (
    <section id="invite" className="p-5 lg:p-8 grid gap-5 border-beam-b scroll-mt-20">
      <div>
        <h2 className="text-xl font-extrabold uppercase tracking-tight flex items-center gap-2"><Gift className="w-5 h-5" /> Invite sellers, earn Pro</h2>
        <p className="text-sm opacity-70 max-w-[62ch]">Share your link with other sellers. They open a free store and get <b>20% off</b> their first Pro payment. When they pay for Pro, you get <b>a free month of Pro</b>. Up to 12 free months a year.</p>
      </div>
      <div className="flex flex-wrap items-stretch border-beam bg-paper">
        <span className="flex-1 min-w-[220px] px-4 py-3 font-tech text-sm break-all">{link || 'Loading your link…'}</span>
        <button onClick={copy} disabled={!link} className="px-4 border-l-2 border-ink label text-[11px] flex items-center gap-2 hover:bg-ink hover:text-concrete">{copied ? <Check className="w-4 h-4" /> : <Copy className="w-4 h-4" />} {copied ? 'Copied' : 'Copy'}</button>
        <a href={`https://wa.me/?text=${encodeURIComponent(message)}`} target="_blank" rel="noreferrer" aria-disabled={!link}
          className="px-4 border-l-2 border-ink bg-[#25D366] text-black label text-[11px] flex items-center gap-2">Share on WhatsApp</a>
      </div>
      <dl className="grid grid-cols-3 gap-0.5 bg-ink border-beam">
        {[['Your code', r?.code ?? '…'], ['Joined with your link', String(r?.joined ?? 0)], ['Went Pro · free months', String(r?.paid ?? 0)]].map(([k, v]) => (
          <div key={k} className="bg-concrete p-4"><dt className="font-tech text-[10px] uppercase opacity-60">{k}</dt><dd className="text-2xl font-extrabold tracking-tight mt-1">{v}</dd></div>
        ))}
      </dl>
      <ol className="grid sm:grid-cols-3 gap-3 text-sm">
        {['Send your link to a seller you know, or post it in your traders’ group.', 'They open a free store from it and get 20% off their first Pro payment.', 'When they pay for Pro, a free month of Pro lands here for you.'].map((t, i) => (
          <li key={t} className="border-beam p-4 grid gap-2 content-start"><span className="label text-[10px] text-signal">Step {i + 1}</span>{t}</li>
        ))}
      </ol>
    </section>
  );
}

/** Woriki Market waits until there are enough active stores (lib/flags). Store links work as always. */
function MarketSoon() {
  return (
    <section className="p-5 lg:p-8 grid gap-2 border-beam-b">
      <p className="label text-signal">Coming soon</p>
      <h2 className="text-xl font-extrabold uppercase tracking-tight">Woriki Market</h2>
      <p className="text-sm opacity-80">One place where buyers find stores by market and city. It opens once many stores are selling on Woriki. Until then, share your own store link on WhatsApp, Status and Instagram: it works everywhere.</p>
    </section>
  );
}

/** Add-ons coming later, next to Pro. A tap tells Woriki which to build first; no payment is taken. */
function AddOns() {
  const { current } = useMerchant();
  const [want, setWant] = useState<Set<string>>(new Set());
  useEffect(() => {
    if (!current || !supabase) return;
    supabase.from('addon_interest').select('addon').eq('merchant_id', current.id).then(({ data }) => setWant(new Set(((data ?? []) as { addon: string }[]).map((r) => r.addon))));
  }, [current]);
  if (!current) return null;
  async function ask(id: AddonId) {
    setWant((w) => new Set([...w, id]));
    await supabase!.rpc('want_addon', { p_merchant: current!.id, p_addon: id });
  }
  return (
    <section className="p-5 lg:p-8 grid gap-4 border-beam-t">
      <div>
        <p className="label text-signal">Coming soon</p>
        <h2 className="text-xl font-extrabold uppercase tracking-tight">Add-ons</h2>
        <p className="text-sm opacity-70">Extras you will be able to add, on any plan. Tap the ones you want and Woriki builds those first.</p>
      </div>
      <ul className="grid sm:grid-cols-2 xl:grid-cols-4 gap-0.5 bg-ink border-beam">
        {ADDONS.filter((a) => a.id !== 'market_boost' || !soon('market')).map((a) => (
          <li key={a.id} className="bg-concrete p-4 grid gap-2 content-start">
            <p className="font-extrabold uppercase tracking-tight">{a.name}</p>
            <p className="text-sm opacity-80">{a.what}</p>
            {want.has(a.id)
              ? <p className="font-tech text-[10px] uppercase text-signal">Noted · we tell you when it is ready</p>
              : <button type="button" onClick={() => ask(a.id)} className="btn justify-self-start">Tell me when it is ready</button>}
          </li>
        ))}
      </ul>
    </section>
  );
}
