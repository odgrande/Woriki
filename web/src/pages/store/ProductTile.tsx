import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { Star } from 'lucide-react';
import { naira } from '../../lib/money';
import { IMAGE_ASPECT, type StoreDesign } from '../../lib/design';
import { unitPrice } from '../../components/StoreCard';
import type { Product } from './context';
import { Qty } from './StoreLayout';

/**
 * A product in the beamed grid. Photos are never cropped: each sits whole in
 * its frame. Picking a colour swaps the photo and the swatch beam under it,
 * so the colour change is always visible.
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

  return (
    <article id={`p-${product.id}`}
      className={`bg-concrete border-r-2 border-b-2 border-black ${list ? 'grid grid-cols-[112px_1fr] sm:grid-cols-[180px_1fr]' : 'flex flex-col'}`}>
      <Link to={href} aria-label={product.name}
        className={`group relative block overflow-hidden transition-colors duration-300 ${list ? 'h-full min-h-[112px] border-r-2 border-black' : `${IMAGE_ASPECT[design.imageShape]} border-b-2 border-black`}`}
        style={{ background: v.image_url ? '#FFFFFF' : v.swatch_hex ?? '#1A1A1A' }}>
        {v.image_url && <img src={v.image_url} alt={`${product.name}, ${v.label}`} loading="lazy"
          className="absolute inset-0 w-full h-full object-contain p-[5%] pb-[calc(5%+12px)] transition-transform duration-500 group-hover:scale-[1.03]" />}
        {product.featured && (
          <span className="absolute top-2 right-2 bg-[var(--accent)] text-white font-tech text-[9px] uppercase px-1.5 py-0.5 flex items-center gap-1"><Star className="w-3 h-3" /> Featured</span>
        )}
        {!list && v.label && <span key={v.variant_id} className="absolute top-3 left-3 bg-black text-white font-tech text-[10px] uppercase px-2 py-1 feed-in">{v.label}</span>}
        {v.available === 0 && <span className="absolute inset-0 grid place-items-center bg-black/60 text-white font-extrabold uppercase text-lg sm:text-2xl">Sold out</span>}
        <span className="absolute inset-x-0 bottom-0 h-3 border-t-2 border-black transition-colors duration-300" style={{ background: v.swatch_hex ?? '#E6E6E6' }} aria-hidden />
      </Link>
      <div className={`${list ? 'p-3 sm:p-4' : 'p-4 sm:p-5'} flex flex-col gap-3 flex-1 min-w-0`}>
        <div className="min-w-0">
          <Link to={href} className={`block font-bold uppercase leading-tight hover:text-[var(--accent)] line-clamp-2 ${list ? 'text-sm sm:text-base' : 'text-base sm:text-lg'}`}>{product.name}</Link>
          {list && v.label && <p className="font-tech text-[10px] uppercase opacity-60 mt-0.5">{v.label}</p>}
        </div>
        {product.variants.length > 1 && (
          <div className="grid gap-0.5 bg-black border-2 border-black" role="radiogroup" aria-label="Colour"
            style={{ gridTemplateColumns: `repeat(${Math.min(product.variants.length, list ? 6 : 4)}, minmax(0, 1fr))` }}>
            {product.variants.slice(0, list ? 6 : 8).map((x, i) => (
              <button key={x.variant_id} type="button" role="radio" aria-checked={pick === i} title={x.label} aria-label={`${x.label || x.sku}${x.available === 0 ? ', sold out' : ''}`} onClick={() => setPick(i)}
                className={`relative ${list ? 'h-7' : 'h-8'} ${pick === i ? 'outline outline-4 outline-[var(--accent)] -outline-offset-4' : ''} ${x.available === 0 ? 'opacity-40' : ''}`}
                style={{ background: x.swatch_hex ?? '#E6E6E6' }}>
                {x.available === 0 && <span className="absolute inset-0 grid place-items-center font-tech text-[9px] uppercase bg-white/60">Out</span>}
              </button>
            ))}
          </div>
        )}
        <div className="flex flex-wrap items-end justify-between gap-3 mt-auto">
          <div className="min-w-0">
            <p className="flex items-baseline gap-2 flex-wrap">
              <span className={`font-extrabold tracking-tightest [font-variant-numeric:tabular-nums] ${list ? 'text-xl' : 'text-2xl sm:text-3xl'}`}>{naira(u.kobo)}</span>
              {u.wholesale && !v.you_are_wholesaler && <span className="font-tech text-[10px] opacity-50 line-through tabular-nums">{naira(v.retail_price_kobo)}</span>}
            </p>
            {design.showWholesaleHint && (
              <p className="font-tech text-[10px] uppercase opacity-70">
                {v.you_are_wholesaler ? 'Your wholesale price'
                  : v.wholesale_price_kobo !== null ? `${naira(v.wholesale_price_kobo)} each from ${product.moq} pcs` : 'Retail price'}
              </p>
            )}
            {design.showStock && <p className="font-tech text-[10px] uppercase opacity-50 mt-0.5">{v.available > 0 && v.available <= 10 ? `Only ${v.available} left` : `${v.available} available`}</p>}
          </div>
          {q > 0
            ? <Qty size="sm" value={q} max={v.available} onChange={(n) => onQty(v.variant_id, n, v.available)} />
            : <button type="button" disabled={v.available === 0} onClick={() => onQty(v.variant_id, 1, v.available)}
                className="bg-black text-white px-4 py-2.5 label hover:bg-[var(--accent)] disabled:opacity-40">Add</button>}
        </div>
      </div>
    </article>
  );
}
