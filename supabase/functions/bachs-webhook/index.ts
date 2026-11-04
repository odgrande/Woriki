// POST /functions/v1/bachs-webhook  (configure this URL in the Bachs developer portal)
//
// Trusts nothing until the Bachs signature checks out. Each event id is
// processed once; confirm_payment is idempotent on the payment reference as
// a second line of defence. Returning non-2xx makes Bachs retry.
import { createClient } from 'npm:@supabase/supabase-js@2';
import { capabilityFromEvent, paymentFromEvent, verifyBachsSignature } from '../_shared/bachs.ts';
import { feeFromEvent, payoutState } from '../_shared/payout.ts';
import { bookAfterPayment, bookPaid, buyerPaidCourier, ORDER_FIELDS, platformKey, type Ship } from '../_shared/courier.ts';
import { naira } from '../_shared/emails.ts';

const admin = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, {
  auth: { persistSession: false },
});
// Two Bachs endpoints post here: our own account's events and the stores'
// connected-account events, each with its own signing secret. The previous
// secret stays valid during a rotation.
const SECRETS = [Deno.env.get('BACHS_WEBHOOK_SECRET'), Deno.env.get('BACHS_CONNECT_WEBHOOK_SECRET'), Deno.env.get('BACHS_WEBHOOK_SECRET_PREVIOUS')]
  .filter((s): s is string => Boolean(s));

/**
 * Stores that switched on automatic booking: as soon as an order is paid, the
 * courier the buyer paid for (or the cheapest, within the store's limit) is
 * booked, and the waybill and tracking follow by themselves. A failure never
 * blocks the payment; it is noted on the order so the seller can book it from
 * Orders.
 */
async function autoBookIfOn(reference: string) {
  try {
    const { data: order } = await admin.from('orders').select(ORDER_FIELDS).eq('reference', reference).maybeSingle();
    if (!order || order.status !== 'paid' || (order.delivery as { method?: string } | null)?.method !== 'delivery') return;
    // Woriki Delivery: the buyer paid for a Woriki courier; book it from Woriki's account.
    if (order.delivery_by === 'woriki') {
      const key = platformKey();
      const { data: p } = await admin.from('woriki_pickups').select('sender_address_code, category_id').eq('merchant_id', order.merchant_id).maybeSingle();
      const b = key && p
        ? await bookPaid(admin, { api_key: key, sender_address_code: Number(p.sender_address_code), category_id: p.category_id }, order as Record<string, unknown>)
        : { ok: false as const, error: 'Woriki Delivery is not set up for this store.' };
      if (!b.ok) await admin.rpc('add_order_note', { p_order_reference: reference, p_note: `Woriki Delivery booking did not go through: ${b.error} Woriki will book it.` });
      return;
    }
    const { data: ship } = await admin.from('merchant_shipping').select('*').eq('merchant_id', order.merchant_id).maybeSingle();
    if (!ship) return;
    if (!ship.auto_book) {
      // Booking by itself is off, but the buyer paid for a courier: remind the seller to book it.
      if (buyerPaidCourier(order as Record<string, unknown>)) {
        await admin.rpc('add_order_note', { p_order_reference: reference, p_note: `The buyer paid ${naira(Number(order.delivery_fee_kobo))} for delivery by ${(order.courier_choice as { name?: string } | null)?.name ?? 'a courier'}. Book it from Orders.` });
      }
      return;
    }
    // The courier the buyer paid for, or the cheapest within the store's limit.
    const b = await bookAfterPayment(admin, ship as Ship, order as Record<string, unknown>);
    if (!b.ok) await admin.rpc('add_order_note', { p_order_reference: reference, p_note: `Automatic courier booking did not go through: ${b.error} Book it from Orders.` });
  } catch (e) {
    console.error('auto-book failed', reference, e);
  }
}

