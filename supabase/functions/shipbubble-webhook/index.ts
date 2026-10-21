// POST /functions/v1/shipbubble-webhook   (set this URL in each store's Shipbubble dashboard)
//
// Every courier step (picked up, in transit, out for delivery, delivered,
// new waybill, new ETA) arrives here and moves the Woriki order forward on
// its own; the buyer's tracking page and emails follow. Nothing is trusted
// until the signature matches the key of the account that booked it: the
// store's own Shipbubble key, or Woriki's for Woriki Delivery orders.
import { createClient } from 'npm:@supabase/supabase-js@2';
import { updateFromShipbubble, verifyShipbubbleSignature } from '../_shared/shipbubble.ts';
import { platformKey } from '../_shared/courier.ts';

const admin = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, { auth: { persistSession: false } });

Deno.serve(async (req) => {
  if (req.method !== 'POST') return new Response('Use POST', { status: 405 });
  const raw = await req.text();
  if (raw.length > 100_000) return new Response('Too large', { status: 413 });
  let payload: Record<string, unknown>;
  try { payload = JSON.parse(raw); } catch { return new Response('Bad JSON', { status: 400 }); }
  const update = updateFromShipbubble(payload);
  if (!update) return new Response('ignored', { status: 200 }); // wallet alerts and the like

  // Find the store this shipment belongs to, then check the signature with its key.
  const { data: order } = await admin.from('orders').select('merchant_id, delivery_by').eq('courier_order_id', update.courierOrderId).maybeSingle();
  if (!order) return new Response('unknown shipment', { status: 200 }); // not ours: do not make them retry
  const { data: ship } = order.delivery_by === 'woriki'
    ? { data: { api_key: platformKey() } }
    : await admin.from('merchant_shipping').select('api_key').eq('merchant_id', order.merchant_id).maybeSingle();
  if (!ship?.api_key || !(await verifyShipbubbleSignature(raw, req.headers.get('x-ship-signature'), ship.api_key))) {
    return new Response('Invalid signature', { status: 401 });
  }

  const { data, error } = await admin.rpc('apply_courier_update', {
    p_courier_order_id: update.courierOrderId, p_status: update.status, p_note: update.note, p_courier: update.courier,
    p_waybill: update.waybill, p_location: update.location, p_eta: update.eta, p_tracking_url: update.trackingUrl,
    p_ship_from: update.shipFrom, p_ship_to: update.shipTo,
  });
  if (error) { console.error('apply_courier_update failed', error); return new Response('Retry later', { status: 500 }); }
  return new Response(String(data ?? 'ok'), { status: 200 });
});
