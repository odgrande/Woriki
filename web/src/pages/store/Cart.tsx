import { useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import { ArrowRight, Lock, Plus, ShoppingBag, X } from 'lucide-react';
import { naira } from '../../lib/money';
import { bundleKey, useStore, type Product } from './context';
import { Qty, Thumb } from './ui';
import { useT } from '../../lib/i18n';

/**
 * The cart: what is in it, what would make it cheaper, a few things that go
 * with it, and one clear way to checkout. Full screen on phones, a side
 * drawer on bigger screens. The checkout form has its own page.
 */
export default function CartDrawer() {
  const { base, head, lines, total, count, setQty, setCartOpen, short, bundleLines } = useStore();
  const { t } = useT();
  const navigate = useNavigate();
  useEffect(() => {
    const esc = (e: KeyboardEvent) => { if (e.key === 'Escape') setCartOpen(false); };
    document.addEventListener('keydown', esc);
    document.body.style.overflow = 'hidden';
    return () => { document.removeEventListener('keydown', esc); document.body.style.overflow = ''; };
  }, [setCartOpen]);
  const go = (to: string) => { setCartOpen(false); navigate(to); };

  return (
    <div className="fixed inset-0 z-50 flex justify-end bg-black/50 fade-in" role="dialog" aria-modal="true" aria-label="Your cart" onClick={() => setCartOpen(false)}>
      <div className="w-full sm:max-w-[440px] bg-concrete h-full sm:border-l-2 border-black flex flex-col cart-in" onClick={(e) => e.stopPropagation()}>
        <div className="flex items-stretch justify-between border-beam-b h-16 shrink-0">
          <h2 className="flex items-center gap-3 px-5 text-xl font-extrabold uppercase tracking-tight">
            {t('Cart')} <span className="font-tech text-xs bg-black text-white px-1.5 py-0.5 tabular-nums">{count}</span>
          </h2>
          <button onClick={() => setCartOpen(false)} className="px-5 border-l-2 border-black hover:bg-black hover:text-white" aria-label="Close cart"><X className="w-5 h-5" /></button>
        </div>

        {lines.length === 0 && bundleLines.length === 0 ? (
          <div className="flex-1 grid place-items-center p-8 text-center">
            <div className="grid gap-4 justify-items-center">
              <ShoppingBag className="w-10 h-10 opacity-40" />
              <p className="text-xl font-extrabold uppercase tracking-tight">{t('Your cart is empty')}</p>
              <p className="font-tech text-[11px] uppercase opacity-60">{t('Tap Add on any item to start.')}</p>
              <button onClick={() => go(`${base}/`)} className="bg-black text-white px-7 py-3.5 font-bold uppercase hover:bg-[var(--accent)]">{t('Shop now')}</button>
            </div>
          </div>
        ) : (
          <>
            <div className="flex-1 overflow-y-auto overscroll-contain">
              <ul className="divide-y-2 divide-black/10">
                {lines.map((l) => (
                  <li key={l.v.variant_id} className="px-5 py-4 grid grid-cols-[72px_1fr] gap-4">
                    <Thumb src={l.v.image_url} swatch={l.v.swatch_hex} size="w-[72px] h-[72px]" />
                    <div className="min-w-0 grid gap-2.5 content-start">
                      <div className="flex justify-between gap-3">
                        <div className="min-w-0">
                          <p className="font-bold uppercase text-sm leading-tight line-clamp-2">{l.product.name}</p>
                          <p className="font-tech text-[10px] uppercase opacity-60 mt-0.5">
                            {[l.v.label, t('{price} each', { price: naira(l.unit) }), l.wholesale ? t('wholesale') : null].filter(Boolean).join(' · ')}
                          </p>
                        </div>
                        <p className="font-extrabold tabular-nums shrink-0">{naira(l.unit * l.q)}</p>
                      </div>
                      <div className="flex items-center justify-between gap-3">
                        <Qty size="sm" value={l.q} max={l.v.available} onChange={(q) => setQty(l.v.variant_id, q, l.v.available)} />
                        <button onClick={() => setQty(l.v.variant_id, 0, 0)} className="font-tech text-[10px] uppercase underline opacity-60 hover:opacity-100" aria-label={`${t('Remove')} ${l.product.name}`}>{t('Remove')}</button>
                      </div>
                    </div>
                  </li>
                ))}
                {bundleLines.map(({ b, q }) => (
                  <li key={b.id} className="px-5 py-4 grid grid-cols-[72px_1fr] gap-4">
                    <Thumb src={b.image_url} swatch={null} size="w-[72px] h-[72px]" />
                    <div className="min-w-0 grid gap-2.5 content-start">
                      <div className="flex justify-between gap-3">
                        <div className="min-w-0">
                          <p className="font-bold uppercase text-sm leading-tight line-clamp-2">{b.name}</p>
                          <p className="font-tech text-[10px] uppercase opacity-60 mt-0.5">{t('Bundle')} · {b.items.map((i) => `${i.quantity} × ${i.product}${i.label ? ` (${i.label})` : ''}`).join(', ')}</p>
                        </div>
                        <p className="font-extrabold tabular-nums shrink-0">{naira(b.price_kobo * q)}</p>
                      </div>
                      <div className="flex items-center justify-between gap-3">
                        <Qty size="sm" value={q} max={b.available} onChange={(n) => setQty(bundleKey(b.id), n, b.available)} />
                        <button onClick={() => setQty(bundleKey(b.id), 0, 0)} className="font-tech text-[10px] uppercase underline opacity-60 hover:opacity-100" aria-label={`${t('Remove')} ${b.name}`}>{t('Remove')}</button>
                      </div>
                    </div>
                  </li>
                ))}
              </ul>
              <Minimums />
              <Nudges />
              <GoesWith />
            </div>

            {/* Always in reach: the total and the way forward. */}
            <div className="shrink-0 border-beam-t bg-concrete p-5 pb-[calc(20px+env(safe-area-inset-bottom,0px))] grid gap-3">
              <div className="flex items-baseline justify-between">
                <span className="label text-[11px]">{t('Subtotal')}</span>
                <span className="text-2xl font-extrabold tracking-tightest tabular-nums">{naira(total)}</span>
              </div>
              <p className="font-tech text-[10px] uppercase opacity-60 -mt-1">{t('Not held yet · checking out holds your pieces for {n} minutes', { n: head?.hold_minutes ?? 15 })}{t(bundleLines.length === 0 && lines.every((l) => l.product.digital) ? ' · download link the moment you pay' : ' · delivery arranged at checkout')}</p>
              <button onClick={() => go(`${base}/checkout`)} disabled={short.length > 0} className="bg-[var(--accent)] text-white h-14 font-bold uppercase flex items-center justify-center gap-3 hover:bg-black disabled:opacity-40 disabled:hover:bg-[var(--accent)]">
                {t('Checkout')} <ArrowRight className="w-4 h-4" />
              </button>
              {short.length > 0 && <p className="font-tech text-[10px] uppercase text-[var(--accent)] -mt-1">{t('This store sells wholesale only: reach the minimum for each product to check out.')}</p>}
              <div className="flex items-center justify-between gap-3">
                <button onClick={() => setCartOpen(false)} className="font-tech text-[10px] uppercase underline">{t('Continue shopping')}</button>
                <span className="flex items-center gap-3 font-tech text-[10px] uppercase opacity-70"><button onClick={() => go(`${base}/policies#returns`)} className="underline">{t('Returns')}</button><span className="flex items-center gap-1.5"><Lock className="w-3 h-3" /> {t('Secure checkout')}</span></span>
              </div>
            </div>
          </>
        )}
      </div>
    </div>
  );
}

/** Wholesale-only stores: how many more of each product reach its minimum. */
function Minimums() {
  const { short, cart, setQty } = useStore();
  const { t } = useT();
  if (!short.length) return null;
  return (
    <div className="px-5 pb-4 grid gap-2">
      {short.map(({ product: p, have, need }) => {
        const v = p.variants.find((x) => x.available > 0);
        const missing = need - have;
        return (
          <div key={p.id} className="border-2 border-[var(--accent)] p-3 grid gap-2.5">
            <div className="flex items-center justify-between gap-3">
              <p className="font-tech text-[11px] uppercase leading-snug">{t('{name}: add {n} more to reach the minimum of {m} (any colours and sizes)', { name: p.name, n: missing, m: need })}</p>
              {v && <button onClick={() => setQty(v.variant_id, (cart[v.variant_id] ?? 0) + missing, v.available)} disabled={v.available < (cart[v.variant_id] ?? 0) + missing}
                className="shrink-0 bg-black text-white px-3 h-9 label text-[10px] hover:bg-[var(--accent)] disabled:opacity-40">{t('Add {n}', { n: missing })}</button>}
            </div>
            <span className="block h-1.5 bg-black/10" aria-hidden><span className="block h-full bg-[var(--accent)]" style={{ width: `${Math.min(100, (have / need) * 100)}%` }} /></span>
          </div>
        );
      })}
    </div>
  );
}

/** "Add 3 more for the wholesale price", per product, counted across its colours. */
function Nudges() {
  const { lines, cart, setQty, productQty, wholesaleOnly } = useStore();
  const { t } = useT();
  const nudges = [...new Map(lines.map((l) => [l.product.id, l.product])).values()].map((p) => {
    const have = productQty(p.id);
    const v = p.variants.find((x) => x.wholesale_price_kobo !== null && !x.you_are_wholesaler && x.available > 0);
    const missing = p.moq - have;
    if (!v || missing <= 0 || missing > Math.max(6, Math.ceil(p.moq / 2))) return null;
    return { p, v, have, missing };
  }).filter(Boolean) as { p: Product; v: Product['variants'][number]; have: number; missing: number }[];
  if (!nudges.length || wholesaleOnly) return null;
  return (
    <div className="px-5 pb-4 grid gap-2">
      {nudges.map(({ p, v, have, missing }) => {
        const enough = v.available >= (cart[v.variant_id] ?? 0) + missing;
        return (
          <div key={p.id} className="border-2 border-black p-3 grid gap-2.5">
            <div className="flex items-center justify-between gap-3">
              <p className="font-tech text-[11px] uppercase leading-snug">{t('Add {n} more {name} and pay {price} each', { n: missing, name: p.name, price: naira(v.wholesale_price_kobo!) })}</p>
              <button onClick={() => setQty(v.variant_id, (cart[v.variant_id] ?? 0) + missing, v.available)} disabled={!enough}
                className="shrink-0 bg-black text-white px-3 h-9 label text-[10px] hover:bg-[var(--accent)] disabled:opacity-40">{t('Add {n}', { n: missing })}</button>
            </div>
            <span className="block h-1.5 bg-black/10" aria-hidden><span className="block h-full bg-[var(--accent)]" style={{ width: `${Math.min(100, (have / p.moq) * 100)}%` }} /></span>
          </div>
        );
      })}
    </div>
  );
}

/** A few more things from this store: starred first, never what is already in the cart. */
function GoesWith() {
  const { lines, products, cart, setQty } = useStore();
  const { t } = useT();
  const extras = products.filter((p) => !lines.some((l) => l.product.id === p.id) && p.variants.some((v) => v.available > 0))
    .sort((a, b) => Number(b.featured) - Number(a.featured)).slice(0, 3);
  if (!extras.length) return null;
  return (
    <section className="border-beam-t px-5 py-5 grid gap-3" aria-label="You may also like">
      <p className="label text-[11px]">{t('You may also like')}</p>
      <ul className="grid gap-2">
        {extras.map((p) => {
          const v = p.variants.find((x) => x.available > 0)!;
          return (
            <li key={p.id} className="flex items-center gap-3 border-2 border-black p-2 pr-2">
              <Thumb src={v.image_url} swatch={v.swatch_hex} size="w-14 h-14" />
              <span className="flex-1 min-w-0">
                <span className="block font-bold uppercase text-xs leading-tight truncate">{p.name}</span>
                <span className="block font-tech text-[11px] tabular-nums mt-0.5">{naira(v.you_are_wholesaler && v.wholesale_price_kobo !== null ? v.wholesale_price_kobo : v.retail_price_kobo)}{p.variants.length > 1 ? ` · ${t('{n} colours', { n: p.variants.length })}` : ''}</span>
              </span>
              <button onClick={() => setQty(v.variant_id, (cart[v.variant_id] ?? 0) + 1, v.available)} aria-label={`Add ${p.name}`}
                className="shrink-0 h-10 px-3 bg-black text-white label text-[10px] flex items-center gap-1.5 hover:bg-[var(--accent)]"><Plus className="w-3.5 h-3.5" /> {t('Add')}</button>
            </li>
          );
        })}
      </ul>
    </section>
  );
}
