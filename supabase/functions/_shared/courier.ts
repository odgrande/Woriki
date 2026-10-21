// Booking couriers through the store's own Shipbubble account: live prices
// for an order, booking one, and booking the cheapest by itself. Used by the
// shipping function (dashboard buttons) and by bachs-webhook (books as soon
// as a payment lands, for stores that switch that on).
import type { SupabaseClient } from 'npm:@supabase/supabase-js@2';
import { lagosDate, packageItems, SHIPBUBBLE_API, updateFromShipbubble } from './shipbubble.ts';

export type Ship = { api_key: string; sender_address_code: number; category_id: number | null; auto_book?: boolean };
export type Order = Record<string, unknown>;
export const ORDER_FIELDS = 'id, merchant_id, reference, status, delivery, courier_order_id, subtotal_kobo, customers(name, phone, email), order_items(quantity, unit_price_kobo, product_variants(label, products(name)))';

export async function sb(key: string, path: string, body?: unknown) {
  const res = await fetch(`${SHIPBUBBLE_API}${path}`, {
    method: body === undefined ? 'GET' : 'POST',
    headers: { Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  let data: Record<string, unknown> = {};
  try { data = await res.json(); } catch { /* not JSON */ }
  return { ok: res.ok && data.status === 'success', status: res.status, data };
}
export const reason = (r: { data: Record<string, unknown> }) =>
  (Array.isArray(r.data.errors) ? (r.data.errors as string[]).join(' ') : '') || String(r.data.message ?? 'The courier service did not accept that.');

/** Why this order cannot be sent yet, or null when it can. */
export function notBookable(order: Order): string | null {
  if (order.courier_order_id) return 'A courier is already booked for this order.';
  if (!['paid', 'packaged'].includes(order.status as string)) return 'Only paid orders can be sent.';
  const d = (order.delivery ?? {}) as Record<string, string>;
  if (d.method !== 'delivery' || !d.address) return 'This order has no delivery address (pickup or older order).';
  return null;
}

export type Courier = { courier_id: string; service_code: string; name: string; image?: string; fee_kobo: number; eta?: string; pickup_eta?: string };
export type Quote = { ok: true; request_token: string; couriers: Courier[]; cheapest?: string; fastest?: string } | { ok: false; error: string };

export async function quote(ship: Ship, order: Order): Promise<Quote> {
  const delivery = (order.delivery ?? {}) as Record<string, string>;
  const buyer = (order.customers ?? {}) as { name: string; phone: string; email: string | null };
  const to = await sb(ship.api_key, '/shipping/address/validate', {
    name: buyer.name, phone: buyer.phone, email: buyer.email || `orders+${order.reference}@woriki.pages.dev`,
    address: [delivery.address, delivery.city, delivery.state, 'Nigeria'].filter(Boolean).join(', '),
  });
  if (!to.ok) return { ok: false, error: `Delivery address: ${reason(to)}` };
  const items = ((order.order_items ?? []) as { quantity: number; unit_price_kobo: number; product_variants: { label: string; products: { name: string } } }[])
    .map((i) => ({ name: `${i.product_variants.products.name} ${i.product_variants.label}`.trim(), quantity: i.quantity, unit_price_kobo: i.unit_price_kobo }));
  const r = await sb(ship.api_key, '/shipping/fetch_rates', {
    sender_address_code: ship.sender_address_code, reciever_address_code: (to.data.data as Record<string, unknown>).address_code,
    pickup_date: lagosDate(), category_id: ship.category_id, package_items: packageItems(items),
    package_dimension: { length: 20, width: 15, height: 10 },
  });
  if (!r.ok) return { ok: false, error: reason(r) };
  const data = r.data.data as Record<string, unknown>;
  const couriers = ((data.couriers ?? []) as Record<string, unknown>[]).map((c) => ({
    courier_id: String(c.courier_id), service_code: String(c.service_code), name: String(c.courier_name ?? 'Courier'), image: c.courier_image as string | undefined,
    fee_kobo: Math.round(Number(c.total ?? c.rate_card_amount ?? 0) * 100), eta: c.delivery_eta as string | undefined, pickup_eta: c.pickup_eta as string | undefined,
  }));
  const pick = (k: string) => (data[k] as { courier_id?: string } | undefined)?.courier_id;
  return { ok: true, request_token: String(data.request_token), couriers, cheapest: pick('cheapest_courier'), fastest: pick('fastest_courier') };
}

export type Booked = { ok: true; courier: string | null; waybill: string | null; courier_order_id: string } | { ok: false; error: string };

export async function book(admin: SupabaseClient, ship: Ship, order: Order, requestToken: string, courierId: string, serviceCode: string): Promise<Booked> {
  const r = await sb(ship.api_key, '/shipping/labels', { request_token: requestToken, courier_id: courierId, service_code: serviceCode });
  if (!r.ok) return { ok: false, error: reason(r) };
  const u = updateFromShipbubble(r.data.data as Record<string, unknown>);
  if (!u) return { ok: false, error: 'The courier booked but sent no shipment number. Check Shipbubble.' };
  await admin.rpc('link_courier_order', { p_order_id: order.id, p_courier_order_id: u.courierOrderId });
  await admin.rpc('apply_courier_update', {
    p_courier_order_id: u.courierOrderId, p_status: 'pending', p_note: `Courier booked: ${u.courier ?? 'courier'}`, p_courier: u.courier,
    p_waybill: u.waybill, p_location: null, p_eta: null, p_tracking_url: u.trackingUrl, p_ship_from: u.shipFrom, p_ship_to: u.shipTo,
  });
  return { ok: true, courier: u.courier, waybill: u.waybill, courier_order_id: u.courierOrderId };
}

/** The courier Shipbubble marks cheapest, else the lowest fee. */
export function cheapestOf(q: Extract<Quote, { ok: true }>): Courier | null {
  return q.couriers.find((c) => c.courier_id === q.cheapest) ?? [...q.couriers].sort((a, b) => a.fee_kobo - b.fee_kobo)[0] ?? null;
}

/** Price the order and book the cheapest courier, all in one go. */
export async function autoBook(admin: SupabaseClient, ship: Ship, order: Order): Promise<Booked & { fee_kobo?: number }> {
  const why = notBookable(order);
  if (why) return { ok: false, error: why };
  const q = await quote(ship, order);
  if (!q.ok) return q;
  const c = cheapestOf(q);
  if (!c) return { ok: false, error: 'No courier offered to take this delivery.' };
  const b = await book(admin, ship, order, q.request_token, c.courier_id, c.service_code);
  return b.ok ? { ...b, fee_kobo: c.fee_kobo } : b;
}
