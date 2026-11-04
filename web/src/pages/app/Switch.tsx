import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { ArrowRight, Check, ClipboardPaste, Copy, FileSpreadsheet, Globe, ImagePlus, Megaphone, QrCode, Trash2 } from 'lucide-react';
import { useMerchant, type Merchant } from '../../lib/merchant';
import { supabase } from '../../lib/supabase';
import { friendlyError } from '../../lib/auth';
import { parseNaira } from '../../lib/money';
import { fromFileName } from '../../lib/colour';
import { guessHex, type ImportedProduct } from '../../lib/importers';
import { parsePriceList } from '../../lib/pricelist';
import { PageHead } from './AppLayout';
import { ImportPanel } from './Products';
import { blankVariant, readColour, saveProduct, uploadPhoto, validate, type ProductDraft } from './ProductForm';

type Tool = 'sheet' | 'list' | 'photos';

/**
 * Moving in: every way a seller's catalogue already exists (a Shopify or
 * WooCommerce export, a spreadsheet, a WhatsApp price list, photos on the
 * phone) becomes products here, checked before anything is saved.
 */
export default function Switch() {
  const { current } = useMerchant();
  const [tool, setTool] = useState<Tool | null>(null);
  const [done, setDone] = useState<string | null>(null);
  if (!current) return null;
  const finish = (n: number | null) => { setTool(null); setDone(n === null ? 'Products added. They are on your store now.' : `${n} product${n === 1 ? '' : 's'} added. They are on your store now.`); };

  const tools: { key: Tool; icon: ReactNode; title: string; body: string }[] = [
    { key: 'sheet', icon: <FileSpreadsheet className="w-6 h-6" />, title: 'Shopify, WooCommerce or a spreadsheet', body: 'Export your products as CSV and drop the file in. We match the columns, colours and photos, and copy the photos into Woriki so they stay after your old store closes.' },
    { key: 'list', icon: <ClipboardPaste className="w-6 h-6" />, title: 'A price list from WhatsApp', body: 'Paste the list you send customers, one item per line. Prices, colours and wholesale prices are read for you.' },
    { key: 'photos', icon: <ImagePlus className="w-6 h-6" />, title: 'Photos on your phone', body: 'Pick photos from your gallery. Each becomes a product, with its colour read from the photo.' },
  ];

  return (
    <>
      <PageHead title="Switch to Woriki" sub="Bring your products in, then tell your buyers. Nothing is saved until you check it." />
      {done && <p role="status" className="mx-5 lg:mx-8 mt-6 max-w-4xl border-beam bg-paper px-4 py-3 font-tech text-xs uppercase flex items-center gap-2"><Check className="w-4 h-4 text-signal" /> {done} <Link to="/app/products" className="underline ml-auto">See products</Link></p>}

      <section className="p-5 lg:p-8 max-w-5xl grid gap-4">
        <p className="label text-[11px]">1 · Bring your products</p>
        <div className="grid md:grid-cols-3 gap-0.5 bg-ink border-beam">
          {tools.map((t) => (
            <button key={t.key} onClick={() => { setTool(tool === t.key ? null : t.key); setDone(null); }} aria-expanded={tool === t.key}
              className={`p-5 text-left grid gap-3 content-start ${tool === t.key ? 'bg-ink text-concrete' : 'bg-concrete hover:bg-paper'}`}>
              <span className={tool === t.key ? 'text-signal' : ''}>{t.icon}</span>
              <span className="font-extrabold uppercase tracking-tight leading-tight">{t.title}</span>
              <span className="text-sm opacity-75">{t.body}</span>
            </button>
          ))}
        </div>
        {tool === 'sheet' && <div className="border-beam"><ImportPanel merchant={current} onDone={() => finish(null)} /></div>}
        {tool === 'list' && <PriceList merchant={current} onDone={finish} />}
        {tool === 'photos' && <Photos merchant={current} onDone={finish} />}
        <PhotoCopies merchantId={current.id} again={done} />
      </section>

      <TellBuyers merchant={current} />

      <section className="p-5 lg:p-8 max-w-5xl grid gap-4">
        <p className="label text-[11px]">3 · Make it yours</p>
        <div className="grid sm:grid-cols-3 gap-0.5 bg-ink border-beam">
          {[
            { to: '/app/design', icon: <ArrowRight className="w-5 h-5" />, title: 'Store design', body: 'Logo, banner, colours and layout.' },
            { to: '/app/grow', icon: <Globe className="w-5 h-5" />, title: 'Your own address', body: 'Keep the web address you already have (Pro).' },
            { to: '/app/products', icon: <QrCode className="w-5 h-5" />, title: 'QR cards for the stall', body: 'Buyers scan, see the item and pay on their phone.' },
          ].map((l) => (
            <Link key={l.to + l.title} to={l.to} className="bg-concrete p-5 grid gap-2 content-start hover:bg-paper group">
              <span className="flex items-center justify-between font-extrabold uppercase tracking-tight">{l.title} <span className="group-hover:text-signal">{l.icon}</span></span>
              <span className="text-sm opacity-75">{l.body}</span>
            </Link>
          ))}
        </div>
      </section>
    </>
  );
}

