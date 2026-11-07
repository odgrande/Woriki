// POST /functions/v1/connect-payouts   Body: { merchant_id, action }
//
// Lets a store owner get paid straight into their own bank account.
//   start:   creates the store's own Bachs account (once), then returns a
//            hosted Bachs link where the owner adds their details and bank.
//   refresh: re-reads the account's capabilities from Bachs.
//   update:  a hosted Bachs link to change the details Bachs holds.
//   overview: the store's own Bachs balance and its withdrawals (synced).
//   withdraw_begin { amount_kobo } / withdraw_confirm { code }: a withdrawal
//            from that balance to the Woriki-approved business account,
//            confirmed with a code emailed to the owner.
// Bachs also sends capability.updated to bachs-webhook, which is what turns
// direct payments on; refresh is only so the owner does not have to wait.
import { createClient } from 'npm:@supabase/supabase-js@2';
import { BACHS_LIVE_API, BACHS_SANDBOX_API, connectAccountBody } from '../_shared/bachs.ts';
import { corsHeaders, json, SITE_URL } from '../_shared/http.ts';
import { aalOf, COOLING, NEEDS_AUTHENTICATOR } from '../_shared/aal.ts';
import { decimalKobo, destinationOf, koboDecimal, payoutState, verificationOf, verifiedName } from '../_shared/payout.ts';

const SUPABASE_URL = Deno.env.get('SUPABASE_URL')!;
const ANON_KEY = Deno.env.get('SUPABASE_ANON_KEY')!;
const SERVICE_KEY = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!;
const admin = createClient(SUPABASE_URL, SERVICE_KEY, { auth: { persistSession: false } });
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

