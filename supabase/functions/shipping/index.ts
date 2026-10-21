// POST /functions/v1/shipping   (signed-in store members)
//
// { action: 'connect', merchant_id, api_key, name, phone, email, address }   owner only
//     Checks the key with Shipbubble by validating the store's pickup address,
//     then keeps the key server-side. The key is never returned.
// { action: 'disconnect', merchant_id }                                       owner only
// { action: 'rates', order_id }
//     Live courier prices for this order (cheapest and fastest marked).
// { action: 'book', order_id, request_token, courier_id, service_code }
//     Books the courier. The waybill, tracking link and every later update
//     arrive automatically (see shipbubble-webhook).
import { createClient } from 'npm:@supabase/supabase-js@2';
import { lagosDate, packageItems, SHIPBUBBLE_API, updateFromShipbubble } from '../_shared/shipbubble.ts';
import { corsHeaders, json } from '../_shared/http.ts';

const SUPABASE_URL = Deno.env.get('SUPABASE_URL')!;
const ANON_KEY = Deno.env.get('SUPABASE_ANON_KEY')!;
const admin = createClient(SUPABASE_URL, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, { auth: { persistSession: false } });

async function sb(key: string, path: string, body?: unknown) {
  const res = await fetch(`${SHIPBUBBLE_API}${path}`, {
    method: body === undefined ? 'GET' : 'POST',
    headers: { Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  let data: Record<string, unknown> = {};
  try { data = await res.json(); } catch { /* not JSON */ }
  return { ok: res.ok && data.status === 'success', status: res.status, data };
}
const reason = (r: { data: Record<string, unknown> }) =>
  (Array.isArray(r.data.errors) ? (r.data.errors as string[]).join(' ') : '') || String(r.data.message ?? 'The courier service did not accept that.');

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders(req) });
  if (req.method !== 'POST') return json(req, 405, { error: 'Use POST.' });

  const caller = createClient(SUPABASE_URL, ANON_KEY, { auth: { persistSession: false }, global: { headers: { Authorization: req.headers.get('Authorization') ?? '' } } });
  const { data: { user } } = await caller.auth.getUser();
  if (!user) return json(req, 401, { error: 'Sign in again.' });

  let input: Record<string, unknown>;
  try { input = await req.json(); } catch { return json(req, 400, { error: 'Send JSON.' }); }
  const str = (k: string, max = 300) => (typeof input[k] === 'string' ? (input[k] as string).trim().slice(0, max) : '');

  // Which store, and is the caller allowed to act for it?
  let merchantId = str('merchant_id', 40);
  let order: Record<string, unknown> | null = null;
  if (input.order_id) {
    const { data } = await admin.from('orders').select('id, merchant_id, reference, status, delivery, courier_order_id, subtotal_kobo, customers(name, phone, email), order_items(quantity, unit_price_kobo, product_variants(label, products(name)))')
      .eq('id', str('order_id', 40)).maybeSingle();
    if (!data) return json(req, 404, { error: 'Order not found.' });
    order = data as Record<string, unknown>;
    merchantId = order.merchant_id as string;
  }
  const { data: member } = await admin.from('merchant_members').select('role').eq('merchant_id', merchantId).eq('user_id', user.id).maybeSingle();
  if (!member) return json(req, 403, { error: 'This is not your store.' });
  const owner = member.role === 'owner';
  const action = str('action', 20);

  // Courier automation is a Pro feature: checked here, not only in the dashboard.
  const { data: plan } = await admin.from('merchants').select('plan').eq('id', merchantId).single();
  if (plan?.plan !== 'pro' && action !== 'disconnect') return json(req, 402, { error: 'Courier booking and live tracking come with Woriki Pro.' });

  if (action === 'connect' || action === 'disconnect') {
    if (!owner) return json(req, 403, { error: 'Only the store owner can connect a courier account.' });
    if (action === 'disconnect') { await admin.from('merchant_shipping').delete().eq('merchant_id', merchantId); return json(req, 200, { ok: true }); }
    const key = str('api_key', 200);
    if (!/^sb_(sandbox|prod|live)_[A-Za-z0-9]+$/.test(key)) return json(req, 400, { error: 'Paste the API key from Shipbubble, Settings, API keys. It starts with sb_.' });
    const v = await sb(key, '/shipping/address/validate', { name: str('name', 80), email: str('email', 120) || user.email, phone: str('phone', 20), address: str('address') });
    if (!v.ok) return json(req, 400, { error: v.status === 401 ? 'Shipbubble did not accept that key.' : `Pickup address: ${reason(v)}` });
    const d = v.data.data as Record<string, unknown>;
    const { data: cats } = await sb(key, '/shipping/labels/categories').then((r) => r);
    const list = Array.isArray(cats.data) ? (cats.data as { category_id: number; category: string }[]) : [];
    const { data: m } = await admin.from('merchants').select('category').eq('id', merchantId).single();
    const want = String(m?.category ?? '').toLowerCase();
    const cat = list.find((c) => want && (c.category.toLowerCase().includes(want.split(' ')[0]) || want.includes(c.category.toLowerCase().slice(0, 5)))) ?? list.find((c) => /accessor/i.test(c.category)) ?? list[0];
    const { error } = await admin.from('merchant_shipping').upsert({
      merchant_id: merchantId, provider: 'shipbubble', api_key: key, sender_address_code: Number(d.address_code),
      sender: { name: d.name, phone: d.phone, email: d.email, address: d.formatted_address, lat: d.latitude, lng: d.longitude },
      category_id: cat?.category_id ?? null, connected_at: new Date().toISOString(),
    });
    if (error) return json(req, 500, { error: 'Could not save. Try again.' });
    return json(req, 200, { ok: true, address: d.formatted_address, category: cat?.category ?? null });
  }

  if (!order) return json(req, 400, { error: 'Which order?' });
  const { data: ship } = await admin.from('merchant_shipping').select('*').eq('merchant_id', merchantId).maybeSingle();
  if (!ship) return json(req, 400, { error: 'Connect your Shipbubble account in Settings first.' });
  if (order.courier_order_id) return json(req, 409, { error: 'A courier is already booked for this order.' });
  if (!['paid', 'packaged'].includes(order.status as string)) return json(req, 409, { error: 'Only paid orders can be sent.' });
  const delivery = (order.delivery ?? {}) as Record<string, string>;
  if (delivery.method !== 'delivery' || !delivery.address) return json(req, 400, { error: 'This order has no delivery address (pickup or older order).' });
  const buyer = (order.customers ?? {}) as { name: string; phone: string; email: string | null };

  if (action === 'rates') {
    const to = await sb(ship.api_key, '/shipping/address/validate', {
      name: buyer.name, phone: buyer.phone, email: buyer.email || `orders+${order.reference}@woriki.pages.dev`,
      address: [delivery.address, delivery.city, delivery.state, 'Nigeria'].filter(Boolean).join(', '),
    });
    if (!to.ok) return json(req, 400, { error: `Delivery address: ${reason(to)}` });
    const items = ((order.order_items ?? []) as { quantity: number; unit_price_kobo: number; product_variants: { label: string; products: { name: string } } }[])
      .map((i) => ({ name: `${i.product_variants.products.name} ${i.product_variants.label}`.trim(), quantity: i.quantity, unit_price_kobo: i.unit_price_kobo }));
    const r = await sb(ship.api_key, '/shipping/fetch_rates', {
      sender_address_code: ship.sender_address_code, reciever_address_code: (to.data.data as Record<string, unknown>).address_code,
      pickup_date: lagosDate(), category_id: ship.category_id, package_items: packageItems(items),
      package_dimension: { length: 20, width: 15, height: 10 },
    });
    if (!r.ok) return json(req, 400, { error: reason(r) });
    const data = r.data.data as Record<string, unknown>;
    const couriers = ((data.couriers ?? []) as Record<string, unknown>[]).map((c) => ({
      courier_id: c.courier_id, service_code: c.service_code, name: c.courier_name, image: c.courier_image,
      fee_kobo: Math.round(Number(c.total ?? c.rate_card_amount ?? 0) * 100), eta: c.delivery_eta, pickup_eta: c.pickup_eta,
    }));
    const pick = (k: string) => (data[k] as { courier_id?: string } | undefined)?.courier_id;
    return json(req, 200, { request_token: data.request_token, couriers, cheapest: pick('cheapest_courier'), fastest: pick('fastest_courier') });
  }

  if (action === 'book') {
    const r = await sb(ship.api_key, '/shipping/labels', { request_token: str('request_token', 200), courier_id: str('courier_id', 80), service_code: str('service_code', 80) });
    if (!r.ok) return json(req, 400, { error: reason(r) });
    const u = updateFromShipbubble(r.data.data as Record<string, unknown>);
    if (!u) return json(req, 502, { error: 'The courier booked but sent no shipment number. Check Shipbubble.' });
    await admin.rpc('link_courier_order', { p_order_id: order.id, p_courier_order_id: u.courierOrderId });
    await admin.rpc('apply_courier_update', {
      p_courier_order_id: u.courierOrderId, p_status: 'pending', p_note: `Courier booked: ${u.courier ?? 'courier'}`, p_courier: u.courier,
      p_waybill: u.waybill, p_location: null, p_eta: null, p_tracking_url: u.trackingUrl, p_ship_from: u.shipFrom, p_ship_to: u.shipTo,
    });
    return json(req, 200, { ok: true, courier: u.courier, waybill: u.waybill, courier_order_id: u.courierOrderId });
  }
  return json(req, 400, { error: 'Unknown action.' });
});