const toDrafts = (products: ImportedProduct[]): ProductDraft[] => products.map((p) => ({
  name: p.name, description: p.description, moq: p.moq,
  variants: p.variants.map((v) => ({ ...blankVariant(v.label), swatch: v.swatch, sku: v.sku, retail: v.retail, wholesale: v.wholesale, stock: v.stock, image_path: v.image, cost: v.cost ?? '' })),
}));

/** The check-then-save step every tool ends with. */
function Review({ merchant, drafts, notes = [], onDone }: { merchant: Merchant; drafts: ProductDraft[]; notes?: string[]; onDone: (n: number) => void }) {
  const [busy, setBusy] = useState<string | null>(null);
  const [failure, setFailure] = useState<string | null>(null);
  const problems = drafts.flatMap((d) => validate(d).map((p) => `${d.name}: ${p.message}`));
  if (!drafts.length) return null;
  async function save() {
    let n = 0;
    setFailure(null);
    try {
      for (const d of drafts) { setBusy(`Adding ${n + 1} of ${drafts.length}…`); await saveProduct(merchant, d); n++; }
      onDone(n);
    } catch (e) {
      setFailure(`Stopped at "${drafts[n]?.name}": ${friendlyError((e as { message?: string }).message ?? '')}. The ${n} before it were added.`);
    } finally { setBusy(null); }
  }
  return (
    <div className="grid gap-4">
      <div className="overflow-x-auto border-beam bg-paper">
        <table className="w-full text-sm min-w-[520px]">
          <thead className="font-tech text-[10px] uppercase text-left"><tr className="border-b-2 border-ink"><th className="p-3">Product</th><th className="p-3">Colours</th><th className="p-3 text-right">Price</th><th className="p-3 text-right">Wholesale</th><th className="p-3 text-right">Stock</th></tr></thead>
          <tbody>
            {drafts.slice(0, 80).map((d, i) => (
              <tr key={d.name + i} className="border-b border-ink/15">
                <td className="p-3 font-bold">{d.name}</td>
                <td className="p-3"><span className="flex flex-wrap gap-1.5">{d.variants.map((v) => <span key={v.label} className="inline-flex items-center gap-1 font-tech text-[10px] uppercase"><span className="w-3.5 h-3.5 border-2 border-ink" style={{ background: v.swatch }} />{v.label}</span>)}</span></td>
                <td className="p-3 text-right tabular-nums">₦{Number(d.variants[0]?.retail || 0).toLocaleString('en-NG')}</td>
                <td className="p-3 text-right tabular-nums">₦{Number(d.variants[0]?.wholesale || 0).toLocaleString('en-NG')} <span className="opacity-60">from {d.moq}</span></td>
                <td className="p-3 text-right tabular-nums">{d.variants.reduce((s, v) => s + Number(v.stock || 0), 0)}</td>
              </tr>
            ))}
          </tbody>
        </table>
        {drafts.length > 80 && <p className="p-3 font-tech text-[10px] uppercase opacity-60">…and {drafts.length - 80} more</p>}
      </div>
      {notes.map((n) => <p key={n} className="text-sm border-l-4 border-signal pl-3">{n}</p>)}
      {problems.length > 0 && <ul role="alert" className="border-2 border-signal p-3 text-sm grid gap-1 max-h-40 overflow-auto">{problems.slice(0, 30).map((p, i) => <li key={i}>{p}</li>)}</ul>}
      {failure && <p role="alert" className="font-tech text-xs text-signal">{failure}</p>}
      {problems.length === 0 && (
        <button disabled={!!busy} onClick={save} className="justify-self-start bg-signal text-white px-7 py-3.5 font-bold uppercase hover:bg-ink disabled:opacity-60">
          {busy ?? `Add ${drafts.length} product${drafts.length === 1 ? '' : 's'}`}
        </button>
      )}
    </div>
  );
}

