import { useState, type FormEvent } from 'react';
import { guessWeight, SIZES, sizeFor } from '../../lib/weight';
import QuickOptions from './QuickOptions';
import { ImagePlus, Plus, Trash2 } from 'lucide-react';
import { supabase } from '../../lib/supabase';
import { koboToInput, naira, parseNaira } from '../../lib/money';
import { friendlyError } from '../../lib/auth';
import type { Merchant } from '../../lib/merchant';
import { colourLabel, dominant, fromFileName, nearestName, toHex } from '../../lib/colour';

export type VariantRow = {
  id?: string; label: string; swatch: string; sku: string;
  retail: string; wholesale: string; stock: string; image_path: string | null; preview?: string;
  /** What the store paid per piece, for profit (optional; only the team sees it). */
  cost?: string;
  /** A saved row the merchant removed: made inactive on save, kept for order history. */
  removed?: boolean;
};
export type ProductDraft = { id?: string; name: string; description: string; moq: string; variants: VariantRow[]; digital?: boolean; digitalUrl?: string; /** kg per piece, for courier prices */ weight?: string };
/** Digital products have no real shelf: a large count stands for "as many as are bought". */
export const DIGITAL_STOCK = 100000;

export const blankVariant = (label = ''): VariantRow => ({ label, swatch: '#D4AF37', sku: '', retail: '', wholesale: '', stock: '0', image_path: null, cost: '' });

const code = (s: string, n: number) => s.toUpperCase().replace(/[^A-Z0-9]+/g, '').slice(0, n) || 'ITEM';
export const makeSku = (product: string, label: string) =>
  `${code(product, 6)}-${code(label, 5)}-${Math.random().toString(36).slice(2, 5).toUpperCase()}`;

/** Shrinks a phone photo to at most 1200px and WebP before upload, to save buyers' data. */
export async function compress(file: File): Promise<Blob> {
  const bitmap = await createImageBitmap(file);
  const scale = Math.min(1, 1200 / Math.max(bitmap.width, bitmap.height));
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(bitmap.width * scale);
  canvas.height = Math.round(bitmap.height * scale);
  canvas.getContext('2d')!.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  return new Promise((res, rej) => canvas.toBlob((b) => (b ? res(b) : rej(new Error('compress'))), 'image/webp', 0.78));
}

export async function uploadPhoto(merchantId: string, file: File): Promise<string> {
  if (!supabase) throw new Error('offline');
  const blob = await compress(file);
  const path = `${merchantId}/${crypto.randomUUID()}.webp`;
  const { error } = await supabase.storage.from('products').upload(path, blob, { contentType: 'image/webp', upsert: false });
  if (error) throw error;
  return path;
}

export const photoUrl = (path: string | null) =>
  !path ? null : path.startsWith('/') || path.startsWith('http') ? path : supabase?.storage.from('products').getPublicUrl(path).data.publicUrl ?? null;

type Problem = { row: number | null; message: string };

export function validate(d: ProductDraft): Problem[] {
  const p: Problem[] = [];
  if (d.name.trim().length < 1) p.push({ row: null, message: 'Give the product a name.' });
  const moq = Number(d.moq);
  if (!Number.isInteger(moq) || moq < 1) p.push({ row: null, message: 'Minimum for wholesale must be a whole number, 1 or more.' });
  if (d.variants.filter((v) => !v.removed).length === 0) p.push({ row: null, message: 'Keep at least one colour or size.' });
  if (d.weight?.trim() && !(Number(d.weight) > 0 && Number(d.weight) <= 1000)) p.push({ row: null, message: 'Weight is in kilograms per piece, like 0.3 or 25.' });
  if (d.digital && !/^https:\/\/\S{4,}$/i.test((d.digitalUrl ?? '').trim())) p.push({ row: null, message: 'Paste the download link buyers get after paying. It must start with https://' });
  d.variants.forEach((v, i) => {
    if (v.removed) return;
    const r = parseNaira(v.retail), w = parseNaira(v.wholesale), s = Number(v.stock);
    if (r === null || r <= 0) p.push({ row: i, message: `Row ${i + 1}: enter the normal price, like 4500.` });
    if (w === null || w <= 0) p.push({ row: i, message: `Row ${i + 1}: enter the wholesale price.` });
    if (r !== null && w !== null && w > r) p.push({ row: i, message: `Row ${i + 1}: wholesale price cannot be higher than the normal price.` });
    if (!v.id && (!Number.isInteger(s) || s < 0)) p.push({ row: i, message: `Row ${i + 1}: stock must be a whole number.` });
    if (v.cost?.trim() && (parseNaira(v.cost) === null || parseNaira(v.cost)! < 0)) p.push({ row: i, message: `Row ${i + 1}: the cost price is what you paid per piece, like 2500. Or leave it empty.` });
  });
  return p;
}

