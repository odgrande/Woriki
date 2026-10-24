import { guessWeight } from './weight.ts';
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
/** Used when a product has no weight set and its name gives no clue. */
export const DEFAULT_WEIGHT_KG = 1;
// A product saved without a weight: guessed from its name ("Rice 50kg", "earrings").
const weightOf = (i: { name: string; weight_kg?: number | null }, fallback: number) => (i.weight_kg && i.weight_kg > 0 ? i.weight_kg : i.name ? guessWeight(i.name).kg : fallback);

export function packageItems(items: { name: string; quantity: number; unit_price_kobo: number; weight_kg?: number | null }[], unitWeightKg = DEFAULT_WEIGHT_KG) {
  return items.map((i) => ({
    name: i.name.slice(0, 80), description: i.name.slice(0, 80),
    unit_weight: String(weightOf(i, unitWeightKg)), unit_amount: String(Math.round(i.unit_price_kobo / 100)), quantity: String(i.quantity),
  }));
}

/** The whole order in kg (products without a weight are guessed from their name). */
export const totalWeight = (items: { name?: string; quantity: number; weight_kg?: number | null }[], unitWeightKg = DEFAULT_WEIGHT_KG) =>
  items.reduce((t, i) => t + i.quantity * weightOf({ name: i.name ?? '', weight_kg: i.weight_kg }, unitWeightKg), 0);

/** A parcel size that fits the total weight, used when Shipbubble's own box list cannot be read. */
export function parcelFor(items: { name?: string; quantity: number; weight_kg?: number | null }[], unitWeightKg = DEFAULT_WEIGHT_KG) {
  const kg = totalWeight(items, unitWeightKg);
  if (kg <= 1) return { length: 20, width: 15, height: 10 };
  if (kg <= 5) return { length: 35, width: 25, height: 20 };
  if (kg <= 15) return { length: 50, width: 40, height: 30 };
  if (kg <= 30) return { length: 60, width: 50, height: 40 };
  return { length: 80, width: 60, height: 50 };
}

/** Today in Lagos as yyyy-mm-dd (Shipbubble books after 6pm for the next day itself). */
export const lagosDate = (now = new Date()) => new Date(now.getTime() + 36e5).toISOString().slice(0, 10);
