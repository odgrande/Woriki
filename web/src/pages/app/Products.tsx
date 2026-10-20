import { useMemo, useState } from 'react';
import { appPath } from '../../lib/demo';
import { Link, useNavigate, useParams } from 'react-router-dom';
import {
  ArrowDown, ArrowUp, Copy, Download, Eye, EyeOff, FileUp, LayoutGrid, List, MessageCircle, Pencil, Plus, Star,
} from 'lucide-react';
import { supabase } from '../../lib/supabase';
import { useMerchant, type Merchant } from '../../lib/merchant';
import { naira, koboToInput } from '../../lib/money';
import { friendlyError } from '../../lib/auth';
import { parseCsv } from '../../lib/csv';
import { buildProducts, detectPlatform, EXPORT_HEADER, FIELDS, guessMapping, toCsv, type Mapping } from '../../lib/importers';
import { PageHead } from './AppLayout';
import { useProducts, type ProductRowDb } from './data';
import { filterProducts, type ProductFilters } from '../../lib/listFilter';
import { FilterBar, NoMatch, Pick, useFilters, usePage } from './Filters';
import ProductForm, { blankVariant, draftFromProduct, photoUrl, saveProduct, validate, type ProductDraft } from './ProductForm';

export const productUrl = (slug: string, productId: string) => `${window.location.origin}/s/${slug}/p/${productId}`;
const VIEW_KEY = 'woriki-products-view';

