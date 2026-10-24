import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { Star } from 'lucide-react';
import { naira } from '../../lib/money';
import { IMAGE_ASPECT, type StoreDesign } from '../../lib/design';
import { unitPrice } from '../../components/StoreCard';
import type { Product } from './context';
import { Qty } from './ui';
import { useT } from '../../lib/i18n';

/**
 * A product in the beamed grid. The photo sits whole on the lighter grey,
 * never cropped. Square swatches switch the photo; the price, the wholesale
 * line and the button always sit in the same place, so every card in a row
 * lines up.
 */
export default function ProductTile({ product, design, href, qtyInCart, inCart, onQty, preferColour = '', list = false }: {
  product: Product; design: StoreDesign; href: string; qtyInCart: number; inCart: Record<string, number>;
  onQty: (variantId: string, q: number, max: number) => void; preferColour?: string; list?: boolean;
}) {
  const start = () => {
    const c = preferColour.toLowerCase();
    return Math.max(0, c ? product.variants.findIndex((x) => x.label.split('/')[0].trim().toLowerCase() === c) : 0);
  };
  const { t } = useT();
  const [pick, setPick] = useState(start);
  useEffect(() => { setPick(start()); }, [preferColour]); // eslint-disable-line react-hooks/exhaustive-deps
  const v = product.variants[Math.min(pick, product.variants.length - 1)];
  if (!v) return null;
  const u = unitPrice(v, Math.max(qtyInCart, 1), product.moq);
  const q = inCart[v.variant_id] ?? 0;
  const soldOut = v.available === 0;
  const low = !soldOut && !product.digital && v.available <= 5;
  const many = product.variants.length > 1;
  const shown = product.variants.slice(0, list ? 6 : 7);

  return (
    <article id={`p-${product.id}`}
      className={`group min-w-0 bg-concrete border-r-2 border-b-2 border-black ${list ? 'grid grid-cols-[120px_1fr] sm:grid-cols-[200px_1fr]' : 'flex flex-col'}`}>
      <Link to={href} aria-label={product.name}
        className={`relative block overflow-hidden bg-slab ${list ? 'h-full min-h-[120px] border-r-2 border-black' : `${IMAGE_ASPECT[design.imageShape]} border-b-2 border-black`}`}
        style={v.image_url ? undefined : { background: v.swatch_hex ?? undefined }}>
        {v.image_url && <img key={v.variant_id} src={v.image_url} alt={`${product.name}${v.label ? `, ${v.label}` : ''}`} loading="lazy"
          className="absolute inset-0 w-full h-full object-cover fade-in transition-transform duration-500 group-hover:scale-[1.04]" />}
        <span className="absolute top-0 left-0 flex">
          {soldOut && <span className="bg-black text-white font-tech text-[10px] uppercase px-2 py-1">{t('Sold out')}</span>}
          {!soldOut && v.you_are_wholesaler && <span className="bg-[var(--accent)] text-white font-tech text-[10px] uppercase px-2 py-1">{t('Wholesale')}</span>}
          {!soldOut && product.digital && <span className="bg-concrete border-r-2 border-b-2 border-black font-tech text-[10px] uppercase px-2 py-1">{t('Digital')}</span>}
          {!soldOut && !v.you_are_wholesaler && product.featured && <span className="bg-black text-white font-tech text-[10px] uppercase px-2 py-1 flex items-center gap-1"><Star className="w-3 h-3" /> {t('Featured')}</span>}
        </span>
        {many && !list && <span className="absolute bottom-0 right-0 bg-concrete border-t-2 border-l-2 border-black font-tech text-[10px] uppercase px-2 py-1">{t('{n} colours', { n: product.variants.length })}</span>}
      </Link>

      <div className={`${list ? 'p-3 sm:p-5' : 'p-3 sm:p-4'} flex flex-col gap-3 flex-1 min-w-0`}>
        <div className="min-w-0">
          <Link to={href} className={`block font-bold uppercase tracking-tight leading-tight hover:text-[var(--accent)] line-clamp-2 ${list ? 'text-sm sm:text-base' : 'text-[13px] sm:text-sm min-h-[2.5em]'}`}>{product.featured && <span className="inline-block align-middle bg-[var(--accent)] text-white font-tech text-[9px] tracking-wider px-1.5 py-0.5 mr-1.5">{t('Featured')}</span>}{product.name}</Link>
          {v.label && <p className="font-tech text-[10px] uppercase opacity-60 mt-1 truncate">{v.label}</p>}
        </div>

        {many && (
          <div className="flex flex-wrap items-center gap-1.5" role="radiogroup" aria-label="Colour">
            {shown.map((x, i) => (
              <button key={x.variant_id} type="button" role="radio" aria-checked={pick === i} title={x.label} aria-label={`${x.label || x.sku}${x.available === 0 ? ', sold out' : ''}`} onClick={() => setPick(i)}
                className={`relative w-6 h-6 border-2 border-black ${pick === i ? 'outline outline-2 outline-offset-2 outline-[var(--accent)]' : ''} ${x.available === 0 ? 'opacity-35' : ''}`}
                style={{ background: x.swatch_hex ?? '#BDBDBD' }}>
                {x.available === 0 && <span className="absolute inset-0 grid place-items-center text-[11px] font-bold leading-none text-black/70" aria-hidden>×</span>}
              </button>
            ))}
            {product.variants.length > shown.length && <Link to={href} className="font-tech text-[10px] uppercase underline ml-1">+{product.variants.length - shown.length}</Link>}
          </div>
        )}

        <div className="mt-auto grid gap-3">
          <div>
            <p className="flex items-baseline gap-2 flex-wrap">
              <span className={`font-extrabold tracking-tight tabular-nums ${list ? 'text-xl' : 'text-lg sm:text-xl'}`}>{naira(u.kobo)}</span>
              {u.wholesale && !v.you_are_wholesaler && <s className="font-tech text-[10px] opacity-50 tabular-nums">{naira(v.retail_price_kobo)}</s>}
            </p>
            {design.showWholesaleHint && v.wholesale_price_kobo !== null && !v.you_are_wholesaler && !u.wholesale && (
              <p className="font-tech text-[10px] uppercase opacity-70 truncate">{t('{price} from {n} pcs', { price: naira(v.wholesale_price_kobo), n: product.moq })}</p>
            )}
            {(low || (design.showStock && !soldOut)) && (
              <p className={`font-tech text-[10px] uppercase ${low ? 'text-[var(--accent)]' : 'opacity-50'}`}>{product.digital ? t('Instant download') : low ? t('Only {n} left', { n: v.available }) : t('{n} in stock', { n: v.available })}</p>
            )}
          </div>
          {q > 0
            ? <Qty size="sm" block value={q} max={v.available} onChange={(n) => onQty(v.variant_id, n, v.available)} />
            : <button type="button" disabled={soldOut} onClick={() => onQty(v.variant_id, 1, v.available)}
                className="w-full h-10 bg-black text-white label text-[11px] hover:bg-[var(--accent)] disabled:bg-transparent disabled:text-current disabled:border-2 disabled:border-black disabled:opacity-40">
                {soldOut ? t('Sold out') : t('Add to cart')}
              </button>}
        </div>
      </div>
    </article>
  );
}
