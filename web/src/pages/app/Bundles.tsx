import { useCallback, useEffect, useMemo, useState } from 'react';
import { ImagePlus, Minus, Package, Plus, Search, Trash2 } from 'lucide-react';
import { supabase } from '../../lib/supabase';
import { useMerchant } from '../../lib/merchant';
import { naira, parseNaira } from '../../lib/money';
import { friendlyError } from '../../lib/auth';
import { PageHead } from './AppLayout';
import { useProducts } from './data';
import { photoUrl, uploadPhoto } from './ProductForm';

// Bundles: a set of the store's own items sold together at one price. The
// pieces still leave stock one by one, so counts stay right; the buyer pays
// the bundle price (the database works out the saving).

type BundleRow = {
  id: string; name: string; description: string | null; price_kobo: number; image_path: string | null; is_active: boolean;
  bundle_items: { variant_id: string; quantity: number }[];
};
type Pick = Record<string, number>; // variant id -> pieces in the bundle

export default function Bundles() {
  const { current } = useMerchant();
  const products = useProducts(current?.id);
  const [list, setList] = useState<BundleRow[] | null>(null);
  const [editing, setEditing] = useState<BundleRow | 'new' | null>(null);
  const [note, setNote] = useState<string | null>(null);
  const load = useCallback(async () => {
    if (!current || !supabase) return;
    const { data } = await supabase.from('bundles').select('id, name, description, price_kobo, image_path, is_active, bundle_items(variant_id, quantity)')
      .eq('merchant_id', current.id).order('sort_order').order('created_at');
    setList((data ?? []) as BundleRow[]);
  }, [current]);
  useEffect(() => { load(); }, [load]);
  const variants = useMemo(() => new Map((products.data ?? []).flatMap((p) => p.product_variants.map((v) => [v.id, { ...v, product: p.name }] as const))), [products.data]);
  if (!current) return null;
  const worth = (items: { variant_id: string; quantity: number }[]) => items.reduce((s, i) => s + (variants.get(i.variant_id)?.retail_price_kobo ?? 0) * i.quantity, 0);
  const canMake = (items: { variant_id: string; quantity: number }[]) => Math.min(...items.map((i) => {
    const v = variants.get(i.variant_id);
    return v ? Math.floor(Math.max(v.stock_on_hand - v.stock_reserved, 0) / i.quantity) : 0;
  }));

  return (
    <>
      <PageHead title="Bundles" sub="Sell a set of your items at one price, like “Starter set: 2 necklaces + 1 bracelet”. Buyers add it in one tap; stock comes off each piece.">
        {!editing && <button onClick={() => setEditing('new')} className="btn btn-accent"><Plus className="w-4 h-4" /> New bundle</button>}
      </PageHead>
      <div className="p-5 lg:p-8 grid gap-6 max-w-5xl">
        {current.plan !== 'pro' && !current.enterprise && <p className="text-sm opacity-75">Free has 1 bundle on sale at a time. <a href="/app/grow#upgrade" className="underline">Pro</a> has no limit.</p>}
        {note && <p role="alert" className="bg-signal text-white px-4 py-3 text-sm">{note}</p>}
        {editing && <BundleForm key={editing === 'new' ? 'new' : editing.id} merchantId={current.id} start={editing === 'new' ? null : editing}
          products={products.data ?? []} onDone={() => { setEditing(null); load(); products.reload(); }} onCancel={() => setEditing(null)} />}
        {list?.length === 0 && !editing && (
          <div className="border-beam bg-paper p-6 grid gap-3 justify-items-start">
            <Package className="w-8 h-8 text-signal" />
            <p className="font-extrabold uppercase">No bundles yet</p>
            <p className="opacity-70 max-w-[60ch]">Bundles sell more pieces per order: pair a best seller with something slow-moving, or make gift sets and starter packs.</p>
            <button onClick={() => setEditing('new')} className="btn btn-accent"><Plus className="w-4 h-4" /> Make your first bundle</button>
          </div>
        )}
        {!!list?.length && (
          <ul className="grid gap-0.5 bg-ink border-beam">
            {list.map((b) => {
              const value = worth(b.bundle_items);
              const n = b.bundle_items.length ? canMake(b.bundle_items) : 0;
              return (
                <li key={b.id} className="bg-concrete p-4 grid sm:grid-cols-[64px_1fr_auto] gap-4 items-center">
                  <span className="w-16 h-16 border-2 border-ink bg-paper grid place-items-center overflow-hidden">
                    {b.image_path ? <img src={photoUrl(b.image_path) ?? ''} alt="" className="w-full h-full object-cover" /> : <Package className="w-6 h-6 opacity-40" />}
                  </span>
                  <div className="min-w-0">
                    <p className="font-extrabold uppercase">{b.name} {!b.is_active && <span className="font-tech text-[10px] border-2 border-ink px-1.5 ml-1 align-middle">off</span>}</p>
                    <p className="text-sm opacity-75 truncate">{b.bundle_items.map((i) => `${i.quantity} × ${variants.get(i.variant_id)?.product ?? 'removed item'}${variants.get(i.variant_id)?.label ? ` (${variants.get(i.variant_id)!.label})` : ''}`).join(', ')}</p>
                    <p className="font-tech text-[10px] uppercase opacity-70">{naira(b.price_kobo)}{value > b.price_kobo ? ` · buyers save ${naira(value - b.price_kobo)}` : ''} · {n} can be made from stock</p>
                  </div>
                  <div className="flex gap-2">
                    <button onClick={() => setEditing(b)} className="btn">Edit</button>
                    <button onClick={async () => { const r = await supabase!.from('bundles').update({ is_active: !b.is_active }).eq('id', b.id); setNote(r.error ? friendlyError(r.error.message) : null); load(); }} className="btn">{b.is_active ? 'Switch off' : 'Switch on'}</button>
                  </div>
                </li>
              );
            })}
          </ul>
        )}
      </div>
    </>
  );
}

