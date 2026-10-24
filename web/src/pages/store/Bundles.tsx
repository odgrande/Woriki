import { Package } from 'lucide-react';
import { naira } from '../../lib/money';
import { useT } from '../../lib/i18n';
import { bundleKey, useStore, type Bundle } from './context';
import { Qty } from './ui';

/**
 * A bundle in the shop grid, drawn like a product tile: photo, a BUNDLE
 * sticker before the name, what is inside, the price (and what it would
 * cost bought separately), and Add.
 */
export function BundleTile({ b, list = false, aspect = 'aspect-square' }: { b: Bundle; list?: boolean; aspect?: string }) {
  const { cart, setQty, setCartOpen } = useStore();
  const { t } = useT();
  const inCart = cart[bundleKey(b.id)] ?? 0;
  const save = b.value_kobo - b.price_kobo;
  const soldOut = b.available <= 0;
  return (
    <article className={`group min-w-0 bg-concrete border-r-2 border-b-2 border-black ${list ? 'grid grid-cols-[120px_1fr] sm:grid-cols-[200px_1fr]' : 'flex flex-col'}`}>
      <div className={`relative overflow-hidden bg-slab ${list ? 'h-full min-h-[120px] border-r-2 border-black' : `${aspect} border-b-2 border-black`}`}>
        {b.image_url
          ? <img src={b.image_url} alt={b.name} loading="lazy" className="absolute inset-0 w-full h-full object-cover transition-transform duration-500 group-hover:scale-[1.04]" />
          : <span className="absolute inset-0 grid place-items-center"><Package className="w-10 h-10 opacity-30" /></span>}
        {soldOut && <span className="absolute top-0 left-0 bg-black text-white font-tech text-[10px] uppercase px-2 py-1">{t('Sold out')}</span>}
      </div>
      <div className={`${list ? 'p-3 sm:p-5' : 'p-3 sm:p-4'} flex flex-col gap-3 flex-1 min-w-0`}>
        <div className="min-w-0">
          <h3 className={`font-bold uppercase tracking-tight leading-tight line-clamp-2 ${list ? 'text-sm sm:text-base' : 'text-[13px] sm:text-sm min-h-[2.5em]'}`}>
            <span className="inline-block align-middle bg-black text-white font-tech text-[9px] tracking-wider px-1.5 py-0.5 mr-1.5">{t('Bundle')}</span>{b.name}
          </h3>
          <p className="font-tech text-[10px] uppercase opacity-60 mt-1 line-clamp-2">{b.items.map((i) => `${i.quantity} × ${i.product}`).join(' + ')}</p>
        </div>
        <div className="mt-auto grid gap-2">
          <div className="flex items-baseline gap-2 flex-wrap">
            <span className="font-extrabold tabular-nums">{naira(b.price_kobo)}</span>
            {save > 0 && <s className="font-tech text-[11px] opacity-50 tabular-nums">{naira(b.value_kobo)}</s>}
            {save > 0 && <span className="font-tech text-[10px] uppercase text-[var(--accent)]">{t('Save {price}', { price: naira(save) })}</span>}
          </div>
          {inCart > 0
            ? <Qty size="sm" value={inCart} max={b.available} onChange={(n) => setQty(bundleKey(b.id), n, b.available)} />
            : <button disabled={soldOut} onClick={() => { setQty(bundleKey(b.id), 1, b.available); setCartOpen(true); }}
                className="bg-black text-white h-10 font-bold uppercase text-xs hover:bg-[var(--accent)] disabled:opacity-40">{soldOut ? t('Sold out') : t('Add bundle')}</button>}
        </div>
      </div>
    </article>
  );
}
