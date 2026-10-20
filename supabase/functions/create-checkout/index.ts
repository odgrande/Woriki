// POST /functions/v1/create-checkout
// Body: { merchant, name, phone, items: [{ variant_id, quantity }], channel?: 'web' | 'whatsapp' }
// channel 'whatsapp' is for store staff logging an order from a chat; the
// database refuses it for anyone who is not a member of the store.
//
// 1. Holds stock and prices the order with public.checkout(), as the caller,
//    so a signed-in approved wholesaler gets wholesale prices and nobody else.
// 2. Opens a Bachs hosted checkout for exactly that subtotal.
// 3. Returns the Bachs checkout URL. If Bachs fails, the hold is released.
import { createClient } from 'npm:@supabase/supabase-js@2';
import { BACHS_LIVE_API, BACHS_SANDBOX_API, checkoutSessionBody } from '../_shared/bachs.ts';
import { corsHeaders, json, SITE_URL } from '../_shared/http.ts';

const SUPABASE_URL = Deno.env.get('SUPABASE_URL')!;
const ANON_KEY = Deno.env.get('SUPABASE_ANON_KEY')!;
const SERVICE_KEY = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!;
const BACHS_API_KEY = Deno.env.get('BACHS_API_KEY') ?? '';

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
};

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders(req) });
  if (req.method !== 'POST') return json(req, 405, { error: 'Use POST.' });
  if (!BACHS_API_KEY) return json(req, 503, { error: 'Payments are not set up yet.' });

  let input: { merchant?: unknown; name?: unknown; phone?: unknown; items?: unknown; channel?: unknown };
  try { input = await req.json(); } catch { return json(req, 400, { error: 'Send JSON.' }); }

  const merchant = typeof input.merchant === 'string' ? input.merchant : '';
  const name = typeof input.name === 'string' ? input.name.trim() : '';
  const phone = typeof input.phone === 'string' ? input.phone : '';
  const items = Array.isArray(input.items) ? input.items : [];
  const channel = input.channel === 'whatsapp' ? 'whatsapp' : 'web';
  if (!merchant || name.length < 1 || name.length > 80) return json(req, 400, { error: 'Enter your name.' });
  if (!/^\+?[0-9\s().-]{10,20}$/.test(phone)) return json(req, 400, { error: 'Enter a phone number like 0803 123 4567.' });

  // Act as the caller so pricing follows their account, not ours.
  const asCaller = createClient(SUPABASE_URL, ANON_KEY, {
    auth: { persistSession: false },
    global: { headers: { Authorization: req.headers.get('Authorization') ?? `Bearer ${ANON_KEY}` } },
  });
  const { data: rows, error } = await asCaller.rpc('checkout', {
    p_merchant_slug: merchant, p_name: name, p_phone: phone, p_items: items, p_channel: channel,
  });
  if (error) {
    const known = BUYER_ERRORS[error.message];
    if (known) return json(req, known[0], { error: known[1], detail: error.details ?? undefined });
    console.error('checkout failed', error);
    return json(req, 500, { error: 'Could not place the order. Try again.' });
  }
  const order = (rows as { order_reference: string; tracking_token: string; subtotal_kobo: number }[])[0];

  const { data: minutes } = await admin.rpc('order_hold_minutes', { p_order_reference: order.order_reference });
  const body = checkoutSessionBody({
    orderReference: order.order_reference,
    subtotalKobo: BigInt(order.subtotal_kobo),
    merchantSlug: merchant,
    trackingToken: order.tracking_token,
    siteUrl: SITE_URL,
    expiresInMinutes: typeof minutes === 'number' ? minutes : 15,
  });

  const base = BACHS_API_KEY.startsWith('sk_live_') ? BACHS_LIVE_API : BACHS_SANDBOX_API;
  let session: { checkout_id?: string; checkout_url?: string } | null = null;
  try {
    const res = await fetch(`${base}/v1/checkout-sessions`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${BACHS_API_KEY}`,
        'Content-Type': 'application/json',
        'Idempotency-Key': `checkout-${order.order_reference}`,
      },
      body: JSON.stringify(body),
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
  });
  if (attachError) console.error('attach_checkout failed', attachError); // payment still settles by reference

  return json(req, 200, {
    checkout_url: session.checkout_url,
    order_reference: order.order_reference,
    subtotal_kobo: order.subtotal_kobo,
    tracking_url: `${SITE_URL}/t/${order.tracking_token}`,
  });
});