/** Creates or updates a product and its variants. New variants get their opening stock as a restock. */
export async function saveProduct(merchant: Merchant, d: ProductDraft): Promise<string> {
  if (!supabase) throw new Error('offline');
  let productId = d.id;
  const fields = { name: d.name.trim(), description: d.description.trim() || null, wholesale_moq: Number(d.moq),
    is_digital: !!d.digital, digital_url: d.digital ? (d.digitalUrl ?? '').trim() || null : null,
    weight_kg: d.digital ? null : d.weight?.trim() && Number(d.weight) > 0 ? Math.round(Number(d.weight) * 1000) / 1000 : guessWeight(d.name).kg };
  if (productId) {
    const { error } = await supabase.from('products').update(fields).eq('id', productId);
    if (error) throw error;
  } else {
    const { data, error } = await supabase.from('products').insert({ merchant_id: merchant.id, ...fields }).select('id').single();
    if (error) throw error;
    productId = data.id as string;
  }
  for (const v of d.variants) {
    if (v.removed) {
      if (v.id) {
        const { error } = await supabase.from('product_variants').update({ is_active: false }).eq('id', v.id);
        if (error) throw error;
      }
      continue;
    }
    const row = {
      // No name typed: save the swatch's colour name, so orders and receipts say which colour.
      label: colourLabel(v.label, v.swatch), swatch_hex: /^#[0-9a-f]{6}$/i.test(v.swatch) ? v.swatch : null, image_path: v.image_path,
      retail_price_kobo: parseNaira(v.retail)!, wholesale_price_kobo: parseNaira(v.wholesale)!,
      cost_price_kobo: v.cost?.trim() ? parseNaira(v.cost) : null,
    };
    if (v.id) {
      const { error } = await supabase.from('product_variants').update(row).eq('id', v.id);
      if (error) throw error;
    } else {
      const sku = v.sku.trim() || makeSku(d.name, v.label);
      const { data, error } = await supabase.from('product_variants')
        .insert({ merchant_id: merchant.id, product_id: productId, sku, ...row }).select('id').single();
      if (error) throw error;
      const opening = d.digital ? Math.max(Number(v.stock) || 0, DIGITAL_STOCK) : Number(v.stock);
      if (opening > 0) {
        const { error: e2 } = await supabase.rpc('record_stock_movement', {
          p_variant_id: data.id, p_delta: opening, p_reason: 'restock', p_channel: 'import', p_client_op_id: crypto.randomUUID(), p_note: 'Opening stock',
        });
        if (e2) throw e2;
      }
    }
  }
  return productId!;
}

