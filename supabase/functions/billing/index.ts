// POST /functions/v1/billing   (store owner)
//   Body: { merchant_id, period: 'month' | 'year', coupon? }   Woriki Pro
//   Body: { throne_bid_id }                                     a won Throne bid
//   Body: { merchant_id, featured_weeks: 1 | 2 | 4 }            a Featured spot on Market
//
// Opens a naira checkout for Woriki Pro (₦15,000 a month or ₦144,000 a
// year), a Featured spot on Market by the week, or the Throne bid a store won. The price is set in the
// database, never by the browser. When Bachs confirms the payment,
// bachs-webhook switches Pro on (activate_pro) or puts the crown on
// (pay_throne) or features the store (activate_featured). A coupon (e.g. 20% off from an invite) is checked and
// applied in the database too.
import { createClient } from 'npm:@supabase/supabase-js@2';
import { BACHS_LIVE_API, BACHS_SANDBOX_API, koboToDecimal } from '../_shared/bachs.ts';
import { corsHeaders, json, SITE_URL } from '../_shared/http.ts';
import { paymentsLive, testModeOn } from '../_shared/testmode.ts';

const SUPABASE_URL = Deno.env.get('SUPABASE_URL')!;
const admin = createClient(SUPABASE_URL, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, { auth: { persistSession: false } });
const KEY = Deno.env.get('BACHS_API_KEY') ?? '';

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders(req) });
  if (req.method !== 'POST') return json(req, 405, { error: 'Use POST.' });
  if (!KEY) return json(req, 503, { error: 'Payments are not set up yet.' });
  const caller = createClient(SUPABASE_URL, Deno.env.get('SUPABASE_ANON_KEY')!, { auth: { persistSession: false }, global: { headers: { Authorization: req.headers.get('Authorization') ?? '' } } });
  const { data: { user } } = await caller.auth.getUser();
  if (!user) return json(req, 401, { error: 'Sign in again.' });
  let input: { merchant_id?: unknown; period?: unknown; coupon?: unknown; throne_bid_id?: unknown; featured_weeks?: unknown };
  try { input = await req.json(); } catch { return json(req, 400, { error: 'Send JSON.' }); }

  // The checkout page itself, the same for Pro and the Throne.
  const open = async (p: { reference: string; amount_kobo: number }, merchantId: string, metadata: Record<string, unknown>, success: string, cancel: string) => {
    // Practice money (the sandbox key) only in test mode.
    if (!paymentsLive() && !(await testModeOn())) return json(req, 503, { error: 'Online payment is not available right now. Try again later.' });
    const { data: m } = await admin.from('merchants').select('name').eq('id', merchantId).single();
    const base = KEY.startsWith('sk_live_') ? BACHS_LIVE_API : BACHS_SANDBOX_API;
    const res = await fetch(`${base}/v1/checkout-sessions`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${KEY}`, 'Content-Type': 'application/json', 'Idempotency-Key': `${p.reference.slice(0, 3).toLowerCase()}-${p.reference}` },
      body: JSON.stringify({
        pricing: { currency: 'NGN', amount: koboToDecimal(p.amount_kobo) },
        payment_method_types: ['NGN_CARD', 'NGN_BANK_TRANSFER'],
        reference: p.reference,
        customer: { email: user.email, name: m?.name ?? undefined },
        metadata: { merchant_id: merchantId, ...metadata },
        success_url: `${SITE_URL}${success}`,
        cancel_url: `${SITE_URL}${cancel}`,
        expires_in_minutes: 60,
      }),
    });
    const session = res.ok ? await res.json() : null;
    if (!session?.checkout_url) { console.error('checkout failed', p.reference, res.status, await res.text().catch(() => '')); return json(req, 502, { error: 'The payment page could not be opened. Try again.' }); }
    return json(req, 200, { checkout_url: session.checkout_url });
  };

  if (typeof input.throne_bid_id === 'string') {
    const { data: pay, error } = await admin.rpc('start_throne_payment', { p_bid: input.throne_bid_id, p_user: user.id });
    if (error?.message.includes('not_payable')) return json(req, 409, { error: 'This bid cannot be paid: the 24 hours to pay may have passed.' });
    if (error || !pay) return json(req, 403, { error: 'Only the store owner can pay for the Throne.' });
    const p = pay as { reference: string; amount_kobo: number; market: string; merchant_id: string };
    return open(p, p.merchant_id, { kind: 'woriki_throne', market: p.market }, '/app/grow?throne=paid#throne', '/app/grow#throne');
  }

  if (input.featured_weeks !== undefined) {
    const weeks = Number(input.featured_weeks);
    if (![1, 2, 4].includes(weeks) || typeof input.merchant_id !== 'string') return json(req, 400, { error: 'Choose 1, 2 or 4 weeks.' });
    const { data: pay, error } = await admin.rpc('start_featured_payment', { p_merchant: input.merchant_id, p_weeks: weeks, p_user: user.id });
    if (error?.message.includes('list_first')) return json(req, 409, { error: 'List your store on Woriki Market first. Only verified stores can be listed.' });
    if (error?.message.includes('featured_full')) return json(req, 409, { error: 'Every Featured spot is taken right now. Try again when one frees up.' });
    if (error || !pay) return json(req, 403, { error: 'Only the store owner can pay for a Featured spot.' });
    return open(pay as { reference: string; amount_kobo: number }, input.merchant_id, { kind: 'woriki_featured', weeks }, '/app/grow?featured=paid', '/app/grow');
  }

  const period = input.period === 'year' ? 'year' : input.period === 'month' ? 'month' : null;
  if (!period || typeof input.merchant_id !== 'string') return json(req, 400, { error: 'Choose monthly or yearly.' });
  const coupon = typeof input.coupon === 'string' && input.coupon.trim() ? input.coupon.trim().slice(0, 20) : null;
  const { data: pay, error } = await admin.rpc('start_pro_payment', { p_merchant: input.merchant_id, p_period: period, p_user: user.id, p_coupon: coupon });
  if (error?.message.includes('coupon_in_use')) return json(req, 409, { error: 'That coupon is waiting on a payment you started. Finish it, or try again in an hour.' });
  if (error?.message.includes('coupon_monthly_only')) return json(req, 400, { error: 'The Pro offer is 50% off monthly Pro. Choose Monthly to use it.' });
  if (error?.message.includes('coupon_invalid')) return json(req, 400, { error: 'That coupon cannot be used. It may be used up or out of date.' });
  if (error || !pay) return json(req, 403, { error: 'Only the store owner can pay for Pro.' });
  return open(pay as { reference: string; amount_kobo: number }, input.merchant_id, { kind: 'woriki_pro', period, coupon: coupon ?? undefined }, '/app/grow?pro=paid', '/app/grow');
});
