// Shipbubble (shipbubble.com) helpers: one API in front of many Nigerian
// couriers (GIG, DHL, Kwik and others). Docs: https://docs.shipbubble.com
//   - Base URL https://api.shipbubble.com/v1, Bearer API key.
//   - Webhooks carry x-ship-signature = hex HMAC-SHA512(raw body, API key).
// No dependencies, so the same file runs in Deno and the Node tests.

export const SHIPBUBBLE_API = 'https://api.shipbubble.com/v1';

function hex(buf: ArrayBuffer): string {
  return [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, '0')).join('');
}
function same(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let d = 0;
  for (let i = 0; i < a.length; i++) d |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return d === 0;
}

/** True only when the webhook body was signed with this store's API key. */
export async function verifyShipbubbleSignature(rawBody: string, signature: string | null, apiKey: string): Promise<boolean> {
  if (!signature || !apiKey) return false;
  const enc = new TextEncoder();
  const key = await crypto.subtle.importKey('raw', enc.encode(apiKey), { name: 'HMAC', hash: 'SHA-512' }, false, ['sign']);
  const expected = hex(await crypto.subtle.sign('HMAC', key, enc.encode(rawBody)));
  return same(expected, signature.trim().toLowerCase());
}

type Place = { latitude?: unknown; longitude?: unknown; address?: unknown };
const point = (p: Place | null | undefined, label?: string) => {
  const lat = Number(p?.latitude), lng = Number(p?.longitude);
  return Number.isFinite(lat) && Number.isFinite(lng) && lat !== 0 ? { lat, lng, label: label ?? (typeof p?.address === 'string' ? p.address.split(',').slice(-3, -1).join(',').trim() || p.address : undefined) } : null;
};

export type CourierUpdate = {
  courierOrderId: string; status: string; note: string | null; courier: string | null; waybill: string | null;
  location: { lat: number; lng: number; label?: string; at?: string } | null; eta: string | null; trackingUrl: string | null;
  shipFrom: ReturnType<typeof point>; shipTo: ReturnType<typeof point>;
};

/** A Shipbubble webhook (or a label response) as the update Woriki applies. Null if it is not about a shipment. */
export function updateFromShipbubble(payload: Record<string, unknown>): CourierUpdate | null {
  const orderId = typeof payload.order_id === 'string' ? payload.order_id : null;
  if (!orderId) return null;
  const courier = (payload.courier ?? {}) as Record<string, unknown>;
  const events = Array.isArray(payload.events) ? (payload.events as Record<string, unknown>[]) : [];
  const last = events.at(-1);
  const lastPoint = last ? point(last as Place, typeof last.location === 'string' ? last.location : undefined) : null;
  const status = String(payload.status ?? (payload.event === 'shipment.cancelled' ? 'cancelled' : '')).toLowerCase();
  const tracking = typeof payload.tracking_url === 'string' && payload.tracking_url.startsWith('https://') ? payload.tracking_url : null;
  const eta = typeof payload.estimated_delivery_date === 'string' ? payload.estimated_delivery_date
    : typeof (payload as { delivery_eta?: unknown }).delivery_eta === 'string' ? String((payload as { delivery_eta?: unknown }).delivery_eta) : null;
  const note = last && typeof last.message === 'string' ? last.message
    : typeof payload.delay_reason === 'string' ? `Delayed: ${payload.delay_reason}` : null;
  return {
    courierOrderId: orderId,
    status,
    note,
    courier: typeof courier.name === 'string' ? courier.name : null,
    waybill: typeof courier.tracking_code === 'string' && courier.tracking_code ? courier.tracking_code : null,
    location: lastPoint ? { ...lastPoint, at: typeof last?.captured === 'string' ? last.captured : undefined } : null,
    eta,
    trackingUrl: tracking,
    shipFrom: point(payload.ship_from as Place),
    shipTo: point(payload.ship_to as Place),
  };
}

/** Shipbubble wants items with a weight in kg; we estimate small goods at 0.2 kg each unless told. */
export function packageItems(items: { name: string; quantity: number; unit_price_kobo: number }[], unitWeightKg = 0.2) {
  return items.map((i) => ({
    name: i.name.slice(0, 80), description: i.name.slice(0, 80),
    unit_weight: String(unitWeightKg), unit_amount: String(Math.round(i.unit_price_kobo / 100)), quantity: String(i.quantity),
  }));
}

/** Today in Lagos as yyyy-mm-dd (Shipbubble books after 6pm for the next day itself). */
export const lagosDate = (now = new Date()) => new Date(now.getTime() + 36e5).toISOString().slice(0, 10);