export default function ProductForm({ merchant, initial, onSaved, submitLabel = 'Save product' }: {
  merchant: Merchant; initial: ProductDraft; onSaved: (productId: string) => void; submitLabel?: string;
}) {
  const [d, setD] = useState<ProductDraft>(initial);
  const [problems, setProblems] = useState<Problem[]>([]);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const setVariant = (i: number, patch: Partial<VariantRow>) =>
    setD((x) => ({ ...x, variants: x.variants.map((v, j) => (j === i ? { ...v, ...patch } : v)) }));

  async function pickPhoto(i: number, file: File | undefined) {
    if (!file) return;
    setBusy(`Uploading photo for row ${i + 1}…`); setError(null);
    try {
      const [path, seen] = await Promise.all([uploadPhoto(merchant.id, file), readColour(file)]);
      const v = d.variants[i];
      // Fill the colour from the photo only where the seller has not typed one.
      setVariant(i, { image_path: path, preview: URL.createObjectURL(file), ...(v && !v.label.trim() ? { label: seen.name, swatch: seen.hex } : {}) });
    } catch {
      setError('That photo could not be uploaded. Try a JPG or PNG under 5 MB.');
    } finally { setBusy(null); }
  }

  /** Several photos of one product in different colours: one option each, colour read from the photo. */
  async function fromPhotos(files: FileList | null) {
    if (!files?.length) return;
    const list = [...files].slice(0, 20);
    setError(null);
    const rows: VariantRow[] = [];
    let name = '';
    for (const [k, file] of list.entries()) {
      setBusy(`Reading photo ${k + 1} of ${list.length}…`);
      try {
        const [path, seen] = await Promise.all([uploadPhoto(merchant.id, file), readColour(file)]);
        const hint = fromFileName(file.name);
        name ||= hint.name;
        const base = d.variants.find((x) => !x.removed && x.retail) ?? d.variants[0];
        rows.push({ ...blankVariant(hint.colour ?? seen.name), swatch: seen.hex, image_path: path, preview: URL.createObjectURL(file), retail: base?.retail ?? '', wholesale: base?.wholesale ?? '', stock: base?.stock && !base.id ? base.stock : '0' });
      } catch { setError(`Photo ${k + 1} could not be uploaded. The others were added.`); }
    }
    setBusy(null);
    // Drop the starting empty row when photos replace it.
    setD((x) => {
      const keep = x.variants.filter((v) => v.id || v.label.trim() || v.image_path);
      return { ...x, name: x.name || name, variants: [...keep, ...rows] };
    });
  }

  async function submit(e: FormEvent) {
    e.preventDefault();
    const p = validate(d);
    setProblems(p);
    if (p.length) return;
    setBusy('Saving…'); setError(null);
    try { onSaved(await saveProduct(merchant, d)); }
    catch (err) { setError(friendlyError((err as { message?: string }).message)); }
    finally { setBusy(null); }
  }

  const input = 'field';
  const live = d.variants.filter((v) => !v.removed).length;
  // New rows are simply dropped; saved rows are marked and can be undone until you save.
  const remove = (i: number) => {
    const v = d.variants[i];
    if (v.id) setVariant(i, { removed: true });
    else setD({ ...d, variants: d.variants.filter((_, j) => j !== i) });
  };
  return (
    <div className="grid xl:grid-cols-[1fr_300px] gap-8 items-start">
    <form onSubmit={submit} className="grid gap-8 min-w-0" noValidate>
      <div className="grid md:grid-cols-[2fr_1fr] gap-4">
        <Field label="Name"><input id="p-name" value={d.name} onChange={(e) => setD({ ...d, name: e.target.value })} placeholder="Twisted earrings" className={input} /></Field>
        <Field label="Wholesale from (pieces)"><input id="p-moq" inputMode="numeric" value={d.moq} onChange={(e) => setD({ ...d, moq: e.target.value.replace(/\D/g, '') })} className={input} /></Field>
        <div className="md:col-span-2"><Field label="Description" hint="optional"><input id="p-desc" value={d.description} onChange={(e) => setD({ ...d, description: e.target.value })} placeholder={d.digital ? 'PDF, 120 pages' : 'Medium, 30 mm'} className={input} /></Field></div>
        <div className="md:col-span-2 border-2 border-ink p-4 grid gap-3">
          <label className="flex items-start gap-3 cursor-pointer">
            <input type="checkbox" checked={!!d.digital} onChange={(e) => setD({ ...d, digital: e.target.checked })} className="mt-0.5 w-5 h-5 accent-[#FF3300]" />
            <span><b className="block">Digital product</b><span className="text-sm opacity-70">E-book, course, template, design file or ticket. No delivery: buyers get the download link on their tracking page the moment they pay, and the order completes by itself.</span></span>
          </label>
          {d.digital && <Field label="Download link" hint="private, shown only after payment"><input id="p-url" value={d.digitalUrl ?? ''} onChange={(e) => setD({ ...d, digitalUrl: e.target.value })} placeholder="https://drive.google.com/…" inputMode="url" className={input} /></Field>}
        </div>
      </div>

      {!d.digital && <SizePicker d={d} setD={setD} category={merchant.category} />}

      <section className="grid gap-3">
        <div className="flex items-baseline justify-between gap-3">
          <h2 className="label text-[11px]">Colours and sizes</h2>
          <span className="font-tech text-[10px] uppercase opacity-60">{live} {live === 1 ? 'option' : 'options'}</span>
        </div>
        <ul className="grid gap-2">
          {d.variants.map((v, i) => {
            const img = v.preview ?? photoUrl(v.image_path);
            if (v.removed) {
              return (
                <li key={v.id ?? i} className="flex items-center justify-between gap-3 border-2 border-dashed border-ink px-4 py-3 text-sm">
                  <span className="opacity-70"><s>{v.label || `Option ${i + 1}`}</s> will be removed when you save</span>
                  <button type="button" onClick={() => setVariant(i, { removed: false })} className="underline font-semibold">Undo</button>
                </li>
              );
            }
            return (
              <li key={v.id ?? i} className={`border-2 bg-paper p-3 grid gap-3 sm:grid-cols-[72px_1fr] ${problems.some((p) => p.row === i) ? 'border-signal' : 'border-ink'}`}>
                <label className="relative w-full sm:w-[72px] h-[72px] grid place-items-center cursor-pointer overflow-hidden border-2 border-ink" style={{ background: img ? undefined : v.swatch }} title="Add or change the photo">
                  {img ? <img src={img} alt="" className="absolute inset-0 w-full h-full object-cover" /> : <ImagePlus className="w-5 h-5 mix-blend-difference text-white" />}
                  <span className="sr-only">Photo for {v.label || `option ${i + 1}`}</span>
                  <input type="file" accept="image/*" className="sr-only" onChange={(e) => pickPhoto(i, e.target.files?.[0])} />
                </label>
                <div className="grid grid-cols-2 sm:grid-cols-[1.5fr_48px_1fr_1fr_1fr_0.8fr_auto] gap-2 items-end min-w-0">
                  <div className="col-span-2 sm:col-span-1"><Field label="Colour / size" small><input value={v.label} onChange={(e) => setVariant(i, { label: e.target.value })} placeholder="Gold" className={input} /></Field></div>
                  <Field label="Swatch" small><input type="color" value={v.swatch} onChange={(e) => setVariant(i, { swatch: e.target.value })} className="h-[42px] w-full border-2 border-ink bg-paper p-1" /></Field>
                  <Field label="Price ₦" small><input inputMode="decimal" value={v.retail} onChange={(e) => setVariant(i, { retail: e.target.value })} placeholder="4500" className={input} /></Field>
                  <Field label="Wholesale ₦" small><input inputMode="decimal" value={v.wholesale} onChange={(e) => setVariant(i, { wholesale: e.target.value })} placeholder="3000" className={input} /></Field>
                  <Field label="Cost ₦" small><input inputMode="decimal" value={v.cost ?? ''} onChange={(e) => setVariant(i, { cost: e.target.value })} placeholder="2000" title="What you paid per piece. For your profit; buyers never see it." className={input} /></Field>
                  <Field label={d.digital ? 'Copies' : v.id ? 'In stock' : 'Stock'} small>
                    <input inputMode="numeric" disabled={!!v.id || !!d.digital} value={d.digital ? 'Unlimited' : v.stock} onChange={(e) => setVariant(i, { stock: e.target.value.replace(/\D/g, '') })} className={`${input} disabled:opacity-50`} title={v.id ? 'Change stock on the Stock page' : undefined} />
                  </Field>
                  <button type="button" onClick={() => remove(i)} disabled={live <= 1} aria-label={`Remove ${v.label || `option ${i + 1}`}`} title={live <= 1 ? 'A product needs at least one option' : 'Remove'}
                    className="h-[42px] w-[42px] grid place-items-center border-2 border-ink hover:bg-signal hover:text-white hover:border-signal disabled:opacity-30 disabled:hover:bg-transparent disabled:hover:text-current justify-self-end"><Trash2 className="w-4 h-4" /></button>
                </div>
              </li>
            );
          })}
        </ul>
        <QuickOptions onMake={(rows) => setD((x) => ({ ...x, variants: [...x.variants.filter((v) => v.id || v.label.trim() || v.image_path), ...rows] }))} />
        <button type="button" onClick={() => setD({ ...d, variants: [...d.variants, { ...blankVariant(), retail: d.variants.filter((x) => !x.removed).at(-1)?.retail ?? '', wholesale: d.variants.filter((x) => !x.removed).at(-1)?.wholesale ?? '' }] })}
          className="btn justify-self-start">
          <Plus className="w-4 h-4" /> Add a colour or size
        </button>
        <label className="btn btn-accent justify-self-start">
          <ImagePlus className="w-4 h-4" /> Add colours from photos
          <input type="file" accept="image/*" multiple className="sr-only" onChange={(e) => { fromPhotos(e.target.files); e.target.value = ''; }} />
        </label>
        <p className="muted">One photo per colour. We read the colour and its name from each photo, and copy the prices. Check them before you save.</p>
      </section>

      {problems.length > 0 && (
        <ul role="alert" className="border border-signal bg-paper p-4 grid gap-1 text-sm">
          {problems.map((p, i) => <li key={i}>{p.message}</li>)}
        </ul>
      )}
      {error && <p role="alert" className="text-xs text-signal">{error}</p>}
      <div className="flex flex-wrap items-center gap-4">
        <button disabled={!!busy} className="bg-signal text-white px-8 py-3.5 font-bold uppercase hover:bg-ink hover:text-concrete disabled:opacity-60">
          {busy ?? submitLabel}
        </button>
        {d.variants[0] && parseNaira(d.variants[0].retail) && (
          <span className="font-tech text-[10px] uppercase opacity-60">
            Buyers see {naira(parseNaira(d.variants[0].retail)!)}{parseNaira(d.variants[0].wholesale) ? `, or ${naira(parseNaira(d.variants[0].wholesale)!)} from ${d.moq || '?'} pcs` : ''}
          </span>
        )}
      </div>
    </form>
    <LivePreview d={{ ...d, variants: d.variants.filter((v) => !v.removed) }} />
    </div>
  );
}

