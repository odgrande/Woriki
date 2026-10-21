import { useEffect, useMemo, useState } from 'react';
import { Link, useLocation, useSearchParams } from 'react-router-dom';
import { BadgeCheck, LayoutGrid, List, MapPin, MessageCircle, Search, ShieldCheck, Truck, Zap } from 'lucide-react';
import { filterShop, shopColours, type ShopFilters } from '../../lib/listFilter';
import { GRID_COLS_DESKTOP, GRID_COLS_MOBILE, sortProducts, type SortOrder } from '../../lib/design';
import { SOCIALS } from '../../components/Socials';
import { imageUrl, useStore } from './context';
import ProductTile from './ProductTile';

export default function StoreHome() {
  const { head, base, design, products, cart, setQty, productQty, wholesaler } = useStore();
  const location = useLocation();
  const [sp, setSp] = useSearchParams();
  const sf: ShopFilters = useMemo(() => ({ q: sp.get('q') ?? '', colour: sp.get('colour') ?? '', instock: sp.get('instock') === '1' ? '1' : '' }), [sp]);
  const sortParam = sp.get('sort');
  const sort = (['featured', 'newest', 'price_asc', 'price_desc', 'name'] as const).find((x) => x === sortParam) as SortOrder | undefined;
  const set = (k: string, v: string) => { const n = new URLSearchParams(sp); if (v) n.set(k, v); else n.delete(k); setSp(n, { replace: true }); };
  const [view, setView] = useState<'grid' | 'list'>(() => { try { return localStorage.getItem('woriki-buyer-layout') === 'list' ? 'list' : design.layout; } catch { return design.layout; } });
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
  const kind = head.kind === 'wholesale' ? 'Wholesale' : head.kind === 'retail' ? 'Retail' : 'Wholesale & retail';
  const heroImages = (featured.length >= 3 ? featured : products).map((p) => p.variants.find((v) => v.image_url)?.image_url).filter(Boolean).slice(0, 3) as string[];
  const grid = view === 'list' ? 'grid-cols-1 gap-6' : `${GRID_COLS_MOBILE[design.colsMobile]} ${GRID_COLS_DESKTOP[design.colsDesktop]} gap-x-4 sm:gap-x-6 gap-y-10`;
  const tile = (p: (typeof products)[number], listMode = false) => (
    <ProductTile key={p.id} product={p} design={design} href={`${base}/p/${p.id}`} inCart={cart} qtyInCart={productQty(p.id)} onQty={setQty} preferColour={sf.colour} list={listMode} />
  );
  const scrollShop = () => document.getElementById('shop')?.scrollIntoView({ behavior: 'smooth', block: 'start' });

  return (
    <>
      {/* Hero: the store's banner, or its own products. */}
      {banner ? (
        <section className="relative h-[52vh] min-h-[340px] max-h-[620px] bg-neutral-900 text-white overflow-hidden">
          <img src={banner} alt="" className="absolute inset-0 w-full h-full object-cover opacity-80" />
          <div className="absolute inset-0 bg-gradient-to-t from-black/70 via-black/20 to-transparent" />
          <div className="relative h-full max-w-7xl mx-auto px-4 sm:px-6 flex flex-col justify-end pb-12 gap-4">
            <p className="text-xs uppercase tracking-[0.2em] text-white/80">{kind}{place ? ` · ${place}` : ''}</p>
            <h1 className="text-4xl sm:text-6xl font-bold tracking-tight max-w-[18ch]">{head.name}</h1>
            {head.tagline && <p className="text-lg text-white/85 max-w-[46ch]">{head.tagline}</p>}
            <div className="flex flex-wrap gap-3 pt-2">
              <button onClick={scrollShop} className="bg-white text-neutral-900 px-7 py-3.5 text-sm font-semibold hover:bg-[var(--accent)] hover:text-white">Shop now</button>
              {!wholesaler && <Link to={`${base}/wholesale`} className="border border-white/70 px-6 py-3.5 text-sm font-medium hover:bg-white hover:text-neutral-900">Wholesale prices</Link>}
            </div>
          </div>
        </section>
      ) : (
        <section className="bg-neutral-50 border-b border-neutral-200">
          <div className="max-w-7xl mx-auto px-4 sm:px-6 py-12 lg:py-20 grid lg:grid-cols-2 gap-10 items-center">
            <div className="grid gap-5 content-center">
              <p className="text-xs uppercase tracking-[0.2em] text-[var(--accent)] font-semibold">{kind}{place ? ` · ${place}` : ''}</p>
              <h1 className="text-4xl sm:text-6xl font-bold tracking-tight leading-[1.02]">{head.name}</h1>
              {head.tagline && <p className="text-lg text-neutral-600 max-w-[44ch]">{head.tagline}</p>}
              <div className="flex flex-wrap gap-3 pt-1">
                <button onClick={scrollShop} className="bg-neutral-900 text-white px-7 py-3.5 text-sm font-semibold hover:bg-[var(--accent)]">Shop now</button>
                {!wholesaler && <Link to={`${base}/wholesale`} className="border border-neutral-900 px-6 py-3.5 text-sm font-medium hover:bg-neutral-900 hover:text-white">Reseller? Wholesale prices</Link>}
              </div>
            </div>
            {heroImages.length > 0 && (
              <div className={`grid gap-3 h-[300px] sm:h-[420px] ${heroImages.length >= 3 ? 'grid-cols-2 grid-rows-2' : heroImages.length === 2 ? 'grid-cols-2' : ''}`}>
                {heroImages.map((src, i) => (
                  <div key={src + i} className={`bg-white overflow-hidden ${heroImages.length >= 3 && i === 0 ? 'row-span-2' : ''}`}>
                    <img src={src} alt="" className="w-full h-full object-contain p-3" />
                  </div>
                ))}
              </div>
            )}
          </div>
        </section>
      )}

      {/* Why buy here: the same three promises on every Woriki store. */}
      <section className="border-b border-neutral-200">
        <ul className="max-w-7xl mx-auto px-4 sm:px-6 py-6 grid sm:grid-cols-3 gap-5 text-sm">
          {[[Zap, 'Live stock', 'What you see is on the shelf right now'], [ShieldCheck, 'Secure payment', 'Card or bank transfer, on a protected page'], [Truck, 'Tracked delivery', 'Follow your order from shop to door']].map(([I, t, d]) => {
            const Icon = I as typeof Zap;
            return <li key={t as string} className="flex items-start gap-3"><Icon className="w-5 h-5 text-[var(--accent)] shrink-0 mt-0.5" /><span><b className="font-semibold block">{t as string}</b><span className="text-neutral-500">{d as string}</span></span></li>;
          })}
        </ul>
      </section>

      {featured.length > 0 && !filtering && (
        <section className="max-w-7xl mx-auto px-4 sm:px-6 pt-14">
          <h2 className="text-2xl sm:text-3xl font-bold tracking-tight mb-8">Featured</h2>
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-x-4 sm:gap-x-6 gap-y-10">{featured.map((p) => tile(p))}</div>
        </section>
      )}

      <section id="shop" className="max-w-7xl mx-auto px-4 sm:px-6 pt-14 scroll-mt-24">
        <div className="flex flex-wrap items-end justify-between gap-4 mb-6">
          <h2 className="text-2xl sm:text-3xl font-bold tracking-tight">Shop all <span className="text-base font-normal text-neutral-400 tabular-nums">{filtering ? `${shown.length} of ${products.length}` : products.length}</span></h2>
          <div className="flex border border-neutral-300" role="group" aria-label="View">
            <button onClick={() => { setView('grid'); try { localStorage.setItem('woriki-buyer-layout', 'grid'); } catch { /* */ } }} aria-pressed={view === 'grid'} aria-label="Grid" className={`p-2 ${view === 'grid' ? 'bg-neutral-900 text-white' : ''}`}><LayoutGrid className="w-4 h-4" /></button>
            <button onClick={() => { setView('list'); try { localStorage.setItem('woriki-buyer-layout', 'list'); } catch { /* */ } }} aria-pressed={view === 'list'} aria-label="List" className={`p-2 ${view === 'list' ? 'bg-neutral-900 text-white' : ''}`}><List className="w-4 h-4" /></button>
          </div>
        </div>
        {products.length >= 6 && <Filters f={sf} sort={sort ?? design.sort} colours={colours} set={set} total={products.length} />}
        {shown.length === 0
          ? <p className="py-16 text-center text-neutral-500">Nothing matches. <button onClick={() => setSp(new URLSearchParams(), { replace: true })} className="underline text-neutral-900">Show everything</button></p>
          : <div className={`grid ${grid}`}>{shown.slice(0, limit).map((p) => tile(p, view === 'list'))}</div>}
        {shown.length > limit && (
          <div className="flex justify-center pt-12"><button onClick={() => setLimit(limit + 48)} className="border border-neutral-900 px-8 py-3 text-sm font-medium hover:bg-neutral-900 hover:text-white">Load more · {shown.length - limit} left</button></div>
        )}
      </section>

      <About />
      {head.locations && head.locations.length > 0 && <Visit />}
    </>
  );
}