Deno.serve(async (req) => {
  if (req.method !== 'POST') return new Response('Use POST', { status: 405 });
  if (SECRETS.length === 0) return new Response('Webhook secret not configured', { status: 503 });

  const raw = await req.text(); // raw bytes first: re-serialised JSON would break the signature
  if (!(await verifyBachsSignature(raw, req.headers, SECRETS))) {
    return new Response('Invalid signature', { status: 400 });
  }

  let event: { id?: string; type?: string; data?: Record<string, unknown> };
  try { event = JSON.parse(raw); } catch { return new Response('Bad JSON', { status: 400 }); }
  if (!event.id || !event.type) return new Response('Not an event', { status: 400 });

  const { data: seen } = await admin.from('payment_events').select('id').eq('id', event.id).maybeSingle();
  if (seen) return new Response('Already processed', { status: 200 });

  // A store's own Bachs account changed what it can do (payouts setup).
  const capability = capabilityFromEvent(event);
  if (capability) {
    const { error } = await admin.rpc('set_payment_capability', {
      p_account: capability.account, p_capability: capability.capability, p_status: capability.status,
    });
    if (error) { console.error('set_payment_capability failed', event.id, error); return new Response('Retry later', { status: 500 }); }
  }

  // A verified store's withdrawal (PAY-...) landed or failed.
  if ((event.type === 'payout.paid' || event.type === 'payout.failed') && typeof event.data?.reference === 'string' && event.data.reference.startsWith('PAY-')) {
    const st = payoutState(event.data);
    if (st) {
      const { error } = await admin.rpc('direct_payout_update', { p_reference: event.data.reference, p_status: event.type === 'payout.paid' ? 'paid' : 'failed', p_bachs_id: st.id, p_fee_kobo: st.fee_kobo, p_note: event.type === 'payout.failed' ? st.note : null });
      if (error) { console.error('direct_payout_update failed', event.id, error); return new Response('Retry later', { status: 500 }); }
    }
  }

  const payment = paymentFromEvent(event);
  // Which account the money landed in: none means Woriki's own, otherwise a store's connected account.
  const landedIn = typeof (event as { account?: unknown }).account === 'string' ? (event as { account: string }).account : null;
  // Woriki's own charges (Pro, Featured, Throne) count only when paid into Woriki's account,
  // never when a store charges itself with a Woriki-looking reference.
  if (payment && landedIn && /^(PRO|FEA|THR)-/.test(payment.orderReference)) {
    console.warn('woriki reference paid into a store account, ignored', payment.orderReference, landedIn);
    await admin.from('payment_events').insert({ id: event.id, type: event.type, order_ref: payment.orderReference, payload: event });
    return new Response('ok', { status: 200 });
  }
  // An order counts only when paid into the account its checkout was opened for.
  if (payment && !/^(PRO|FEA|THR)-/.test(payment.orderReference)) {
    const { data: o } = await admin.from('orders').select('paid_into').eq('reference', payment.orderReference).maybeSingle();
    // No account on the order means its checkout was opened on Woriki's own account.
    if (o && (o.paid_into ?? null) !== landedIn) {
      console.warn('order paid into a different account, ignored', payment.orderReference, landedIn);
      await admin.from('payment_events').insert({ id: event.id, type: event.type, order_ref: payment.orderReference, payload: event });
      return new Response('ok', { status: 200 });
    }
  }
  // A Woriki Pro payment (PRO-...) switches Pro on instead of filling an order.
  if (payment && payment.orderReference.startsWith('PRO-')) {
    const { data: r, error } = await admin.rpc('activate_pro', { p_reference: payment.orderReference, p_amount_kobo: Number(payment.amountKobo) });
    if (error) { console.error('activate_pro failed', event.id, error); return new Response('Retry later', { status: 500 }); }
    console.log('pro payment', payment.orderReference, r);
    await admin.from('payment_events').insert({ id: event.id, type: event.type, order_ref: payment.orderReference, payload: event });
    return new Response('ok', { status: 200 });
  }
  // A Featured spot (FEA-...) puts the store first on Woriki Market.
  if (payment && payment.orderReference.startsWith('FEA-')) {
    const { data: r, error } = await admin.rpc('activate_featured', { p_reference: payment.orderReference, p_amount_kobo: Number(payment.amountKobo) });
    if (error) { console.error('activate_featured failed', event.id, error); return new Response('Retry later', { status: 500 }); }
    console.log('featured payment', payment.orderReference, r);
    await admin.from('payment_events').insert({ id: event.id, type: event.type, order_ref: payment.orderReference, payload: event });
    return new Response('ok', { status: 200 });
  }
  // A Throne payment (THR-...) puts the crown on the winning store.
  if (payment && payment.orderReference.startsWith('THR-')) {
    const { data: r, error } = await admin.rpc('pay_throne', { p_reference: payment.orderReference, p_amount_kobo: Number(payment.amountKobo) });
    if (error) { console.error('pay_throne failed', event.id, error); return new Response('Retry later', { status: 500 }); }
    console.log('throne payment', payment.orderReference, r);
    await admin.from('payment_events').insert({ id: event.id, type: event.type, order_ref: payment.orderReference, payload: event });
    return new Response('ok', { status: 200 });
  }
  if (payment) {
    const { error } = await admin.rpc('confirm_payment', {
      p_order_reference: payment.orderReference,
      p_payment_reference: payment.paymentReference,
      p_amount_kobo: Number(payment.amountKobo),
    });
    if (error && error.message !== 'order_not_found') {
      console.error('confirm_payment failed', event.id, error);
      return new Response('Retry later', { status: 500 }); // not recorded, so the retry is processed
    }
    if (error) console.warn('payment for unknown order', payment.orderReference);
    if (payment.note) await admin.rpc('add_order_note', { p_order_reference: payment.orderReference, p_note: payment.note });
    // Paid into Woriki's own account: Bachs's real fee comes off what Woriki owes the store.
    const fee = (event as { account?: unknown }).account ? null : feeFromEvent(event.data);
    if (!error && fee !== null) {
      const { error: feeError } = await admin.rpc('set_order_processing_fee', { p_order_reference: payment.orderReference, p_fee_kobo: Number(fee) });
      if (feeError) console.error('set_order_processing_fee failed', event.id, feeError);
    }
    // Keep the buyer's email (collected on the payment page) for delivery updates.
    const buyerEmail = (event.data?.customer as { email?: unknown } | undefined)?.email;
    if (typeof buyerEmail === 'string') await admin.rpc('set_buyer_email', { p_order_reference: payment.orderReference, p_email: buyerEmail });
    if (!error) await autoBookIfOn(payment.orderReference);
  }

  await admin.from('payment_events').insert({
    id: event.id,
    type: event.type,
    order_ref: payment?.orderReference ?? (typeof event.data?.reference === 'string' ? event.data.reference : null),
    payload: event,
  });
  return new Response('ok', { status: 200 });
});
