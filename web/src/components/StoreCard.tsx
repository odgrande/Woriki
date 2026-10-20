import { useEffect, useState } from 'react';
import { Check, Copy, Minus, Plus, Star } from 'lucide-react';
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

  const hint = v.you_are_wholesaler ? 'Your wholesale price'
    : design.showWholesaleHint && v.wholesale_price_kobo !== null && !u.wholesale ? `${naira(v.wholesale_price_kobo)} from ${product.moq} pcs` : null;
  const left = design.showStock && v.available > 0 && v.available <= 10 ? `${v.available} left` : null;

  return (
    <article id={`p-${product.id}`}
      className={`group bg-concrete scroll-mt-20 border-r border-b border-black/10 ${list ? 'grid grid-cols-[96px_1fr] sm:grid-cols-[140px_1fr]' : 'flex flex-col'} ${focused ? 'outline outline-2 outline-[var(--accent)] -outline-offset-2' : ''}`}>
      {/* The picked colour floods the frame behind the photo, so the colour change is always visible. */}
      <div className={`relative overflow-hidden transition-colors duration-300 ${list ? 'h-full min-h-[96px]' : IMAGE_ASPECT[design.imageShape]}`}
        style={{ background: v.swatch_hex ?? '#1A1A1A' }}>
        {v.image_url && <img src={v.image_url} alt={`${product.name}, ${v.label}`} loading="lazy" className="absolute inset-0 w-full h-full object-cover" />}
        {product.featured && !list && <span className="absolute top-2 left-2 bg-white text-black p-1" title="Featured"><Star className="w-3 h-3 fill-current text-[var(--accent)]" /></span>}
        {link && !list && (
          <button onClick={async () => { try { await navigator.clipboard.writeText(link); setCopied(true); setTimeout(() => setCopied(false), 1500); } catch { /* manual */ } }}
            className="absolute top-2 right-2 bg-white/90 text-black p-1.5 hidden sm:block opacity-0 group-hover:opacity-100 focus:opacity-100 transition-opacity" aria-label={`Copy link to ${product.name}`} title={copied ? 'Copied' : 'Copy link'}>
            {copied ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
          </button>
        )}
        {v.available === 0 && <span className="absolute inset-x-0 bottom-0 bg-black/75 text-white text-xs font-semibold text-center py-1.5">Sold out</span>}
      </div>
      <div className={`${list ? 'p-3 sm:p-4' : 'p-3 sm:p-4'} flex flex-col gap-2.5 flex-1 min-w-0`}>
        <div className="min-w-0">
          <h2 className="font-semibold leading-snug text-sm sm:text-base line-clamp-2">{product.name}</h2>
          {list && product.description && <p className="text-xs opacity-60 mt-0.5 line-clamp-1">{product.description}</p>}
        </div>
        {product.variants.length > 1 && (
          <div className="flex flex-wrap items-center gap-1.5" role="radiogroup" aria-label="Colour">
            {product.variants.map((x, i) => (
              <button key={x.variant_id} role="radio" aria-checked={pick === i} aria-label={`${x.label || x.sku}${x.available === 0 ? ', sold out' : ''}`} title={x.label} onClick={() => setPick(i)}
                className={`relative w-6 h-6 rounded-full border border-black/20 transition-shadow ${pick === i ? 'ring-2 ring-offset-2 ring-offset-[rgb(var(--c-concrete))] ring-[var(--accent)]' : ''} ${x.available === 0 ? 'opacity-35' : ''}`}
                style={{ background: x.swatch_hex ?? '#E6E6E6' }} />
            ))}
            <span className="text-xs opacity-60 ml-1 truncate">{v.label}</span>
          </div>
        )}
        <div className="flex items-end justify-between gap-2 mt-auto">
          <div className="min-w-0">
            <p className="font-bold text-lg sm:text-xl leading-none tabular-nums">{naira(u.kobo)}</p>
            {(hint || left) && <p className="text-[11px] opacity-60 mt-1 truncate">{[hint, left].filter(Boolean).join(' · ')}</p>}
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
      <button disabled={max === 0} onClick={() => onChange(1)} className="bg-black text-white px-3.5 py-2 text-sm font-semibold hover:bg-[var(--accent)] disabled:opacity-30 shrink-0">
        Add
      </button>
    );
  }
  return (
    <div className="flex items-stretch border border-black/30 bg-white shrink-0">
      <button onClick={() => onChange(value - 1)} className="px-2 hover:bg-black hover:text-white" aria-label="One fewer"><Minus className="w-4 h-4" /></button>
      <input value={value} inputMode="numeric" aria-label="Quantity"
        onChange={(e) => onChange(Number(e.target.value.replace(/\D/g, '')) || 0)}
        className="w-10 text-center text-sm font-semibold py-2 bg-white" />
      <button onClick={() => onChange(value + 1)} disabled={value >= max} className="px-2 hover:bg-black hover:text-white disabled:opacity-30" aria-label="One more"><Plus className="w-4 h-4" /></button>
    </div>
  );
}
