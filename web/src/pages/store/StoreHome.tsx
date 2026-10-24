import { useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { Link, useLocation, useSearchParams } from 'react-router-dom';
import { ChevronLeft, ChevronRight, LayoutGrid, List, MessageCircle, Search, Star } from 'lucide-react';
import { naira } from '../../lib/money';
import { filterShop, shopColours, type ShopFilters } from '../../lib/listFilter';
import { GRID_COLS_DESKTOP, GRID_COLS_MOBILE, SECTION_COLS, SPAN_BUT_LAST, sortProducts, type SortOrder } from '../../lib/design';
import { SOCIALS } from '../../components/Socials';
import { imageUrl, useStore, type Product } from './context';
import ProductTile from './ProductTile';
import Bundles from './Bundles';
import { useT } from '../../lib/i18n';

export default function StoreHome() {
  const { head, base, design, products, cart, setQty, productQty, wholesaler } = useStore();
  const { t } = useT();
  const location = useLocation();
  const [sp, setSp] = useSearchParams();
  const sf: ShopFilters = useMemo(() => ({ q: sp.get('q') ?? '', colour: sp.get('colour') ?? '', instock: sp.get('instock') === '1' ? '1' : '' }), [sp]);
  const sortParam = sp.get('sort');
  const sort = (['featured', 'newest', 'price_asc', 'price_desc', 'name'] as const).find((x) => x === sortParam) as SortOrder | undefined;
  const set = (k: string, v: string) => { const n = new URLSearchParams(sp); if (v) n.set(k, v); else n.delete(k); setSp(n, { replace: true }); };
  const [view, setView] = useState<'grid' | 'list'>(() => { try { return localStorage.getItem('woriki-buyer-layout') === 'list' ? 'list' : design.layout; } catch { return design.layout; } });
  const chooseView = (l: 'grid' | 'list') => { setView(l); try { localStorage.setItem('woriki-buyer-layout', l); } catch { /* ignore */ } };
  const [limit, setLimit] = useState(24);
  useEffect(() => { setLimit(24); }, [sf, sort]);
  useEffect(() => { if (head) document.title = `${head.name} · Shop online`; }, [head]);
  // Menu links like /#about scroll to their section.
  useEffect(() => {
    if (location.hash) setTimeout(() => document.querySelector(location.hash)?.scrollIntoView({ behavior: 'smooth', block: 'start' }), 50);
  }, [location.hash]);

  const sorted = useMemo(() => (sort ? sortProducts(products, sort) : products), [products, sort]);
  const shown = useMemo(() => filterShop(sorted, sf), [sorted, sf]);
  const colours = useMemo(() => shopColours(products), [products]);
  const filtering = !!(sf.q || sf.colour || sf.instock);
  const featured = products.filter((p) => p.featured).slice(0, 4);
  if (!head) return null;

  const banner = imageUrl(head.banner_path);
  const place = [head.market, head.city].filter(Boolean).join(', ');
  const kind = t(head.kind === 'wholesale' ? 'Wholesale' : head.kind === 'retail' ? 'Retail' : 'Wholesale & retail');
  // Hero slides: starred products first, then the rest, each with a photo.
  const slides = [...featured, ...products.filter((p) => !p.featured)].flatMap((p) => {
    const v = p.variants.find((x) => x.image_url);
    return v ? [{ id: p.id, name: p.name, src: v.image_url!, price: v.you_are_wholesaler && v.wholesale_price_kobo !== null ? v.wholesale_price_kobo : v.retail_price_kobo }] : [];
  }).slice(0, 6);
  const grid = view === 'list' ? 'grid-cols-1' : `${GRID_COLS_MOBILE[design.colsMobile]} ${GRID_COLS_DESKTOP[design.colsDesktop]}`;
  const tile = (p: (typeof products)[number], listMode = false) => (
    <ProductTile key={p.id} product={p} design={design} href={`${base}/p/${p.id}`} inCart={cart} qtyInCart={productQty(p.id)} onQty={setQty} preferColour={sf.colour} list={listMode} />
  );
  const scrollShop = () => document.getElementById('shop')?.scrollIntoView({ behavior: 'smooth', block: 'start' });

  return (
    <>
      {/* Opening section: who this store is, in its own words and pictures. */}
      <section id="top" className="grid lg:grid-cols-[minmax(0,65fr)_minmax(0,35fr)] lg:h-[540px] border-beam-b">
        <div className="p-6 lg:p-12 flex flex-col justify-center gap-5 lg:border-r-2 border-black order-2 lg:order-1">
          <p className="label text-[11px] text-[var(--accent)]">{kind}{place ? ` · ${place}` : ''}</p>
          <h1 className="text-5xl sm:text-6xl lg:text-7xl font-extrabold uppercase tracking-tightest leading-[0.88] [overflow-wrap:anywhere]">{head.name}</h1>
          {head.tagline && <p className="text-lg leading-relaxed max-w-[44ch] opacity-90">{head.tagline}</p>}
          <div className="flex flex-wrap gap-2">
            <button onClick={scrollShop} className="bg-[var(--accent)] text-white px-7 py-3.5 font-bold uppercase hover:bg-black">{t('Shop now')}</button>
            {!wholesaler && <Link to={`${base}/wholesale`} className="border-2 border-black px-6 py-3 label hover:bg-black hover:text-white">{t('Reseller? Wholesale prices')}</Link>}
          </div>
          <ul className="grid sm:grid-cols-3 gap-0.5 bg-black border-2 border-black mt-2 font-tech text-[10px] uppercase">
            {[['Live stock', 'What you see is on the shelf'], ['Card or transfer', 'Secure payment page'], ['Tracked', 'Follow every step']].map(([k, d]) => (
              <li key={k} className="bg-concrete p-3"><b className="block">{t(k)}</b><span className="opacity-60">{t(d)}</span></li>
            ))}
          </ul>
        </div>
        <div className="order-1 lg:order-2 relative aspect-[4/5] sm:aspect-[16/11] lg:aspect-auto lg:h-full bg-slab border-b-2 lg:border-b-0 border-black overflow-hidden">
          {banner
            ? <img src={banner} alt="" className="absolute inset-0 w-full h-full object-cover" />
            : slides.length > 0 && <HeroShow slides={slides} base={base} />}
        </div>
      </section>

      {/* Bundles: a set of items at one price. */}
      {!filtering && <Bundles />}

      {/* Featured pieces, when the store has starred some. */}
      {featured.length > 0 && !filtering && (
        <section aria-labelledby="featured" className="border-beam-b">
          <h2 id="featured" className="px-4 lg:px-6 py-4 border-beam-b label text-[11px] flex items-center gap-2"><Star className="w-3.5 h-3.5 text-[var(--accent)]" /> {t('Featured')}</h2>
          {featured.length === 1 ? <Spotlight p={featured[0]} href={`${base}/p/${featured[0].id}`} />
            : <BeamGrid count={featured.length} className={`grid ${GRID_COLS_MOBILE[design.colsMobile]} ${featured.length === 2 ? 'md:grid-cols-2' : featured.length === 3 ? 'md:grid-cols-3' : GRID_COLS_DESKTOP[design.colsDesktop]} border-l-2 border-black -mb-0.5`}>{featured.map((p) => tile(p))}</BeamGrid>}
        </section>
      )}

      {/* The shop: everything, with search and filters. */}
      <section id="shop" className="scroll-mt-16">
        <div className="flex items-center justify-between gap-3 px-4 lg:px-6 py-4 border-beam-b">
          <h2 className="text-2xl lg:text-3xl font-extrabold uppercase tracking-tight">{t('Shop')} <span className="font-tech text-xs align-middle opacity-60">{filtering ? t('{n} of {m}', { n: shown.length, m: products.length }) : products.length}</span></h2>
          <div className="flex border-2 border-black" role="group" aria-label="View">
            <button onClick={() => chooseView('grid')} aria-pressed={view === 'grid'} aria-label="Show as grid" className={`p-2 ${view === 'grid' ? 'bg-black text-white' : 'hover:bg-black/10'}`}><LayoutGrid className="w-4 h-4" /></button>
            <button onClick={() => chooseView('list')} aria-pressed={view === 'list'} aria-label="Show as list" className={`p-2 border-l-2 border-black ${view === 'list' ? 'bg-black text-white' : 'hover:bg-black/10'}`}><List className="w-4 h-4" /></button>
          </div>
        </div>
        {products.length >= 6 && <Filters f={sf} sort={sort ?? design.sort} colours={colours} set={set} total={products.length} />}
        {shown.length === 0
          ? <p className="px-4 lg:px-6 py-10 font-tech text-xs uppercase border-beam-b">{t('Nothing matches.')} <button onClick={() => setSp(new URLSearchParams(), { replace: true })} className="underline">{t('Show everything')}</button></p>
          : <BeamGrid count={Math.min(shown.length, limit)} className={`grid ${grid} border-l-2 border-black`}>{shown.slice(0, limit).map((p) => tile(p, view === 'list'))}</BeamGrid>}
        {shown.length > limit && (
          <div className="p-6 flex justify-center border-beam-b">
            <button onClick={() => setLimit(limit + 48)} className="border-2 border-black px-6 py-3 label hover:bg-black hover:text-white">{t('Show more ({n} more)', { n: shown.length - limit })}</button>
          </div>
        )}
      </section>

      <About />
      {head.locations && head.locations.length > 0 && <Visit />}
    </>
  );
}

function Filters({ f, sort, colours, set, total }: { f: ShopFilters; sort: SortOrder; colours: { label: string; hex: string | null }[]; set: (k: string, v: string) => void; total: number }) {
  const { t } = useT();
  const [text, setText] = useState(f.q);
  useEffect(() => { setText(f.q); }, [f.q]);
  useEffect(() => {
    if (text === f.q) return;
    const t = window.setTimeout(() => set('q', text.trim()), 250);
    return () => window.clearTimeout(t);
  }, [text]); // eslint-disable-line react-hooks/exhaustive-deps
  return (
    <div className="border-beam-b">
      <div className="flex flex-wrap items-stretch border-b-2 border-black">
        <label className="flex items-center flex-1 min-w-[220px] bg-concrete border-r-2 border-black">
          <Search className="w-4 h-4 mx-3 opacity-50 shrink-0" aria-hidden />
          <input type="search" value={text} onChange={(e) => setText(e.target.value)} placeholder={t('Search {n} products', { n: total })} aria-label="Search this store" className="py-3 pr-3 font-tech text-xs uppercase w-full min-w-0 outline-none bg-transparent" />
        </label>
        <select aria-label="Sort" value={sort} onChange={(e) => set('sort', e.target.value)} className="bg-concrete px-3 py-3 font-tech text-[11px] uppercase border-r-2 border-black min-w-0 flex-1 sm:flex-none">
          <option value="featured">{t('Featured')}</option><option value="newest">{t('Newest')}</option><option value="price_asc">{t('Price, low to high')}</option><option value="price_desc">{t('Price, high to low')}</option><option value="name">{t('A to Z')}</option>
        </select>
        <button type="button" onClick={() => set('instock', f.instock ? '' : '1')} aria-pressed={!!f.instock} className={`px-5 py-3 label text-[11px] ${f.instock ? 'bg-black text-white' : 'hover:bg-black hover:text-white'}`}>{t('In stock')}</button>
      </div>
      {colours.length > 1 && (
        <div className="flex gap-2 overflow-x-auto no-scrollbar px-4 lg:px-6 py-3" role="group" aria-label="Colour">
          {colours.map((c) => {
            const on = f.colour.toLowerCase() === c.label.toLowerCase();
            return (
              <button key={c.label} type="button" onClick={() => set('colour', on ? '' : c.label)} aria-pressed={on}
                className={`shrink-0 flex items-center gap-2 border-2 border-black pl-1 pr-3 py-1 font-tech text-[10px] uppercase ${on ? 'bg-black text-white' : 'bg-concrete hover:bg-black hover:text-white'}`}>
                <span className="w-5 h-5 border-2 border-black" style={{ background: c.hex ?? '#ddd' }} aria-hidden /> {c.label}
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}

/** About: the store in its own words, and how to reach it. */
function About() {
  const { head, design, base, wholesaler } = useStore();
  const { t } = useT();
  if (!head) return null;
  const place = [head.market, head.city].filter(Boolean).join(', ');
  const kind = t(head.kind === 'wholesale' ? 'Wholesale' : head.kind === 'retail' ? 'Retail' : 'Wholesale & retail');
  const socials = SOCIALS.filter((s) => head.socials?.[s.key]);
  const wa = head.whatsapp_phone?.replace(/\D/g, '').replace(/^0/, '234');
  const about = design.about || head.tagline || '';
  return (
    <section id="about" className={`scroll-mt-16 grid grid-cols-1 ${SECTION_COLS[design.colsDesktop]} border-l-2 border-black border-beam-b`}>
      <div className={`p-6 lg:p-12 grid gap-4 content-start md:border-r-2 border-black border-b-2 md:border-b-0 ${SPAN_BUT_LAST[design.colsDesktop]}`}>
        <p className="label text-[11px] text-[var(--accent)]">{t('About')}</p>
        <h2 className="text-3xl lg:text-5xl font-extrabold uppercase tracking-tightest leading-[0.92] [overflow-wrap:anywhere]">{head.name}</h2>
        <p className="text-lg leading-relaxed max-w-[56ch] whitespace-pre-line opacity-90">
          {about || `${kind}${place ? ` from ${place}` : ''}. Order online, pay securely by card or bank transfer, and follow your delivery from shop to door.`}
        </p>
      </div>
      <div className="p-6 lg:p-12 grid gap-6 content-start bg-concrete">
        <dl className="grid grid-cols-2 gap-4 font-tech text-[11px] uppercase [overflow-wrap:anywhere]">
          <div><dt className="opacity-60">{t('We sell')}</dt><dd className="font-bold mt-1">{kind}</dd></div>
          {place && <div><dt className="opacity-60">{t('Based in')}</dt><dd className="font-bold mt-1">{place}</dd></div>}
          <div><dt className="opacity-60">{t('Payment')}</dt><dd className="font-bold mt-1">{t('Card · bank transfer')}</dd></div>
          <div><dt className="opacity-60">{t('Resellers')}</dt><dd className="font-bold mt-1">{wholesaler ? t('You have wholesale prices') : <Link to={`${base}/wholesale`} className="underline">{t('Apply for wholesale')}</Link>}</dd></div>
        </dl>
        {(wa || socials.length > 0) && (
          <div className="flex flex-wrap gap-2">
            {wa && <a href={`https://wa.me/${wa}?text=${encodeURIComponent(`Hello ${head.name}, I'm on your store.`)}`} target="_blank" rel="noreferrer" className="bg-[#25D366] text-black border-2 border-black px-4 py-2.5 font-tech text-[11px] uppercase font-bold flex items-center gap-2"><MessageCircle className="w-4 h-4" /> WhatsApp</a>}
            {socials.map((s) => <a key={s.key} href={s.url(head.socials![s.key]!)} target="_blank" rel="noreferrer" className="border-2 border-black px-4 py-2.5 font-tech text-[11px] uppercase hover:bg-black hover:text-white">{s.label}</a>)}
          </div>
        )}
      </div>
    </section>
  );
}

function Visit() {
  const { head, design } = useStore();
  const { t } = useT();
  const list = head?.locations ?? [];
  return (
    <section id="visit" className="scroll-mt-16 border-beam-b">
      <h2 className="px-4 lg:px-6 py-4 border-beam-b text-2xl lg:text-3xl font-extrabold uppercase tracking-tight">{t(list.length > 1 ? 'Our shops' : 'Visit our shop')}</h2>
      <ul className={`grid grid-cols-1 ${SECTION_COLS[design.colsDesktop]} border-l-2 border-black -mb-0.5`}>
        {list.map((b) => (
          <li key={b.name + b.area} className="border-r-2 border-b-2 border-black p-6 grid gap-2 content-start">
            <p className="font-extrabold uppercase">{b.name}</p>
            <p className="font-tech text-[11px] uppercase opacity-70">{b.area}{b.address ? ` · ${b.address}` : ''}</p>
            {b.hours && <p className="font-tech text-[11px] uppercase opacity-60">{b.hours}</p>}
            <div className="flex flex-wrap gap-4 font-tech text-[11px] uppercase pt-2">
              {b.pickup && <span className="text-[var(--accent)] font-bold">{t('Collect orders here')}</span>}
              {b.phone && <a href={`tel:${b.phone}`} className="underline">{t('Call')}</a>}
              <a href={`https://www.google.com/maps/search/?api=1&query=${encodeURIComponent([b.address, b.area].filter(Boolean).join(', '))}`} target="_blank" rel="noreferrer" className="underline">{t('Directions')}</a>
            </div>
          </li>
        ))}
      </ul>
    </section>
  );
}

type Slide = { id: string; name: string; src: string; price: number };

/**
 * The store's own products, one at a time and large, fading from one to the
 * next. Photos sit whole, never cropped. Pauses while the buyer hovers or
 * focuses it; does not move at all for people who turn motion off.
 */
function HeroShow({ slides, base }: { slides: Slide[]; base: string }) {
  const { t } = useT();
  const [at, setAt] = useState(0);
  const [paused, setPaused] = useState(false);
  const still = useMemo(() => typeof window !== 'undefined' && window.matchMedia('(prefers-reduced-motion: reduce)').matches, []);
  const n = slides.length;
  useEffect(() => {
    if (n < 2 || paused || still) return;
    const t = window.setTimeout(() => setAt((i) => (i + 1) % n), 5000);
    return () => window.clearTimeout(t);
  }, [at, n, paused, still]);
  const go = (d: number) => setAt((i) => (i + d + n) % n);
  const s = slides[at];
  return (
    <div className="absolute inset-0" onMouseEnter={() => setPaused(true)} onMouseLeave={() => setPaused(false)} onFocus={() => setPaused(true)} onBlur={() => setPaused(false)}
      role="region" aria-roledescription="carousel" aria-label="Featured products">
      {slides.map((x, i) => (
        <img key={x.id} src={x.src} alt={i === at ? x.name : ''} aria-hidden={i !== at}
          className={`absolute inset-x-0 top-0 bottom-[62px] w-full h-[calc(100%-62px)] object-cover transition-[opacity,transform] duration-700 ease-out ${i === at ? 'opacity-100 scale-100' : 'opacity-0 scale-[0.97]'}`} />
      ))}
      {n > 1 && (
        <ol className="absolute top-4 left-4 right-4 grid gap-1" style={{ gridTemplateColumns: `repeat(${n}, minmax(0, 1fr))` }} aria-label="Choose a product">
          {slides.map((x, i) => (
            <li key={x.id}>
              <button onClick={() => setAt(i)} aria-label={`Show ${x.name}`} aria-current={i === at} className="block w-full py-1.5">
                <span className="block h-1 bg-black/15 overflow-hidden">
                  <span key={`${at}-${paused}`} className={`block h-full bg-black ${i < at ? 'w-full' : i === at ? (paused || still ? 'w-full' : 'hero-progress') : 'w-0'}`} />
                </span>
              </button>
            </li>
          ))}
        </ol>
      )}
      <div className="absolute inset-x-0 bottom-0 h-[62px] flex items-stretch border-t-2 border-black bg-concrete">
        <Link to={`${base}/p/${s.id}`} key={s.id} className="flex-1 min-w-0 px-4 lg:px-6 flex flex-col justify-center group fade-in">
          <span className="block font-extrabold uppercase tracking-tight truncate group-hover:text-[var(--accent)]">{s.name}</span>
          <span className="block font-tech text-xs tabular-nums">{naira(s.price)} · <span className="underline">{t('View')}</span></span>
        </Link>
        {n > 1 && (
          <>
            <button onClick={() => go(-1)} aria-label="Previous product" className="px-4 border-l-2 border-black hover:bg-black hover:text-white"><ChevronLeft className="w-5 h-5" /></button>
            <button onClick={() => go(1)} aria-label="Next product" className="px-4 border-l-2 border-black hover:bg-black hover:text-white"><ChevronRight className="w-5 h-5" /></button>
          </>
        )}
      </div>
    </div>
  );
}

/** A single featured product, full width: the photo on one side, the name, price and button on the other. */
function Spotlight({ p, href }: { p: Product; href: string }) {
  const { t } = useT();
  const v = p.variants.find((x) => x.image_url) ?? p.variants[0];
  const price = v?.you_are_wholesaler && v.wholesale_price_kobo !== null ? v.wholesale_price_kobo : p.price;
  return (
    <Link to={href} className="group grid md:grid-cols-2 border-b-2 border-black -mb-0.5 hover:bg-slab">
      <span className="relative aspect-square md:aspect-auto md:min-h-[360px] bg-slab border-b-2 md:border-b-0 md:border-r-2 border-black overflow-hidden">
        {v?.image_url && <img src={v.image_url} alt={p.name} loading="lazy" className="absolute inset-0 w-full h-full object-cover transition-transform duration-500 group-hover:scale-[1.03]" />}
      </span>
      <span className="p-6 lg:p-10 grid content-center gap-4">
        <span className="label text-[11px] text-[var(--accent)]">{t('Featured')}</span>
        <span className="text-3xl lg:text-5xl font-extrabold uppercase tracking-tightest leading-[0.95]">{p.name}</span>
        {p.description && <span className="opacity-75 max-w-[48ch] line-clamp-3">{p.description}</span>}
        <span className="text-2xl font-extrabold tabular-nums">{naira(price)}</span>
        <span className="justify-self-start bg-black text-white px-7 py-3.5 font-bold uppercase group-hover:bg-[var(--accent)]">{t('View')}</span>
      </span>
    </Link>
  );
}

/**
 * A beamed grid whose last row is always complete: empty spots get blank
 * cells with the same lines as the cards, so the line under the products is
 * one continuous beam whatever the number of columns.
 */
function BeamGrid({ className, count, children }: { className: string; count: number; children: ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);
  const [cols, setCols] = useState(1);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const measure = () => setCols(getComputedStyle(el).gridTemplateColumns.split(' ').filter(Boolean).length || 1);
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  const fill = count > 0 ? (cols - (count % cols)) % cols : 0;
  return (
    <div ref={ref} className={className}>
      {children}
      {Array.from({ length: fill }, (_, i) => <div key={`fill-${i}`} aria-hidden className="border-r-2 border-b-2 border-black" />)}
    </div>
  );
}
