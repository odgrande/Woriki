import { naira } from '../lib/money';
import QR from './QR';

export type ReceiptData = {
  reference: string; merchant: string; merchant_logo?: string | null; subtotal_kobo: number;
  items: { name: string; label: string; quantity: number; unit_price_kobo: number; price_tier?: string; image_path?: string | null; digital?: boolean; download_url?: string | null; bundle_id?: string | null }[];
  /** Bundles as sold; their pieces carry the bundle_id. */
  bundles?: { bundle_id: string | null; name: string; price_kobo: number; quantity: number }[];
  events?: { status: string; at: string; courier?: string | null; waybill_number?: string | null }[];
  tracking_token?: string; created_at?: string;
  customer?: { name: string; phone?: string | null } | null;
  delivery?: { method?: string; address?: string; city?: string; state?: string; pickup?: string; note?: string } | null;
};
export type PaperFormat = 'a4' | '80mm' | '58mm';

/**
 * A receipt or packing slip. A4 for a desk printer or PDF; 80 mm and 58 mm
 * for thermal POS printers (the paper width most Nigerian shop printers use).
 */
export default function Receipt({ data, format, kind = 'receipt' }: { data: ReceiptData; format: PaperFormat; kind?: 'receipt' | 'packing' }) {
  const thermal = format !== 'a4';
  const paid = data.events?.find((e) => e.status === 'paid')?.at ?? data.created_at;
  const waybill = [...(data.events ?? [])].reverse().find((e) => e.waybill_number);
  const track = data.tracking_token ? `${window.location.origin}/t/${data.tracking_token}` : null;
  const width = format === '58mm' ? '58mm' : format === '80mm' ? '80mm' : '190mm';
  const addr = data.delivery?.method === 'pickup' ? `Pickup: ${data.delivery.pickup ?? data.merchant}`
    : [data.delivery?.address, data.delivery?.city, data.delivery?.state].filter(Boolean).join(', ');

  return (
    <article className="bg-white text-black mx-auto break-after-page" style={{ width, fontFamily: thermal ? 'ui-monospace, Menlo, monospace' : 'Inter, Arial, sans-serif', fontSize: format === '58mm' ? 10 : thermal ? 11 : 13, padding: thermal ? '3mm 2mm' : '12mm' }}>
      <style>{`@page { size: ${thermal ? `${width} auto` : 'A4'}; margin: ${thermal ? '0' : '10mm'}; }`}</style>
      <header style={{ textAlign: thermal ? 'center' : 'left', display: thermal ? 'block' : 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: 16, borderBottom: '1px dashed #000', paddingBottom: 8, marginBottom: 8 }}>
        <div>
          <div style={{ fontWeight: 800, fontSize: thermal ? '1.3em' : '1.6em', letterSpacing: '-0.01em' }}>{data.merchant}</div>
          <div style={{ textTransform: 'uppercase', letterSpacing: '0.12em', fontSize: '0.8em', marginTop: 2 }}>{kind === 'packing' ? 'Packing slip' : 'Receipt'}</div>
        </div>
        <div style={{ textAlign: thermal ? 'center' : 'right', marginTop: thermal ? 6 : 0 }}>
          <div style={{ fontWeight: 700 }}>{data.reference}</div>
          {paid && <div>{new Date(paid).toLocaleString('en-NG', { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' })}</div>}
        </div>
      </header>
      {(data.customer || addr) && (
        <section style={{ marginBottom: 8 }}>
          {data.customer && <div><b>{kind === 'packing' ? 'Ship to' : 'Customer'}:</b> {data.customer.name}{kind === 'packing' && data.customer.phone ? ` · ${data.customer.phone}` : ''}</div>}
          {addr && <div>{addr}</div>}
          {kind === 'packing' && data.delivery?.note && <div>Note: {data.delivery.note}</div>}
          {waybill && <div>Courier: {waybill.courier ?? ''} · Waybill {waybill.waybill_number}</div>}
        </section>
      )}
      <table style={{ width: '100%', borderCollapse: 'collapse' }}>
        <thead>
          <tr style={{ borderBottom: '1px solid #000', textAlign: 'left' }}>
            {kind === 'packing' && <th style={{ width: '1.6em' }}>✓</th>}
            <th>Item</th><th style={{ textAlign: 'right' }}>Qty</th>{kind === 'receipt' && <th style={{ textAlign: 'right' }}>Amount</th>}
          </tr>
        </thead>
        <tbody>
          {kind === 'receipt' && (data.bundles ?? []).map((b, k) => (
            <tr key={`b${k}`} style={{ borderBottom: '1px dotted #999', verticalAlign: 'top' }}>
              <td style={{ padding: '3px 0' }}>{b.name} · bundle<br /><span style={{ opacity: 0.7 }}>{data.items.filter((i) => i.bundle_id && i.bundle_id === b.bundle_id).map((i) => `${Math.round(i.quantity / Math.max(b.quantity, 1))} × ${i.name}${i.label ? ` (${i.label})` : ''}`).join(', ')}</span></td>
              <td style={{ textAlign: 'right' }}>{b.quantity}</td>
              <td style={{ textAlign: 'right', whiteSpace: 'nowrap' }}>{naira(b.price_kobo * b.quantity)}</td>
            </tr>
          ))}
          {data.items.filter((i) => kind !== 'receipt' || !i.bundle_id || !(data.bundles ?? []).some((b) => b.bundle_id === i.bundle_id)).map((i, k) => (
            <tr key={k} style={{ borderBottom: '1px dotted #999', verticalAlign: 'top' }}>
              {kind === 'packing' && <td>☐</td>}
              <td style={{ padding: '3px 0' }}>{i.name}<br /><span style={{ opacity: 0.7 }}>{i.label}{i.price_tier === 'wholesale' ? ' · wholesale' : ''}{kind === 'receipt' && !thermal ? ` · ${naira(i.unit_price_kobo)} each` : ''}</span></td>
              <td style={{ textAlign: 'right' }}>{i.quantity}</td>
              {kind === 'receipt' && <td style={{ textAlign: 'right', whiteSpace: 'nowrap' }}>{naira(i.unit_price_kobo * i.quantity)}</td>}
            </tr>
          ))}
        </tbody>
      </table>
      {kind === 'receipt' && !(data.bundles ?? []).length && data.items.reduce((t, i) => t + i.unit_price_kobo * i.quantity, 0) > data.subtotal_kobo && (
        <div style={{ display: 'flex', justifyContent: 'space-between', marginTop: 6 }}>
          <span>Bundle saving</span><span>−{naira(data.items.reduce((t, i) => t + i.unit_price_kobo * i.quantity, 0) - data.subtotal_kobo)}</span>
        </div>
      )}
      {kind === 'receipt' && (
        <div style={{ display: 'flex', justifyContent: 'space-between', fontWeight: 800, fontSize: '1.2em', borderTop: '2px solid #000', marginTop: 6, paddingTop: 6 }}>
          <span>TOTAL</span><span>{naira(data.subtotal_kobo)}</span>
        </div>
      )}
      {kind === 'receipt' && <div style={{ marginTop: 4 }}>Paid online · card or bank transfer</div>}
      {track && (
        <div style={{ display: 'flex', flexDirection: thermal ? 'column' : 'row', alignItems: 'center', gap: 10, marginTop: 12, textAlign: thermal ? 'center' : 'left' }}>
          <QR value={track} size={thermal ? 96 : 84} />
          <div>Scan to track this order<br /><span style={{ wordBreak: 'break-all', opacity: 0.7, fontSize: '0.85em' }}>{track}</span></div>
        </div>
      )}
      <footer style={{ textAlign: 'center', marginTop: 12, opacity: 0.7, fontSize: '0.85em' }}>Thank you for buying from {data.merchant}</footer>
    </article>
  );
}
