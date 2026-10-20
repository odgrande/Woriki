import { useEffect, useState } from 'react';
import { Copy, Minus, Plus, Star } from 'lucide-react';
import { naira } from '../lib/money';
import { IMAGE_ASPECT, type StoreDesign } from '../lib/design';

// One product as buyers see it. Used by the store and by the merchant's
// Store design preview, so the preview is exactly what buyers get.

export type CardVariant = {
  variant_id: string; sku: string; label: string; swatch_hex: string | null; image_url: string | null;
  retail_price_kobo: number; wholesale_price_kobo: number | null; available: number; you_are_wholesaler: boolean;
};
export type CardProduct = { id: string; name: string; description: string | null; moq: number; featured: boolean; variants: CardVariant[] };

export function unitPrice(v: CardVariant, productQty: number, moq: number) {
  const wholesale = v.wholesale_price_kobo !== null && (v.you_are_wholesaler || productQty >= moq);
  return { kobo: wholesale ? v.wholesale_price_kobo! : v.retail_price_kobo, wholesale };
}

export default function StoreCard({ product, design, layout, inCart = {}, qtyInCart = 0, focused = false, link, onQty, preferColour = '' }: {
  product: CardProduct; design: StoreDesign; layout: 'grid' | 'list';
  inCart?: Record<string, number>; qtyInCart?: number; focused?: boolean; link?: string;
  onQty?: (variantId: string, q: number, max: number) => void;
  /** The colour the buyer filtered by: the card opens on it. */
  preferColour?: string;
}) {
  const startAt = () => {
    const c = preferColour.toLowerCase();
    const i = c ? product.variants.findIndex((x) => x.label.split('/')[0].trim().toLowerCase() === c) : -1;
    return Math.max(i, 0);
  };
  const [pick, setPick] = useState(startAt);
  useEffect(() => { setPick(startAt()); }, [preferColour]); // eslint-disable-line react-hooks/exhaustive-deps
  const [copied, setCopied] = useState(false);
  const v = product.variants[Math.min(pick, product.variants.length - 1)];
  if (!v) return null;
  const qty = inCart[v.variant_id] ?? 0;
  const u = unitPrice(v, Math.max(qtyInCart, 1), product.moq);
  const list = layout === 'list';

  return (
    <article id={`p-${product.id}`}
      className={`bg-concrete scroll-mt-20 border-r-2 border-b-2 border-black ${list ? 'grid grid-cols-[112px_1fr] sm:grid-cols-[180px_1fr]' : 'flex flex-col'} ${focused ? 'outline outline-4 outline-[var(--accent)] -outline-offset-4' : ''}`}>
      {/* The swatch colour floods the frame, so the buyer cannot miss which colour is picked. */}
      <div className={`relative overflow-hidden transition-colors duration-300 ${list ? 'h-full min-h-[112px]' : IMAGE_ASPECT[design.imageShape]}`}
        style={{ background: v.swatch_hex ?? '#1A1A1A' }}>
        {v.image_url && <img src={v.image_url} alt={`${product.name}, ${v.label}`} loading="lazy" className="absolute inset-0 w-full h-full object-cover" />}
        {product.featured && (
          <span className="absolute top-2 right-2 bg-[var(--accent)] text-white font-tech text-[9px] uppercase px-1.5 py-0.5 flex items-center gap-1"><Star className="w-3 h-3" /> Featured</span>
        )}
        {!list && <span key={v.variant_id} className="absolute top-3 left-3 bg-black text-white font-tech text-[10px] uppercase px-2 py-1 feed-in">{v.label || v.sku}</span>}
        {v.available === 0 && <span className="absolute inset-0 grid place-items-center bg-black/60 text-white font-extrabold uppercase text-lg sm:text-2xl">Sold out</span>}
        <span className="absolute inset-x-0 bottom-0 h-3 border-t-2 border-black transition-colors duration-300" style={{ background: v.swatch_hex ?? '#E6E6E6' }} aria-hidden />
      </div>
      <div className={`${list ? 'p-3 sm:p-4' : 'p-4 sm:p-5'} flex flex-col gap-3 flex-1 min-w-0`}>
        <div className="min-w-0">
          <div className="flex justify-between gap-3 items-start">
            <h2 className={`font-bold uppercase leading-tight ${list ? 'text-sm sm:text-base' : 'text-base sm:text-lg'}`}>{product.name}</h2>
            {link && (
              <button onClick={async () => { try { await navigator.clipboard.writeText(link); setCopied(true); setTimeout(() => setCopied(false), 1500); } catch { /* manual */ } }}
                className="shrink-0 font-tech text-[10px] uppercase flex items-center gap-1 opacity-60 hover:opacity-100" aria-label={`Copy link to ${product.name}`}>
                <Copy className="w-3 h-3" /> {copied ? 'Copied' : 'Link'}
              </button>
            )}
          </div>
          {product.description && !list && <p className="text-sm opacity-70 mt-1">{product.description}</p>}
          {list && <p className="font-tech text-[10px] uppercase opacity-60 mt-0.5">{v.label}</p>}
        </div>
        {product.variants.length > 1 && (
          <div className="grid gap-0.5 bg-black border-2 border-black" role="radiogroup" aria-label="Colour"
            style={{ gridTemplateColumns: `repeat(${Math.min(product.variants.length, list ? 6 : 4)}, minmax(0, 1fr))` }}>
            {product.variants.map((x, i) => (
              <button key={x.variant_id} role="radio" aria-checked={pick === i} aria-label={x.label || x.sku} onClick={() => setPick(i)}
                className={`relative ${list ? 'h-8' : 'h-12'} ${pick === i ? 'outline outline-4 outline-[var(--accent)] -outline-offset-4' : ''} ${x.available === 0 ? 'opacity-40' : ''}`}
                style={{ background: x.swatch_hex ?? '#E6E6E6' }}>
                {x.available === 0 && <span className="absolute inset-0 grid place-items-center font-tech text-[9px] uppercase bg-white/60">Out</span>}
              </button>
            ))}
          </div>
        )}
        <div className="flex flex-wrap items-end justify-between gap-3 mt-auto">
          <div>
            <p className={`font-extrabold tracking-tightest [font-variant-numeric:tabular-nums] ${list ? 'text-xl' : 'text-2xl sm:text-3xl'}`}>{naira(u.kobo)}</p>
            {design.showWholesaleHint && (
              <p className="font-tech text-[10px] uppercase opacity-70">
                {v.you_are_wholesaler ? 'Your wholesale price'
                  : v.wholesale_price_kobo !== null ? `${naira(v.wholesale_price_kobo)} each from ${product.moq} pcs` : 'Retail price'}
              </p>
            )}
            {design.showStock && <p className="font-tech text-[10px] uppercase opacity-50 mt-0.5">{v.available} available</p>}
          </div>
          <Stepper value={qty} max={v.available} onChange={(q) => onQty?.(v.variant_id, q, v.available)} />
        </div>
      </div>
    </article>
  );
}

export function Stepper({ value, max, onChange }: { value: number; max: number; onChange: (q: number) => void }) {
  if (value === 0) {
    return (
      <button disabled={max === 0} onClick={() => onChange(1)} className="bg-black text-white px-4 py-2.5 label hover:bg-[var(--accent)] disabled:opacity-40">
        Add
      </button>
    );
  }
  return (
    <div className="flex items-stretch border-2 border-black bg-white">
      <button onClick={() => onChange(value - 1)} className="px-3 hover:bg-black hover:text-white" aria-label="One fewer"><Minus className="w-4 h-4" /></button>
      <input value={value} inputMode="numeric" aria-label="Quantity"
        onChange={(e) => onChange(Number(e.target.value.replace(/\D/g, '')) || 0)}
        className="w-12 text-center font-tech font-bold border-x-2 border-black py-2 bg-white" />
      <button onClick={() => onChange(value + 1)} disabled={value >= max} className="px-3 hover:bg-black hover:text-white disabled:opacity-30" aria-label="One more"><Plus className="w-4 h-4" /></button>
    </div>
  );
}
