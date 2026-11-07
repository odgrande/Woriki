// Booking couriers: live prices for an order, booking one, and booking the
// cheapest by itself. Used by the shipping function (dashboard buttons), by
// bachs-webhook (books as soon as a payment lands) and by woriki-delivery.
//
// Two accounts can do the booking:
//   * the store's own Shipbubble account (plan 1, its key in merchant_shipping);
//   * Woriki's account (plan 2, Woriki Delivery), with the store's pickup
//     address registered under Woriki (woriki_pickups). Its key is the
//     SHIPBUBBLE_PLATFORM_KEY secret and never leaves the server.
import type { SupabaseClient } from 'npm:@supabase/supabase-js@2';
import { lagosDate, packageItems, parcelFor, SHIPBUBBLE_API, totalWeight, updateFromShipbubble } from './shipbubble.ts';
import { fullAddress, pickAfterPayment, shipbubbleEmail } from './delivery.ts';
import { courierKeyProblem, testModeOn } from './testmode.ts';
import { naira } from './emails.ts';

// charge_buyer: buyers pay this courier at checkout. ask_above_kobo: the most Woriki books alone (null: no limit).
export type Ship = { api_key: string; sender_address_code: number; category_id: number | null; auto_book?: boolean; charge_buyer?: boolean; ask_above_kobo?: number | null };
export type Order = Record<string, unknown>;
export const ORDER_FIELDS = 'id, merchant_id, reference, status, delivery, courier_order_id, subtotal_kobo, delivery_by, delivery_fee_kobo, courier_choice, buyer_name, customers(name, phone, email), order_items(quantity, unit_price_kobo, product_variants(label, products(name, weight_kg)))';

/** Woriki's own Shipbubble key (plan 2), or '' when it is not set up. */
export const platformKey = () => (globalThis as { Deno?: { env: { get(k: string): string | undefined } } }).Deno?.env.get('SHIPBUBBLE_PLATFORM_KEY')?.trim() ?? '';

/**
 * Which account books this store's couriers. Woriki Delivery wins when it is
 * switched on for the store and its pickup address is registered.
 */
export async function shipFor(admin: SupabaseClient, merchantId: string): Promise<{ ship: Ship; by: 'woriki' | 'store' } | null> {
  const key = platformKey();
  if (key) {
    const { data: on } = await admin.rpc('woriki_delivery_on', { p_merchant: merchantId });
    if (on === true) {
      const { data: p } = await admin.from('woriki_pickups').select('sender_address_code, category_id').eq('merchant_id', merchantId).maybeSingle();
      if (p) return { by: 'woriki', ship: { api_key: key, sender_address_code: Number(p.sender_address_code), category_id: p.category_id, auto_book: true } };
    }
  }
  const { data: own } = await admin.from('merchant_shipping').select('*').eq('merchant_id', merchantId).maybeSingle();
  return own ? { by: 'store', ship: own as Ship } : null;
}

export async function sb(key: string, path: string, body?: unknown) {
  // Test mode: only Shipbubble test keys book, so no real rider is sent; afterwards only live keys.
  const problem = courierKeyProblem(key, await testModeOn());
  if (problem) return { ok: false, status: 409, data: { status: 'error', message: problem } as Record<string, unknown> };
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
  if (d.method === 'park') return 'This order goes by bus park: take it to the park, then type the waybill on the order.';
  if (d.method !== 'delivery' || !d.address) return 'This order has no delivery address (pickup or older order).';
  return null;
}

export type Courier = { courier_id: string; service_code: string; name: string; image?: string; fee_kobo: number; eta?: string; pickup_eta?: string };
export type Quote = { ok: true; request_token: string; couriers: Courier[]; cheapest?: string; fastest?: string } | { ok: false; error: string };

export type Buyer = { name: string; phone: string; email: string | null };
export type Place = { address?: string; city?: string; state?: string };
export type Item = { name: string; quantity: number; unit_price_kobo: number; weight_kg?: number | null };

