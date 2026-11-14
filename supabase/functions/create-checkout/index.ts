// POST /functions/v1/create-checkout
// Body: { merchant, name, phone, items: [{ variant_id, quantity }], channel?: 'web' | 'whatsapp',
//         delivery?, email?, courier?: { quote_id, courier_id } }
// courier is required for a delivery when Woriki Delivery is on for the store, and
// optional with the store's own courier account (prices shown at checkout): either
// way the fee comes from the quote saved by woriki-delivery, never from the browser.
// delivery.method 'park' (send to a bus park) takes the store's own bus fee, if any.
// channel 'whatsapp' is for store staff logging an order from a chat; the
// database refuses it for anyone who is not a member of the store.
//
// 1. Holds stock and prices the order with public.checkout_as(), on behalf of
//    the caller (checked with Supabase first), so a signed-in approved
//    wholesaler gets wholesale prices and nobody else. Only this server can
//    place orders: the database refuses the public key.
// 2. Opens a Bachs hosted checkout for exactly that subtotal (plus the
//    delivery fee, when the buyer chose a courier or a bus park with a fee).
// 3. Returns the Bachs checkout URL. If Bachs fails, the hold is released.
import { createClient } from 'npm:@supabase/supabase-js@2';
import { BACHS_LIVE_API, BACHS_SANDBOX_API, checkoutSessionBody, koboToDecimal, platformFeeKobo } from '../_shared/bachs.ts';
import { corsHeaders, foreignOrigin, json, SITE_URL, trustOrigin } from '../_shared/http.ts';
import { isHuman } from '../_shared/turnstile.ts';
import { paymentsLive, testModeOn } from '../_shared/testmode.ts';

const SUPABASE_URL = Deno.env.get('SUPABASE_URL')!;
const ANON_KEY = Deno.env.get('SUPABASE_ANON_KEY')!;
const SERVICE_KEY = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!;
const BACHS_API_KEY = Deno.env.get('BACHS_API_KEY') ?? '';
// Woriki's cut in basis points (150 = 1.5%). Unset = 0: no cut during early access.
const PLATFORM_FEE_BPS = Number(Deno.env.get('PLATFORM_FEE_BPS') ?? '0');
const TURNSTILE_SECRET = Deno.env.get('TURNSTILE_SECRET') ?? '';   // I1: empty = the human check is off

const admin = createClient(SUPABASE_URL, SERVICE_KEY, { auth: { persistSession: false } });

// Database errors a buyer can act on, in words they understand.
const BUYER_ERRORS: Record<string, [number, string]> = {
  insufficient_stock: [409, 'Some pieces just sold out. Reduce the quantity and try again.'],
  too_many_open_orders: [429, 'You have unpaid orders waiting. Pay or let them expire first.'],
  empty_cart: [400, 'Your cart is empty.'],
  invalid_quantity: [400, 'One of the quantities is not valid.'],
  merchant_not_found: [404, 'This store does not exist.'],
  cart_too_large: [400, 'That is too many lines for one order. Split it in two.'],
  channel_not_allowed: [403, 'Only store staff can log WhatsApp orders. Sign in again.'],
  bundle_not_available: [409, 'A bundle in your cart is not available any more. Remove it and try again.'],
  below_wholesale_minimum: [400, 'This store sells wholesale only. Add more pieces to reach the minimum for each product (colours and sizes count together).'],
};

/** The signed-in buyer behind this request, checked with Supabase; a guest otherwise. */
async function callerIdentity(req: Request): Promise<{ userId: string | null; aal: string | null }> {
  const auth = req.headers.get('Authorization') ?? '';
  const token = auth.replace(/^Bearer\s+/i, '');
  if (!token || token === ANON_KEY) return { userId: null, aal: null };
  const caller = createClient(SUPABASE_URL, ANON_KEY, { auth: { persistSession: false }, global: { headers: { Authorization: auth } } });
  const { data: { user } } = await caller.auth.getUser();
  if (!user) return { userId: null, aal: null };
  // The token has just been verified, so its claims can be read.
  let aal: string | null = null;
  try { aal = JSON.parse(atob(token.split('.')[1].replace(/-/g, '+').replace(/_/g, '/'))).aal ?? null; } catch { /* aal1 */ }
  return { userId: user.id, aal };
}

