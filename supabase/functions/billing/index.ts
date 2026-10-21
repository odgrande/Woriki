// POST /functions/v1/billing   Body: { merchant_id, period: 'month' | 'year' }   (store owner)
//
// Opens a naira checkout for Woriki Pro: ₦25,000 for a month or ₦240,000
// for a year. The price is set in the database, never by the browser. When
// Bachs confirms the payment, bachs-webhook switches Pro on (activate_pro).
import { createClient } from 'npm:@supabase/supabase-js@2';
import { BACHS_LIVE_API, BACHS_SANDBOX_API, koboToDecimal } from '../_shared/bachs.ts';
import { corsHeaders, json, SITE_URL } from '../_shared/http.ts';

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
  let input: { merchant_id?: unknown; period?: unknown };
  try { input = await req.json(); } catch { return json(req, 400, { error: 'Send JSON.' }); }
  const period = input.period === 'year' ? 'year' : input.period === 'month' ? 'month' : null;
  if (!period || typeof input.merchant_id !== 'string') return json(req, 400, { error: 'Choose monthly or yearly.' });

  const { data: pay, error } = await admin.rpc('start_pro_payment', { p_merchant: input.merchant_id, p_period: period, p_user: user.id });
  if (error || !pay) return json(req, 403, { error: 'Only the store owner can pay for Pro.' });
  const p = pay as { reference: string; amount_kobo: number };
  const { data: m } = await admin.from('merchants').select('name').eq('id', input.merchant_id).single();

  const base = KEY.startsWith('sk_live_') ? BACHS_LIVE_API : BACHS_SANDBOX_API;
  const res = await fetch(`${base}/v1/checkout-sessions`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${KEY}`, 'Content-Type': 'application/json', 'Idempotency-Key': `pro-${p.reference}` },
    body: JSON.stringify({
      pricing: { currency: 'NGN', amount: koboToDecimal(p.amount_kobo) },
      payment_method_types: ['NGN_CARD', 'NGN_BANK_TRANSFER'],
      reference: p.reference,
      customer: { email: user.email, name: m?.name ?? undefined },
      metadata: { kind: 'woriki_pro', merchant_id: input.merchant_id, period },
      success_url: `${SITE_URL}/app/grow?pro=paid`,
      cancel_url: `${SITE_URL}/app/grow`,
      expires_in_minutes: 60,
    }),
  });
  const session = res.ok ? await res.json() : null;
  if (!session?.checkout_url) { console.error('pro checkout failed', res.status, await res.text().catch(() => '')); return json(req, 502, { error: 'The payment page could not be opened. Try again.' }); }
  return json(req, 200, { checkout_url: session.checkout_url });
});