function Filters({ f, sort, colours, set, total }: { f: ShopFilters; sort: SortOrder; colours: { label: string; hex: string | null }[]; set: (k: string, v: string) => void; total: number }) {
  const [text, setText] = useState(f.q);
  useEffect(() => { setText(f.q); }, [f.q]);
  useEffect(() => {
    if (text === f.q) return;
    const t = window.setTimeout(() => set('q', text.trim()), 250);
    return () => window.clearTimeout(t);
  }, [text]); // eslint-disable-line react-hooks/exhaustive-deps
  return (
    <div className="grid gap-3 mb-10">
      <div className="flex flex-wrap gap-2">
        <label className="flex items-center border border-neutral-300 bg-white w-full sm:w-auto sm:flex-1 focus-within:border-neutral-900">
          <Search className="w-4 h-4 mx-3 text-neutral-400 shrink-0" aria-hidden />
          <input type="search" value={text} onChange={(e) => setText(e.target.value)} placeholder={`Search ${total} products`} aria-label="Search this store" className="py-2.5 pr-3 text-sm w-full min-w-0 outline-none" />
        </label>
        <div className="flex gap-2 w-full sm:w-auto">
          <select aria-label="Sort" value={sort} onChange={(e) => set('sort', e.target.value)} className="border border-neutral-300 bg-white px-3 py-2.5 text-sm flex-1 sm:flex-none min-w-0">
            <option value="featured">Featured</option><option value="newest">Newest</option><option value="price_asc">Price, low to high</option><option value="price_desc">Price, high to low</option><option value="name">A to Z</option>
          </select>
          <button type="button" onClick={() => set('instock', f.instock ? '' : '1')} aria-pressed={!!f.instock} className={`border px-4 py-2.5 text-sm ${f.instock ? 'bg-neutral-900 text-white border-neutral-900' : 'border-neutral-300 hover:border-neutral-900'}`}>In stock</button>
        </div>
      </div>
      {colours.length > 1 && (
        <div className="flex gap-2 overflow-x-auto no-scrollbar" role="group" aria-label="Colour">
          {colours.map((c) => {
            const on = f.colour.toLowerCase() === c.label.toLowerCase();
            return (
              <button key={c.label} type="button" onClick={() => set('colour', on ? '' : c.label)} aria-pressed={on}
                className={`shrink-0 flex items-center gap-2 rounded-full border pl-1.5 pr-3.5 py-1 text-sm ${on ? 'border-neutral-900 bg-neutral-900 text-white' : 'border-neutral-300 hover:border-neutral-900'}`}>
                <span className="w-5 h-5 rounded-full border border-black/15" style={{ background: c.hex ?? '#ddd' }} aria-hidden /> {c.label}
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}

function About() {
  const { head, design, base, wholesaler } = useStore();
  if (!head) return null;
  const place = [head.market, head.city].filter(Boolean).join(', ');
  const socials = SOCIALS.filter((s) => head.socials?.[s.key]);
  const wa = head.whatsapp_phone?.replace(/\D/g, '').replace(/^0/, '234');
  return (
    <section id="about" className="max-w-7xl mx-auto px-4 sm:px-6 pt-20 scroll-mt-24">
      <div className="grid lg:grid-cols-[1.3fr_1fr] gap-10 bg-neutral-50 p-8 sm:p-12">
        <div className="grid gap-4 content-start">
          <p className="text-xs uppercase tracking-[0.2em] text-[var(--accent)] font-semibold">About us</p>
          <h2 className="text-3xl sm:text-4xl font-bold tracking-tight">{head.name}</h2>
          <p className="text-neutral-600 leading-relaxed whitespace-pre-line max-w-[60ch]">
            {design.about || head.tagline || `We sell ${head.kind === 'retail' ? 'to everyone' : 'to resellers and to everyone'}${place ? ` from ${place}` : ''}. Order here, pay securely and follow your delivery.`}
          </p>
        </div>
        <div className="grid gap-5 content-start text-sm">
          {place && <p className="flex items-center gap-2"><MapPin className="w-4 h-4 text-neutral-400" /> {place}</p>}
          {!wholesaler
            ? <Link to={`${base}/wholesale`} className="flex items-center gap-2 underline underline-offset-4"><BadgeCheck className="w-4 h-4 text-neutral-400" /> Resellers: apply for wholesale prices</Link>
            : <p className="flex items-center gap-2 text-[var(--accent)] font-medium"><BadgeCheck className="w-4 h-4" /> You get wholesale prices here</p>}
          {(wa || socials.length > 0) && (
            <div className="flex flex-wrap gap-2 pt-2">
              {wa && <a href={`https://wa.me/${wa}?text=${encodeURIComponent(`Hello ${head.name}, I'm on your store.`)}`} target="_blank" rel="noreferrer" className="bg-[#25D366] text-neutral-900 px-4 py-2.5 font-medium flex items-center gap-2"><MessageCircle className="w-4 h-4" /> Chat on WhatsApp</a>}
              {socials.map((s) => <a key={s.key} href={s.url(head.socials![s.key]!)} target="_blank" rel="noreferrer" className="border border-neutral-300 px-4 py-2.5 hover:border-neutral-900">{s.label}</a>)}
            </div>
          )}
        </div>
      </div>
    </section>
  );
}

function Visit() {
  const { head } = useStore();
  const list = head?.locations ?? [];
  return (
    <section id="visit" className="max-w-7xl mx-auto px-4 sm:px-6 pt-20 scroll-mt-24">
      <h2 className="text-2xl sm:text-3xl font-bold tracking-tight mb-8">{list.length > 1 ? 'Our shops' : 'Visit our shop'}</h2>
      <ul className="grid sm:grid-cols-2 lg:grid-cols-3 gap-4">
        {list.map((b) => (
          <li key={b.name + b.area} className="border border-neutral-200 p-6 grid gap-2 content-start">
            <p className="font-semibold">{b.name}</p>
            <p className="text-sm text-neutral-600">{b.area}{b.address ? ` · ${b.address}` : ''}</p>
            {b.hours && <p className="text-sm text-neutral-500">{b.hours}</p>}
            <div className="flex flex-wrap gap-4 text-sm pt-2">
              {b.pickup && <span className="text-[var(--accent)] font-medium">Collect orders here</span>}
              {b.phone && <a href={`tel:${b.phone}`} className="underline underline-offset-4">Call</a>}
              <a href={`https://www.google.com/maps/search/?api=1&query=${encodeURIComponent([b.address, b.area].filter(Boolean).join(', '))}`} target="_blank" rel="noreferrer" className="underline underline-offset-4">Directions</a>
            </div>
          </li>
        ))}
      </ul>
    </section>
  );
}