const SAMPLE = `Twisted earrings (gold, silver) - 4500 wholesale 3000 from 12
Bead necklace ₦6,000 x40
Ankara head tie - wine, black, gold - 3.5k`;

export function PriceList({ merchant, onDone }: { merchant: Merchant; onDone: (n: number) => void }) {
  const [text, setText] = useState('');
  const [example, setExample] = useState(false);
  const parsed = useMemo(() => parsePriceList(text), [text]);
  const drafts = useMemo(() => toDrafts(parsed.products), [parsed]);
  const sameWholesale = parsed.products.some((p) => p.variants.some((v) => v.wholesale === v.retail));
  return (
    <div className="border-beam p-5 grid gap-4 bg-concrete">
      <div className="grid gap-1">
        <h2 className="text-lg font-extrabold uppercase tracking-tight">Paste your price list</h2>
        <p className="text-sm opacity-75 max-w-[70ch]">Copy it from WhatsApp, Notes or anywhere. One item per line, like <b className="font-tech text-xs">Gold earrings - 4500</b>. Add colours in brackets, and “wholesale 3000 from 12” or “x40 pcs” if you have them.</p>
      </div>
      <textarea value={text} onChange={(e) => setText(e.target.value)} rows={8} placeholder={SAMPLE} aria-label="Price list"
        className="border-beam bg-paper px-4 py-3 font-tech text-sm w-full" />
      {!text && <button onClick={() => { setText(SAMPLE); setExample(true); }} className="justify-self-start border-2 border-ink px-4 py-2 font-tech text-[11px] uppercase hover:bg-ink hover:text-concrete">Try the example</button>}
      {example && text === SAMPLE && (
        <p role="status" className="bg-ink text-concrete px-4 py-3 text-sm fade-in"><b>Example added.</b> The 3 products it makes are listed below. Tap <b>Add 3 products</b>, then <b>Continue</b>. You can change or delete them any time in Products.</p>
      )}
      {parsed.skipped.length > 0 && (
        <p className="text-sm border-l-4 border-ink pl-3">Lines with no price were skipped: <span className="opacity-70">{parsed.skipped.slice(0, 5).join(' · ')}{parsed.skipped.length > 5 ? ` and ${parsed.skipped.length - 5} more` : ''}</span></p>
      )}
      <Review merchant={merchant} drafts={drafts} onDone={onDone}
        notes={sameWholesale ? ['Items with no wholesale price use the normal price for now. Change it any time in Products.'] : []} />
    </div>
  );
}

type Shot = { id: string; file: File; url: string; name: string; colour: string; hex: string };

/**
 * Photos from an imported store still load from that store's website until
 * Woriki has copied them (a few every two minutes). How far it has got.
 */
function PhotoCopies({ merchantId, again }: { merchantId: string; again: string | null }) {
  const [n, setN] = useState<{ waiting: number; copied: number; failed: number } | null>(null);
  useEffect(() => {
    let live = true;
    const read = () => supabase?.rpc('my_photo_copies', { p_merchant: merchantId }).then(({ data }) => { if (live) setN((data as typeof n) ?? null); });
    read();
    const id = window.setInterval(read, 60_000);
    return () => { live = false; window.clearInterval(id); };
  }, [merchantId, again]);
  if (!n || n.waiting + n.copied + n.failed === 0) return null;
  return (
    <div role="status" className="border-beam bg-paper p-4 grid gap-1 text-sm">
      <p className="label text-[10px]">Photos from your old store</p>
      <p><b>{n.copied}</b> copied into Woriki{n.waiting > 0 ? <>, <b>{n.waiting}</b> waiting (a few every two minutes; they show from the old link until then)</> : null}.</p>
      {n.failed > 0 && <p className="text-signal">{n.failed} could not be copied: the old website did not send them. Add those photos again from the product page.</p>}
    </div>
  );
}