export default function Products() {
  const { current } = useMerchant();
  const { data, error, reload } = useProducts(current?.id);
  const [view, setView] = useState<'cards' | 'list'>(() => { try { return localStorage.getItem(VIEW_KEY) === 'list' ? 'list' : 'cards'; } catch { return 'cards'; } });
  const [panel, setPanel] = useState<'import' | null>(null);
  const [copied, setCopied] = useState<string | null>(null);
  const [f, setF, clearF, filtered] = useFilters<ProductFilters>({ q: '', show: '', stock: '', sort: '' });
  const list = useMemo(() => data ?? [], [data]);
  const shown = useMemo(() => filterProducts(list, f), [list, f]);
  const [page, more] = usePage(shown, JSON.stringify(f));
  if (!current) return null;
  // Moving only makes sense on the full list in the store's own order.
  const canMove = !filtered;

  const setV = (v: 'cards' | 'list') => { setView(v); try { localStorage.setItem(VIEW_KEY, v); } catch { /* ignore */ } };
  const toggle = async (p: ProductRowDb, patch: Partial<Pick<ProductRowDb, 'is_active' | 'featured'>>) => { await supabase?.from('products').update(patch).eq('id', p.id); reload(); };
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
        v.stock_on_hand, v.sku, p.description ?? '', v.image_path ? photoUrl(v.image_path) ?? '' : '']);
    }
    const blob = new Blob([toCsv(rows)], { type: 'text/csv;charset=utf-8' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `${current!.slug}-products-${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  }

  const actions = (p: ProductRowDb) => {
    const i = list.indexOf(p);
    const first = p.product_variants[0];
    const url = productUrl(current.slug, p.id);
    const share = `${p.name}${first ? ` from ${naira(first.retail_price_kobo)}` : ''}, ${p.product_variants.length} colour${p.product_variants.length === 1 ? '' : 's'}. Pick yours and pay here: ${url}`;
    const btn = 'border-beam p-2 hover:bg-ink hover:text-concrete';
    return (
      <div className="flex flex-wrap gap-1.5">
        <Link to={appPath(`/app/products/${p.id}`)} className={`${btn} label text-[10px] px-3 flex items-center gap-1`}><Pencil className="w-3 h-3" /> Edit</Link>
        <button onClick={() => copy(p.id, url)} className={`${btn} label text-[10px] px-3 flex items-center gap-1`}><Copy className="w-3 h-3" /> {copied === p.id ? 'Copied' : 'Link'}</button>
        <a href={`https://wa.me/?text=${encodeURIComponent(share)}`} target="_blank" rel="noreferrer" className={btn} aria-label={`Share ${p.name} on WhatsApp`}><MessageCircle className="w-4 h-4" /></a>
        <button onClick={() => toggle(p, { featured: !p.featured })} className={`${btn} ${p.featured ? 'bg-signal text-white border-signal' : ''}`} aria-pressed={p.featured} aria-label={p.featured ? 'Unfeature' : 'Feature at the top of the store'}><Star className="w-4 h-4" /></button>
        <button onClick={() => toggle(p, { is_active: !p.is_active })} className={btn} aria-label={p.is_active ? 'Hide from store' : 'Show on store'}>{p.is_active ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}</button>
        {canMove && <>
          <button onClick={() => move(i, -1)} disabled={i === 0} className={`${btn} disabled:opacity-30`} aria-label="Move up"><ArrowUp className="w-4 h-4" /></button>
          <button onClick={() => move(i, 1)} disabled={i === list.length - 1} className={`${btn} disabled:opacity-30`} aria-label="Move down"><ArrowDown className="w-4 h-4" /></button>
        </>}
      </div>
    );
  };

  return (
    <>
      <PageHead title="Products" sub="Every product has its own link to share in any chat. Star a product to put it at the top of your store; use the arrows to set your own order.">
        <div className="flex flex-wrap gap-2">
          <div className="flex border-2 border-ink" role="group" aria-label="View">
            <button onClick={() => setV('cards')} aria-pressed={view === 'cards'} aria-label="Cards" className={`p-2.5 ${view === 'cards' ? 'bg-ink text-concrete' : 'hover:bg-paper'}`}><LayoutGrid className="w-4 h-4" /></button>
            <button onClick={() => setV('list')} aria-pressed={view === 'list'} aria-label="List" className={`p-2.5 border-l-2 border-ink ${view === 'list' ? 'bg-ink text-concrete' : 'hover:bg-paper'}`}><List className="w-4 h-4" /></button>
          </div>
          <button onClick={() => setPanel(panel ? null : 'import')} className="border-beam px-4 py-2.5 label flex items-center gap-2 hover:bg-ink hover:text-concrete"><FileUp className="w-4 h-4" /> Import</button>
          <button onClick={exportCsv} disabled={list.length === 0} className="border-beam px-4 py-2.5 label flex items-center gap-2 hover:bg-ink hover:text-concrete disabled:opacity-40"><Download className="w-4 h-4" /> Export</button>
          <Link to={appPath('/app/products/new')} className="bg-signal text-white px-4 py-2.5 label font-bold flex items-center gap-2 hover:bg-ink hover:text-concrete"><Plus className="w-4 h-4" /> Add product</Link>
        </div>
      </PageHead>
      {panel === 'import' && <ImportPanel merchant={current} onDone={() => { setPanel(null); reload(); }} />}
      {error && <p className="p-5 text-signal font-tech text-xs">{error}</p>}
      {data && list.length === 0 && !panel && (
        <div className="p-5 lg:p-10 grid gap-3 max-w-xl">
          <p className="text-2xl font-extrabold uppercase tracking-tight">No products yet.</p>
          <p className="opacity-70">Add them one by one with photos, or import your whole catalogue from a spreadsheet or another platform (Shopify, WooCommerce and others).</p>
        </div>
      )}

      {list.length > 0 && (
        <FilterBar q={f.q} onQ={(q) => setF({ q })} placeholder="Search name, colour or SKU" shown={shown.length} total={list.length} active={filtered} onClear={clearF}>
          <Pick label="Show" value={f.show} onChange={(show) => setF({ show })} options={[['', 'All products'], ['live', 'On my store'], ['hidden', 'Hidden'], ['featured', 'Featured']]} />
          <Pick label="Stock" value={f.stock} onChange={(stock) => setF({ stock })} options={[['', 'Any stock'], ['in', 'In stock'], ['low', 'Running low'], ['out', 'Sold out'], ['recount', 'Recount needed']]} />
          <Pick label="Sort" value={f.sort} onChange={(sort) => setF({ sort })} options={[['', 'My order'], ['new', 'Newest'], ['name', 'Name A–Z'], ['cheap', 'Price: low first'], ['dear', 'Price: high first'], ['stock', 'Least stock first']]} />
        </FilterBar>
      )}
      {list.length > 0 && shown.length === 0 && <NoMatch onClear={clearF} />}
      {view === 'cards' ? (
        <ul className="grid sm:grid-cols-2 xl:grid-cols-3 gap-0.5 bg-ink">
          {page.map((p) => {
            const first = p.product_variants[0];
            const img = photoUrl(first?.image_path ?? null);
            const stock = p.product_variants.reduce((s, v) => s + Math.max(v.stock_on_hand - v.stock_reserved, 0), 0);
            return (
              <li key={p.id} className={`bg-concrete flex flex-col ${p.is_active ? '' : 'opacity-60'}`}>
                <div className="relative aspect-[4/3] border-b-2 border-ink overflow-hidden" style={{ background: first?.swatch_hex ?? '#1A1A1A' }}>
                  {img && <img src={img} alt="" loading="lazy" className="absolute inset-0 w-full h-full object-cover" />}
                  <div className="absolute bottom-0 inset-x-0 flex h-3">{p.product_variants.map((v) => <span key={v.id} className="flex-1" style={{ background: v.swatch_hex ?? '#999' }} />)}</div>
                  {p.featured && <span className="absolute top-3 right-3 bg-signal text-white font-tech text-[10px] uppercase px-2 py-1 flex items-center gap-1"><Star className="w-3 h-3" /> Featured</span>}
                  {!p.is_active && <span className="absolute top-3 left-3 bg-ink text-concrete font-tech text-[10px] uppercase px-2 py-1">Hidden from store</span>}
                </div>
                <div className="p-4 grid gap-3 flex-1">
                  <div>
                    <p className="font-bold uppercase leading-tight">{p.name}</p>
                    <p className="font-tech text-[10px] uppercase opacity-60">{p.product_variants.length} colour/size · {stock} available · wholesale from {p.wholesale_moq}</p>
                  </div>
                  <div className="mt-auto">{actions(p)}</div>
                </div>
              </li>
            );
          })}
        </ul>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full text-sm min-w-[820px]">
            <thead className="label text-[10px] text-left bg-slab"><tr className="border-beam-b">
              <th className="px-4 py-3 font-normal">Product</th><th className="px-4 py-3 font-normal">Colours</th>
              <th className="px-4 py-3 font-normal text-right">Available</th><th className="px-4 py-3 font-normal text-right">From</th><th className="px-4 py-3 font-normal">Actions</th>
            </tr></thead>
            <tbody>
              {page.map((p) => {
                const img = photoUrl(p.product_variants[0]?.image_path ?? null);
                const stock = p.product_variants.reduce((s, v) => s + Math.max(v.stock_on_hand - v.stock_reserved, 0), 0);
                const from = Math.min(...p.product_variants.map((v) => v.retail_price_kobo));
                return (
                  <tr key={p.id} className={`border-b-2 border-ink ${p.is_active ? '' : 'opacity-60'}`}>
                    <td className="px-4 py-3">
                      <span className="flex items-center gap-3">
                        <span className="w-12 h-12 border-2 border-ink shrink-0 bg-cover bg-center" style={{ backgroundColor: p.product_variants[0]?.swatch_hex ?? undefined, backgroundImage: img ? `url(${img})` : undefined }} aria-hidden />
                        <span><span className="font-semibold">{p.name}</span>{p.featured && <Star className="inline w-3 h-3 ml-1 text-signal" aria-label="Featured" />}{!p.is_active && <span className="font-tech text-[10px] uppercase opacity-60 ml-2">Hidden</span>}</span>
                      </span>
                    </td>
                    <td className="px-4 py-3"><span className="flex gap-1">{p.product_variants.map((v) => <span key={v.id} title={v.label} className="w-5 h-5 border-2 border-ink" style={{ background: v.swatch_hex ?? '#999' }} />)}</span></td>
                    <td className="px-4 py-3 text-right font-tech">{stock}</td>
                    <td className="px-4 py-3 text-right font-tech">{Number.isFinite(from) ? naira(from) : '—'}</td>
                    <td className="px-4 py-3">{actions(p)}</td>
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
  if (!current) return null;
  const isNew = !id || id === 'new';
  const product = data?.find((p) => p.id === id);
  if (!isNew && !data) return <p className="p-5 font-tech text-xs uppercase">Loading…</p>;
  if (!isNew && !product) return <p className="p-5">That product was not found. <Link to={appPath('/app/products')} className="underline">Back to products</Link></p>;
  const initial: ProductDraft = isNew ? { name: '', description: '', moq: '12', variants: [blankVariant('')] } : draftFromProduct(product!);
  return (
    <>
      <PageHead title={isNew ? 'Add product' : 'Edit product'} sub={isNew ? 'One row per colour or size. Add a photo for each row so buyers see exactly the colour they are buying.' : 'Prices and photos change at once on your store. To change stock, use the Stock page.'} />
      <div className="p-5 lg:p-8 max-w-6xl">
        <ProductForm key={id} merchant={current} initial={initial} onSaved={() => navigate(appPath('/app/products'))} />
      </div>
    </>
  );
}

// ---------------------------------------------------------------------------
// Import from any spreadsheet or platform export, with column matching.
// ---------------------------------------------------------------------------
const TEMPLATE = [
  EXPORT_HEADER.join(','),
  'Twisted hoop earrings,Gold,#D4AF37,4500,3000,12,240,,Medium 30mm,',
  'Twisted hoop earrings,Silver,#C9CCD1,4200,2800,12,96,,Medium 30mm,',
  'Layered bead necklace,Turquoise,#30B5A8,12500,8500,6,60,,3 rows,',
].join('\n');

const PLATFORM_NAME = { shopify: 'Shopify', woocommerce: 'WooCommerce', woriki: 'Woriki', other: 'your spreadsheet' } as const;

function ImportPanel({ merchant, onDone }: { merchant: Merchant; onDone: () => void }) {
  const [rows, setRows] = useState<string[][] | null>(null);
  const [mapping, setMapping] = useState<Mapping>({});
  const [busy, setBusy] = useState<string | null>(null);
  const [failure, setFailure] = useState<string | null>(null);

  const headers = rows?.[0] ?? [];
  const platform = rows ? detectPlatform(headers) : null;
  const built = useMemo(() => (rows ? buildProducts(rows, mapping) : null), [rows, mapping]);
  const drafts: ProductDraft[] = useMemo(() => (built?.products ?? []).map((p) => ({
    name: p.name, description: p.description, moq: p.moq,
    variants: p.variants.map((v) => ({ ...blankVariant(v.label), swatch: v.swatch, sku: v.sku, retail: v.retail, wholesale: v.wholesale, stock: v.stock, image_path: v.image })),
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
    <section className="p-5 border-beam-b bg-paper grid gap-5">
      <div className="grid gap-2">
        <h2 className="text-xl font-extrabold uppercase tracking-tight">Import products</h2>
        <p className="text-sm opacity-80 max-w-[70ch]">Moving from another platform? Export your products as CSV there (Shopify: Products → Export; WooCommerce: Products → Export; Bumpa and others: any spreadsheet), then choose the file here. You will match the columns before anything is saved.</p>
        <div className="flex flex-wrap items-center gap-3">
          <label className="bg-ink text-concrete px-4 py-2.5 label flex items-center gap-2 cursor-pointer hover:bg-signal hover:text-white">
            <FileUp className="w-4 h-4" /> Choose CSV file
            <input type="file" accept=".csv,text/csv" className="sr-only" onChange={(e) => read(e.target.files?.[0])} />
          </label>
          <a href={`data:text/csv;charset=utf-8,${encodeURIComponent(TEMPLATE)}`} download="woriki-products-template.csv" className="border-beam px-4 py-2.5 label flex items-center gap-2 hover:bg-ink hover:text-concrete"><Download className="w-4 h-4" /> Woriki template</a>
        </div>
      </div>

      {rows && (
        <>
          <p className="font-tech text-xs uppercase"><b>Recognised: {PLATFORM_NAME[platform!]}</b> · {rows.length - 1} rows · check the matches below</p>
          <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-3">
            {FIELDS.map((f) => (
              <label key={f.key} className="grid gap-1">
                <span className="label text-[10px]">{f.label}{f.required ? ' *' : ''}</span>
                <select value={mapping[f.key] ?? ''} onChange={(e) => setMapping({ ...mapping, [f.key]: e.target.value === '' ? undefined : Number(e.target.value) })}
                  className={`border-beam bg-concrete px-3 py-2 font-tech text-xs ${f.required && mapping[f.key] === undefined ? 'border-signal' : ''}`}>
                  <option value="">— not in my file —</option>
                  {headers.map((h, i) => <option key={i} value={i}>{h || `Column ${i + 1}`}</option>)}
                </select>
                <span className="text-[11px] opacity-60">{f.hint}</span>
              </label>
            ))}
          </div>

          {missing.length === 0 && (
            <div className="overflow-x-auto border-beam bg-concrete">
              <table className="w-full text-sm min-w-[560px]">
                <thead className="label text-[10px] text-left"><tr className="border-beam-b"><th className="p-2">Product</th><th className="p-2">Colours</th><th className="p-2 text-right">Stock</th><th className="p-2 text-right">Price</th></tr></thead>
                <tbody>
                  {built!.products.slice(0, 50).map((p) => (
                    <tr key={p.name} className="border-b border-ink/20">
                      <td className="p-2 font-semibold">{p.name}</td>
                      <td className="p-2"><span className="flex flex-wrap gap-1">{p.variants.map((v) => <span key={v.label + v.sku} title={v.label} className="inline-flex items-center gap-1 font-tech text-[10px]"><span className="w-3 h-3 border border-ink" style={{ background: v.swatch }} />{v.label}</span>)}</span></td>
                      <td className="p-2 text-right font-tech">{p.variants.reduce((s, v) => s + Number(v.stock), 0)}</td>
                      <td className="p-2 text-right font-tech">{p.variants[0]?.retail}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
              {built!.products.length > 50 && <p className="p-2 font-tech text-[10px] uppercase opacity-60">…and {built!.products.length - 50} more</p>}
            </div>
          )}
          {missing.length > 0 && <p className="font-tech text-xs text-signal">Match the starred columns to continue: {missing.map((m) => m.label).join(', ')}.</p>}
          {built?.notes.map((n) => <p key={n} className="text-sm border-l-4 border-signal pl-3">{n}</p>)}
          {problems.length > 0 && <ul role="alert" className="border-2 border-signal p-3 text-sm grid gap-1 max-h-40 overflow-auto">{problems.slice(0, 30).map((p, i) => <li key={i}>{p}</li>)}</ul>}
          {failure && <p role="alert" className="font-tech text-xs text-signal">{failure}</p>}
          {missing.length === 0 && problems.length === 0 && drafts.length > 0 && (
            <button disabled={!!busy} onClick={importAll} className="justify-self-start bg-signal text-white px-6 py-3 font-bold uppercase disabled:opacity-60">
              {busy ?? `Import ${drafts.length} product${drafts.length === 1 ? '' : 's'}`}
            </button>
          )}
        </>
      )}
    </section>
  );
}
