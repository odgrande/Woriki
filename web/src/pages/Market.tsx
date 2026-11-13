import { createContext, useContext, useEffect, useMemo, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { ArrowRight, Crown, MapPin, Search, Sparkles, Star, Store, Trophy, ShieldCheck } from 'lucide-react';
import PageShell from '../components/PageShell';
import SiteHeader from '../components/SiteHeader';
import SiteFooter from '../components/SiteFooter';
import { MarketClosed, MarketLight, OpenBadge } from '../components/MarketLight';
import type { OpenHours } from '../lib/marketHours';
import { usePublicSettings } from '../lib/settings';
import { supabase } from '../lib/supabase';
import {
  CATEGORIES, categoriesOf, filterStores, KINDS, locations, readFilters, topStores, type DirectoryStore, type Filters,
} from '../lib/directory';
import { useSiteLang } from '../lib/siteLang';

const logoUrl = (path: string | null) =>
  !path ? null : path.startsWith('/') || path.startsWith('http') ? path : supabase?.storage.from('products').getPublicUrl(path).data.publicUrl ?? null;

// /market: every store that chose to be listed, by place and by what it sells.
// Ad campaigns link here with filters already set, e.g. /market?loc=Balogun&type=wholesale
export default function Market() {
  const { t } = useSiteLang();
  const [params, setParams] = useSearchParams();
  const f = readFilters(params);
  const [stores, setStores] = useState<DirectoryStore[] | null>(null);
  const [failed, setFailed] = useState(false);
  const settings = usePublicSettings();
  const [crowns, setCrowns] = useState<Promoted[]>([]);
  const [spot, setSpot] = useState<Promoted | null>(null);
  const [ratings, setRatings] = useState<Ratings>({});
  const [hours, setHours] = useState<Record<string, OpenHours>>({});

  useEffect(() => {
    if (!supabase) { setStores([]); return; }
    supabase.rpc('market_directory').then(({ data, error }) => {
      if (error) setFailed(true);
      else {
        const list = (data ?? []) as DirectoryStore[];
        setStores(list);
        // Stars from real buyers' reviews, for every card at once.
        if (list.length) supabase!.rpc('store_hours', { p_slugs: list.slice(0, 200).map((x) => x.slug) }).then(({ data: h }) => {
          setHours(Object.fromEntries(((h ?? []) as { slug: string; open_hours: OpenHours }[]).map((x) => [x.slug, x.open_hours])));
        });
        if (list.length) supabase!.rpc('store_ratings', { p_slugs: list.slice(0, 200).map((x) => x.slug) }).then(({ data: r }) => {
          setRatings(Object.fromEntries(((r ?? []) as { slug: string; average: number; reviews: number }[]).map((x) => [x.slug, { average: Number(x.average), reviews: x.reviews }])));
        });
      }
    });
    supabase.rpc('throne_current').then(({ data }) => setCrowns((data ?? []) as Promoted[]));
    supabase.rpc('spotlight_current').then(({ data }) => setSpot(((data ?? []) as Promoted[])[0] ?? null));
  }, []);

  const set = (patch: Partial<Filters>) => {
    const next = new URLSearchParams(params);
    for (const [k, v] of Object.entries(patch)) { if (v) next.set(k, v); else next.delete(k); }
    setParams(next, { replace: true });
  };

  const all = stores ?? [];
  const places = useMemo(() => locations(all), [all]);
  const markets = useMemo(() => places.map((place) => {
    const here = filterStores(all, { loc: place, type: '', cat: '', q: '' });
    return { place, n: here.length, wholesale: here.filter((s) => s.kind !== 'retail').length };
  }).filter((m) => m.n > 0).sort((a, b) => b.n - a.n).slice(0, 8), [places, all]);
  const shown = useMemo(() => filterStores(all, f), [all, f.loc, f.type, f.cat, f.q]); // eslint-disable-line react-hooks/exhaustive-deps
  // "Featured" or "Featured in Balogun": the place goes inside the sentence, so each language can put it where it belongs.
  const at = (plain: string, withPlace: string) => (f.loc ? t(withPlace, { place: f.loc }) : t(plain));
  const topW = topStores(filterStores(all, { ...f, type: '' }), 'wholesale');
  const topR = topStores(filterStores(all, { ...f, type: '' }), 'retail');

  // In a market: its crown only. Everywhere: every market's crown.
  const shownCrowns = f.loc ? crowns.filter((c) => c.market.toLowerCase() === f.loc.trim().toLowerCase()) : crowns;
  // Each store shows once, in its most important place: Throne, then Spotlight, then Featured, then the rest.
  // Spotlight and the Top lists need enough stores to mean something; with a few, they would only repeat them.
  const crowned = new Set(shownCrowns.map((c) => c.slug));
  const spotShown = spot && !f.q && all.length >= 4 && !crowned.has(spot.slug) ? spot : null;
  const above = new Set([...crowned, ...(spotShown ? [spotShown.slug] : [])]);
  const featured = shown.filter((s) => s.featured && !above.has(s.slug));
  const rest = shown.filter((s) => !s.featured && !above.has(s.slug));
  const ranked = topW.length + topR.length >= 4;

  const select = 'border-beam bg-paper px-3 py-3 font-tech text-xs uppercase w-full';
  if (settings.market_open === false) {
    return (
      <div className="min-h-screen flex flex-col">
        <SiteHeader />
        <main className="flex-1"><MarketClosed t={t} /></main>
        <SiteFooter />
      </div>
    );
  }
  return (
    <RatingsContext.Provider value={ratings}>
    <HoursContext.Provider value={hours}>
    <PageShell title="Find stores you can trust" kicker="Woriki Market">
      {/* min-w-0: a long dropdown option never pushes the page wider than a small phone. */}
      <div className="grid gap-10 [&>*]:min-w-0">
        <MarketLight t={t} />
        <div className="group border-beam overflow-hidden aspect-[21/9] sm:aspect-[21/5] max-h-[220px] w-full bg-rebar">
          <img src="/img/market-header.webp" alt={t('A busy open-air market from above: umbrellas, stalls and shoppers')} className="mono-img w-full h-full object-cover" fetchPriority="high" />
        </div>
        <p className="text-lg leading-relaxed max-w-[62ch] opacity-90">
          {t('Wholesalers and retailers that sell on Woriki, by market and by what they sell. Every store here shows its real stock and lets you track your order. Resellers can ask any wholesaler for wholesale prices.')}
        </p>

        <form role="search" onSubmit={(e) => e.preventDefault()} className="grid grid-cols-[minmax(0,1fr)_minmax(0,1fr)] lg:grid-cols-[minmax(0,1.4fr)_minmax(0,1fr)_minmax(0,1fr)_minmax(0,1fr)] gap-0.5 bg-ink border-beam">
          <label className="col-span-2 lg:col-span-1 flex items-center bg-paper">
            <Search className="w-4 h-4 mx-3 shrink-0 opacity-60" aria-hidden />
            <input value={f.q} onChange={(e) => set({ q: e.target.value })} placeholder={t('Search beads, fabric, phones…')} aria-label={t('Search stores')}
              className="py-3 pr-3 font-tech text-sm w-full min-w-0 bg-paper" />
          </label>
          <select aria-label={t('Location')} value={f.loc} onChange={(e) => set({ loc: e.target.value })} className={select}>
            <option value="">{t('All places')}</option>
            {places.map((p) => <option key={p} value={p}>{p}</option>)}
          </select>
          <select aria-label={t('Category')} value={f.cat} onChange={(e) => set({ cat: e.target.value })} className={select}>
            <option value="">{t('All goods')}</option>
            {CATEGORIES.map((c) => <option key={c} value={c}>{t(c)}</option>)}
          </select>
          <div className="col-span-2 lg:col-span-1 grid grid-cols-3 bg-paper" role="group" aria-label={t('Store type')}>
            {([['', 'All'], ['wholesale', 'Wholesale'], ['retail', 'Retail']] as const).map(([v, label]) => (
              <button type="button" key={label} onClick={() => set({ type: v })} aria-pressed={f.type === v}
                className={`label text-[10px] py-3 border-l-2 first:border-l-0 border-ink ${f.type === v ? 'bg-ink text-concrete' : 'hover:bg-concrete'}`}>{t(label)}</button>
            ))}
          </div>
        </form>

        {/* Enter a market: the places with the most stores, one tap each. */}
        {!f.loc && markets.length > 1 && (
          <section aria-labelledby="markets" className="grid gap-3">
            <h2 id="markets" className="label text-[11px]">{t('Enter a market')}</h2>
            <ul className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 pl-0.5 pt-0.5">
              {markets.map((m) => (
                <li key={m.place} className="border-2 border-ink -ml-0.5 -mt-0.5"><button type="button" onClick={() => set({ loc: m.place })} className="w-full h-full text-left bg-concrete hover:bg-ink hover:text-concrete p-4 grid gap-1">
                  <span className="font-extrabold uppercase tracking-tight text-lg leading-tight">{m.place}</span>
                  <span className="font-tech text-[10px] uppercase opacity-70">{t(m.n === 1 ? '{n} store' : '{n} stores', { n: m.n })}{m.wholesale ? ` · ${t('{n} wholesale', { n: m.wholesale })}` : ''}</span>
                </button></li>
              ))}
            </ul>
          </section>
        )}
        {f.loc && <button type="button" onClick={() => set({ loc: '' })} className="justify-self-start label text-[10px] underline">← {t('All markets')}</button>}

        {failed && <p role="alert" className="font-tech text-xs">{t('The market could not load. Check your connection and refresh.')}</p>}
        {!stores && !failed && <p className="font-tech text-xs uppercase opacity-60">{t('Loading stores…')}</p>}

        {shownCrowns.length > 0 && (
          <section aria-labelledby="throne" className="grid gap-3">
            <h2 id="throne" className="label text-[11px] flex items-center gap-2"><Crown className="w-4 h-4 text-signal" /> {t('On the Throne this week')} <span className="opacity-60">· {t('Sponsored')}</span></h2>
            <ul className="grid md:grid-cols-2 gap-0.5 bg-ink border-beam">
              {shownCrowns.map((c) => <li key={c.market}><Promo p={c} kind="throne" /></li>)}
            </ul>
          </section>
        )}
        {spotShown && (
          <section aria-labelledby="spotlight" className="grid gap-3">
            <h2 id="spotlight" className="label text-[11px] flex items-center gap-2"><Sparkles className="w-4 h-4 text-signal" /> {t('Woriki Spotlight')} <span className="opacity-60">· {t('Free, earned by growth')}</span></h2>
            <div className="border-beam"><Promo p={spotShown} kind="spotlight" /></div>
          </section>
        )}

        {featured.length > 0 && (
          <section className="grid gap-4" aria-labelledby="featured">
            <h2 id="featured" className="flex items-center gap-2 text-2xl font-extrabold uppercase tracking-tight"><Star className="w-5 h-5 text-signal" /> {at('Featured', 'Featured in {place}')}</h2>
            <Cards stores={featured} />
          </section>
        )}

        {stores && (rest.length > 0 || shown.length === 0) && (
          <section className="grid gap-4" aria-labelledby="all-stores">
            <h2 id="all-stores" className="text-2xl font-extrabold uppercase tracking-tight">
              {f.type === 'wholesale' ? at('Wholesalers', 'Wholesalers in {place}') : f.type === 'retail' ? at('Retailers', 'Retailers in {place}') : at('All stores', 'All stores in {place}')}
              <span className="font-tech text-xs align-middle opacity-60 ml-3">{shown.length}</span>
            </h2>
            {shown.length === 0
              ? <p className="border-beam bg-paper p-6">{all.length === 0
                  ? t('No stores are listed yet. Open yours and be the first buyers find here.')
                  : t('No store matches that yet. Try another place or clear the search.')}</p>
              : rest.length > 0 && <Cards stores={rest} />}
          </section>
        )}

        {ranked && (
          <section className="grid grid-cols-1 md:grid-cols-2 gap-0.5 bg-ink border-beam" aria-label={t('Top stores')}>
            <TopList title={at('Top wholesalers', 'Top wholesalers in {place}')} stores={topW} />
            <TopList title={at('Top retailers', 'Top retailers in {place}')} stores={topR} />
          </section>
        )}

        <section className="grid lg:grid-cols-[1.3fr_1fr] gap-0.5 bg-ink border-beam">
          <div className="bg-signal text-white p-6 lg:p-8 grid gap-4 content-start">
            <p className="label">{t('For sellers')}</p>
            <h2 className="text-3xl lg:text-4xl font-extrabold uppercase tracking-tightest leading-[0.95]">{t('Put your store on the market. Free.')}</h2>
            <p className="max-w-[48ch]">{t('Open your Woriki store, add products, and switch on "Show my store on Woriki Market" in your dashboard. Buyers find you by your market and what you sell.')}</p>
            <Link to="/login?next=/app/grow" className="justify-self-start bg-ink text-concrete px-6 py-3.5 font-bold uppercase inline-flex items-center gap-2 hover:bg-concrete hover:text-ink">{t('List my store')} <ArrowRight className="w-4 h-4" /></Link>
          </div>
          <div className="bg-concrete p-6 lg:p-8 grid gap-3 content-start">
            <p className="label text-signal">{t('How the lists work')}</p>
            <ul className="grid gap-2 text-sm">
              <li><b>{t('Top')}</b> {t('means the most paid orders and deliveries on Woriki in the last 90 days. Nobody can pay to be top.')}</li>
              <li><b>{t('Throne')}</b>: {t('one crown spot per market each week, won by the highest bid from a verified store with real deliveries. It is an advert and always says “Sponsored”.')}</li>
              <li><b>{t('Spotlight')}</b>: {t('free, never paid for. Each week it goes to the store that grew the most.')}</li>
              <li><b>{t('Featured')}</b> {t('spots are paid adverts, always labelled.')}</li>
              <li><b>{t('Verified')}</b>: {t('every store here has been checked by Woriki; the Verified badge means the owner’s identity was checked too.')}</li>
            </ul>
            <Link to="/faq" className="label text-[11px] underline justify-self-start">{t('How Woriki works')}</Link>
          </div>
        </section>
      </div>
    </PageShell>
    </HoursContext.Provider>
    </RatingsContext.Provider>
  );
}

type Ratings = Record<string, { average: number; reviews: number }>;
const RatingsContext = createContext<Ratings>({});
const HoursContext = createContext<Record<string, OpenHours>>({});

function Cards({ stores }: { stores: DirectoryStore[] }) {
  return (
    <ul className="grid sm:grid-cols-2 lg:grid-cols-3 pl-0.5 pt-0.5">
      {stores.map((s) => <li key={s.slug} className="border-2 border-ink -ml-0.5 -mt-0.5 bg-concrete"><Card s={s} /></li>)}
    </ul>
  );
}

function Card({ s }: { s: DirectoryStore }) {
  const { t } = useSiteLang();
  const logo = logoUrl(s.logo_path);
  const place = [s.market, s.city].filter(Boolean).join(', ');
  const rating = useContext(RatingsContext)[s.slug];
  const open = useContext(HoursContext)[s.slug];
  return (
    <Link to={`/s/${s.slug}`} className="group grid gap-4 p-5 h-full content-start hover:bg-paper">
      <div className="flex items-start gap-4">
        <span className="w-16 h-16 border-2 border-ink bg-paper grid place-items-center overflow-hidden shrink-0">
          {logo ? <img src={logo} alt="" loading="lazy" className="w-full h-full object-cover grayscale group-hover:grayscale-0 transition-[filter]" /> : <Store className="w-6 h-6 opacity-50" aria-hidden />}
        </span>
        <div className="min-w-0 grid gap-1">
          <div className="flex flex-wrap gap-1">
            {s.featured && <Tag className="bg-signal text-white border-signal">{t('Featured')}</Tag>}
            {s.verified && <Tag className="bg-ink text-concrete border-ink"><span className="inline-flex items-center gap-1"><ShieldCheck className="w-3 h-3" /> {t('Verified')}</span></Tag>}
            <Tag className="border-ink">{s.wholesale_only ? t('Wholesale only') : t(KINDS[s.kind])}</Tag>
          </div>
          <h3 className="font-extrabold uppercase tracking-tight text-lg leading-tight [overflow-wrap:anywhere]">{s.name}</h3>
          {place && <p className="font-tech text-[10px] uppercase opacity-70 flex items-center gap-1"><MapPin className="w-3 h-3" /> {place}{s.locations > 1 ? ` · ${t('{n} branches', { n: s.locations })}` : ''}</p>}
          <OpenBadge hours={open} t={t} />
        </div>
      </div>
      {s.tagline && <p className="text-sm">{s.tagline}</p>}
      {rating && (
        <p className="flex items-center gap-1.5 font-tech text-[11px] uppercase" aria-label={`${rating.average.toFixed(1)} / 5`}>
          <span className="inline-flex text-signal" aria-hidden>{[1, 2, 3, 4, 5].map((n) => <Star key={n} className="w-3.5 h-3.5" fill={n <= Math.round(rating.average) ? 'currentColor' : 'none'} />)}</span>
          <b className="tabular-nums">{rating.average.toFixed(1)}</b> <span className="opacity-70">({rating.reviews})</span>
        </p>
      )}
      <div className="flex flex-wrap justify-between items-end gap-2 mt-auto font-tech text-[10px] uppercase">
        <span className="opacity-70">{s.category ? categoriesOf(s.category).map((c) => t(c)).join(' · ') : t('General goods')} · {t(s.products === 1 ? '{n} product' : '{n} products', { n: s.products })}</span>
        <span className={s.paid_orders_90d > 0 ? 'text-signal font-bold' : 'opacity-60'}>
          {s.paid_orders_90d > 0 ? t('{n} paid orders · 90 days', { n: s.paid_orders_90d }) : t('New on Woriki')}
        </span>
      </div>
      <span className="label text-[11px] inline-flex items-center gap-2 group-hover:text-signal">{t('Visit store')} <ArrowRight className="w-3.5 h-3.5" /></span>
    </Link>
  );
}

const Tag = ({ className, children }: { className: string; children: React.ReactNode }) =>
  <span className={`font-tech text-[9px] uppercase border-2 px-1.5 py-0.5 ${className}`}>{children}</span>;

function TopList({ title, stores }: { title: string; stores: DirectoryStore[] }) {
  const { t } = useSiteLang();
  return (
    <div className="bg-concrete p-5 lg:p-6 grid grid-cols-1 gap-3 content-start min-w-0">
      <h2 className="flex items-center gap-2 font-extrabold uppercase tracking-tight text-lg min-w-0 break-words"><Trophy className="w-4 h-4 text-signal" /> {title}</h2>
      {stores.length === 0
        ? <p className="text-sm opacity-70">{t('No sales here yet. The first stores to sell will show here.')}</p>
        : <ol className="grid grid-cols-1 gap-2">
            {stores.map((s, i) => (
              <li key={s.slug}>
                <Link to={`/s/${s.slug}`} className="flex items-center gap-3 border-2 border-ink bg-paper px-3 py-2.5 hover:bg-ink hover:text-concrete">
                  <span className="font-tech text-lg font-bold w-6">{i + 1}</span>
                  <span className="font-bold uppercase truncate flex-1 min-w-0">{s.name}</span>
                  <span className="font-tech text-[10px] uppercase shrink-0">{t('{n} orders', { n: s.paid_orders_90d })}</span>
                </Link>
              </li>
            ))}
          </ol>}
    </div>
  );
}

/** A store on the Throne (sponsored) or in the Spotlight (free). */
type Promoted = { market: string; slug: string; name: string; logo_path: string | null; tagline: string | null; kind: string; city: string | null; reason?: string | null };

function Promo({ p, kind }: { p: Promoted; kind: 'throne' | 'spotlight' }) {
  const { t } = useSiteLang();
  const logo = logoUrl(p.logo_path);
  const throne = kind === 'throne';
  const place = throne ? p.market : [p.market, p.city].filter(Boolean).join(', ');
  return (
    <Link to={`/s/${p.slug}`} className={`group h-full grid grid-cols-[auto_1fr] items-center gap-4 p-5 lg:p-6 ${throne ? 'bg-ink text-concrete hover:bg-signal' : 'bg-paper hover:bg-concrete'}`}>
      <span className={`w-20 h-20 lg:w-24 lg:h-24 border-2 grid place-items-center overflow-hidden shrink-0 ${throne ? 'border-signal bg-concrete text-ink' : 'border-ink bg-concrete'}`}>
        {logo ? <img src={logo} alt="" loading="lazy" className="w-full h-full object-cover" /> : <Store className="w-8 h-8 opacity-50" aria-hidden />}
      </span>
      <span className="grid gap-1.5 min-w-0">
        <span className="flex flex-wrap gap-1">
          {throne
            ? <Tag className="bg-signal text-white border-signal"><span className="inline-flex items-center gap-1"><Crown className="w-3 h-3" /> {t('Throne · Sponsored')}</span></Tag>
            : <Tag className="bg-ink text-concrete border-ink"><span className="inline-flex items-center gap-1"><Sparkles className="w-3 h-3" /> {t('Spotlight')}</span></Tag>}
          <Tag className={throne ? 'border-concrete/60' : 'border-ink'}>{t(KINDS[p.kind as keyof typeof KINDS] ?? 'Store')}</Tag>
        </span>
        <span className="font-extrabold uppercase tracking-tight text-xl lg:text-2xl leading-tight [overflow-wrap:anywhere]">{p.name}</span>
        {place && <span className="font-tech text-[10px] uppercase opacity-70 flex items-center gap-1"><MapPin className="w-3 h-3" /> {place}</span>}
        {(p.tagline || (!throne && p.reason)) && <span className="text-sm opacity-90">{p.tagline ?? p.reason}</span>}
        <span className="label text-[11px] inline-flex items-center gap-2">{t('Visit store')} <ArrowRight className="w-3.5 h-3.5" /></span>
      </span>
    </Link>
  );
}