type ProductData = { id: string; name: string; is_active: boolean; product_variants: { id: string; label: string; retail_price_kobo: number; stock_on_hand: number; stock_reserved: number; image_path: string | null }[] };

function BundleForm({ merchantId, start, products, onDone, onCancel }: {
  merchantId: string; start: BundleRow | null; products: ProductData[]; onDone: () => void; onCancel: () => void;
}) {
  const [name, setName] = useState(start?.name ?? '');
  const [price, setPrice] = useState(start ? String(start.price_kobo / 100) : '');
  const [description, setDescription] = useState(start?.description ?? '');
  const [image, setImage] = useState<string | null>(start?.image_path ?? null);
  const [pick, setPick] = useState<Pick>(() => Object.fromEntries((start?.bundle_items ?? []).map((i) => [i.variant_id, i.quantity])));
  const [hide, setHide] = useState(false);
  const [q, setQ] = useState('');
  const [busy, setBusy] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const all = products.flatMap((p) => p.product_variants.map((v) => ({ ...v, product: p.name, productId: p.id })));
  const shown = all.filter((v) => !q || `${v.product} ${v.label}`.toLowerCase().includes(q.toLowerCase())).slice(0, 40);
  const chosen = all.filter((v) => pick[v.id]);
  const value = chosen.reduce((s, v) => s + v.retail_price_kobo * pick[v.id], 0);
  const kobo = parseNaira(price);
  const set = (id: string, n: number) => setPick((p) => { const x = { ...p }; if (n > 0) x[id] = Math.min(n, 1000); else delete x[id]; return x; });

  async function save() {
    if (!supabase) return;
    if (name.trim().length < 2) return setErr('Give the bundle a name.');
    if (!chosen.length) return setErr('Add at least one item to the bundle.');
    if (!kobo || kobo < 100) return setErr('Enter the bundle price.');
    setBusy('Saving…'); setErr(null);
    const row = { merchant_id: merchantId, name: name.trim(), description: description.trim() || null, price_kobo: kobo, image_path: image };
    const res = start
      ? await supabase.from('bundles').update(row).eq('id', start.id).select('id').single()
      : await supabase.from('bundles').insert(row).select('id').single();
    if (res.error || !res.data) { setBusy(null); return setErr(res.error ? friendlyError(res.error.message) : 'That did not save. Try again.'); }
    const id = (res.data as { id: string }).id;
    await supabase.from('bundle_items').delete().eq('bundle_id', id);
    const { error } = await supabase.from('bundle_items').insert(chosen.map((v) => ({ bundle_id: id, merchant_id: merchantId, variant_id: v.id, quantity: pick[v.id] })));
    if (error) { setBusy(null); return setErr('The items did not save. Try again.'); }
    // "Sell only in bundles": the items leave the shop; the bundle keeps selling them.
    if (hide) await supabase.from('products').update({ is_active: false }).in('id', [...new Set(chosen.map((v) => v.productId))]);
    setBusy(null); onDone();
  }

  async function remove() {
    if (!supabase || !start || !window.confirm(`Delete the bundle “${start.name}”? Past orders keep their items.`)) return;
    setBusy('Deleting…');
    await supabase.from('bundles').delete().eq('id', start.id);
    setBusy(null); onDone();
  }

  return (
    <section className="border-beam bg-paper p-5 grid gap-5" aria-label={start ? 'Edit bundle' : 'New bundle'}>
      <h2 className="font-extrabold uppercase text-lg">{start ? 'Edit bundle' : 'New bundle'}</h2>
      <div className="grid sm:grid-cols-[96px_1fr] gap-4 items-start">
        <label className="w-24 h-24 border-2 border-ink bg-concrete grid place-items-center overflow-hidden cursor-pointer" title="Bundle photo (optional)">
          {image ? <img src={photoUrl(image) ?? ''} alt="" className="w-full h-full object-cover" /> : <ImagePlus className="w-6 h-6 opacity-50" />}
          <input type="file" accept="image/*" className="sr-only" onChange={async (e) => {
            const f = e.target.files?.[0]; if (!f) return;
            setBusy('Uploading…'); try { setImage(await uploadPhoto(merchantId, f)); } catch { setErr('That photo did not upload.'); } setBusy(null);
          }} />
        </label>
        <div className="grid sm:grid-cols-[1fr_180px] gap-3">
          <label className="grid gap-1"><span className="label text-[10px]">Bundle name</span><input value={name} onChange={(e) => setName(e.target.value)} maxLength={120} placeholder="Starter set" className="field" /></label>
          <label className="grid gap-1"><span className="label text-[10px]">Bundle price ₦</span><input inputMode="decimal" value={price} onChange={(e) => setPrice(e.target.value)} placeholder="12000" className="field" /></label>
          <label className="grid gap-1 sm:col-span-2"><span className="label text-[10px]">Short description (optional)</span><input value={description} onChange={(e) => setDescription(e.target.value)} maxLength={300} placeholder="Our best sellers together" className="field" /></label>
        </div>
      </div>

      <div className="grid gap-2">
        <span className="label text-[10px]">What is inside</span>
        {chosen.length > 0 ? (
          <ul className="grid gap-0.5 bg-ink border-2 border-ink">
            {chosen.map((v) => (
              <li key={v.id} className="bg-concrete px-3 py-2 flex items-center gap-3">
                <span className="flex-1 min-w-0 text-sm truncate"><b>{v.product}</b>{v.label ? ` · ${v.label}` : ''} <span className="opacity-60">({naira(v.retail_price_kobo)} each)</span></span>
                <button type="button" onClick={() => set(v.id, pick[v.id] - 1)} className="w-8 h-8 border-2 border-ink grid place-items-center" aria-label={`One less ${v.product}`}><Minus className="w-3.5 h-3.5" /></button>
                <span className="w-8 text-center tabular-nums font-bold">{pick[v.id]}</span>
                <button type="button" onClick={() => set(v.id, pick[v.id] + 1)} className="w-8 h-8 border-2 border-ink grid place-items-center" aria-label={`One more ${v.product}`}><Plus className="w-3.5 h-3.5" /></button>
              </li>
            ))}
          </ul>
        ) : <p className="muted">Pick items below.</p>}
        {chosen.length > 0 && (
          <p className="font-tech text-[11px] uppercase">
            Worth {naira(value)}{kobo ? (kobo < value ? ` · buyers save ${naira(value - kobo)}` : kobo > value ? ' · the bundle costs more than the items alone' : '') : ''}
          </p>
        )}
      </div>

      <div className="grid gap-2">
        <label className="relative max-w-md">
          <Search className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 opacity-50" aria-hidden />
          <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Find an item to add" className="field pl-9" aria-label="Find an item" />
        </label>
        <ul className="grid sm:grid-cols-2 gap-1.5 max-h-72 overflow-y-auto">
          {shown.map((v) => (
            <li key={v.id}>
              <button type="button" onClick={() => set(v.id, (pick[v.id] ?? 0) + 1)}
                className={`w-full text-left px-3 py-2 border-2 border-ink flex items-center justify-between gap-2 text-sm ${pick[v.id] ? 'bg-ink text-concrete' : 'hover:bg-concrete'}`}>
                <span className="min-w-0 truncate">{v.product}{v.label ? ` · ${v.label}` : ''}</span>
                <span className="shrink-0 flex items-center gap-1 font-tech text-[10px]"><Plus className="w-3 h-3" />{pick[v.id] ? pick[v.id] : ''}</span>
              </button>
            </li>
          ))}
        </ul>
      </div>

      <label className="flex items-start gap-3 cursor-pointer">
        <input type="checkbox" checked={hide} onChange={(e) => setHide(e.target.checked)} className="mt-1 w-4 h-4 accent-[#FF3300]" />
        <span className="text-sm"><b>Sell these items only in this bundle.</b> They leave your shop list; buyers get them in the bundle. You can show them again any time in Products.</span>
      </label>
      {err && <p role="alert" className="text-sm text-signal font-bold">{err}</p>}
      <div className="flex flex-wrap gap-2">
        <button disabled={!!busy} onClick={save} className="btn btn-accent">{busy ?? (start ? 'Save bundle' : 'Create bundle')}</button>
        <button disabled={!!busy} onClick={onCancel} className="btn">Cancel</button>
        {start && <button disabled={!!busy} onClick={remove} className="btn ml-auto"><Trash2 className="w-4 h-4" /> Delete</button>}
      </div>
    </section>
  );
}