export function Photos({ merchant, onDone }: { merchant: Merchant; onDone: (n: number) => void }) {
  const [shots, setShots] = useState<Shot[]>([]);
  const [price, setPrice] = useState('');
  const [wholesale, setWholesale] = useState('');
  const [moq, setMoq] = useState('12');
  const [stock, setStock] = useState('0');
  const [busy, setBusy] = useState<string | null>(null);
  const [failure, setFailure] = useState<string | null>(null);

  async function pick(files: FileList | null) {
    if (!files) return;
    const list = [...files].filter((f) => f.type.startsWith('image/')).slice(0, 60);
    const out: Shot[] = [];
    for (let k = 0; k < list.length; k++) {
      setBusy(`Reading photo ${k + 1} of ${list.length}…`);
      const file = list[k];
      const hint = fromFileName(file.name);
      let colour = hint.colour ?? '', hex = colour ? guessHex(colour) : '#999999';
      try { if (!hint.colour) { const c = await readColour(file); colour = c.name; hex = c.hex; } } catch { /* keep the guess */ }
      out.push({ id: crypto.randomUUID(), file, url: URL.createObjectURL(file), name: hint.name || `Product ${shots.length + k + 1}`, colour: colour || 'Standard', hex });
    }
    setShots((s) => [...s, ...out]); setBusy(null);
  }
  const edit = (id: string, patch: Partial<Shot>) => setShots((s) => s.map((x) => (x.id === id ? { ...x, ...patch } : x)));

  // Photos with the same name become one product with several colours.
  const grouped = useMemo(() => {
    const m = new Map<string, Shot[]>();
    for (const s of shots) { const k = s.name.trim().toLowerCase(); if (k) m.set(k, [...(m.get(k) ?? []), s]); }
    return [...m.values()];
  }, [shots]);
  const r = parseNaira(price), w = parseNaira(wholesale || price);
  const ready = shots.length > 0 && r !== null && r > 0 && w !== null && w > 0 && w <= r && Number(moq) >= 1;

  async function save() {
    let n = 0;
    setFailure(null);
    try {
      for (const group of grouped) {
        setBusy(`Uploading ${group[0].name} (${n + 1} of ${grouped.length})…`);
        const variants = [];
        for (const s of group) {
          const path = await uploadPhoto(merchant.id, s.file);
          variants.push({ ...blankVariant(s.colour), swatch: s.hex, retail: price, wholesale: wholesale || price, stock, image_path: path });
        }
        await saveProduct(merchant, { name: group[0].name.trim(), description: '', moq, variants });
        n++;
      }
      shots.forEach((s) => URL.revokeObjectURL(s.url));
      onDone(n);
    } catch (e) {
      setFailure(`Stopped at "${grouped[n]?.[0].name}": ${friendlyError((e as { message?: string }).message ?? '')}. The ${n} before it were added.`);
    } finally { setBusy(null); }
  }

  const input = 'border-beam bg-paper px-3 py-2.5 font-tech text-sm w-full';
  return (
    <div className="border-beam p-5 grid gap-5 bg-concrete">
      <div className="grid gap-1">
        <h2 className="text-lg font-extrabold uppercase tracking-tight">Products from photos</h2>
        <p className="text-sm opacity-75 max-w-[70ch]">Pick up to 60 photos. Each one becomes a product; give two photos the same name and they become one product in two colours. Set the price once for all of them, and change any product later.</p>
      </div>
      <label className="justify-self-start bg-ink text-concrete px-5 py-3 label text-[11px] flex items-center gap-2 cursor-pointer hover:bg-signal hover:text-white">
        <ImagePlus className="w-4 h-4" /> Choose photos
        <input type="file" accept="image/*" multiple className="sr-only" onChange={(e) => { pick(e.target.files); e.target.value = ''; }} />
      </label>
      {shots.length > 0 && (
        <>
          <ul className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-0.5 bg-ink border-beam">
            {shots.map((s) => (
              <li key={s.id} className="bg-concrete grid">
                <div className="relative aspect-square border-b-2 border-ink">
                  <img src={s.url} alt="" className="absolute inset-0 w-full h-full object-contain p-2" />
                  <button onClick={() => { URL.revokeObjectURL(s.url); setShots((x) => x.filter((y) => y.id !== s.id)); }} aria-label="Remove this photo"
                    className="absolute top-1.5 right-1.5 bg-concrete border-2 border-ink p-1 hover:bg-ink hover:text-concrete"><Trash2 className="w-3.5 h-3.5" /></button>
                </div>
                <div className="p-2 grid gap-1.5">
                  <input value={s.name} onChange={(e) => edit(s.id, { name: e.target.value })} aria-label="Product name" className="border-2 border-ink bg-paper px-2 py-1.5 text-sm font-bold w-full" />
                  <label className="flex items-center gap-1.5">
                    <input type="color" value={s.hex} onChange={(e) => edit(s.id, { hex: e.target.value })} aria-label="Swatch colour" className="w-7 h-7 border-2 border-ink p-0 shrink-0" />
                    <input value={s.colour} onChange={(e) => edit(s.id, { colour: e.target.value })} aria-label="Colour name" className="border-2 border-ink bg-paper px-2 py-1 font-tech text-[11px] uppercase w-full min-w-0" />
                  </label>
                </div>
              </li>
            ))}
          </ul>
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
            <label className="grid gap-1"><span className="label text-[10px]">Price (₦) *</span><input value={price} onChange={(e) => setPrice(e.target.value)} inputMode="numeric" placeholder="4500" className={input} /></label>
            <label className="grid gap-1"><span className="label text-[10px]">Wholesale (₦)</span><input value={wholesale} onChange={(e) => setWholesale(e.target.value)} inputMode="numeric" placeholder="Same as price" className={input} /></label>
            <label className="grid gap-1"><span className="label text-[10px]">Wholesale from</span><input value={moq} onChange={(e) => setMoq(e.target.value.replace(/\D/g, ''))} inputMode="numeric" className={input} /></label>
            <label className="grid gap-1"><span className="label text-[10px]">Stock per photo</span><input value={stock} onChange={(e) => setStock(e.target.value.replace(/\D/g, '') || '0')} inputMode="numeric" className={input} /></label>
          </div>
          {w !== null && r !== null && w > r && <p role="alert" className="font-tech text-xs text-signal">Wholesale cannot be higher than the normal price.</p>}
          {failure && <p role="alert" className="font-tech text-xs text-signal">{failure}</p>}
          <button disabled={!ready || !!busy} onClick={save} className="justify-self-start bg-signal text-white px-7 py-3.5 font-bold uppercase hover:bg-ink disabled:opacity-50">
            {busy ?? `Add ${grouped.length} product${grouped.length === 1 ? '' : 's'}`}
          </button>
        </>
      )}
      {busy && !shots.length && <p className="font-tech text-xs uppercase">{busy}</p>}
    </div>
  );
}

