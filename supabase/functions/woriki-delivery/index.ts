// POST /functions/v1/woriki-delivery   (courier prices at checkout)
//
// { action: 'quote', merchant, items: [{ variant_id, quantity }], name, phone, email?, address: { address, city, state } }
//     Anyone at checkout. Live courier prices from Woriki's account (Woriki Delivery,
//     with Woriki's markup), or from the store's own courier account (exactly the
//     courier's price, paid to the store). The quote is saved on the server; checkout
//     takes the fee from it by id, so the browser cannot change a price.
// { action: 'status', merchant_id }                                   store team
//     Whether Woriki Delivery is on for this store, and its pickup address.
// { action: 'pickup', merchant_id, name, phone, email?, address }     store owner
//     Registers the store's pickup address under Woriki's courier account.
//
// Off until an admin switches on 'woriki_delivery' and the store's delivery mode.
import { createClient } from 'npm:@supabase/supabase-js@2';
import { platformKey, quoteTo, reason, sb, shipFor, type Ship } from '../_shared/courier.ts';
import { buyerFee, cleanAddress, fullAddress, readMarkup, WORIKI_SHIPPING_EMAIL } from '../_shared/delivery.ts';
import { corsHeaders, foreignOrigin, json, trustOrigin } from '../_shared/http.ts';

const SUPABASE_URL = Deno.env.get('SUPABASE_URL')!;
const ANON_KEY = Deno.env.get('SUPABASE_ANON_KEY')!;
const admin = createClient(SUPABASE_URL, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, { auth: { persistSession: false } });

const GATE_ERRORS: Record<string, [number, string]> = {
  delivery_not_available: [409, 'Courier prices are not available for this store. The store will confirm delivery with you.'],
  too_many_quotes: [429, 'Too many price checks from this connection. Wait a few minutes.'],
};

async function ipHash(req: Request): Promise<string | null> {
  const ip = req.headers.get('cf-connecting-ip') ?? req.headers.get('x-forwarded-for')?.split(',')[0]?.trim() ?? '';
  if (!ip) return null;
  const d = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(`woriki-delivery:${ip}`));
  return Array.from(new Uint8Array(d)).map((b) => b.toString(16).padStart(2, '0')).join('');
}

