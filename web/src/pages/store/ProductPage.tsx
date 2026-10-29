import { useEffect, useMemo, useState } from 'react';
import { Link, useParams, useSearchParams } from 'react-router-dom';
import { ArrowLeft, BadgeCheck, Check, Copy, MessageCircle, ShieldCheck, Truck } from 'lucide-react';
import { naira } from '../../lib/money';
import { unitPrice } from '../../components/StoreCard';
import { useStore } from './context';
import ProductTile from './ProductTile';
import { Qty } from './ui';
import { useT } from '../../lib/i18n';

/** One product, full size: photos, colours, price, wholesale rule, add to cart. */
export default function ProductPage() {
  const { productId } = useParams();
  const { products, base, design, head, cart, setQty, setCartOpen, productQty, wholesaler, wholesaleOnly } = useStore();
  const product = products.find((p) => p.id === productId);
  const [pick, setPick] = useState(0);
  const [qty, setQ] = useState(1);
  const [copied, setCopied] = useState(false);
  const { t } = useT();
  useEffect(() => { setPick(Math.max(0, product?.variants.findIndex((v) => v.available > 0) ?? 0)); setQ(1); }, [productId]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { if (product && head) document.title = `${product.name} · ${head.name}`; }, [product, head]);
  // Scanned from a QR code (?add=1): put it straight in the cart, ready to pay.
  const [sp, setSp] = useSearchParams();
  useEffect(() => {
    if (sp.get('add') !== '1' || !product) return;
    const first = product.variants.find((x) => x.available > 0);
    if (first && !(cart[first.variant_id] > 0)) setQty(first.variant_id, 1, first.available);
    setCartOpen(true);
    setSp({}, { replace: true });
  }, [product, sp]); // eslint-disable-line react-hooks/exhaustive-deps
  const related = useMemo(() => products.filter((p) => p.id !== productId).slice(0, 4), [products, productId]);

  if (!product) {
    return (
      <div className="max-w-xl mx-auto px-4 py-24 text-center grid gap-5 justify-items-center">
        <h1 className="text-3xl font-extrabold uppercase tracking-tightest leading-[0.9]">{t('This product is no longer available')}</h1>
        <Link to={`${base}/`} className="bg-black text-white px-7 py-3.5 font-bold uppercase hover:bg-[var(--accent)]">{t('Back to the shop')}</Link>
      </div>
    );
  }
  const v = product.variants[Math.min(pick, product.variants.length - 1)];
  const inCart = cart[v.variant_id] ?? 0;
  // Pricing counts every colour of this product already in the cart.
  const u = unitPrice(v, productQty(product.id) - inCart + qty, product.moq);
  const images = [...new Set(product.variants.map((x) => x.image_url).filter(Boolean) as string[])];
  const url = `${window.location.origin}${base}/p/${product.id}`;
  const soldOut = v.available === 0;
  const full = inCart >= v.available;
  const add = () => { setQty(v.variant_id, inCart + qty, v.available); setCartOpen(true); };
  const cta = soldOut ? t('Sold out') : full ? t('All in your cart') : inCart > 0 ? t('Add {n} more · {m} in cart', { n: qty, m: inCart }) : t('Add to cart · {price}', { price: naira(u.kobo * qty) });
  const copy = async () => { try { await navigator.clipboard.writeText(url); setCopied(true); setTimeout(() => setCopied(false), 1500); } catch { /* the address bar has it */ } };

  return (
    <div>
      <div className="border-beam-b px-4 lg:px-6 h-12 flex items-center justify-between gap-4 font-tech text-[10px] uppercase">
        <Link to={`${base}/`} className="flex items-center gap-2 opacity-70 hover:opacity-100 shrink-0"><ArrowLeft className="w-4 h-4" /> {t('All products')}</Link>
        <div className="flex items-center gap-4">
          <button onClick={copy} className="flex items-center gap-1.5 uppercase opacity-70 hover:opacity-100">{copied ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />} {copied ? t('Copied') : t('Copy link')}</button>
          <a href={`https://wa.me/?text=${encodeURIComponent(`${product.name} · ${naira(v.retail_price_kobo)} at ${head?.name}: ${url}`)}`} target="_blank" rel="noreferrer" className="flex items-center gap-1.5 opacity-70 hover:opacity-100"><MessageCircle className="w-3.5 h-3.5" /> {t('Share')}</a>
        </div>
      </div>

      <section className="grid lg:grid-cols-[1.1fr_1fr] border-beam-b">
        {/* Gallery: the photo fills its square edge to edge; one thumbnail per colour photo. */}
        <div className="bg-slab border-b-2 lg:border-b-0 lg:border-r-2 border-black">
          <div className="relative aspect-square overflow-hidden" style={v.image_url ? undefined : { background: v.swatch_hex ?? undefined }}>
            {v.image_url && <img key={v.image_url} src={v.image_url} alt={`${product.name}${v.label ? `, ${v.label}` : ''}`} className="absolute inset-0 w-full h-full object-cover fade-in" />}
            {v.label && <span key={v.variant_id} className="absolute top-0 left-0 bg-black text-white font-tech text-[10px] uppercase px-2 py-1 fade-in">{v.label}</span>}
          </div>
          {images.length > 1 && (
            <div className="flex overflow-x-auto no-scrollbar bg-slab border-t-2 border-black lg:grid lg:grid-cols-5 lg:gap-[2px] lg:bg-black lg:overflow-visible">
              {images.map((src) => {
                const i = product.variants.findIndex((x) => x.image_url === src);
                const on = v.image_url === src;
                return (
                  <button key={src} onClick={() => setPick(i)} aria-label={product.variants[i]?.label || `Photo ${i + 1}`} aria-pressed={on}
                    className={`relative aspect-square bg-slab w-[76px] shrink-0 border-r-2 border-black lg:w-auto lg:border-r-0 ${on ? "outline outline-4 outline-[var(--accent)] -outline-offset-4" : "opacity-60 hover:opacity-100"}`}>
                    <img src={src} alt="" className="absolute inset-0 w-full h-full object-cover" />
                  </button>
                );
              })}
              {Array.from({ length: (5 - (images.length % 5)) % 5 }, (_, k) => <span key={k} className="hidden lg:block aspect-square bg-slab" aria-hidden />)}
            </div>
          )}
        </div>

        <div className="p-5 sm:p-8 lg:p-12 grid gap-7 content-start lg:sticky lg:top-16 lg:self-start">
          <div className="grid gap-4">
            {product.featured && <p className="label text-[11px] text-[var(--accent)]">{t('Featured')}</p>}
            <h1 className="text-4xl sm:text-5xl font-extrabold uppercase tracking-tightest leading-[0.9] [overflow-wrap:anywhere]">{product.name}</h1>
            <div className="flex items-baseline gap-3 flex-wrap">
              <span className="text-3xl font-extrabold tracking-tight tabular-nums">{naira(u.kobo)}</span>
              {u.wholesale && <s className="font-tech text-sm opacity-50 tabular-nums">{naira(v.retail_price_kobo)}</s>}
              {u.wholesale && <span className="bg-[var(--accent)] text-white font-tech text-[10px] uppercase px-2 py-1">{t('Wholesale price')}</span>}
            </div>
            {wholesaleOnly ? (
              <p className="border-2 border-black bg-black text-white px-4 py-3 font-tech text-[11px] uppercase leading-relaxed">
                {t('Wholesale only · minimum {n} pieces of this product. Mix colours and sizes: for example 4 + 6 + 2 = 12.', { n: product.moq })}
              </p>
            ) : !v.you_are_wholesaler && v.wholesale_price_kobo !== null && design.showWholesaleHint && (
              <p className="border-2 border-black px-4 py-3 font-tech text-[11px] uppercase leading-relaxed">
                {t('{price} each from {n} pieces, any mix of colours and sizes (for example 4 + 6 + 2 = 12)', { price: naira(v.wholesale_price_kobo), n: product.moq })}
              </p>
            )}
          </div>

          {product.variants.length > 1 && (
            <div className="grid gap-3">
              <p className="label text-[11px]">{t('Colour')}{v.label && <> · <b>{v.label}</b></>}</p>
              {product.variants.some((x) => x.label) ? (
                // Named colours: equal chips in a tidy grid.
                <div className="grid grid-cols-2 sm:grid-cols-3 gap-2" role="radiogroup" aria-label="Colour">
                  {product.variants.map((x, i) => (
                    <button key={x.variant_id} role="radio" aria-checked={pick === i} onClick={() => setPick(i)} title={x.label}
                      className={`flex items-center gap-2.5 border-2 border-black p-1.5 pr-3 h-12 min-w-0 text-left font-tech text-[11px] uppercase ${pick === i ? 'bg-black text-white' : 'hover:bg-black/5'} ${x.available === 0 ? 'opacity-40' : ''}`}>
                      <span className={`w-8 h-8 shrink-0 border-2 ${pick === i ? 'border-white' : 'border-black'}`} style={{ background: x.swatch_hex ?? '#BDBDBD' }} />
                      <span className="truncate">{x.label || `${i + 1}`}{x.available === 0 ? ` · ${t('sold out')}` : ''}</span>
                    </button>
                  ))}
                </div>
              ) : (
                // Unnamed colours: even squares.
                <div className="flex flex-wrap gap-2" role="radiogroup" aria-label="Colour">
                  {product.variants.map((x, i) => (
                    <button key={x.variant_id} role="radio" aria-checked={pick === i} onClick={() => setPick(i)} aria-label={`Colour ${i + 1}${x.available === 0 ? ', sold out' : ''}`}
                      className={`w-12 h-12 border-2 border-black p-1 ${pick === i ? 'bg-black' : 'hover:bg-black/10'} ${x.available === 0 ? 'opacity-40' : ''}`}>
                      <span className="block w-full h-full border-2 border-black" style={{ background: x.swatch_hex ?? '#BDBDBD' }} />
                    </button>
                  ))}
                </div>
              )}
            </div>
          )}

          <div className="grid gap-3">
            <div className="flex items-center gap-4">
              <Qty value={qty} max={Math.max(0, v.available - inCart)} onChange={(n) => setQ(Math.max(1, n))} />
              <span className={`font-tech text-[11px] uppercase ${!soldOut && v.available <= 5 ? 'text-[var(--accent)]' : 'opacity-60'}`}>
                {soldOut ? t('Sold out') : product.digital ? t('Digital · instant download after payment') : v.available <= 10 ? t('Only {n} left', { n: v.available }) : design.showStock ? t('{n} in stock', { n: v.available }) : t('In stock')}
              </span>
            </div>
            <button onClick={add} disabled={soldOut || full} className="hidden lg:flex bg-[var(--accent)] text-white h-14 items-center justify-center font-bold uppercase hover:bg-black disabled:opacity-40">{cta}</button>
            {!wholesaler && <Link to={`${base}/wholesale`} className="font-tech text-[10px] uppercase underline opacity-70 hover:opacity-100">{t('Buying to resell? Get wholesale prices on every order')}</Link>}
          </div>

          {product.description && (
            <div className="grid gap-2 border-t-2 border-black pt-6">
              <p className="label text-[11px]">{t('Details')}</p>
              <p className="leading-relaxed whitespace-pre-line opacity-85">{product.description}</p>
            </div>
          )}

          <ul className="grid sm:grid-cols-3 gap-0.5 bg-black border-2 border-black font-tech text-[10px] uppercase">
            <li className="bg-concrete p-3 flex gap-2"><ShieldCheck className="w-4 h-4 shrink-0" /> {t(head?.pays_online === false ? 'Order on WhatsApp, pay the store' : 'Secure card or transfer')}</li>
            <li className="bg-concrete p-3 flex gap-2"><Truck className="w-4 h-4 shrink-0" /> {t(product.digital ? 'Download link the moment you pay' : 'Tracked delivery, all Nigeria')}</li>
            <li className="bg-concrete p-3 flex gap-2">{wholesaler ? <><BadgeCheck className="w-4 h-4 shrink-0 text-[var(--accent)]" /> {t('Your wholesale price')}</> : <><Check className="w-4 h-4 shrink-0" /> {t('Refund if it sells out')}</>}</li>
          </ul>
          <p className="font-tech text-[10px] uppercase opacity-70 -mt-4"><Link to={`${base}/policies#shipping`} className="underline">{t('Shipping')}</Link> · <Link to={`${base}/policies#returns`} className="underline">{t('Returns & refunds')}</Link></p>
        </div>
      </section>

      {related.length > 0 && (
        <section className="border-beam-b">
          <h2 className="px-4 lg:px-6 py-4 border-beam-b text-2xl font-extrabold uppercase tracking-tight">{t('You may also like')}</h2>
          <div className="grid grid-cols-2 lg:grid-cols-4 border-l-2 border-black -mb-0.5">
            {related.map((p) => <ProductTile key={p.id} product={p} design={design} href={`${base}/p/${p.id}`} inCart={cart} qtyInCart={productQty(p.id)} onQty={setQty} />)}
          </div>
        </section>
      )}

      {/* Phones: price and the button stay in reach while scrolling. */}
      <div className="pp-sticky lg:hidden fixed inset-x-0 bottom-0 z-40 bg-concrete border-beam-t flex items-stretch pb-[env(safe-area-inset-bottom,0px)]">
        <div className="px-4 py-2 flex flex-col justify-center min-w-0">
          <span className="font-extrabold tabular-nums text-lg leading-none">{naira(u.kobo * qty)}</span>
          <span className="font-tech text-[10px] uppercase opacity-60 truncate">{qty} × {v.label || product.name}</span>
        </div>
        <button onClick={add} disabled={soldOut || full} className="flex-1 bg-[var(--accent)] text-white h-16 font-bold uppercase text-sm px-4 hover:bg-black disabled:opacity-40">
          {soldOut ? t('Sold out') : full ? t('All in cart') : inCart > 0 ? t('Add more') : t('Add to cart')}
        </button>
      </div>
    </div>
  );
}
