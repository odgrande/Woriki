import { Package } from 'lucide-react';
import { naira } from '../../lib/money';
import { useT } from '../../lib/i18n';
import { bundleKey, useStore, type Bundle } from './context';
import { Qty } from './ui';

/** The store's bundles: a set of items at one price, added to the cart in one tap. */
export default function Bundles() {
  const { bundles } = useStore();
  const { t } = useT();
  if (!bundles.length) return null;
  return (
    <section aria-labelledby="bundles" className="border-beam-b">
      <h2 id="bundles" className="px-4 lg:px-6 py-4 border-beam-b label text-[11px] flex items-center gap-2"><Package className="w-3.5 h-3.5 text-[var(--accent)]" /> {t('Bundles')}</h2>
      {bundles.length === 1 ? <BundleCard b={bundles[0]} wide /> : (
        <div className={`grid gap-0.5 bg-black border-b-2 border-black -mb-0.5 sm:grid-cols-2 ${bundles.length >= 3 ? 'lg:grid-cols-3' : ''}`}>
          {bundles.map((b) => <BundleCard key={b.id} b={b} />)}
          {/* Fill the last row with plain cells so no black gaps show. */}
          {bundles.length % 2 === 1 && <div aria-hidden className={`bg-concrete hidden sm:block ${bundles.length >= 3 ? 'lg:hidden' : ''}`} />}
          {bundles.length >= 3 && Array.from({ length: (3 - (bundles.length % 3)) % 3 }, (_, i) => <div key={i} aria-hidden className="bg-concrete hidden lg:block" />)}
        </div>
      )}
    </section>
  );
}

function BundleCard({ b, wide = false }: { b: Bundle; wide?: boolean }) {
  const { cart, setQty, setCartOpen } = useStore();
  const { t } = useT();
  const inCart = cart[bundleKey(b.id)] ?? 0;
  const save = b.value_kobo - b.price_kobo;
  const soldOut = b.available <= 0;
  return (
    <article className={`bg-concrete grid min-w-0 ${wide ? 'md:grid-cols-2 border-b-2 border-black -mb-0.5' : 'grid-rows-[auto_1fr]'}`}>
      <div className={`relative bg-slab overflow-hidden border-black ${wide ? 'aspect-[4/3] md:aspect-auto md:min-h-[320px] border-b-2 md:border-b-0 md:border-r-2' : 'aspect-[4/3] border-b-2'}`}>
        {b.image_url
          ? <img src={b.image_url} alt={b.name} loading="lazy" className="absolute inset-0 w-full h-full object-cover" />
          : <span className="absolute inset-0 grid place-items-center"><Package className="w-10 h-10 opacity-30" /></span>}
        <span className="absolute top-0 left-0 bg-[var(--accent)] text-white font-tech text-[10px] uppercase px-2 py-1">{t('Bundle')}</span>
        {soldOut && <span className="absolute top-0 right-0 bg-black text-white font-tech text-[10px] uppercase px-2 py-1">{t('Sold out')}</span>}
      </div>
      <div className={`grid gap-3 ${wide ? 'p-6 lg:p-10 content-center' : 'p-4 content-start'}`}>
        <div>
          <h3 className={`font-extrabold uppercase tracking-tight leading-tight ${wide ? 'text-3xl lg:text-4xl' : ''}`}>{b.name}</h3>
          <ul className="mt-1 text-sm opacity-80">
            {b.items.map((i) => <li key={i.variant_id}>{i.quantity} × {i.product}{i.label ? ` (${i.label})` : ''}</li>)}
          </ul>
          {b.description && <p className="text-sm opacity-70 mt-1">{b.description}</p>}
        </div>
        <div className="flex items-baseline gap-2 flex-wrap">
          <span className="text-2xl font-extrabold tabular-nums">{naira(b.price_kobo)}</span>
          {save > 0 && <><s className="font-tech text-sm opacity-50 tabular-nums">{naira(b.value_kobo)}</s><span className="font-tech text-[10px] uppercase text-[var(--accent)]">{t('Save {price}', { price: naira(save) })}</span></>}
        </div>
        {inCart > 0
          ? <Qty value={inCart} max={b.available} onChange={(n) => setQty(bundleKey(b.id), n, b.available)} />
          : <button disabled={soldOut} onClick={() => { setQty(bundleKey(b.id), 1, b.available); setCartOpen(true); }}
              className="bg-black text-white h-12 font-bold uppercase hover:bg-[var(--accent)] disabled:opacity-40">{soldOut ? t('Sold out') : t('Add bundle')}</button>}
      </div>
    </article>
  );
}