Deno.serve(async (req) => {
  const host = foreignOrigin(req);
  if (host) {
    const { data: slug } = await admin.rpc('store_for_domain', { p_host: host });
    if (typeof slug === 'string') trustOrigin(req);
  }
  if (req.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders(req) });
  if (req.method !== 'POST') return json(req, 405, { error: 'Use POST.' });
  const key = platformKey();

  let input: Record<string, unknown>;
  try { input = await req.json(); } catch { return json(req, 400, { error: 'Send JSON.' }); }
  const str = (k: string, max = 200) => (typeof input[k] === 'string' ? (input[k] as string).trim().slice(0, max) : '');
  const action = str('action', 20);

  if (action === 'quote') {
    const merchant = str('merchant', 60);
    const name = str('name', 80), phone = str('phone', 20), email = str('email', 120);
    const place = cleanAddress(input.address as Record<string, unknown>);
    if (!name || !/^\+?[0-9\s().-]{10,20}$/.test(phone)) return json(req, 400, { error: 'Enter your name and phone first.' });
    if (place.address.length < 5) return json(req, 400, { error: 'Enter the delivery address.' });
    const lines = (Array.isArray(input.items) ? input.items : []).slice(0, 50) as { variant_id?: unknown; quantity?: unknown }[];
    if (lines.length === 0) return json(req, 400, { error: 'Your cart is empty.' });

    const { data: merchantId, error: gate } = await admin.rpc('allow_delivery_quote', { p_merchant_slug: merchant, p_ip_hash: await ipHash(req) });
    if (gate) {
      const known = GATE_ERRORS[gate.message];
      return json(req, known?.[0] ?? 500, { error: known?.[1] ?? 'Could not check delivery prices. Try again.' });
    }
    // Prices and names come from the database, not the browser.
    const ids = lines.map((l) => String(l.variant_id ?? '')).filter((x) => /^[0-9a-f-]{36}$/.test(x));
    const { data: vars } = await admin.from('product_variants').select('id, label, retail_price_kobo, products(name, weight_kg)')
      .eq('merchant_id', merchantId as string).eq('is_active', true).in('id', ids);
    const byId = new Map((vars ?? []).map((v) => [v.id as string, v as unknown as { label: string; retail_price_kobo: number; products: { name: string; weight_kg: number | null } }]));
    const items = lines.flatMap((l) => {
      const v = byId.get(String(l.variant_id));
      const qty = Math.min(Math.max(Math.floor(Number(l.quantity) || 0), 1), 10000);
      return v ? [{ name: `${v.products.name} ${v.label}`.trim(), quantity: qty, unit_price_kobo: Number(v.retail_price_kobo), weight_kg: v.products.weight_kg == null ? null : Number(v.products.weight_kg) }] : [];
    });
    if (items.length === 0) return json(req, 400, { error: 'These products are not on sale any more.' });

    // Woriki Delivery when it is on for the store; otherwise the store's own courier account.
    const via = await shipFor(admin, merchantId as string);
    if (!via || (via.by === 'store' && via.ship.charge_buyer === false)) return json(req, 409, { error: GATE_ERRORS.delivery_not_available[1] });
    const ship: Ship = { api_key: via.ship.api_key, sender_address_code: Number(via.ship.sender_address_code), category_id: via.ship.category_id };
    const q = await quoteTo(ship, { name, phone, email: email || null }, place, items, `Q-${crypto.randomUUID().slice(0, 8)}`);
    if (!q.ok) return json(req, 400, { error: q.error });
    if (q.couriers.length === 0) return json(req, 409, { error: 'No courier delivers to this address right now. Choose pickup, or try another address.' });

    const { data: setting } = await admin.from('platform_settings').select('value').eq('key', 'delivery_markup').maybeSingle();
    // The store's own courier: the buyer pays exactly what the courier charges, to the store.
    const markup = via.by === 'woriki' ? readMarkup(setting?.value) : { flat_kobo: 0, percent: 0 };
    const couriers = q.couriers.slice(0, 12).map((c) => ({
      courier_id: c.courier_id, service_code: c.service_code, name: c.name, image: c.image ?? null, eta: c.eta ?? null,
      cost_kobo: c.fee_kobo, fee_kobo: via.by === 'woriki' ? buyerFee(c.fee_kobo, markup) : c.fee_kobo,
    }));
    const { data: saved, error } = await admin.from('delivery_quotes').insert({
      merchant_id: merchantId, ip_hash: await ipHash(req), request_token: q.request_token, couriers, address: place, account: via.by,
      // What was priced: each piece and how many, so the order must match before it can use this price.
      items: Object.entries(lines.reduce((m: Record<string, number>, l) => {
        const id = String(l.variant_id ?? '');
        if (byId.has(id)) m[id] = (m[id] ?? 0) + Math.min(Math.max(Math.floor(Number(l.quantity) || 0), 1), 10000);
        return m;
      }, {})).map(([variant_id, quantity]) => ({ variant_id, quantity })).sort((a, b) => (a.variant_id < b.variant_id ? -1 : 1)),
    }).select('id').single();
    if (error || !saved) return json(req, 500, { error: 'Could not save the delivery prices. Try again.' });
    // The buyer sees the fee only; what the courier charges Woriki stays private.
    return json(req, 200, {
      quote_id: saved.id,
      couriers: couriers.map(({ cost_kobo: _cost, service_code: _code, ...c }) => c).sort((a, b) => a.fee_kobo - b.fee_kobo),
      cheapest: q.cheapest ?? null,
      expires_in_minutes: 30,
    });
  }

  if (!key) return json(req, 503, { error: 'Woriki Delivery is not set up yet.' });
  // Store team actions: signed in, and a member of the store.
  const caller = createClient(SUPABASE_URL, ANON_KEY, { auth: { persistSession: false }, global: { headers: { Authorization: req.headers.get('Authorization') ?? '' } } });
  const { data: { user } } = await caller.auth.getUser();
  if (!user) return json(req, 401, { error: 'Sign in again.' });
  const merchantId = str('merchant_id', 40);
  // Owners, Woriki admins, and staff the owner lets handle orders (on Pro).
  let { data: member, error: permErr } = await caller.rpc('member_can', { p_perm: 'orders', p_merchant: merchantId });
  if (permErr) ({ data: member } = await caller.rpc('is_member', { p_merchant_id: merchantId })); // before migration 65
  if (member !== true) return json(req, 403, { error: 'You cannot book couriers for this store. Ask the owner to tick Orders for you.' });

  if (action === 'status') {
    const { data: on } = await admin.rpc('woriki_delivery_on', { p_merchant: merchantId });
    const { data: s } = await admin.from('platform_settings').select('value').eq('key', 'woriki_delivery').maybeSingle();
    const { data: m } = await admin.from('merchants').select('delivery_mode').eq('id', merchantId).single();
    const { data: p } = await admin.from('woriki_pickups').select('sender, updated_at').eq('merchant_id', merchantId).maybeSingle();
    return json(req, 200, { live: on === true, offered: s?.value === true && m?.delivery_mode === 'woriki', pickup: p ?? null });
  }

  if (action === 'pickup') {
    const { data: owner } = await caller.rpc('is_owner', { p_merchant_id: merchantId });
    if (owner !== true) return json(req, 403, { error: 'Only the store owner can set the pickup address.' });
    const { data: s } = await admin.from('platform_settings').select('value').eq('key', 'woriki_delivery').maybeSingle();
    const { data: m } = await admin.from('merchants').select('delivery_mode, category').eq('id', merchantId).single();
    if (s?.value !== true || m?.delivery_mode !== 'woriki') return json(req, 409, { error: 'Woriki Delivery is not open for your store yet.' });
    // The pickup is registered with Woriki's shipping inbox, not the owner's email: Shipbubble's mail comes to Woriki.
    const v = await sb(key, '/shipping/address/validate', { name: str('name', 80), email: WORIKI_SHIPPING_EMAIL, phone: str('phone', 20), address: fullAddress(str('address'), str('city', 80), str('state', 40)) });
    if (!v.ok) return json(req, 400, { error: `Pickup address: ${reason(v)}` });
    const d = v.data.data as Record<string, unknown>;
    const cats = await sb(key, '/shipping/labels/categories');
    const list = Array.isArray(cats.data.data) ? (cats.data.data as { category_id: number; category: string }[]) : [];
    const want = String(m?.category ?? '').toLowerCase();
    const cat = list.find((c) => want && (c.category.toLowerCase().includes(want.split(' ')[0]) || want.includes(c.category.toLowerCase().slice(0, 5)))) ?? list.find((c) => /accessor/i.test(c.category)) ?? list[0];
    const { error } = await admin.from('woriki_pickups').upsert({
      merchant_id: merchantId, sender_address_code: Number(d.address_code), category_id: cat?.category_id ?? null,
      sender: { name: d.name, phone: d.phone, email: d.email, address: d.formatted_address, lat: d.latitude, lng: d.longitude },
      updated_at: new Date().toISOString(),
    });
    if (error) return json(req, 500, { error: 'Could not save. Try again.' });
    return json(req, 200, { ok: true, address: d.formatted_address });
  }

  return json(req, 400, { error: 'Unknown action.' });
});
