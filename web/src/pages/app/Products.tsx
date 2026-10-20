import { useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { Copy, Download, Eye, EyeOff, FileUp, MessageCircle, Pencil, Plus } from 'lucide-react';
import { supabase } from '../../lib/supabase';
import { useMerchant, type Merchant } from '../../lib/merchant';
import { naira } from '../../lib/money';
import { friendlyError } from '../../lib/auth';
import { PageHead } from './AppLayout';
import { useProducts } from './data';
import ProductForm, { blankVariant, draftFromProduct, photoUrl, saveProduct, validate, type ProductDraft } from './ProductForm';
import { parseCsv } from '../../lib/csv';

export const productUrl = (slug: string, productId: string) => `${window.location.origin}/s/${slug}/p/${productId}`;

export default function Products() {
  const { current } = useMerchant();
  const { data, error, reload } = useProducts(current?.id);
  const [copied, setCopied] = useState<string | null>(null);
  const [importing, setImporting] = useState(false);
  if (!current) return null;

  async function toggle(id: string, active: boolean) {
    await supabase?.from('products').update({ is_active: !active }).eq('id', id);
    reload();
  }

  return (
    <>
      <PageHead title="Products" sub="Every product has its own link. Share it in any WhatsApp chat: the buyer lands on that item, picks a colour and pays.">
        <div className="flex flex-wrap gap-2">
          <button onClick={() => setImporting(!importing)} className="border-beam px-4 py-2.5 label flex items-center gap-2 hover:bg-ink hover:text-concrete"><FileUp className="w-4 h-4" /> Import spreadsheet</button>
          <Link to="/app/products/new" className="bg-signal text-white px-4 py-2.5 label font-bold flex items-center gap-2 hover:bg-ink hover:text-concrete"><Plus className="w-4 h-4" /> Add product</Link>
        </div>
      </PageHead>
      {importing && <CsvImport merchant={current} onDone={() => { setImporting(false); reload(); }} />}
      {error && <p className="p-5 text-signal font-tech text-xs">{error}</p>}
      {data && data.length === 0 && !importing && (
        <div className="p-5 lg:p-10 grid gap-3 max-w-xl">
          <p className="text-2xl font-extrabold uppercase tracking-tight">No products yet.</p>
          <p className="opacity-70">Add them one by one with photos, or import a spreadsheet with all of them at once.</p>
        </div>
      )}
      <ul className="grid sm:grid-cols-2 xl:grid-cols-3 gap-0.5 bg-ink">
        {(data ?? []).map((p) => {
          const first = p.product_variants[0];
          const img = photoUrl(first?.image_path ?? null);
          const stock = p.product_variants.reduce((s, v) => s + Math.max(v.stock_on_hand - v.stock_reserved, 0), 0);
          const url = productUrl(current.slug, p.id);
          const share = `${p.name}${first ? ` from ${naira(first.retail_price_kobo)}` : ''}, ${p.product_variants.length} colour${p.product_variants.length === 1 ? '' : 's'}. Pick yours and pay here: ${url}`;
          return (
            <li key={p.id} className={`bg-concrete flex flex-col ${p.is_active ? '' : 'opacity-60'}`}>
              <div className="relative aspect-[4/3] border-b-2 border-ink overflow-hidden" style={{ background: first?.swatch_hex ?? '#1A1A1A' }}>
                {img && <img src={img} alt="" loading="lazy" className="absolute inset-0 w-full h-full object-cover" />}
                <div className="absolute bottom-0 inset-x-0 flex h-3">{p.product_variants.map((v) => <span key={v.id} className="flex-1" style={{ background: v.swatch_hex ?? '#999' }} />)}</div>
                {!p.is_active && <span className="absolute top-3 left-3 bg-ink text-concrete font-tech text-[10px] uppercase px-2 py-1">Hidden from store</span>}
              </div>
              <div className="p-4 grid gap-3 flex-1">
                <div>
                  <p className="font-bold uppercase leading-tight">{p.name}</p>
                  <p className="font-tech text-[10px] uppercase opacity-60">{p.product_variants.length} colour/size · {stock} available · wholesale from {p.wholesale_moq}</p>
                </div>
                <div className="flex flex-wrap gap-2 mt-auto">
                  <Link to={`/app/products/${p.id}`} className="border-beam px-3 py-2 label text-[10px] flex items-center gap-1 hover:bg-ink hover:text-concrete"><Pencil className="w-3 h-3" /> Edit</Link>
                  <button onClick={async () => { try { await navigator.clipboard.writeText(url); setCopied(p.id); setTimeout(() => setCopied(null), 1500); } catch { /* manual */ } }}
                    className="border-beam px-3 py-2 label text-[10px] flex items-center gap-1 hover:bg-ink hover:text-concrete"><Copy className="w-3 h-3" /> {copied === p.id ? 'Copied' : 'Copy link'}</button>
                  <a href={`https://wa.me/?text=${encodeURIComponent(share)}`} target="_blank" rel="noreferrer"
                    className="border-beam px-3 py-2 label text-[10px] flex items-center gap-1 hover:bg-ink hover:text-concrete"><MessageCircle className="w-3 h-3" /> Share</a>
                  <button onClick={() => toggle(p.id, p.is_active)} className="border-beam px-3 py-2 label text-[10px] flex items-center gap-1 hover:bg-ink hover:text-concrete">
                    {p.is_active ? <><EyeOff className="w-3 h-3" /> Hide</> : <><Eye className="w-3 h-3" /> Show</>}
                  </button>
                </div>
              </div>
            </li>
          );
        })}
      </ul>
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
  if (!isNew && !product) return <p className="p-5">That product was not found. <Link to="/app/products" className="underline">Back to products</Link></p>;
  const initial: ProductDraft = isNew ? { name: '', description: '', moq: '12', variants: [blankVariant('')] } : draftFromProduct(product!);
  return (
    <>
      <PageHead title={isNew ? 'Add product' : 'Edit product'} sub={isNew ? 'One row per colour or size. Add a photo for each row so buyers see exactly the colour they are buying.' : 'Prices and photos change at once on your store. To change stock, use the Stock page.'} />
      <div className="p-5 lg:p-8 max-w-5xl">
        <ProductForm key={id} merchant={current} initial={initial} onSaved={() => navigate('/app/products')} />
      </div>
    </>
  );
}

// ---------------------------------------------------------------------------
// Spreadsheet import. One row per colour/size; rows with the same product
// name become one product.
// ---------------------------------------------------------------------------
const TEMPLATE = [
  'product,colour,colour_hex,price,wholesale_price,wholesale_from,stock,description',
  'Twisted hoop earrings,Gold,#D4AF37,4500,3000,12,240,Medium 30mm',
  'Twisted hoop earrings,Silver,#C9CCD1,4200,2800,12,96,Medium 30mm',
  'Layered bead necklace,Turquoise,#30B5A8,12500,8500,6,60,3 rows',
].join('\n');

function CsvImport({ merchant, onDone }: { merchant: Merchant; onDone: () => void }) {
  const [drafts, setDrafts] = useState<ProductDraft[] | null>(null);
  const [problems, setProblems] = useState<string[]>([]);
  const [busy, setBusy] = useState<string | null>(null);

  const templateHref = `data:text/csv;charset=utf-8,${encodeURIComponent(TEMPLATE)}`;

  async function read(file: File | undefined) {
    if (!file) return;
    const rows = parseCsv(await file.text());
    const [head, ...body] = rows;
    const col = (name: string) => head?.findIndex((h) => h.trim().toLowerCase() === name) ?? -1;
    const need = ['product', 'colour', 'price', 'wholesale_price', 'stock'];
    const missing = need.filter((n) => col(n) < 0);
    if (missing.length) { setProblems([`Missing column${missing.length > 1 ? 's' : ''}: ${missing.join(', ')}. Use the template.`]); setDrafts(null); return; }
    const by = new Map<string, ProductDraft>();
    for (const r of body.filter((r) => r.some((c) => c.trim()))) {
      const get = (n: string) => (col(n) >= 0 ? (r[col(n)] ?? '').trim() : '');
      const name = get('product');
      const d = by.get(name.toLowerCase()) ?? { name, description: get('description'), moq: get('wholesale_from') || '12', variants: [] };
      d.variants.push({ ...blankVariant(get('colour')), swatch: /^#[0-9a-f]{6}$/i.test(get('colour_hex')) ? get('colour_hex') : '#999999', retail: get('price'), wholesale: get('wholesale_price'), stock: get('stock') || '0' });
      by.set(name.toLowerCase(), d);
    }
    const list = [...by.values()];
    setProblems(list.flatMap((d) => validate(d).map((p) => `${d.name || '(no name)'}: ${p.message}`)));
    setDrafts(list);
  }

  async function importAll() {
    if (!drafts) return;
    let n = 0;
    try {
      for (const d of drafts) { setBusy(`Importing ${++n} of ${drafts.length}…`); await saveProduct(merchant, d); }
      onDone();
    } catch (e) {
      setProblems([`Stopped at "${drafts[n - 1]?.name}": ${friendlyError((e as { message?: string }).message)}. Products before it were saved.`]);
    } finally { setBusy(null); }
  }

  return (
    <section className="p-5 border-beam-b bg-paper grid gap-4">
      <div className="flex flex-wrap items-center gap-3">
        <a href={templateHref} download="woriki-products-template.csv" className="border-beam px-4 py-2.5 label flex items-center gap-2 hover:bg-ink hover:text-concrete"><Download className="w-4 h-4" /> Download template</a>
        <label className="bg-ink text-concrete px-4 py-2.5 label flex items-center gap-2 cursor-pointer hover:bg-signal hover:text-white">
          <FileUp className="w-4 h-4" /> Choose your CSV file
          <input type="file" accept=".csv,text/csv" className="sr-only" onChange={(e) => read(e.target.files?.[0])} />
        </label>
        <span className="text-sm opacity-70">Fill it in Excel or Google Sheets, then save as CSV. One row per colour or size.</span>
      </div>
      {drafts && (
        <div className="overflow-x-auto">
          <table className="w-full text-sm min-w-[560px]">
            <thead className="label text-[10px] text-left"><tr className="border-beam-b"><th className="py-2">Product</th><th>Colours</th><th className="text-right">Stock</th></tr></thead>
            <tbody>
              {drafts.map((d) => (
                <tr key={d.name} className="border-b border-ink/20">
                  <td className="py-2 font-semibold">{d.name}</td>
                  <td>{d.variants.map((v) => v.label).join(', ')}</td>
                  <td className="text-right font-tech">{d.variants.reduce((s, v) => s + (Number(v.stock) || 0), 0)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {problems.length > 0 && <ul role="alert" className="border-2 border-signal p-3 text-sm grid gap-1">{problems.map((p, i) => <li key={i}>{p}</li>)}</ul>}
      {drafts && problems.length === 0 && (
        <button disabled={!!busy} onClick={importAll} className="justify-self-start bg-signal text-white px-6 py-3 font-bold uppercase disabled:opacity-60">
          {busy ?? `Import ${drafts.length} product${drafts.length === 1 ? '' : 's'}`}
        </button>
      )}
    </section>
  );
}
