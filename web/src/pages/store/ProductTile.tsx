import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { naira } from '../../lib/money';
import { IMAGE_ASPECT, type StoreDesign } from '../../lib/design';
import { unitPrice } from '../../components/StoreCard';
import type { Product } from './context';
import { Qty } from './StoreLayout';

/**
 * A product in the grid. Photos are never cropped: each sits inside a soft
 * frame at its own shape. Picking a colour swaps the photo and tints the
 * frame, so the colour change is always visible.
 */
export default function ProductTile({ product, design, href, qtyInCart, inCart, onQty, preferColour = '', list = false }: {
  product: Product; design: StoreDesign; href: string; qtyInCart: number; inCart: Record<string, number>;
  onQty: (variantId: string, q: number, max: number) => void; preferColour?: string; list?: boolean;
}) {
  const start = () => {
    const c = preferColour.toLowerCase();
    return Math.max(0, c ? product.variants.findIndex((x) => x.label.split('/')[0].trim().toLowerCase() === c) : 0);
  };
  const [pick, setPick] = useState(start);
  useEffect(() => { setPick(start()); }, [preferColour]); // eslint-disable-line react-hooks/exhaustive-deps
  const v = product.variants[Math.min(pick, product.variants.length - 1)];
  if (!v) return null;
  const u = unitPrice(v, Math.max(qtyInCart, 1), product.moq);
  const q = inCart[v.variant_id] ?? 0;
  const soldOut = product.variants.every((x) => x.available === 0);
  const hint = v.you_are_wholesaler ? 'Your wholesale price'
    : design.showWholesaleHint && v.wholesale_price_kobo !== null && !u.wholesale ? `${naira(v.wholesale_price_kobo)} each from ${product.moq}` : null;

  return (
    <article id={`p-${product.id}`} className={`group ${list ? 'grid grid-cols-[110px_1fr] sm:grid-cols-[160px_1fr] gap-4 sm:gap-6 items-start' : 'grid gap-3 content-start'}`}>
      <Link to={href} className={`relative block overflow-hidden bg-neutral-100 transition-colors duration-300 ${list ? 'aspect-square' : IMAGE_ASPECT[design.imageShape]}`}
        style={{ backgroundColor: v.image_url ? undefined : v.swatch_hex ?? undefined }} aria-label={product.name}>
        {v.image_url && <img src={v.image_url} alt={`${product.name}, ${v.label}`} loading="lazy"
          className="absolute inset-0 w-full h-full object-contain p-[4%] transition-transform duration-500 group-hover:scale-[1.03]" />}
        <span className="absolute inset-x-0 bottom-0 h-1 transition-colors duration-300" style={{ background: v.swatch_hex ?? 'transparent' }} aria-hidden />
        {soldOut && <span className="absolute top-3 left-3 bg-white text-neutral-900 text-[11px] font-medium px-2.5 py-1">Sold out</span>}
        {!soldOut && v.you_are_wholesaler && <span className="absolute top-3 left-3 bg-[var(--accent)] text-white text-[11px] font-medium px-2.5 py-1">Wholesale</span>}
      </Link>
      <div className="grid gap-2 min-w-0">
        <Link to={href} className="font-medium leading-snug hover:underline underline-offset-4 line-clamp-2">{product.name}</Link>
        <div className="flex items-baseline gap-2 flex-wrap">
          <span className="font-semibold tabular-nums">{naira(u.kobo)}</span>
          {u.wholesale && !v.you_are_wholesaler && <span className="text-xs text-neutral-400 line-through tabular-nums">{naira(v.retail_price_kobo)}</span>}
        </div>
        {(hint || (design.showStock && v.available > 0 && v.available <= 10)) && (
          <p className="text-xs text-neutral-500">{[hint, design.showStock && v.available > 0 && v.available <= 10 ? `Only ${v.available} left` : null].filter(Boolean).join(' · ')}</p>
        )}
        {product.variants.length > 1 && (
          <div className="flex flex-wrap items-center gap-1.5 pt-0.5" role="radiogroup" aria-label="Colour">
            {product.variants.slice(0, 8).map((x, i) => (
              <button key={x.variant_id} type="button" role="radio" aria-checked={pick === i} title={x.label} aria-label={`${x.label}${x.available === 0 ? ', sold out' : ''}`}
                onClick={() => setPick(i)}
                className={`w-5 h-5 rounded-full border border-black/15 transition-shadow ${pick === i ? 'ring-2 ring-offset-2 ring-neutral-900' : ''} ${x.available === 0 ? 'opacity-35' : ''}`}
                style={{ background: x.swatch_hex ?? '#ddd' }} />
            ))}
            {product.variants.length > 8 && <span className="text-xs text-neutral-500">+{product.variants.length - 8}</span>}
          </div>
        )}
        <div className="pt-1">
          {q > 0
            ? <Qty size="sm" value={q} max={v.available} onChange={(n) => onQty(v.variant_id, n, v.available)} />
            : <button type="button" disabled={v.available === 0} onClick={() => onQty(v.variant_id, 1, v.available)}
                className="w-full sm:w-auto border border-neutral-900 px-4 py-2 text-sm font-medium hover:bg-neutral-900 hover:text-white disabled:opacity-30 disabled:hover:bg-transparent disabled:hover:text-neutral-900">
                {v.available === 0 ? 'Sold out' : 'Add to cart'}
              </button>}
        </div>
      </div>
    </article>
  );
}
