import { useEffect, useMemo, useState } from 'react';
import { Link, useParams, useSearchParams } from 'react-router-dom';
import { ArrowLeft, BadgeCheck, Check, Copy, MessageCircle, ShieldCheck, Truck } from 'lucide-react';
import { naira } from '../../lib/money';
import { unitPrice } from '../../components/StoreCard';
import { useStore } from './context';
import ProductTile from './ProductTile';
import { Qty } from './StoreLayout';

/** One product, full size: photos, colours, price, wholesale rule, add to cart. */
export default function ProductPage() {
  const { productId } = useParams();
  const { products, base, design, head, cart, setQty, setCartOpen, productQty, wholesaler } = useStore();
  const product = products.find((p) => p.id === productId);
  const [pick, setPick] = useState(0);
  const [qty, setQ] = useState(1);
  const [copied, setCopied] = useState(false);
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
      <div className="max-w-7xl mx-auto px-4 sm:px-6 py-24 text-center grid gap-4">
        <h1 className="text-2xl font-bold">This product is no longer available</h1>
        <Link to={`${base}/`} className="justify-self-center underline">Back to the shop</Link>
      </div>
    );
  }
  const v = product.variants[Math.min(pick, product.variants.length - 1)];
  const inCart = cart[v.variant_id] ?? 0;
  // Pricing counts every colour of this product already in the cart.
  const u = unitPrice(v, productQty(product.id) - inCart + qty, product.moq);
  const images = [...new Set(product.variants.map((x) => x.image_url).filter(Boolean) as string[])];
  const url = `${window.location.origin}${base}/p/${product.id}`;
  const add = () => { setQty(v.variant_id, inCart + qty, v.available); setCartOpen(true); };

  return (
    <>
      <div className="max-w-7xl mx-auto px-4 sm:px-6 pt-6">
        <Link to={`${base}/`} className="text-sm text-neutral-500 hover:text-neutral-900 inline-flex items-center gap-1.5"><ArrowLeft className="w-4 h-4" /> All products</Link>
      </div>
      <div className="max-w-7xl mx-auto px-4 sm:px-6 py-8 grid lg:grid-cols-[1.15fr_1fr] gap-10 lg:gap-16">
        <div className="grid gap-3 content-start">
          <div className="relative aspect-square bg-neutral-100 overflow-hidden transition-colors duration-300" style={{ backgroundColor: v.image_url ? undefined : v.swatch_hex ?? undefined }}>
            {v.image_url && <img key={v.image_url} src={v.image_url} alt={`${product.name}, ${v.label}`} className="absolute inset-0 w-full h-full object-contain p-[5%] fade-in" />}
            <span className="absolute inset-x-0 bottom-0 h-1.5 transition-colors duration-300" style={{ background: v.swatch_hex ?? 'transparent' }} aria-hidden />
          </div>
          {images.length > 1 && (
            <div className="grid grid-cols-5 gap-3">
              {images.map((src) => {
                const i = product.variants.findIndex((x) => x.image_url === src);
                return (
                  <button key={src} onClick={() => setPick(i)} className={`aspect-square bg-neutral-100 overflow-hidden ${v.image_url === src ? 'ring-2 ring-neutral-900' : 'opacity-75 hover:opacity-100'}`} aria-label={product.variants[i]?.label}>
                    <img src={src} alt="" className="w-full h-full object-contain p-1.5" />
                  </button>
                );
              })}
            </div>
          )}
        </div>

        <div className="grid gap-6 content-start lg:sticky lg:top-28 lg:self-start">
          <div className="grid gap-3">
            <h1 className="text-3xl sm:text-4xl font-bold tracking-tight leading-tight">{product.name}</h1>
            <div className="flex items-baseline gap-3">
              <span className="text-2xl font-semibold tabular-nums">{naira(u.kobo)}</span>
              {u.wholesale && <span className="text-neutral-400 line-through tabular-nums">{naira(v.retail_price_kobo)}</span>}
              {u.wholesale && <span className="text-xs font-semibold text-[var(--accent)] uppercase tracking-wide">Wholesale price</span>}
            </div>
            {!v.you_are_wholesaler && v.wholesale_price_kobo !== null && design.showWholesaleHint && (
              <p className="text-sm text-neutral-600">{naira(v.wholesale_price_kobo)} each when you buy {product.moq} or more, any mix of colours.</p>
            )}
          </div>

          {product.variants.length > 1 && (
            <div className="grid gap-3">
              <p className="text-sm"><span className="text-neutral-500">Colour:</span> <b className="font-semibold">{v.label}</b></p>
              <div className="flex flex-wrap gap-2.5" role="radiogroup" aria-label="Colour">
                {product.variants.map((x, i) => (
                  <button key={x.variant_id} role="radio" aria-checked={pick === i} onClick={() => setPick(i)} title={x.label}
                    className={`relative flex items-center gap-2 border pl-1.5 pr-3 py-1.5 text-sm ${pick === i ? 'border-neutral-900' : 'border-neutral-300 hover:border-neutral-500'} ${x.available === 0 ? 'opacity-40' : ''}`}>
                    <span className="w-6 h-6 rounded-full border border-black/15" style={{ background: x.swatch_hex ?? '#ddd' }} />
                    {x.label}{x.available === 0 && <span className="text-xs text-neutral-500"> · sold out</span>}
                  </button>
                ))}
              </div>
            </div>
          )}

          <div className="grid gap-3">
            <div className="flex flex-wrap items-center gap-3">
              <Qty value={qty} max={Math.max(0, v.available - inCart)} onChange={(n) => setQ(Math.max(1, n))} />
              {design.showStock && <span className="text-sm text-neutral-500">{v.available === 0 ? 'Sold out' : v.available <= 10 ? `Only ${v.available} left` : 'In stock'}</span>}
            </div>
            <button onClick={add} disabled={v.available === 0 || inCart >= v.available}
              className="bg-[var(--accent)] text-white py-4 text-sm font-semibold tracking-wide hover:brightness-110 disabled:opacity-40">
              {v.available === 0 ? 'Sold out' : inCart > 0 ? `Add ${qty} more · ${inCart} in cart` : `Add to cart · ${naira(u.kobo * qty)}`}
            </button>
            {!wholesaler && <Link to={`${base}/wholesale`} className="text-sm text-center underline underline-offset-4 text-neutral-600">Buying to resell? Get wholesale prices on every order</Link>}
          </div>

          {product.description && <p className="text-neutral-600 leading-relaxed whitespace-pre-line">{product.description}</p>}

          <ul className="grid gap-3 text-sm border-t border-neutral-200 pt-6">
            <li className="flex gap-3"><ShieldCheck className="w-5 h-5 text-neutral-400 shrink-0" /> Pay securely by card or bank transfer</li>
            <li className="flex gap-3"><Truck className="w-5 h-5 text-neutral-400 shrink-0" /> Delivery anywhere in Nigeria, tracked to your door</li>
            {wholesaler && <li className="flex gap-3 text-[var(--accent)]"><BadgeCheck className="w-5 h-5 shrink-0" /> You get wholesale prices at any quantity</li>}
          </ul>
          <div className="flex gap-4 text-sm">
            <button onClick={async () => { try { await navigator.clipboard.writeText(url); setCopied(true); setTimeout(() => setCopied(false), 1500); } catch { /* manual */ } }} className="flex items-center gap-1.5 text-neutral-600 hover:text-neutral-900">
              {copied ? <Check className="w-4 h-4" /> : <Copy className="w-4 h-4" />} {copied ? 'Link copied' : 'Copy link'}
            </button>
            <a href={`https://wa.me/?text=${encodeURIComponent(`${product.name} · ${naira(v.retail_price_kobo)} at ${head?.name}: ${url}`)}`} target="_blank" rel="noreferrer" className="flex items-center gap-1.5 text-neutral-600 hover:text-neutral-900"><MessageCircle className="w-4 h-4" /> Share</a>
          </div>
        </div>
      </div>

      {related.length > 0 && (
        <section className="max-w-7xl mx-auto px-4 sm:px-6 pt-10">
          <h2 className="text-2xl font-bold tracking-tight mb-8">You may also like</h2>
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-x-4 sm:gap-x-6 gap-y-10">
            {related.map((p) => <ProductTile key={p.id} product={p} design={design} href={`${base}/p/${p.id}`} inCart={cart} qtyInCart={productQty(p.id)} onQty={setQty} />)}
          </div>
        </section>
      )}
    </>
  );
}
