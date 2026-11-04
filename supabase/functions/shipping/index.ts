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
// { action: 'received', order_id, note? }
//     A WhatsApp order paid to the store directly: records the payment. With automatic
//     booking on, the cheapest courier is booked 15 minutes later, so a store tricked by
//     a fake payment can undo it first (Woriki's every-minute job books what is due).
// { action: 'due' }   Woriki's own job only (service key): books the couriers now due.
// { action: 'auto', order_id }
//     Prices the order and books the cheapest courier in one go (bulk booking).
import { createClient } from 'npm:@supabase/supabase-js@2';
import { autoBook, book, bookAfterPayment, bookPaid, buyerPaidCourier, notBookable, ORDER_FIELDS, quote, reason, sb, shipFor } from '../_shared/courier.ts';
import { corsHeaders, json } from '../_shared/http.ts';
import { NEEDS_AUTHENTICATOR } from '../_shared/aal.ts';
import { fullAddress } from '../_shared/delivery.ts';
import { courierKeyProblem, testModeOn } from '../_shared/testmode.ts';

const SUPABASE_URL = Deno.env.get('SUPABASE_URL')!;
const ANON_KEY = Deno.env.get('SUPABASE_ANON_KEY')!;
const SERVICE_KEY = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!;
const admin = createClient(SUPABASE_URL, SERVICE_KEY, { auth: { persistSession: false } });
/** Compares two strings in constant time (the service key). */
function sameText(a: string, b: string) {
  const x = new TextEncoder().encode(a), y = new TextEncoder().encode(b);
  let diff = x.length ^ y.length;
  for (let i = 0; i < Math.max(x.length, y.length); i++) diff |= (x[i] ?? 0) ^ (y[i] ?? 0);
  return diff === 0;
}
/** How long a WhatsApp payment can be undone before the courier is booked by itself. */
const SAFETY_MINUTES = 15;

