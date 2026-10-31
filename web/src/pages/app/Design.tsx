import { useEffect, useMemo, useState, type CSSProperties } from 'react';
import { ExternalLink, ImagePlus, Monitor, Smartphone } from 'lucide-react';
import { supabase } from '../../lib/supabase';
import { useMerchant } from '../../lib/merchant';
import { ACCENTS, DEFAULT_DESIGN, GRID_COLS_DESKTOP, GRID_COLS_MOBILE, readDesign, sortProducts, type StoreDesign } from '../../lib/design';
import ProductTile from '../store/ProductTile';
import type { Product } from '../store/context';
import { PageHead } from './AppLayout';
import { useProducts } from './data';
import { photoUrl, uploadPhoto } from './ProductForm';

// Store design with a live preview built from the merchant's own products,
// rendered by the same card component buyers see.
export default function Design() {
  const { current } = useMerchant();
  const { data } = useProducts(current?.id);
  const [d, setD] = useState<StoreDesign>(DEFAULT_DESIGN);
  const [banner, setBanner] = useState<string | null>(null);
  const [device, setDevice] = useState<'desktop' | 'phone'>('desktop');
  const [msg, setMsg] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);

  useEffect(() => {
    if (!current || !supabase) return;
    supabase.rpc('storefront_merchant', { p_merchant_slug: current.slug }).then(({ data: h }) => {
      const row = (h as { storefront: unknown; banner_path: string | null }[])?.[0];
      setD(readDesign(row?.storefront)); setBanner(row?.banner_path ?? null);
    });
  }, [current]);

  const products: Product[] = useMemo(() => (data ?? []).filter((p) => p.is_active).map((p) => ({
    id: p.id, name: p.name, description: p.description, moq: p.wholesale_moq, featured: p.featured, sort_order: p.sort_order, created_at: p.created_at,
    price: Math.min(...p.product_variants.map((v) => v.retail_price_kobo)), digital: !!p.is_digital,
    variants: p.product_variants.filter((v) => v.is_active).map((v) => ({
      variant_id: v.id, product_id: p.id, sku: v.sku, label: v.label, swatch_hex: v.swatch_hex, image_url: photoUrl(v.image_path),
      retail_price_kobo: v.retail_price_kobo, wholesale_price_kobo: current?.qty_unlocks_wholesale ? v.wholesale_price_kobo : null,
      available: Math.max(v.stock_on_hand - v.stock_reserved, 0), you_are_wholesaler: false,
    })),
  })).filter((p) => p.variants.length > 0), [data, current]);
  const sorted = sortProducts(products, d.sort).slice(0, device === 'phone' ? 4 : 8);

  if (!current) return null;
  const owner = current.role === 'owner';
  const set = <K extends keyof StoreDesign>(k: K, v: StoreDesign[K]) => setD((x) => ({ ...x, [k]: v }));

  async function save() {
    if (!supabase || !current) return;
    setBusy('Saving…'); setMsg(null);
    const { error } = await supabase.from('merchants').update({ storefront: d }).eq('id', current.id);
    setBusy(null);
    setMsg(error ? 'Could not save. Only the store owner can change the design.' : 'Saved. Your store looks like this now.');
  }
  async function pickBanner(file: File | undefined) {
    if (!file || !supabase || !current) return;
    setBusy('Uploading banner…');
    try {
      const path = await uploadPhoto(current.id, file);
      const { error } = await supabase.from('merchants').update({ banner_path: path }).eq('id', current.id);
      if (error) throw error;
      setBanner(path);
    } catch { setMsg('That banner could not be uploaded. Try a wide JPG or PNG under 5 MB.'); }
    finally { setBusy(null); }
  }

  const seg = (on: boolean) => `px-3 py-2 font-tech text-[10px] uppercase border-2 border-ink ${on ? 'bg-ink text-concrete' : 'hover:bg-paper'}`;
  const layoutCls = d.layout === 'list'
    ? 'grid-cols-1'
    : device === 'phone' ? GRID_COLS_MOBILE[d.colsMobile] : `${GRID_COLS_MOBILE[d.colsMobile]} ${GRID_COLS_DESKTOP[d.colsDesktop]}`;

  return (
    <>
      <PageHead title="Store design" sub="Choose how your store looks. The preview uses your real products; buyers see exactly this.">
        <a href={`/s/${current.slug}`} target="_blank" rel="noreferrer" className="border-beam px-4 py-2.5 label flex items-center gap-2 hover:bg-ink hover:text-concrete"><ExternalLink className="w-4 h-4" /> Open my store</a>
      </PageHead>
      <div className="grid xl:grid-cols-[340px_1fr] min-h-0">
        <div className="p-5 grid gap-6 content-start border-beam-b xl:border-b-0 xl:border-beam-r">
          <Field label="Layout">
            <div className="flex">{(['grid', 'list'] as const).map((v) => <button key={v} onClick={() => set('layout', v)} className={seg(d.layout === v)}>{v === 'grid' ? 'Cards' : 'List'}</button>)}</div>
          </Field>
          {d.layout === 'grid' && (
            <>
              <Field label="Columns on computers">
                <div className="flex">{([2, 3, 4] as const).map((v) => <button key={v} onClick={() => set('colsDesktop', v)} className={seg(d.colsDesktop === v)}>{v}</button>)}</div>
              </Field>
              <Field label="Columns on phones">
                <div className="flex">{([1, 2] as const).map((v) => <button key={v} onClick={() => set('colsMobile', v)} className={seg(d.colsMobile === v)}>{v}</button>)}</div>
              </Field>
              <Field label="Photo shape">
                <div className="flex">{(['square', 'portrait', 'landscape'] as const).map((v) => <button key={v} onClick={() => set('imageShape', v)} className={seg(d.imageShape === v)}>{v}</button>)}</div>
              </Field>
            </>
          )}
          <Field label="Order products by">
            <select value={d.sort} onChange={(e) => set('sort', e.target.value as StoreDesign['sort'])} className="border-beam bg-paper px-3 py-2.5 font-tech text-xs w-full">
              <option value="featured">Featured first, then my order</option>
              <option value="newest">Newest first</option>
              <option value="price_asc">Price: low to high</option>
              <option value="price_desc">Price: high to low</option>
              <option value="name">Name A–Z</option>
            </select>
          </Field>
          <Field label="Show on each product">
            <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={d.showStock} onChange={(e) => set('showStock', e.target.checked)} className="w-4 h-4 accent-[#FF3300]" /> How many are left</label>
            <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={d.showWholesaleHint} onChange={(e) => set('showWholesaleHint', e.target.checked)} className="w-4 h-4 accent-[#FF3300]" /> Wholesale price hint</label>
          </Field>
          <Field label="Accent colour">
            <div className="flex flex-wrap gap-2">
              {ACCENTS.map((c) => <button key={c} onClick={() => set('accent', c)} aria-label={`Accent ${c}`} aria-pressed={d.accent === c}
                className={`w-9 h-9 border-2 border-ink ${d.accent === c ? 'outline outline-2 outline-offset-2 outline-ink' : ''}`} style={{ background: c }} />)}
            </div>
          </Field>
          <Field label="Announcement bar (optional)">
            <input value={d.announcement} maxLength={140} onChange={(e) => set('announcement', e.target.value)} placeholder="Free delivery within Lagos this week"
              className="border-beam bg-paper px-3 py-2.5 font-tech text-xs w-full" />
          </Field>
          <Field label="About your store (optional)">
            <textarea value={d.about} maxLength={800} rows={4} onChange={(e) => set('about', e.target.value)}
              placeholder="Family business at Balogun since 2012. Earrings, beads and charm sets by the dozen, sent nationwide."
              className="border-beam bg-paper px-3 py-2.5 text-sm w-full" />
            <span className="font-tech text-[10px] uppercase opacity-60">Shown in the About section of your store</span>
          </Field>
          <Field label="Your shipping policy (optional)">
            <textarea value={d.shipping} maxLength={900} rows={3} onChange={(e) => set('shipping', e.target.value)}
              placeholder="We pack paid orders the same day. Lagos 1 to 2 days, other states 2 to 5 days by GIG or park waybill. Free pickup at Balogun."
              className="border-beam bg-paper px-3 py-2.5 text-sm w-full" />
            <span className="font-tech text-[10px] uppercase opacity-60">Empty = Woriki's standard shipping words</span>
          </Field>
          <Field label="Your returns and refunds policy (optional)">
            <textarea value={d.returns} maxLength={900} rows={3} onChange={(e) => set('returns', e.target.value)}
              placeholder="Faulty or wrong items: tell us within 7 days and we replace or refund. Change of mind: unused items within 3 days, you pay the delivery back."
              className="border-beam bg-paper px-3 py-2.5 text-sm w-full" />
            <span className="font-tech text-[10px] uppercase opacity-60">Faulty, damaged or wrong items must always be returnable</span>
          </Field>
          <Field label="Cover banner (optional)">
            <label className="relative h-20 border-beam bg-paper grid place-items-center cursor-pointer overflow-hidden">
              {banner ? <img src={photoUrl(banner)!} alt="" className="absolute inset-0 w-full h-full object-cover" /> : <span className="font-tech text-[10px] uppercase flex items-center gap-2"><ImagePlus className="w-4 h-4" /> Upload a wide photo</span>}
              <input type="file" accept="image/*" className="sr-only" disabled={!owner} onChange={(e) => pickBanner(e.target.files?.[0])} />
            </label>
            {banner && owner && <button onClick={async () => { await supabase?.from('merchants').update({ banner_path: null }).eq('id', current.id); setBanner(null); }} className="label text-[10px] underline justify-self-start">Remove banner</button>}
          </Field>
          {msg && <p role="status" className="font-tech text-xs">{msg}</p>}
          {owner
            ? <button onClick={save} disabled={!!busy} className="bg-signal text-white px-6 py-3.5 font-bold uppercase hover:bg-ink hover:text-concrete disabled:opacity-60">{busy ?? 'Save design'}</button>
            : <p className="font-tech text-xs opacity-70">Only the store owner can save design changes.</p>}
        </div>

        <div className="p-4 lg:p-6 bg-slab min-w-0 grid gap-3 content-start">
          <div className="flex items-center justify-between gap-3">
            <p className="label text-[10px] flex items-center gap-2"><span className="w-2 h-2 bg-signal animate-pulse" aria-hidden /> Live preview</p>
            <div className="flex" role="group" aria-label="Preview device">
              <button onClick={() => setDevice('desktop')} className={seg(device === 'desktop')} aria-label="Computer"><Monitor className="w-4 h-4" /></button>
              <button onClick={() => setDevice('phone')} className={seg(device === 'phone')} aria-label="Phone"><Smartphone className="w-4 h-4" /></button>
            </div>
          </div>
          {/* The real store tiles, at the chosen width, in the store's own look. */}
          <div data-theme="light" className={`storefront bg-white text-neutral-900 border border-neutral-300 shadow-sm mx-auto w-full ${device === 'phone' ? 'max-w-[390px]' : ''}`} style={{ '--accent': d.accent } as CSSProperties}>
            {d.announcement && <p className="bg-[var(--accent)] text-white text-center text-xs px-3 py-1.5">{d.announcement}</p>}
            <div className="h-14 border-b border-neutral-200 grid grid-cols-[1fr_auto_1fr] items-center px-4">
              <span />
              {current.logo_path ? <img src={photoUrl(current.logo_path)!} alt={current.name} className="h-8 w-auto max-w-[140px] object-contain" /> : <span className="font-bold truncate">{current.name}</span>}
              <span className="justify-self-end text-xs text-neutral-500">Cart</span>
            </div>
            {banner && <img src={photoUrl(banner)!} alt="" className="w-full h-32 object-cover" />}
            {sorted.length === 0
              ? <p className="p-6 text-sm text-neutral-500">Add a product to see the preview.</p>
              : <div className={`grid ${d.layout === 'list' ? 'grid-cols-1' : layoutCls} border-l-2 border-t-2 border-black m-4 sm:m-6`}>
                  {sorted.map((p) => <ProductTile key={p.id} product={p} design={d} href="#" inCart={{}} qtyInCart={0} onQty={() => {}} list={d.layout === 'list'} />)}
                </div>}
          </div>
        </div>
      </div>
    </>
  );
}

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return <div className="grid gap-2"><span className="label text-[10px]">{label}</span>{children}</div>;
}
