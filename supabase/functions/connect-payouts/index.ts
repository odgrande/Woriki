// POST /functions/v1/connect-payouts   Body: { merchant_id, action: 'start' | 'refresh' }
//
// Lets a store owner get paid straight into their own bank account.
//   start:   creates the store's own Bachs account (once), then returns a
//            hosted Bachs link where the owner adds their details and bank.
//   refresh: re-reads the account's capabilities from Bachs.
// Bachs also sends capability.updated to bachs-webhook, which is what turns
// direct payments on; refresh is only so the owner does not have to wait.
import { createClient } from 'npm:@supabase/supabase-js@2';
import { BACHS_LIVE_API, BACHS_SANDBOX_API, connectAccountBody } from '../_shared/bachs.ts';
import { corsHeaders, json, SITE_URL } from '../_shared/http.ts';

const SUPABASE_URL = Deno.env.get('SUPABASE_URL')!;
const ANON_KEY = Deno.env.get('SUPABASE_ANON_KEY')!;
const admin = createClient(SUPABASE_URL, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, { auth: { persistSession: false } });
const KEY = Deno.env.get('BACHS_API_KEY') ?? '';
const BASE = KEY.startsWith('sk_live_') ? BACHS_LIVE_API : BACHS_SANDBOX_API;

async function bachs(path: string, body?: unknown, idempotencyKey?: string) {
  const res = await fetch(`${BASE}${path}`, {
    method: body === undefined ? 'GET' : 'POST',
    headers: {
      Authorization: `Bearer ${KEY}`, 'Content-Type': 'application/json',
      ...(idempotencyKey ? { 'Idempotency-Key': idempotencyKey } : {}),
    },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const text = await res.text();
  let data: Record<string, unknown> = {};
  try { data = JSON.parse(text); } catch { /* not JSON */ }
  return { ok: res.ok, status: res.status, data, text };
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders(req) });
  if (req.method !== 'POST') return json(req, 405, { error: 'Use POST.' });
  if (!KEY) return json(req, 503, { error: 'Payouts are not set up yet.' });

  const asCaller = createClient(SUPABASE_URL, ANON_KEY, {
    auth: { persistSession: false },
    global: { headers: { Authorization: req.headers.get('Authorization') ?? '' } },
  });
  const { data: { user } } = await asCaller.auth.getUser();
  if (!user?.email) return json(req, 401, { error: 'Sign in again.' });

  let input: { merchant_id?: unknown; action?: unknown };
  try { input = await req.json(); } catch { return json(req, 400, { error: 'Send JSON.' }); }
  const merchantId = typeof input.merchant_id === 'string' ? input.merchant_id : '';

  const { data: role } = await admin.from('merchant_members').select('role').eq('merchant_id', merchantId).eq('user_id', user.id).maybeSingle();
  if (role?.role !== 'owner') return json(req, 403, { error: 'Only the store owner can set up payouts.' });
  const { data: m } = await admin.from('merchants').select('id, name, bachs_account_id').eq('id', merchantId).single();
  if (!m) return json(req, 404, { error: 'Store not found.' });

  let account = m.bachs_account_id as string | null;
  if (!account) {
    const created = await bachs('/v1/accounts', connectAccountBody({ email: user.email, storeName: m.name, merchantId }), `woriki-account-${merchantId}`);
    if (!created.ok || typeof created.data.id !== 'string') {
      console.error('bachs account create failed', created.status, created.text.slice(0, 500));
      // Woriki's own Bachs account must hold the connect capability first.
      return json(req, 503, { error: 'Direct payouts are opening soon. Until then, payments reach Woriki and we pay you out.' });
    }
    account = created.data.id;
    await admin.rpc('set_payment_account', { p_merchant: merchantId, p_account: account });
    // A new account holds only USD; without NGN, naira sales would convert to dollars.
    const ngn = await bachs(`/v1/accounts/${account}`, { balance_currencies: { NGN: true } });
    if (!ngn.ok) console.error('bachs NGN balance failed', ngn.status, ngn.text.slice(0, 300));
  }

  // Bring the stored capabilities up to date either way.
  const acct = await bachs(`/v1/accounts/${account}`);
  const caps = (acct.data.capabilities ?? {}) as Record<string, { status?: string }>;
  for (const [name, c] of Object.entries(caps)) {
    if (c?.status) await admin.rpc('set_payment_capability', { p_account: account, p_capability: name, p_status: c.status });
  }

  if (input.action === 'refresh') {
    const { data: status } = await admin.from('merchants').select('payments').eq('id', merchantId).single();
    return json(req, 200, { connected: true, payments: status?.payments ?? {} });
  }

  const link = await bachs(`/v1/accounts/${account}/account-links`, {
    type: 'onboarding',
    refresh_url: `${SITE_URL}/app/payouts?step=refresh`,
    return_url: `${SITE_URL}/app/payouts?step=done`,
  });
  if (!link.ok || typeof link.data.url !== 'string') {
    console.error('bachs account link failed', link.status, link.text.slice(0, 500));
    return json(req, 502, { error: 'Bachs could not open the setup page. Try again in a minute.' });
  }
  return json(req, 200, { url: link.data.url });
});