// Couriers due after the safety window: book each one, or leave a note on the order.
async function bookDue() {
  const { data } = await admin.rpc('claim_due_auto_bookings');
  let booked = 0, failed = 0;
  for (const id of (data ?? []) as string[]) {
    let ref: unknown = null;
    try {
      const { data: o } = await admin.from('orders').select(ORDER_FIELDS).eq('id', id).maybeSingle();
      if (!o) continue;
      const order = o as Record<string, unknown>;
      ref = order.reference;
      const via = await shipFor(admin, order.merchant_id as string);
      if (!via || via.by !== 'store' || !via.ship.auto_book) {
        await admin.rpc('add_order_note', { p_order_reference: ref, p_note: 'Automatic courier booking is off now, so no courier was booked. Book it from Orders.' });
        continue;
      }
      // The courier the buyer paid for, or the cheapest within the store's limit.
      const b = await bookAfterPayment(admin, via.ship, order);
      if (b.ok) booked++;
      else { failed++; await admin.rpc('add_order_note', { p_order_reference: ref, p_note: `Automatic courier booking did not go through: ${b.error} Book it from Orders.` }); }
    } catch (e) {
      failed++;
      console.error('due booking failed', id, String(e).slice(0, 200));
      if (ref) await admin.rpc('add_order_note', { p_order_reference: ref, p_note: 'Automatic courier booking did not go through (the courier service did not answer). Book it from Orders.' }).then(() => {}, () => {});
    }
  }
  return { ok: true, booked, failed };
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders(req) });
  if (req.method !== 'POST') return json(req, 405, { error: 'Use POST.' });

  if (SERVICE_KEY && sameText(req.headers.get('Authorization') ?? '', `Bearer ${SERVICE_KEY}`)) return json(req, 200, await bookDue());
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
    const { data } = await admin.from('orders').select(ORDER_FIELDS)
      .eq('id', str('order_id', 40)).maybeSingle();
    if (!data) return json(req, 404, { error: 'Order not found.' });
    order = data as Record<string, unknown>;
    merchantId = order.merchant_id as string;
  }
  // Owners, Woriki admins, and staff the owner lets handle orders (on Pro).
  let { data: isMember, error: permErr } = await caller.rpc('member_can', { p_perm: 'orders', p_merchant: merchantId });
  if (permErr) ({ data: isMember } = await caller.rpc('is_member', { p_merchant_id: merchantId })); // before migration 65
  if (isMember !== true) return json(req, 403, { error: 'You cannot book couriers for this store. Ask the owner to tick Orders for you.' });
  const { data: isOwner } = await caller.rpc('is_owner', { p_merchant_id: merchantId });
  const owner = isOwner === true;
  const action = str('action', 20);

  // Who books: Woriki Delivery (the buyer paid for it) or the store's own Shipbubble account. Free for every plan.
  const via = await shipFor(admin, merchantId);

  if (action === 'connect' || action === 'disconnect') {
    if (!owner) return json(req, 403, { error: 'Only the store owner can connect a courier account.' });
    if (action === 'disconnect') { await admin.from('merchant_shipping').delete().eq('merchant_id', merchantId); return json(req, 200, { ok: true }); }
    const key = str('api_key', 200);
    if (!/^sb_(sandbox|prod|live)_[A-Za-z0-9]+$/.test(key)) return json(req, 400, { error: 'Paste the API key from Shipbubble, Settings, API keys. It starts with sb_.' });
    const testing = await testModeOn();
    if (courierKeyProblem(key, testing)) {
      return json(req, 400, { error: testing
        ? 'Woriki is in test mode: paste your Shipbubble test key (it starts with sb_sandbox_). No real courier is booked while testing.'
        : 'That is a Shipbubble test key. Paste your live key (it starts with sb_prod_).' });
    }
    const v = await sb(key, '/shipping/address/validate', { name: str('name', 80), email: str('email', 120) || user.email, phone: str('phone', 20), address: fullAddress(str('address'), str('city', 80), str('state', 40)) });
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

  if (action === 'received') {
    // A WhatsApp order the buyer paid to the store: record it as the signed-in member, then book
    // the courier straight away if the store switched on automatic booking with its own account.
    const { error } = await caller.rpc('confirm_direct_payment', { p_order_id: order.id, p_note: str('note', 200) || null });
    if (error) {
      if (error.message.includes('needs_authenticator')) return json(req, 403, { error: NEEDS_AUTHENTICATOR, code: 'needs_authenticator' });
      return json(req, 409, { error: error.message === 'invalid_status_change' ? 'This order is not waiting for payment any more. Refresh.' : 'Could not record the payment. Try again.' });
    }
    // Booked after the safety window, never at once: a fake payment can still be undone.
    let scheduled: string | null = null;
    if (via && via.by === 'store' && via.ship.auto_book && (order.delivery as { method?: string } | null)?.method === 'delivery') {
      scheduled = new Date(Date.now() + SAFETY_MINUTES * 60_000).toISOString();
      await admin.from('orders').update({ auto_book_at: scheduled }).eq('id', order.id);
    }
    return json(req, 200, { ok: true, scheduled });
  }

  if (!via) return json(req, 400, { error: 'Connect your Shipbubble account in Settings first.' });
  // Woriki's courier account only books what the buyer paid Woriki Delivery for;
  // anything else would be shipped at Woriki's cost.
  if (via.by === 'woriki' && order.delivery_by !== 'woriki') {
    return json(req, 409, { error: 'This order was not paid with Woriki Delivery, so Woriki cannot book its courier. Arrange this delivery yourself and add the courier and waybill on the order.' });
  }
  // On Woriki's own courier account, only the courier the buyer paid for is booked ('auto'):
  // no price list (Woriki's costs) and no free choice of a dearer courier.
  if (via.by === 'woriki' && (action === 'rates' || action === 'book')) {
    return json(req, 409, { error: 'Woriki books the courier the buyer paid for. Use “Book the paid courier” on the order.' });
  }
  const ship = via.ship;
  const why = notBookable(order);
  if (why) return json(req, 409, { error: why });

  if (action === 'rates') {
    const q = await quote(ship, order);
    return q.ok ? json(req, 200, q) : json(req, 400, { error: q.error });
  }
  if (action === 'book') {
    const b = await book(admin, ship, order, str('request_token', 200), str('courier_id', 80), str('service_code', 80));
    return b.ok ? json(req, 200, b) : json(req, 400, { error: b.error });
  }
  if (action === 'auto') {
    // An order whose buyer paid for a courier (Woriki Delivery, or the store's own at checkout) keeps that courier.
    const b = order.delivery_by === 'woriki' || buyerPaidCourier(order) ? await bookPaid(admin, ship, order) : await autoBook(admin, ship, order);
    return b.ok ? json(req, 200, b) : json(req, 400, { error: b.error });
  }
  return json(req, 400, { error: 'Unknown action.' });
});