/** What a buyer will see on the store, updated on every keystroke. */
function LivePreview({ d }: { d: ProductDraft }) {
  const [pick, setPick] = useState(0);
  const i = Math.min(pick, d.variants.length - 1);
  const v = d.variants[i];
  const img = v ? v.preview ?? photoUrl(v.image_path) : null;
  const retail = v ? parseNaira(v.retail) : null;
  const wholesale = v ? parseNaira(v.wholesale) : null;
  const stock = v ? Number(v.stock) || 0 : 0;
  return (
    <aside className="xl:sticky xl:top-4 grid gap-2" aria-label="Live preview">
      <p className="font-tech text-[10px] uppercase opacity-60">Preview</p>
      <article className="border-2 border-ink bg-white text-black">
        <div className="relative aspect-[4/3] overflow-hidden transition-colors duration-300" style={{ background: v?.swatch ?? '#1A1A1A' }}>
          {img && <img src={img} alt="" className="absolute inset-0 w-full h-full object-cover" />}
          {v?.label && <span key={i + v.label} className="absolute top-3 left-3 bg-black text-white text-xs px-2 py-1 feed-in">{v.label}</span>}
          {!img && <span className="absolute inset-0 grid place-items-center text-xs text-white mix-blend-difference">Add a photo</span>}
          <span className="absolute inset-x-0 bottom-0 h-4 border-t-2 border-black transition-colors duration-300" style={{ background: v?.swatch }} aria-hidden />
        </div>
        <div className="p-4 grid gap-3">
          <div>
            <p className="font-bold leading-tight">{d.name || 'Product name'}</p>
            {d.description && <p className="text-xs opacity-70 mt-1">{d.description}</p>}
          </div>
          {d.variants.length > 1 && (
            <div className="grid gap-0.5 bg-black border border-black" style={{ gridTemplateColumns: `repeat(${Math.min(d.variants.length, 4)}, minmax(0, 1fr))` }}>
              {d.variants.map((x, j) => (
                <button type="button" key={j} onClick={() => setPick(j)} aria-label={x.label || `Row ${j + 1}`}
                  className={`h-10 ${j === i ? 'outline outline-4 outline-[#FF3300] -outline-offset-4' : ''}`} style={{ background: x.swatch }} />
              ))}
            </div>
          )}
          <div>
            <p className="text-2xl font-bold tracking-tight">{retail ? naira(retail) : '₦—'}</p>
            <p className="text-xs opacity-70">{wholesale ? `${naira(wholesale)} each from ${d.moq || '?'} pcs` : 'Add a wholesale price'}</p>
            <p className="text-xs opacity-50 mt-1">{v?.id ? 'Stock from the Stock page' : `${stock} available`}</p>
          </div>
          <span className="justify-self-end bg-black text-white px-4 py-2 text-xs">Add</span>
        </div>
      </article>
    </aside>
  );
}