/** Step 2: the message that brings buyers along, ready to send. */
function TellBuyers({ merchant }: { merchant: Merchant }) {
  const [copied, setCopied] = useState(false);
  const store = merchant.custom_domain && merchant.domain_status === 'active' ? `https://${merchant.custom_domain}` : `${window.location.origin}/s/${merchant.slug}`;
  const [text, setText] = useState(`Good news! You can now order from ${merchant.name} online: see what is in stock, pick your colours, pay by card or transfer and track your delivery.\n\nShop here: ${store}\nBuying to resell? Get wholesale prices: ${store}/wholesale`);
  async function copy() { try { await navigator.clipboard.writeText(text); setCopied(true); setTimeout(() => setCopied(false), 1600); } catch { /* select and copy by hand */ } }
  return (
    <section className="p-5 lg:p-8 max-w-5xl grid gap-4 border-y-2 border-ink">
      <p className="label text-[11px]">2 · Tell your buyers</p>
      <div className="grid lg:grid-cols-[1.3fr_1fr] gap-5">
        <textarea value={text} onChange={(e) => setText(e.target.value)} rows={7} aria-label="Message to your buyers" className="border-beam bg-paper px-4 py-3 text-sm w-full" />
        <div className="grid gap-3 content-start">
          <p className="text-sm opacity-75">Send it to your WhatsApp contacts, post it on your status and your Instagram bio. Buyers keep one link for every order from now on.</p>
          <a href={`https://wa.me/?text=${encodeURIComponent(text)}`} target="_blank" rel="noreferrer" className="bg-[#25D366] text-black border-2 border-ink px-5 py-3 label text-[11px] flex items-center gap-2 justify-center"><Megaphone className="w-4 h-4" /> Send on WhatsApp</a>
          <button onClick={copy} className="border-beam px-5 py-3 label text-[11px] flex items-center gap-2 justify-center hover:bg-ink hover:text-concrete">{copied ? <Check className="w-4 h-4" /> : <Copy className="w-4 h-4" />} {copied ? 'Copied' : 'Copy message'}</button>
        </div>
      </div>
    </section>
  );
}
