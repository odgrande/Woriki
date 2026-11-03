import { useMemo, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import {
  ArrowDown, ArrowUp, Check, Copy, Download, Eye, EyeOff, FileUp, LayoutGrid, List, MessageCircle, Pencil, Printer, QrCode, Plus, Star, Trash2,
} from 'lucide-react';
import { supabase } from '../../lib/supabase';
import { useMerchant, type Merchant } from '../../lib/merchant';
import { naira, koboToInput } from '../../lib/money';
import { friendlyError } from '../../lib/auth';
import { parseCsv } from '../../lib/csv';
import { buildProducts, detectPlatform, EXPORT_HEADER, FIELDS, guessMapping, toCsv, type Mapping } from '../../lib/importers';
import { PageHead } from './AppLayout';
import { useProducts, type ProductRowDb } from './data';
import { filterProducts, stockState, type ProductFilters } from '../../lib/listFilter';
import { FilterBar, Menu, NoMatch, Pick, useFilters, usePage } from './Filters';
import Promote from './Promote';
import { has, FREE_LIMITS } from '../../lib/plan';
import ProductForm, { blankVariant, draftFromProduct, photoUrl, saveProduct, validate, type ProductDraft } from './ProductForm';

export const productUrl = (slug: string, productId: string) => `${window.location.origin}/s/${slug}/p/${productId}`;
const VIEW_KEY = 'woriki-products-view';
const available = (p: ProductRowDb) => p.product_variants.reduce((s, v) => s + Math.max(v.stock_on_hand - v.stock_reserved, 0), 0);
const fromPrice = (p: ProductRowDb) => Math.min(...p.product_variants.map((v) => v.retail_price_kobo));

export default function Products() {
  const { current } = useMerchant();
  const { data, error, reload } = useProducts(current?.id);
  const [view, setView] = useState<'cards' | 'list'>(() => { try { return localStorage.getItem(VIEW_KEY) === 'list' ? 'list' : 'cards'; } catch { return 'cards'; } });
  const [panel, setPanel] = useState<'import' | null>(null);
  const [copied, setCopied] = useState<string | null>(null);
  const [promote, setPromote] = useState<ProductRowDb | null>(null);
  const [limit, setLimit] = useState<string | null>(null);
  const [f, setF, clearF, filtered] = useFilters<ProductFilters>({ q: '', show: '', stock: '', sort: '' });
  const list = useMemo(() => data ?? [], [data]);
  const shown = useMemo(() => filterProducts(list, f), [list, f]);
  const [page, more] = usePage(shown, JSON.stringify(f));
  if (!current) return null;
  // Moving only makes sense on the full list in the store's own order.
  const canMove = !filtered;

  const setV = (v: 'cards' | 'list') => { setView(v); try { localStorage.setItem(VIEW_KEY, v); } catch { /* ignore */ } };
  const toggle = async (p: ProductRowDb, patch: Partial<Pick<ProductRowDb, 'is_active' | 'featured'>>) => {
    const res = await supabase?.from('products').update(patch).eq('id', p.id);
    setLimit(res?.error ? friendlyError(res.error.message) : null);
    reload();
  };
  // Moving swaps a product with its neighbour and writes a clean 10, 20, 30… order.
  async function move(index: number, dir: -1 | 1) {
    const j = index + dir;
    if (!supabase || j < 0 || j >= list.length) return;
    const order = [...list];
    [order[index], order[j]] = [order[j], order[index]];
    await Promise.all(order.map((p, i) => (p.sort_order === (i + 1) * 10 ? null : supabase!.from('products').update({ sort_order: (i + 1) * 10 }).eq('id', p.id))));
    reload();
  }
  const copy = async (id: string, url: string) => { try { await navigator.clipboard.writeText(url); setCopied(id); setTimeout(() => setCopied(null), 1500); } catch { /* manual */ } };

  function exportCsv() {
    const rows: (string | number)[][] = [EXPORT_HEADER];
    for (const p of list) for (const v of p.product_variants) {
      rows.push([p.name, v.label, v.swatch_hex ?? '', koboToInput(v.retail_price_kobo), koboToInput(v.wholesale_price_kobo), p.wholesale_moq,
        v.stock_on_hand, v.sku, p.description ?? '', v.image_path ? photoUrl(v.image_path) ?? '' : '', v.cost_price_kobo == null ? '' : koboToInput(v.cost_price_kobo)]);
    }
    const blob = new Blob([toCsv(rows)], { type: 'text/csv;charset=utf-8' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `${current!.slug}-products-${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  }

  // Two visible actions per product; the rest sit in a small menu.
  const actions = (p: ProductRowDb) => {
    const i = list.indexOf(p);
    const first = p.product_variants[0];
    const url = productUrl(current.slug, p.id);
    const share = `${p.name}${first ? ` from ${naira(first.retail_price_kobo)}` : ''}. Pick yours and pay here: ${url}`;
    return (
      <div className="flex items-center gap-1.5">
        <Link to={`/app/products/${p.id}`} className="btn py-1.5 px-2 sm:px-3 flex-1 min-w-0 sm:flex-none"><Pencil className="w-3.5 h-3.5" /> Edit</Link>
        <button onClick={() => copy(p.id, url)} className="btn py-1.5 px-2.5 sm:px-3" aria-live="polite" aria-label="Copy product link" title="Copy link">
          {copied === p.id ? <><Check className="w-3.5 h-3.5" /><span className="hidden sm:inline"> Copied</span></> : <><Copy className="w-3.5 h-3.5" /><span className="hidden sm:inline"> Link</span></>}
        </button>
        <Menu label={`More for ${p.name}`}>
          <button onClick={() => setPromote(p)}><QrCode className="w-4 h-4" /> QR code and ad images</button>
          <a href={`https://wa.me/?text=${encodeURIComponent(share)}`} target="_blank" rel="noreferrer"><MessageCircle className="w-4 h-4" /> Share on WhatsApp</a>
          <button onClick={() => toggle(p, { featured: !p.featured })}><Star className="w-4 h-4" /> {p.featured ? 'Remove from top of store' : 'Feature at top of store'}</button>
          <button onClick={() => toggle(p, { is_active: !p.is_active })}>{p.is_active ? <><EyeOff className="w-4 h-4" /> Hide from store</> : <><Eye className="w-4 h-4" /> Show on store</>}</button>
          {canMove && i > 0 && <button onClick={() => move(i, -1)}><ArrowUp className="w-4 h-4" /> Move up</button>}
          {canMove && i < list.length - 1 && <button onClick={() => move(i, 1)}><ArrowDown className="w-4 h-4" /> Move down</button>}
        </Menu>
      </div>
    );
  };

  const status = (p: ProductRowDb) => {
    if (!p.is_active) return <span className="muted">Hidden</span>;
    const states = p.product_variants.map(stockState);
    if (states.includes('recount')) return <span className="font-tech text-[10px] uppercase text-signal font-bold">Recount</span>;
    if (states.every((s) => s === 'out')) return <span className="font-tech text-[10px] uppercase text-signal font-bold">Sold out</span>;
    if (states.includes('low') || states.includes('out')) return <span className="font-tech text-[10px] uppercase font-bold">Low</span>;
    return null;
  };

  return (
    <>
      <PageHead title="Products">
        <div className="flex flex-wrap gap-2">
          <div className="flex border-2 border-ink" role="group" aria-label="View">
            <button onClick={() => setV('cards')} aria-pressed={view === 'cards'} aria-label="Cards" className={`p-2.5 ${view === 'cards' ? 'bg-ink text-concrete' : ''}`}><LayoutGrid className="w-4 h-4" /></button>
            <button onClick={() => setV('list')} aria-pressed={view === 'list'} aria-label="List" className={`p-2.5 ${view === 'list' ? 'bg-ink text-concrete' : ''}`}><List className="w-4 h-4" /></button>
          </div>
          <Menu label="Import or export" icon={<><FileUp className="w-4 h-4" /> <span className="hidden sm:inline">Import / export</span></>} wide>
            <button onClick={() => setPanel(panel ? null : 'import')}><FileUp className="w-4 h-4" /> Import from a spreadsheet</button>
            <button onClick={exportCsv} disabled={list.length === 0}><Download className="w-4 h-4" /> Export all products</button>
            {has(current.plan, 'ad_images')
              ? <a href={`/app/print?kind=qr&store=${current.slug}&products=${shown.slice(0, 120).map((p) => p.id).join(',')}`} target="_blank" rel="noreferrer"><Printer className="w-4 h-4" /> Print QR cards ({Math.min(shown.length, 120)})</a>
              : <a href="/app/grow#upgrade"><Printer className="w-4 h-4" /> Print QR cards · Pro</a>}
          </Menu>
          <Link to={'/app/products/new'} className="btn btn-accent"><Plus className="w-4 h-4" /> Add product</Link>
        </div>
      </PageHead>
      {!has(current.plan, 'custom_domain') && (
        <div className="px-5 lg:px-8 py-3 border-beam-b flex flex-wrap items-center gap-x-4 gap-y-1 text-sm">
          <span className="font-bold">{list.filter((p) => p.is_active).length} of {FREE_LIMITS.products} on sale (Free)</span>
          <span className="opacity-70">Hidden products do not count. Pro has no limit.</span>
          <Link to="/app/grow#upgrade" className="underline ml-auto">Go Pro</Link>
        </div>
      )}
      {limit && <p role="alert" className="px-5 lg:px-8 py-3 border-beam-b bg-signal text-white text-sm">{limit}</p>}
      {promote && (() => {
        const v = promote.product_variants.find((x) => x.image_path) ?? promote.product_variants[0];
        return <Promote store={current.name} slug={current.slug} plan={current.plan} accent="#FF3300" onClose={() => setPromote(null)}
          item={{ id: promote.id, name: promote.name, price: fromPrice(promote), image: photoUrl(v?.image_path ?? null), swatch: v?.swatch_hex ?? null, wholesale: current.qty_unlocks_wholesale ? v?.wholesale_price_kobo ?? null : null, moq: promote.wholesale_moq }} />;
      })()}
      {panel === 'import' && <ImportPanel merchant={current} onDone={() => { setPanel(null); reload(); }} />}
      {error && <p className="p-5 text-signal text-sm">{error}</p>}
      {data && list.length === 0 && !panel && (
        <div className="p-5 lg:p-10 grid gap-3 max-w-xl">
          <p className="text-xl font-bold">No products yet</p>
          <p className="opacity-70">Add them one by one, or import your catalogue from a spreadsheet, Shopify or WooCommerce.</p>
        </div>
      )}

      {list.length > 0 && (
        <FilterBar q={f.q} onQ={(q) => setF({ q })} placeholder="Search products" shown={shown.length} total={list.length} active={filtered} onClear={clearF}>
          <Pick label="Show" value={f.show} onChange={(show) => setF({ show })} options={[['', 'All'], ['live', 'On store'], ['hidden', 'Hidden'], ['featured', 'Featured']]} />
          <Pick label="Stock" value={f.stock} onChange={(stock) => setF({ stock })} options={[['', 'Any stock'], ['in', 'In stock'], ['low', 'Running low'], ['out', 'Sold out'], ['recount', 'Recount']]} />
          <Pick label="Sort" value={f.sort} onChange={(sort) => setF({ sort })} options={[['', 'My order'], ['new', 'Newest'], ['name', 'A–Z'], ['cheap', 'Cheapest'], ['dear', 'Dearest'], ['stock', 'Least stock']]} />
        </FilterBar>
      )}
      {list.length > 0 && shown.length === 0 && <NoMatch onClear={clearF} />}
      {view === 'cards' ? (
        <ul className="grid grid-cols-2 md:grid-cols-3 xl:grid-cols-4 gap-0.5 bg-ink border-b-2 border-ink">
          {page.map((p) => {
            const first = p.product_variants[0];
            const img = photoUrl(first?.image_path ?? null);
            return (
              <li key={p.id} className={`bg-concrete flex flex-col min-w-0 ${p.is_active ? '' : 'opacity-60'}`}>
                <Link to={`/app/products/${p.id}`} className="relative aspect-square overflow-hidden block border-b-2 border-ink" style={{ background: first?.swatch_hex ?? '#1A1A1A' }} aria-label={`Edit ${p.name}`}>
                  {img && <img src={img} alt="" loading="lazy" className="absolute inset-0 w-full h-full object-cover" />}
                  {p.featured && <span className="absolute top-2 left-2 bg-paper text-rebar p-1" title="Featured"><Star className="w-3.5 h-3.5 fill-current text-signal" /></span>}
                </Link>
                <div className="p-3 grid gap-2 flex-1 content-start">
                  <div className="min-w-0">
                    <p className="font-bold uppercase leading-tight truncate" title={p.name}>{p.name}</p>
                    <p className="font-tech text-[10px] uppercase opacity-60 flex items-center gap-2">
                      <span>{Number.isFinite(fromPrice(p)) ? naira(fromPrice(p)) : '—'}</span><span>·</span><span>{available(p)} left</span>
                    </p>
                  </div>
                  <div className="flex flex-wrap items-center gap-1.5 min-h-[14px]">
                    {p.product_variants.slice(0, 6).map((v) => <span key={v.id} title={v.label} className="w-3.5 h-3.5 border-2 border-ink" style={{ background: v.swatch_hex ?? '#999' }} />)}
                    {p.product_variants.length > 6 && <span className="muted">+{p.product_variants.length - 6}</span>}
                    <span className="ml-auto shrink-0 whitespace-nowrap">{status(p)}</span>
                  </div>
                  <div className="mt-1">{actions(p)}</div>
                </div>
              </li>
            );
          })}
          {/* Fill the last row, so no gap shows the grid lines behind the cards. */}
          {[0, 1, 2].map((k) => {
            const n = page.length, need = (c: number) => k < (c - (n % c)) % c;
            return <li key={`fill${k}`} aria-hidden className={`bg-concrete ${need(2) ? 'block' : 'hidden'} ${need(3) ? 'md:block' : 'md:hidden'} ${need(4) ? 'xl:block' : 'xl:hidden'}`} />;
          })}
        </ul>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full text-sm min-w-[720px]">
            <thead className="text-xs text-left opacity-60"><tr className="border-b-2 border-ink">
              <th className="px-5 py-3 font-medium">Product</th><th className="px-4 py-3 font-medium">Options</th>
              <th className="px-4 py-3 font-medium text-right">Left</th><th className="px-4 py-3 font-medium text-right">From</th><th className="px-4 py-3" />
            </tr></thead>
            <tbody>
              {page.map((p) => {
                const img = photoUrl(p.product_variants[0]?.image_path ?? null);
                return (
                  <tr key={p.id} className={`border-b-2 border-ink hover:bg-paper ${p.is_active ? '' : 'opacity-60'}`}>
                    <td className="px-5 py-2.5">
                      <span className="flex items-center gap-3">
                        <span className="w-10 h-10 shrink-0 bg-cover bg-center" style={{ backgroundColor: p.product_variants[0]?.swatch_hex ?? undefined, backgroundImage: img ? `url(${img})` : undefined }} aria-hidden />
                        <span className="min-w-0"><span className="font-semibold">{p.name}</span>{p.featured && <Star className="inline w-3 h-3 ml-1.5 fill-current text-signal" aria-label="Featured" />}
                          <span className="block">{status(p)}</span></span>
                      </span>
                    </td>
                    <td className="px-4 py-2.5"><span className="flex gap-1">{p.product_variants.slice(0, 8).map((v) => <span key={v.id} title={v.label} className="w-4 h-4 border-2 border-ink" style={{ background: v.swatch_hex ?? '#999' }} />)}</span></td>
                    <td className="px-4 py-2.5 text-right tabular-nums">{available(p)}</td>
                    <td className="px-4 py-2.5 text-right tabular-nums">{Number.isFinite(fromPrice(p)) ? naira(fromPrice(p)) : '—'}</td>
                    <td className="px-4 py-2.5"><div className="flex justify-end">{actions(p)}</div></td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
      {more}
    </>
  );
}

export function ProductEdit() {
  const { id } = useParams();
  const { current } = useMerchant();
  const navigate = useNavigate();
  const { data } = useProducts(current?.id);
  const [confirm, setConfirm] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  if (!current) return null;
  const isNew = !id || id === 'new';
  const product = data?.find((p) => p.id === id);
  if (!isNew && !data) return <p className="p-5 muted">Loading…</p>;
  if (!isNew && !product) return <p className="p-5">That product was not found. <Link to={'/app/products'} className="underline">Back to products</Link></p>;
  const initial: ProductDraft = isNew ? { name: '', description: '', moq: '12', variants: [blankVariant('')] } : draftFromProduct(product!);

  // Orders keep naming what was sold, so a deleted product is archived, not erased.
  async function remove() {
    const { error } = await supabase!.from('products').update({ archived_at: new Date().toISOString() }).eq('id', id!);
    if (error) { setErr(friendlyError(error.message)); return; }
    navigate('/app/products');
  }

  return (
    <>
      <PageHead title={isNew ? 'Add product' : 'Edit product'} back={'/app/products'}>
        {!isNew && (confirm
          ? <div className="flex items-center gap-2 text-sm"><span>Delete {product!.name}?</span>
              <button onClick={remove} className="btn btn-accent py-2">Delete</button>
              <button onClick={() => setConfirm(false)} className="btn py-2">Keep</button></div>
          : <button onClick={() => setConfirm(true)} className="btn"><Trash2 className="w-4 h-4" /> Delete product</button>)}
      </PageHead>
      {err && <p role="alert" className="px-5 pt-4 text-sm text-signal">{err}</p>}
      <div className="px-5 lg:px-8 pt-2 pb-8 max-w-6xl">
        <ProductForm key={id} merchant={current} initial={initial} onSaved={() => navigate('/app/products')} />
      </div>
    </>
  );
}

// ---------------------------------------------------------------------------
// Import from any spreadsheet or platform export, with column matching.
// ---------------------------------------------------------------------------
const TEMPLATE = [
  EXPORT_HEADER.join(','),
  'Twisted earrings,Gold,#D4AF37,4500,3000,12,240,,Medium 30mm,,2000',
  'Twisted earrings,Silver,#C9CCD1,4200,2800,12,96,,Medium 30mm,,1900',
  'Layered bead necklace,Turquoise,#30B5A8,12500,8500,6,60,,3 rows,,6000',
].join('\n');

const PLATFORM_NAME = { shopify: 'Shopify', woocommerce: 'WooCommerce', meta: 'Facebook / Instagram shop', woriki: 'Woriki', other: 'your spreadsheet' } as const;

export function ImportPanel({ merchant, onDone }: { merchant: Merchant; onDone: () => void }) {
  const [rows, setRows] = useState<string[][] | null>(null);
  const [mapping, setMapping] = useState<Mapping>({});
  const [busy, setBusy] = useState<string | null>(null);
  const [failure, setFailure] = useState<string | null>(null);

  const headers = rows?.[0] ?? [];
  const platform = rows ? detectPlatform(headers) : null;
  const built = useMemo(() => (rows ? buildProducts(rows, mapping) : null), [rows, mapping]);
  const drafts: ProductDraft[] = useMemo(() => (built?.products ?? []).map((p) => ({
    name: p.name, description: p.description, moq: p.moq,
    variants: p.variants.map((v) => ({ ...blankVariant(v.label), swatch: v.swatch, sku: v.sku, retail: v.retail, wholesale: v.wholesale, stock: v.stock, image_path: v.image, cost: v.cost ?? '' })),
  })), [built]);
  const problems = drafts.flatMap((d) => validate(d).map((p) => `${d.name}: ${p.message}`));
  const missing = FIELDS.filter((f) => f.required && mapping[f.key] === undefined);

  async function read(file: File | undefined) {
    if (!file) return;
    const r = parseCsv(await file.text());
    setRows(r); setMapping(guessMapping(r[0] ?? [])); setFailure(null);
  }

  async function importAll() {
    let n = 0;
    try {
      for (const d of drafts) { setBusy(`Importing ${++n} of ${drafts.length}…`); await saveProduct(merchant, d); }
      onDone();
    } catch (e) {
      setFailure(`Stopped at "${drafts[n - 1]?.name}": ${friendlyError((e as { message?: string }).message)}. The ${n - 1} before it were saved.`);
    } finally { setBusy(null); }
  }

  return (
    <section className="p-5 border-b-2 border-ink bg-paper grid gap-5">
      <div className="grid gap-2">
        <h2 className="text-xl font-bold tracking-tight">Import products</h2>
        <p className="text-sm opacity-80 max-w-[70ch]">Moving from another platform? Export your products as CSV there (Shopify: Products → Export; WooCommerce: Products → Export; Bumpa and others: any spreadsheet), then choose the file here. You will match the columns before anything is saved.</p>
        <div className="flex flex-wrap items-center gap-3">
          <label className="bg-ink text-concrete px-4 py-2.5 text-sm font-medium flex items-center gap-2 cursor-pointer hover:bg-signal hover:text-white">
            <FileUp className="w-4 h-4" /> Choose CSV file
            <input type="file" accept=".csv,text/csv" className="sr-only" onChange={(e) => read(e.target.files?.[0])} />
          </label>
          <a href={`data:text/csv;charset=utf-8,${encodeURIComponent(TEMPLATE)}`} download="woriki-products-template.csv" className="border-2 border-ink px-4 py-2.5 text-sm font-medium flex items-center gap-2 hover:bg-ink hover:text-concrete"><Download className="w-4 h-4" /> Woriki template</a>
        </div>
      </div>

      {rows && (
        <>
          <p className="text-xs"><b>Recognised: {PLATFORM_NAME[platform!]}</b> · {rows.length - 1} rows · check the matches below</p>
          <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-3">
            {FIELDS.map((f) => (
              <label key={f.key} className="grid gap-1">
                <span className="text-sm font-medium text-xs">{f.label}{f.required ? ' *' : ''}</span>
                <select value={mapping[f.key] ?? ''} onChange={(e) => setMapping({ ...mapping, [f.key]: e.target.value === '' ? undefined : Number(e.target.value) })}
                  className={`border-2 border-ink bg-concrete px-3 py-2 text-xs ${f.required && mapping[f.key] === undefined ? 'border-signal' : ''}`}>
                  <option value="">— not in my file —</option>
                  {headers.map((h, i) => <option key={i} value={i}>{h || `Column ${i + 1}`}</option>)}
                </select>
                <span className="text-[11px] opacity-60">{f.hint}</span>
              </label>
            ))}
          </div>

          {missing.length === 0 && (
            <div className="overflow-x-auto border-2 border-ink bg-concrete">
              <table className="w-full text-sm min-w-[560px]">
                <thead className="text-sm font-medium text-xs text-left"><tr className="border-b-2 border-ink"><th className="p-2">Product</th><th className="p-2">Colours</th><th className="p-2 text-right">Stock</th><th className="p-2 text-right">Price</th></tr></thead>
                <tbody>
                  {built!.products.slice(0, 50).map((p) => (
                    <tr key={p.name} className="border-b border-ink/20">
                      <td className="p-2 font-semibold">{p.name}</td>
                      <td className="p-2"><span className="flex flex-wrap gap-1">{p.variants.map((v) => <span key={v.label + v.sku} title={v.label} className="inline-flex items-center gap-1 text-xs"><span className="w-3 h-3 border border-ink" style={{ background: v.swatch }} />{v.label}</span>)}</span></td>
                      <td className="p-2 text-right">{p.variants.reduce((s, v) => s + Number(v.stock), 0)}</td>
                      <td className="p-2 text-right">{p.variants[0]?.retail}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
              {built!.products.length > 50 && <p className="p-2 font-tech text-[10px] uppercase opacity-60">…and {built!.products.length - 50} more</p>}
            </div>
          )}
          {missing.length > 0 && <p className="text-xs text-signal">Match the starred columns to continue: {missing.map((m) => m.label).join(', ')}.</p>}
          {built?.notes.map((n) => <p key={n} className="text-sm border-l-4 border-signal pl-3">{n}</p>)}
          {problems.length > 0 && <ul role="alert" className="border border-signal p-3 text-sm grid gap-1 max-h-40 overflow-auto">{problems.slice(0, 30).map((p, i) => <li key={i}>{p}</li>)}</ul>}
          {failure && <p role="alert" className="text-xs text-signal">{failure}</p>}
          {missing.length === 0 && problems.length === 0 && drafts.length > 0 && (
            <button disabled={!!busy} onClick={importAll} className="justify-self-start bg-signal text-white px-6 py-3 font-bold disabled:opacity-60">
              {busy ?? `Import ${drafts.length} product${drafts.length === 1 ? '' : 's'}`}
            </button>
          )}
        </>
      )}
    </section>
  );
}