Deno.serve(async (req) => {
  // A Pro store on its own domain checks out from that domain.
  const host = foreignOrigin(req);
  if (host) {
    const { data: slug } = await admin.rpc('store_for_domain', { p_host: host });
    if (typeof slug === 'string') trustOrigin(req);
  }
  if (req.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders(req) });
  if (req.method !== 'POST') return json(req, 405, { error: 'Use POST.' });
  if (!BACHS_API_KEY) return json(req, 503, { error: 'Payments are not set up yet.' });

  let input: { merchant?: unknown; name?: unknown; phone?: unknown; items?: unknown; channel?: unknown; delivery?: unknown; email?: unknown; courier?: unknown; human?: unknown; second?: unknown };
  try { input = await req.json(); } catch { return json(req, 400, { error: 'Send JSON.' }); }

  const merchant = typeof input.merchant === 'string' ? input.merchant : '';
  const name = typeof input.name === 'string' ? input.name.trim() : '';
  const phone = typeof input.phone === 'string' ? input.phone : '';
  const items = Array.isArray(input.items) ? input.items : [];
  const channel = input.channel === 'whatsapp' ? 'whatsapp' : 'web';
  if (!merchant || name.length < 1 || name.length > 80) return json(req, 400, { error: 'Enter your name.' });
  if (!/^\+?[0-9\s().-]{10,20}$/.test(phone)) return json(req, 400, { error: 'Enter a phone number like 0803 123 4567.' });

  // Closed stores cannot sell, and one connection cannot hold stock without limit.
  const ip = req.headers.get('cf-connecting-ip') ?? req.headers.get('x-forwarded-for')?.split(',')[0]?.trim() ?? '';
  const ipHash = ip ? Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(`woriki-checkout:${ip}`))))
    .map((b) => b.toString(16).padStart(2, '0')).join('') : null;
  // Buyers on the store page pass the human check; staff orders (WhatsApp, shop) are signed in and checked as team members.
  if (channel === 'web' && !(await isHuman(input.human, ip, TURNSTILE_SECRET))) {
    return json(req, 403, { error: 'Tick the “I am human” check, then tap Pay again.', code: 'human_check' });
  }
  // The same phone already has an order waiting for payment here (say, one the store sent on WhatsApp):
  // ask before making a second. Nothing about that order is shown, only that it exists.
  if (channel === 'web' && input.second !== true) {
    const { data: open } = await admin.rpc('open_orders_for_phone', { p_merchant_slug: merchant, p_phone: phone });
    if (typeof open === 'number' && open > 0) {
      return json(req, 409, { error: 'This phone number already has an order waiting for payment at this store. Check your WhatsApp or email for its link, or place this order too.', code: 'open_order' });
    }
  }
  const { data: gate, error: gateError } = await admin.rpc('allow_checkout', { p_merchant_slug: merchant, p_ip_hash: ipHash, p_channel: channel });
  // A failed check is never a pass: the store's rules (closed, paused, WhatsApp only, too many) must have been read.
  if (gateError || typeof gate !== 'string') {
    if (gateError?.message === 'merchant_not_found') return json(req, 404, { error: 'This store does not exist.' });
    console.error('allow_checkout failed', gateError);
    return json(req, 503, { error: 'Could not start your order just now. Nothing was charged. Try again in a moment.' });
  }
  if (gate === 'store_not_open') return json(req, 403, { error: 'This store is not open for orders yet.' });
  if (gate === 'pay_details_needed') return json(req, 409, { error: channel === 'whatsapp' ? 'Add where buyers pay you first (Settings, Where buyers pay you): every WhatsApp order message carries your bank details.' : 'This store cannot take orders yet. Message the store on WhatsApp.', code: 'pay_details_needed' });
  if (gate === 'checkout_paused') return json(req, 503, { error: 'Online payments are paused for a short while. Please try again soon, or order on WhatsApp.' });
  if (gate === 'pay_on_whatsapp') {
    return json(req, 409, channel === 'whatsapp'
      ? { error: 'Payment links open once your own Bachs payment account is active (Payouts). Until then, agree the order in the chat and the buyer pays you directly.', code: 'pay_on_whatsapp' }
      : { error: 'This store takes orders on WhatsApp for now. Send your order there and pay the store directly.', code: 'pay_on_whatsapp' });
  }
  // A store without its own active Bachs account: the order is saved and held, and the buyer pays the store directly.
  // Practice money (the sandbox key) only in test mode: otherwise the buyer pays the store directly.
  const direct = gate === 'direct' || (gate === 'ok' && !paymentsLive() && !(await testModeOn()));
  if (gate === 'too_many_checkouts') return json(req, 429, { error: 'Too many orders started from this connection. Wait a few minutes, or pay the ones you started.' });

  // Who is buying: a signed-in account (verified by Supabase) or a guest.
  // Prices follow their account, never ours.
  const { userId, aal } = await callerIdentity(req);
  const { data: rows, error } = await admin.rpc('checkout_as', {
    p_user_id: userId, p_aal: aal,
    p_merchant_slug: merchant, p_name: name, p_phone: phone, p_items: items, p_channel: channel,
  });
  if (error) {
    const known = BUYER_ERRORS[error.message];
    if (known) return json(req, known[0], { error: known[1], detail: error.details ?? undefined });
    console.error('checkout failed', error);
    return json(req, 500, { error: 'Could not place the order. Try again.' });
  }
  const order = (rows as { order_reference: string; tracking_token: string; subtotal_kobo: number }[])[0];

  // Delivery choice and receipt email, kept with the order (validated in the database).
  if (input.delivery && typeof input.delivery === 'object') {
    const { error: dError } = await admin.rpc('set_order_delivery', { p_order_reference: order.order_reference, p_delivery: input.delivery });
    if (dError?.message === 'park_not_offered' || dError?.message === 'park_missing') {
      await admin.rpc('cancel_pending_order', { p_order_reference: order.order_reference, p_note: 'Bus park details missing; stock released' });
      return json(req, dError.message === 'park_missing' ? 400 : 409, { error: dError.message === 'park_missing'
        ? 'Enter the bus park and the town you collect from.'
        : 'This store does not send to bus parks. Choose delivery or pickup.' });
    }
    // Any other failure: the store would never get the address, so the order stops here.
    if (dError) {
      console.error('set_order_delivery failed', dError);
      await admin.rpc('cancel_pending_order', { p_order_reference: order.order_reference, p_note: 'Delivery details could not be saved; stock released' });
      return json(req, 500, { error: 'Could not save your delivery details. Nothing was charged. Try again.' });
    }
  }
  if (typeof input.email === 'string' && input.email.length <= 120) {
    await admin.rpc('set_buyer_email', { p_order_reference: order.order_reference, p_email: input.email.trim() });
  }

  // A courier chosen at checkout: its fee goes on the order now. Woriki Delivery needs one for
  // every delivery it takes (paid online); the store's own courier account only when the buyer
  // saw prices and picked one (if prices were not available, the store confirms delivery).
  const method = (input.delivery as { method?: unknown } | undefined)?.method;
  if (channel === 'web' && input.delivery && method !== 'pickup' && method !== 'park') {
    const { data: m } = await admin.from('merchants').select('id').eq('slug', merchant).single();
    const { data: on } = await admin.rpc('woriki_delivery_on', { p_merchant: m?.id });
    const wdOn = on === true && !direct;
    const c = (input.courier ?? {}) as { quote_id?: unknown; courier_id?: unknown };
    const quoteId = typeof c.quote_id === 'string' && /^[0-9a-f-]{36}$/.test(c.quote_id) ? c.quote_id : null;
    const courierId = typeof c.courier_id === 'string' ? c.courier_id.slice(0, 80) : '';
    // Woriki Delivery only for online payments; the store's own courier also for WhatsApp orders.
    if (wdOn || (quoteId && courierId && on !== true)) {
      const { data: fee, error: feeError } = quoteId && courierId
        ? await admin.rpc('set_order_courier', { p_order_reference: order.order_reference, p_quote_id: quoteId, p_courier_id: courierId })
        : { data: null, error: { message: 'courier_required' } };
      if (feeError || typeof fee !== 'number') {
        await admin.rpc('cancel_pending_order', { p_order_reference: order.order_reference, p_note: 'No delivery courier chosen; stock released' });
        const msg = feeError?.message === 'quote_expired'
          ? 'Delivery prices have changed. Check the courier prices again.'
          : 'Choose a courier for your delivery.';
        return json(req, 409, { error: msg, code: feeError?.message ?? 'courier_required' });
      }
    }
  }
  // The delivery fee on the order (a courier, or a bus fee). The store's own fee is the store's
  // money; only a Woriki Delivery fee goes to Woriki, which pays that courier.
  const { data: charged } = await admin.from('orders').select('delivery_fee_kobo, delivery_by').eq('reference', order.order_reference).single();
  const deliveryFee = BigInt(charged?.delivery_fee_kobo ?? 0);
  const worikiFee = charged?.delivery_by === 'woriki' ? deliveryFee : 0n;

  if (direct) {
    const { data: d, error: dError } = await admin.rpc('make_direct_order', { p_order_reference: order.order_reference });
    if (dError) {
      console.error('make_direct_order failed', dError);
      await admin.rpc('cancel_pending_order', { p_order_reference: order.order_reference, p_note: 'Could not save the WhatsApp order; stock released' });
      return json(req, 500, { error: 'Could not save the order. Try again.' });
    }
    const info = d as { hold_expires_at: string; whatsapp_phone: string | null; store: string };
    return json(req, 200, {
      direct: true, order_reference: order.order_reference, subtotal_kobo: Number(order.subtotal_kobo), delivery_fee_kobo: Number(deliveryFee),
      tracking_url: `${SITE_URL}/t/${order.tracking_token}`, hold_expires_at: info.hold_expires_at,
      whatsapp_phone: info.whatsapp_phone, store: info.store,
    });
  }

  const totalKobo = BigInt(order.subtotal_kobo) + deliveryFee;

  const { data: minutes } = await admin.rpc('order_hold_minutes', { p_order_reference: order.order_reference });
  const body = checkoutSessionBody({
    orderReference: order.order_reference,
    subtotalKobo: totalKobo,
    merchantSlug: merchant,
    trackingToken: order.tracking_token,
    siteUrl: SITE_URL,
    expiresInMinutes: typeof minutes === 'number' ? minutes : 15,
  });

  // The store is paid directly into its own Bachs account (a direct charge); Woriki's fee, if
  // any, comes out of it. Woriki never takes in a store's money: with no account of its own, the
  // store's buyers order on WhatsApp and pay it directly (the gate above says so first; this is
  // the second lock).
  const { data: account } = await admin.rpc('checkout_account', { p_merchant_slug: merchant });
  if (typeof account !== 'string') {
    await admin.rpc('cancel_pending_order', { p_order_reference: order.order_reference, p_note: 'No store payment account; stock released' });
    return json(req, 409, { error: 'This store takes orders on WhatsApp for now. Send your order there and pay the store directly.', code: 'pay_on_whatsapp' });
  }
  // When the store is paid directly, Woriki's share (its fee plus any
  // Woriki Delivery fee, which pays the courier) is taken at payment.
  const storeFee = platformFeeKobo(BigInt(order.subtotal_kobo), PLATFORM_FEE_BPS);
  const fee = storeFee + worikiFee;
  const payload = typeof account === 'string' && fee > 0n ? { ...body, platform_fee: koboToDecimal(fee) } : body;

  const base = BACHS_API_KEY.startsWith('sk_live_') ? BACHS_LIVE_API : BACHS_SANDBOX_API;
  let session: { checkout_id?: string; checkout_url?: string } | null = null;
  try {
    const res = await fetch(`${base}/v1/checkout-sessions`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${BACHS_API_KEY}`,
        'Content-Type': 'application/json',
        'Idempotency-Key': `checkout-${order.order_reference}`,
        ...(typeof account === 'string' ? { 'X-Account-Id': account } : {}),
      },
      body: JSON.stringify(payload),
    });
    if (res.ok) session = await res.json();
    else console.error('bachs checkout failed', res.status, await res.text());
  } catch (e) {
    console.error('bachs unreachable', e);
  }

  if (!session?.checkout_id || !session.checkout_url) {
    await admin.rpc('cancel_pending_order', {
      p_order_reference: order.order_reference,
      p_note: 'Payment page could not be opened; stock released',
    });
    return json(req, 502, { error: 'The payment page could not be opened. Nothing was charged. Try again.' });
  }

  const { error: attachError } = await admin.rpc('attach_checkout', {
    p_order_reference: order.order_reference, p_checkout_id: session.checkout_id, p_url: session.checkout_url,
    // Whose account the money lands in (none = Woriki's, which then owes it to the store) and Woriki's fee from it.
    p_account: typeof account === 'string' ? account : null, p_fee_kobo: Number(storeFee),
  });
  // The payment is only recognised when the order knows which account it goes to, so without this
  // the buyer is not sent to pay (the unused payment page simply expires).
  if (attachError) {
    console.error('attach_checkout failed', attachError);
    await admin.rpc('cancel_pending_order', { p_order_reference: order.order_reference, p_note: 'Payment page could not be linked to the order; stock released' });
    return json(req, attachError.message === 'order_not_payable' ? 409 : 502, { error: attachError.message === 'order_not_payable'
      ? 'Your hold ran out before payment could start. Nothing was charged. Try again.'
      : 'The payment page could not be opened. Nothing was charged. Try again.' });
  }

  return json(req, 200, {
    checkout_url: session.checkout_url,
    order_reference: order.order_reference,
    subtotal_kobo: order.subtotal_kobo,
    delivery_fee_kobo: Number(deliveryFee),
    total_kobo: Number(totalKobo),
    tracking_url: `${SITE_URL}/t/${order.tracking_token}`,
  });
});