/** A request as the store's own Bachs account. */
async function bachsAs(account: string, path: string, method = 'GET', body?: unknown, idempotencyKey?: string) {
  const res = await fetch(`${BASE}${path}`, {
    method,
    headers: {
      Authorization: `Bearer ${KEY}`, 'X-Account-Id': account, Accept: 'application/json', 'Content-Type': 'application/json',
      ...(idempotencyKey ? { 'Idempotency-Key': idempotencyKey } : {}),
    },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const text = await res.text();
  let data: Record<string, unknown> = {};
  try { data = JSON.parse(text); } catch { /* not JSON */ }
  return { ok: res.ok, status: res.status, data, text };
}

// Bachs's flat fee on an NGN bank withdrawal, added on top of the amount.
const WITHDRAW_FEE_KOBO = 5000;

/** NGN available, pending and held from GET /v1/balances, in kobo. */
async function balanceOf(account: string) {
  const r = await bachsAs(account, '/v1/balances');
  const ngn = (Array.isArray(r.data.balances) ? r.data.balances : []).find((b: Record<string, unknown>) => b.currency === 'NGN') as Record<string, unknown> | undefined;
  const next = (Array.isArray(r.data.pending_settlements_by_day) ? r.data.pending_settlements_by_day : [])
    .filter((d: Record<string, unknown>) => d.currency === 'NGN')
    .map((d: Record<string, unknown>) => ({ date: String(d.date), kobo: decimalKobo(d.total) ?? 0 }));
  return {
    ok: r.ok,
    available_kobo: decimalKobo(ngn?.available_balance) ?? 0, pending_kobo: decimalKobo(ngn?.pending_balance) ?? 0,
    disputes_kobo: decimalKobo(ngn?.held_for_disputes) ?? 0, next,
  };
}

/** The approved bank account registered with Bachs as this store's default destination. */
async function ensureDestination(account: string, merchantId: string): Promise<{ id: string } | { error: string }> {
  const { data: b, error: readError } = await admin.from('store_payout_banks').select('*').eq('merchant_id', merchantId).maybeSingle();
  // Three different answers, never one message for all: a failed read, no account, an account not approved.
  if (readError) { console.error('payout bank read failed', merchantId, readError.message); return { error: 'bank_read_failed' }; }
  if (!b) return { error: 'no_bank' };
  if (b.status !== 'approved') { console.warn('withdrawal to a bank not approved', merchantId, b.status); return { error: 'bank_not_approved' }; }
  if (b.bachs_destination_id && b.bachs_account_number === b.account_number) {
    const got = destinationOf((await bachsAs(account, `/v1/payouts/destinations/${b.bachs_destination_id}`)).data);
    if (got?.usable) return { id: got.id };
    if (got) return { error: 'destination_pending' };
  }
  const made = await bachsAs(account, '/v1/payouts/destinations', 'POST', {
    type: 'bank_account', currency: 'NGN', bank_code: b.bank_code, account_number: b.account_number, account_name: b.account_name, name: 'Woriki payouts',
  }, `woriki-dest-${merchantId}-${b.account_number}`);
  const d = destinationOf(made.data);
  if (!made.ok || !d) { console.error('bachs destination failed', made.status, made.text.slice(0, 400)); return { error: 'destination_failed' }; }
  await admin.rpc('set_bachs_destination', { p_merchant: merchantId, p_destination: d.id, p_account_number: b.account_number });
  await bachsAs(account, `/v1/payouts/destinations/${d.id}`, 'PATCH', { is_default: true });
  return d.usable ? { id: d.id } : { error: 'destination_pending' };
}

/** Brings withdrawals still on their way up to date with Bachs. */
async function syncPayouts(account: string, merchantId: string) {
  const { data: open } = await admin.from('store_payouts').select('reference, bachs_payout_id, requested_at')
    .eq('merchant_id', merchantId).eq('via', 'bachs').in('status', ['requested', 'processing']);
  for (const p of open ?? []) {
    const r = p.bachs_payout_id
      ? await bachsAs(account, `/v1/payouts/${p.bachs_payout_id}`)
      : await bachsAs(account, `/v1/payouts?reference=${encodeURIComponent(p.reference)}`);
    const one = Array.isArray(r.data.items) ? (r.data.items as Record<string, unknown>[]).find((x) => x.reference === p.reference) : r.data;
    const st = payoutState(one);
    if (st) await admin.rpc('direct_payout_update', { p_reference: p.reference, p_status: st.status, p_bachs_id: st.id, p_fee_kobo: st.fee_kobo, p_note: st.note });
    // Never reached Bachs (the send failed before Bachs answered): give the money back after 10 minutes.
    else if (!p.bachs_payout_id && Date.parse(p.requested_at) < Date.now() - 600_000 && r.ok) {
      await admin.rpc('direct_payout_update', { p_reference: p.reference, p_status: 'failed', p_note: 'The withdrawal did not reach the bank. Nothing left your balance. Try again.' });
    }
  }
}

/** Who Bachs has checked, and what is still due: statuses only, never ID numbers or documents. Saved for the badge. */
async function readVerification(account: string, merchantId: string) {
  const [acct, persons] = await Promise.all([bachs(`/v1/accounts/${account}`), bachs(`/v1/accounts/${account}/persons`)]);
  const v = verificationOf(acct.data, persons.data, KEY.startsWith('sk_live_') ? 'live' : 'sandbox');
  if (acct.ok) {
    // The verified name stays on the server: it lets the owner be paid out to their own personal account.
    const { error } = await admin.rpc('set_store_identity', { p_merchant: merchantId, p_identity: v.identity, p_bvn: v.bvn, p_mode: v.mode, p_due: v.due, p_name: v.identity === 'passed' ? verifiedName(persons.data) : null });
    if (error) console.error('set_store_identity failed', error);
  }
  return v;
}

const sendNow = () => fetch(`${SUPABASE_URL}/functions/v1/send-notifications`, { method: 'POST', headers: { Authorization: `Bearer ${SERVICE_KEY}`, 'Content-Type': 'application/json' }, body: '{}' })
  .catch((e) => console.error('send-notifications kick failed', e));

const WHY: Record<string, string> = {
  bank_not_approved: 'Woriki has not approved your bank account yet.',
  no_bank: 'Add the bank account to send your money to first.',
  bank_read_failed: 'Could not read your bank account just now. Nothing was sent. Try again in a minute.',
  destination_pending: 'The payment provider is still checking your bank account. Try again in a few minutes.',
  destination_failed: 'The payment provider could not add your bank account. Check it, or email support@woriki.app.',
};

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

  const str = (k: string) => (typeof (input as Record<string, unknown>)[k] === 'string' ? String((input as Record<string, unknown>)[k]).trim() : '');

  if (input.action === 'overview') {
    if (!account) return json(req, 404, { error: 'This store has no payment account yet.' });
    await syncPayouts(account, merchantId);
    const [bal, verification] = await Promise.all([balanceOf(account), readVerification(account, merchantId)]);
    if (!bal.ok) return json(req, 502, { error: 'Could not read your balance from the payment provider. Try again.' });
    return json(req, 200, { ...bal, fee_kobo: WITHDRAW_FEE_KOBO, verification });
  }

  if (input.action === 'withdraw_begin') {
    if (aalOf(req) !== 'aal2') return json(req, 403, { error: NEEDS_AUTHENTICATOR, code: 'needs_authenticator' });
    if (!account) return json(req, 404, { error: 'This store has no payment account yet.' });
    const amount = Number((input as Record<string, unknown>).amount_kobo);
    if (!Number.isInteger(amount) || amount <= 0) return json(req, 400, { error: 'Type the amount in naira.', code: 'bad_amount' });
    const bal = await balanceOf(account);
    if (amount + WITHDRAW_FEE_KOBO > bal.available_kobo) {
      return json(req, 409, { error: `You can withdraw up to ₦${Math.max(0, Math.floor((bal.available_kobo - WITHDRAW_FEE_KOBO) / 100)).toLocaleString('en-NG')} (the bank transfer fee of ₦50 comes on top).`, code: 'over_balance' });
    }
    const dest = await ensureDestination(account, merchantId);
    if ('error' in dest) return json(req, 409, { error: WHY[dest.error] ?? dest.error, code: dest.error });
    const { data, error } = await admin.rpc('direct_withdraw_begin', { p_user: user.id, p_merchant: merchantId, p_amount_kobo: amount });
    if (error) { const code = /^[a-z_]+$/.test(error.message) ? error.message : 'failed'; return json(req, 409, { error: WHY[code] ?? code, code }); }
    sendNow();
    return json(req, 200, data);
  }

  if (input.action === 'withdraw_confirm') {
    if (aalOf(req) !== 'aal2') return json(req, 403, { error: NEEDS_AUTHENTICATOR, code: 'needs_authenticator' });
    if (!account) return json(req, 404, { error: 'This store has no payment account yet.' });
    const { data: r, error } = await admin.rpc('direct_withdraw_confirm', { p_user: user.id, p_merchant: merchantId, p_code: str('code') });
    if (error) { const code = /^[a-z_]+$/.test(error.message) ? error.message : 'failed'; return json(req, 409, { error: WHY[code] ?? code, code }); }
    if (!r?.ok) return json(req, 200, r);
    const sent = await bachsAs(account, '/v1/payouts', 'POST', { destination: r.destination, amount: koboDecimal(r.amount_kobo), reference: r.reference }, r.reference);
    const st = payoutState(sent.data);
    if (sent.ok && st) {
      await admin.rpc('direct_payout_update', { p_reference: r.reference, p_status: st.status, p_bachs_id: st.id, p_fee_kobo: st.fee_kobo, p_note: st.note });
    } else if (sent.status >= 400 && sent.status < 500) {
      console.error('bachs payout refused', sent.status, sent.text.slice(0, 400));
      const msg = typeof (sent.data.error as Record<string, unknown> | undefined)?.message === 'string' ? String((sent.data.error as Record<string, unknown>).message) : 'The payment provider refused the withdrawal.';
      await admin.rpc('direct_payout_update', { p_reference: r.reference, p_status: 'failed', p_note: `${msg} Nothing left your balance.`.slice(0, 500) });
      return json(req, 200, { ok: false, why: 'refused', message: msg });
    } else {
      console.error('bachs payout uncertain', sent.status, sent.text.slice(0, 400)); // checked again on the next overview
    }
    sendNow();
    return json(req, 200, { ok: true, reference: r.reference, amount_kobo: r.amount_kobo });
  }

  if (input.action === 'update') {
    if (aalOf(req) !== 'aal2') return json(req, 403, { error: NEEDS_AUTHENTICATOR, code: 'needs_authenticator' });
    if ((await admin.rpc('authenticator_cooling', { p_user: user.id })).data === true) return json(req, 403, { error: COOLING, code: 'authenticator_cooling' });
    if (!account) return json(req, 404, { error: 'This store has no payment account yet.' });
    const link = await bachs(`/v1/accounts/${account}/account-links`, {
      type: 'update', refresh_url: `${SITE_URL}/app/payouts?step=refresh`, return_url: `${SITE_URL}/app/payouts?step=done`,
    });
    if (!link.ok || typeof link.data.url !== 'string') {
      console.error('bachs update link failed', link.status, link.text.slice(0, 400));
      return json(req, 502, { error: 'The payment provider could not open that page. Try again in a minute.' });
    }
    return json(req, 200, { url: link.data.url });
  }

  // Only 'start' creates the store's payment account; a refresh never does.
  if (!account && input.action !== 'start') return json(req, 200, { connected: false, payments: {} });
  if (input.action !== 'start' && input.action !== 'refresh') return json(req, 400, { error: 'Unknown action.' });
  // The setup page is where details and the bank account are entered: authenticator code first.
  if (input.action === 'start' && aalOf(req) !== 'aal2') return json(req, 403, { error: NEEDS_AUTHENTICATOR, code: 'needs_authenticator' });
  if (input.action === 'start' && account && (await admin.rpc('authenticator_cooling', { p_user: user.id })).data === true) return json(req, 403, { error: COOLING, code: 'authenticator_cooling' });
  if (!account) {
    const created = await bachs('/v1/accounts', connectAccountBody({ email: user.email, storeName: m.name, merchantId }), `woriki-account-${merchantId}`);
    if (!created.ok || typeof created.data.id !== 'string') {
      console.error('bachs account create failed', created.status, created.text.slice(0, 500));
      // Woriki's own Bachs account must hold the connect capability first.
      return json(req, 503, { error: 'Payment accounts are opening soon. Until then, buyers send their orders to your WhatsApp and pay you directly.' });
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
    await readVerification(account, merchantId);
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