export const draftFromProduct = (p: {
  id: string; name: string; description: string | null; wholesale_moq: number; is_digital?: boolean; digital_url?: string | null; weight_kg?: number | string | null;
  product_variants: { id: string; label: string; swatch_hex: string | null; sku: string; retail_price_kobo: number; wholesale_price_kobo: number; cost_price_kobo?: number | null; stock_on_hand: number; image_path: string | null }[];
}): ProductDraft => ({
  id: p.id, name: p.name, description: p.description ?? '', moq: String(p.wholesale_moq), digital: !!p.is_digital, digitalUrl: p.digital_url ?? '', weight: p.weight_kg == null ? '' : String(Number(p.weight_kg)),
  variants: p.product_variants.map((v) => ({
    id: v.id, label: v.label, swatch: v.swatch_hex ?? '#D4AF37', sku: v.sku,
    retail: koboToInput(v.retail_price_kobo), wholesale: koboToInput(v.wholesale_price_kobo),
    stock: String(v.stock_on_hand), image_path: v.image_path, cost: v.cost_price_kobo == null ? '' : koboToInput(v.cost_price_kobo),
  })),
});

function Field({ label, hint, children }: { label: string; hint?: string; small?: boolean; children: React.ReactNode }) {
  return (
    <label className="grid gap-1.5 min-w-0">
      <span className="label text-[10px]">{label}{hint && <span className="opacity-50"> · {hint}</span>}</span>
      {children}
    </label>
  );
}