export async function quote(ship: Ship, order: Order): Promise<Quote> {
  const items = ((order.order_items ?? []) as { quantity: number; unit_price_kobo: number; product_variants: { label: string; products: { name: string; weight_kg?: number | null } } }[])
    .map((i) => ({ name: `${i.product_variants.products.name} ${i.product_variants.label}`.trim(), quantity: i.quantity, unit_price_kobo: i.unit_price_kobo, weight_kg: i.product_variants.products.weight_kg == null ? null : Number(i.product_variants.products.weight_kg) }));
  const saved = (order.customers ?? {}) as Buyer;
  const buyer = { ...saved, name: typeof order.buyer_name === 'string' && order.buyer_name ? order.buyer_name : saved.name };
  return quoteTo(ship, buyer, (order.delivery ?? {}) as Place, items, String(order.reference));
}

/** Live prices to one address, before or after an order exists. */
// Shipbubble's own standard boxes (GET /shipping/labels/boxes), kept for an hour per key.
type Box = { length: number; width: number; height: number; max_weight: number };
const boxes = new Map<string, { at: number; list: Box[] }>();
async function boxFor(key: string, items: Item[]): Promise<{ length: number; width: number; height: number }> {
  let cached = boxes.get(key);
  if (!cached || Date.now() - cached.at > 36e5) {
    const r = await sb(key, '/shipping/labels/boxes').catch(() => null);
    const list = r?.ok && Array.isArray(r.data.data)
      ? (r.data.data as Record<string, unknown>[]).map((b) => ({ length: Number(b.length), width: Number(b.width), height: Number(b.height), max_weight: Number(b.max_weight) }))
          .filter((b) => b.length > 0 && b.width > 0 && b.height > 0 && b.max_weight > 0).sort((a, b) => a.max_weight - b.max_weight)
      : [];
    cached = { at: Date.now(), list };
    if (list.length) boxes.set(key, cached);
  }
  return pickBox(cached.list, items) ?? parcelFor(items);
}

/** The smallest Shipbubble box that holds the order's weight; none if no box is big enough. */
export function pickBox(list: Box[], items: Item[]): { length: number; width: number; height: number } | null {
  const kg = totalWeight(items);
  const b = list.find((x) => x.max_weight >= kg);
  return b ? { length: b.length, width: b.width, height: b.height } : null;
}

