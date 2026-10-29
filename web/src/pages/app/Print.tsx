import { useEffect, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { ArrowLeft, Printer } from 'lucide-react';
import { supabase } from '../../lib/supabase';
import { useSession } from '../../lib/auth';
import { naira } from '../../lib/money';
import Receipt, { type PaperFormat, type ReceiptData } from '../../components/Receipt';
import QR from '../../components/QR';
import { photoUrl } from './ProductForm';
import { has } from '../../lib/plan';

/**
 * /app/print?orders=<id,id>&kind=receipt|packing&format=a4|80mm|58mm
 * /app/print?products=<id,id>&store=<slug>&kind=qr
 * Opens ready to print: a desk printer, a thermal POS printer, or Save as PDF.
 */
export default function PrintPage() {
  const session = useSession();
  const [sp, setSp] = useSearchParams();
  const kind = (['receipt', 'packing', 'qr'] as const).find((k) => k === sp.get('kind')) ?? 'receipt';
  const format = (['a4', '80mm', '58mm'] as const).find((f) => f === sp.get('format')) ?? 'a4';
  const ids = (sp.get(kind === 'qr' ? 'products' : 'orders') ?? '').split(',').filter((x) => /^[0-9a-f-]{36}$/.test(x)).slice(0, 200);
  const [docs, setDocs] = useState<ReceiptData[] | null>(null);
  const [cards, setCards] = useState<{ id: string; name: string; price: number; image: string | null }[] | null>(null);
  const store = sp.get('store') ?? '';

  useEffect(() => {
    if (!session || !supabase || ids.length === 0) return;
    if (kind === 'qr') {
      // Printable QR cards are a Pro feature.
      supabase.from('merchants').select('plan').eq('slug', store).maybeSingle().then(({ data: m }) => { if (!has(m?.plan, 'ad_images')) setCards([]); });
      supabase.from('products').select('id, name, product_variants(retail_price_kobo, image_path, is_active)').in('id', ids).then(({ data }) => {
        setCards(((data ?? []) as { id: string; name: string; product_variants: { retail_price_kobo: number; image_path: string | null; is_active: boolean }[] }[]).map((p) => {
          const vs = p.product_variants.filter((v) => v.is_active);
          return { id: p.id, name: p.name, price: Math.min(...vs.map((v) => v.retail_price_kobo)), image: photoUrl(vs.find((v) => v.image_path)?.image_path ?? null) };
        }));
      });
      return;
    }
    supabase.from('orders')
      .select('id, reference, tracking_token, subtotal_kobo, created_at, delivery, buyer_name, merchants(name, logo_path), customers(name, phone), order_items(quantity, unit_price_kobo, price_tier, bundle_id, product_variants(label, products(name))), order_bundles(bundle_id, name, price_kobo, quantity), order_events(status, created_at, courier, waybill_number)')
      .in('id', ids)
      .then(({ data }) => {
        type Row = { reference: string; tracking_token: string; subtotal_kobo: number; created_at: string; delivery: ReceiptData['delivery'];
          merchants: { name: string; logo_path: string | null }; customers: { name: string; phone: string }; buyer_name: string | null;
          order_items: { quantity: number; unit_price_kobo: number; price_tier: string; bundle_id: string | null; product_variants: { label: string; products: { name: string } } }[];
          order_bundles?: { bundle_id: string | null; name: string; price_kobo: number; quantity: number }[];
          order_events: { status: string; created_at: string; courier: string | null; waybill_number: string | null }[] };
        setDocs(((data ?? []) as unknown as Row[]).map((o) => ({
          reference: o.reference, tracking_token: o.tracking_token, subtotal_kobo: o.subtotal_kobo, created_at: o.created_at,
          merchant: o.merchants.name, merchant_logo: o.merchants.logo_path, customer: { ...o.customers, name: o.buyer_name || o.customers.name }, delivery: o.delivery,
          items: o.order_items.map((i) => ({ name: i.product_variants.products.name, label: i.product_variants.label, quantity: i.quantity, unit_price_kobo: i.unit_price_kobo, price_tier: i.price_tier, bundle_id: i.bundle_id })),
          bundles: (o.order_bundles ?? []).map((b) => ({ ...b, price_kobo: Number(b.price_kobo) })),
          events: o.order_events.map((e) => ({ status: e.status, at: e.created_at, courier: e.courier, waybill_number: e.waybill_number })),
        })));
      });
  }, [session, kind, sp.get('orders'), sp.get('products')]); // eslint-disable-line react-hooks/exhaustive-deps

  // Paper is drawn at its real size. On a phone the preview shrinks to fit the screen; printing and PDFs stay full size.
  const paperPx = kind === 'qr' || format === 'a4' ? 718 : format === '80mm' ? 302 : 219; // 190mm, 80mm, 58mm at 96dpi
  const [vw, setVw] = useState(() => window.innerWidth);
  useEffect(() => { const on = () => setVw(window.innerWidth); window.addEventListener('resize', on); return () => window.removeEventListener('resize', on); }, []);
  const fit = Math.min(1, (vw - 24) / paperPx);

  const set = (k: string, v: string) => { const n = new URLSearchParams(sp); n.set(k, v); setSp(n, { replace: true }); };
  if (session === undefined) return null;
  if (!session) return <p className="p-8">Sign in to print. <Link to="/login?next=/app" className="underline">Sign in</Link></p>;

  return (
    <div className="min-h-screen bg-neutral-200">
      <div className="no-print sticky top-0 z-10 bg-white border-b border-neutral-300 px-4 py-3 flex flex-wrap items-center gap-3">
        <Link to={kind === 'qr' ? '/app/products' : '/app/orders'} className="flex items-center gap-1 text-sm"><ArrowLeft className="w-4 h-4" /> Back</Link>
        {kind !== 'qr' && (
          <select value={kind} onChange={(e) => set('kind', e.target.value)} className="border border-neutral-300 px-2 py-1.5 text-sm" aria-label="Document">
            <option value="receipt">Receipts</option><option value="packing">Packing slips</option>
          </select>
        )}
        {kind !== 'qr' && (
          <div className="flex border border-neutral-300 text-sm" role="group" aria-label="Paper">
            {(['a4', '80mm', '58mm'] as PaperFormat[]).map((f) => <button key={f} onClick={() => set('format', f)} className={`px-3 py-1.5 ${format === f ? 'bg-neutral-900 text-white' : ''}`}>{f === 'a4' ? 'A4 / PDF' : `${f} POS`}</button>)}
          </div>
        )}
        <span className="text-sm text-neutral-500">{kind === 'qr' ? `${cards?.length ?? 0} product cards` : `${docs?.length ?? 0} document${docs?.length === 1 ? '' : 's'}`}</span>
        <button onClick={() => window.print()} className="ml-auto bg-[#FF3300] text-white px-5 py-2 text-sm font-semibold flex items-center gap-2"><Printer className="w-4 h-4" /> Print or save PDF</button>
      </div>
      <div className="print-doc py-6 grid gap-6 justify-items-center" style={fit < 1 ? { zoom: fit } : undefined}>
        {kind === 'qr'
          ? (
            <div className="bg-white grid grid-cols-2 sm:grid-cols-3 gap-0 w-[190mm]">
              <style>{'@page { size: A4; margin: 8mm; }'}</style>
              {(cards ?? []).map((c) => {
                const url = `${window.location.origin}/s/${store}/p/${c.id}?add=1`;
                return (
                  <div key={c.id} className="border border-dashed border-neutral-400 p-4 grid justify-items-center gap-2 text-center break-inside-avoid" style={{ fontFamily: 'Inter, Arial' }}>
                    <QR value={url} size={120} />
                    <p className="font-bold leading-tight text-sm">{c.name}</p>
                    <p className="font-extrabold">{Number.isFinite(c.price) ? naira(c.price) : ''}</p>
                    <p className="text-[10px] text-neutral-500">Scan to buy · pay on your phone</p>
                  </div>
                );
              })}
            </div>
          )
          : (docs ?? []).map((d) => <div key={d.reference} className="bg-white shadow"><Receipt data={d} format={format} kind={kind} /></div>)}
        {kind !== 'qr' && docs?.length === 0 && <p>No orders to print.</p>}
      </div>
    </div>
  );
}