/** The main colour of a photo and its everyday name ("Turquoise"), read in the browser. */
export async function readColour(file: File): Promise<{ name: string; hex: string }> {
  const bitmap = await createImageBitmap(file);
  const size = 48;
  const canvas = document.createElement('canvas');
  canvas.width = size; canvas.height = size;
  const ctx = canvas.getContext('2d', { willReadFrequently: true })!;
  ctx.drawImage(bitmap, 0, 0, size, size);
  const rgb = dominant(ctx.getImageData(0, 0, size, size).data, size, size);
  return { name: nearestName(rgb), hex: toHex(rgb) };
}

/**
 * How big one piece is, for delivery prices. Sellers tap a size (we guess it
 * from the name first); the exact weight is there for those who know it.
 */
function SizePicker({ d, setD, category }: { d: ProductDraft; setD: (d: ProductDraft) => void; category: string | null }) {
  const set = d.weight?.trim() && Number(d.weight) > 0 ? Number(d.weight) : null;
  const guess = guessWeight(d.name, category);
  const on = set !== null ? sizeFor(set) : guess.size;
  const [exact, setExact] = useState(false);
  return (
    <section className="grid gap-2" aria-label="Size for delivery">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h2 className="label text-[11px]">Size of one piece · for delivery prices</h2>
        {set === null && d.name.trim() && <span className="font-tech text-[10px] uppercase opacity-60">Guessed from the name: tap to change</span>}
      </div>
      <div className="grid grid-cols-2 md:grid-cols-4 gap-0.5 bg-ink border-2 border-ink" role="radiogroup" aria-label="Size of one piece">
        {SIZES.map((x) => (
          <button key={x.v} type="button" role="radio" aria-checked={on === x.v} onClick={() => setD({ ...d, weight: String(x.kg) })}
            className={`text-left p-3 grid gap-0.5 ${on === x.v ? 'bg-ink text-concrete' : 'bg-concrete hover:bg-paper'}`}>
            <span className="font-extrabold uppercase text-sm">{x.label}</span>
            <span className="text-xs opacity-75 leading-snug">{x.hint}</span>
          </button>
        ))}
      </div>
      {exact || (set !== null && !SIZES.some((x) => x.kg === set)) ? (
        <label className="flex items-center gap-2 text-sm"><span className="muted">Exact weight of one piece</span>
          <input inputMode="decimal" value={d.weight ?? ''} onChange={(e) => setD({ ...d, weight: e.target.value.replace(/[^\d.]/g, '') })} placeholder={String(guess.kg)} className="field w-24 text-right" aria-label="Exact weight in kilograms" />
          <span className="muted">kg</span></label>
      ) : (
        <button type="button" onClick={() => setExact(true)} className="justify-self-start font-tech text-[10px] uppercase underline opacity-70">Know the exact weight? Type it in kg</button>
      )}
    </section>
  );
}