export async function quoteTo(ship: Ship, buyer: Buyer, delivery: Place, items: Item[], ref: string): Promise<Quote> {
  const to = await sb(ship.api_key, '/shipping/address/validate', {
    name: buyer.name, phone: buyer.phone, email: shipbubbleEmail(ship.api_key === platformKey(), buyer.email),
    address: fullAddress(delivery.address ?? '', delivery.city, delivery.state),
  });
  if (!to.ok) return { ok: false, error: `Delivery address: ${reason(to)}` };
  const r = await sb(ship.api_key, '/shipping/fetch_rates', {
    sender_address_code: ship.sender_address_code, reciever_address_code: (to.data.data as Record<string, unknown>).address_code,
    pickup_date: lagosDate(), category_id: ship.category_id, package_items: packageItems(items),
    package_dimension: await boxFor(ship.api_key, items),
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
  // One booking per order: a second one at the same moment is refused before any label is bought.
  const { data: mine, error: claimError } = await admin.rpc('claim_courier_booking', { p_order_id: order.id });
  if (claimError) return { ok: false, error: 'Could not check whether this order is already being booked. Nothing was booked. Try again in a minute.' };
  if (mine !== true) return { ok: false, error: 'This order already has a courier, or one is being booked right now. Refresh in a minute.' };
  let r: Awaited<ReturnType<typeof sb>>;
  try {
    r = await sb(ship.api_key, '/shipping/labels', { request_token: requestToken, courier_id: courierId, service_code: serviceCode });
  } catch {
    // No answer at all: nothing to show for it here, so the order can be booked again.
    await admin.rpc('release_courier_booking', { p_order_id: order.id });
    return { ok: false, error: 'The courier service did not answer. Check Shipbubble for a new shipment before booking again.' };
  }
  if (!r.ok) { await admin.rpc('release_courier_booking', { p_order_id: order.id }); return { ok: false, error: reason(r) }; }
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

/** Over the store's limit for booking alone? (No limit: never.) */
export const overLimit = (feeKobo: number, limitKobo: number | null | undefined) =>
  limitKobo !== null && limitKobo !== undefined && Number.isFinite(Number(limitKobo)) && feeKobo > Number(limitKobo);

/** Did the buyer choose and pay for a courier at checkout? */
export const buyerPaidCourier = (order: Order) =>
  Number(order.delivery_fee_kobo ?? 0) > 0 && Boolean((order.courier_choice as { courier_id?: string } | null)?.courier_id);

/**
 * Price the order and book the cheapest courier, all in one go. With a limit (booking by
 * itself, nobody watching), a courier dearer than the limit is left for the seller.
 */
export async function autoBook(admin: SupabaseClient, ship: Ship, order: Order, limitKobo?: number | null): Promise<Booked & { fee_kobo?: number }> {
  const why = notBookable(order);
  if (why) return { ok: false, error: why };
  const q = await quote(ship, order);
  if (!q.ok) return q;
  const c = cheapestOf(q);
  if (!c) return { ok: false, error: 'No courier offered to take this delivery.' };
  if (overLimit(c.fee_kobo, limitKobo)) {
    return { ok: false, error: `The cheapest courier (${c.name}) costs ${naira(c.fee_kobo)}, more than the ${naira(Number(limitKobo))} Woriki books by itself. Agree the delivery fee with the buyer if you need to.` };
  }
  const b = await book(admin, ship, order, q.request_token, c.courier_id, c.service_code);
  return b.ok ? { ...b, fee_kobo: c.fee_kobo } : b;
}

/**
 * After payment, when the buyer chose a courier at checkout and paid for it (Woriki
 * Delivery, or the store's own courier account): book that one. If that quote has
 * expired, price again and take the chosen courier, or the cheapest one still
 * covered by the fee the buyer paid.
 */
export async function bookPaid(admin: SupabaseClient, ship: Ship, order: Order): Promise<Booked & { fee_kobo?: number }> {
  const why = notBookable(order);
  if (why) return { ok: false, error: why };
  const choice = (order.courier_choice ?? {}) as { courier_id?: string; service_code?: string; request_token?: string };
  if (choice.request_token && choice.courier_id && choice.service_code) {
    const first = await book(admin, ship, order, choice.request_token, choice.courier_id, choice.service_code);
    if (first.ok) return first;
  }
  const q = await quote(ship, order);
  if (!q.ok) return q;
  const offers = q.couriers.map((c) => ({ courier_id: c.courier_id, service_code: c.service_code, name: c.name, cost_kobo: c.fee_kobo }));
  const pick = pickAfterPayment(offers, choice.courier_id, Number(order.delivery_fee_kobo ?? 0));
  if (!pick) return { ok: false, error: 'Every courier now costs more than the delivery fee the buyer paid.' };
  const b = await book(admin, ship, order, q.request_token, pick.courier_id, pick.service_code);
  return b.ok ? { ...b, fee_kobo: pick.cost_kobo } : b;
}

/**
 * After payment, on the store's own courier account: the courier the buyer chose and paid
 * for at checkout; otherwise the cheapest, within the store's limit for booking alone.
 */
export function bookAfterPayment(admin: SupabaseClient, ship: Ship, order: Order): Promise<Booked & { fee_kobo?: number }> {
  return buyerPaidCourier(order) ? bookPaid(admin, ship, order) : autoBook(admin, ship, order, ship.ask_above_kobo ?? null);
}
