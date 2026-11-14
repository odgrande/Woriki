// POST /functions/v1/payout-bank
//   { action: 'banks' }                                         -> Nigerian banks (name + code), and whether names are real (live key)
//   { action: 'pay_to', bank_code, account_number, merchant_id?, business_name? }
//                                                               -> where buyers pay: the bank's name for the account, recorded so the
//                                                                  seller's page can save exactly that line (migration 100)
//   { action: 'resolve', merchant_id, bank_code, account_number, business_name? }
//                                                               -> the account name the bank holds, and whether it fits the store
//   { action: 'save', merchant_id, bank_code, account_number, business_name?, business_number? }
//                                                               -> emails the owner a code; the code saves it (payout_bank_confirm)
//
// The account name always comes from the bank (Bachs name enquiry), never
// from the seller, and the save looks it up again here rather than trusting
// the page. Only a store owner gets an answer; lookups are counted per store.
import { createClient } from 'npm:@supabase/supabase-js@2';
import { BACHS_LIVE_API, BACHS_SANDBOX_API } from '../_shared/bachs.ts';
import { corsHeaders, json } from '../_shared/http.ts';
import { aalOf, COOLING, NEEDS_AUTHENTICATOR } from '../_shared/aal.ts';
import { bankList, resolvedName, type Bank } from '../_shared/payout.ts';

const SUPABASE_URL = Deno.env.get('SUPABASE_URL')!;
const ANON_KEY = Deno.env.get('SUPABASE_ANON_KEY')!;
const SERVICE_KEY = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!;
const admin = createClient(SUPABASE_URL, SERVICE_KEY, { auth: { persistSession: false } });
const KEY = Deno.env.get('BACHS_API_KEY') ?? '';
const BASE = KEY.startsWith('sk_live_') ? BACHS_LIVE_API : BACHS_SANDBOX_API;

async function bachs(path: string, body?: unknown) {
  const res = await fetch(`${BASE}${path}`, {
    method: body === undefined ? 'GET' : 'POST',
    headers: { Authorization: `Bearer ${KEY}`, 'Content-Type': 'application/json', Accept: 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const text = await res.text();
  let data: unknown = null;
  try { data = JSON.parse(text); } catch { /* not JSON */ }
  return { ok: res.ok, status: res.status, data, text };
}

// The bank list changes rarely: keep it for an hour per instance.
let banks: { at: number; list: Bank[] } | null = null;
async function getBanks(): Promise<Bank[]> {
  if (banks && Date.now() - banks.at < 3600_000) return banks.list;
  const r = await bachs('/v1/reference/banks?country=NG');
  const list = r.ok ? bankList(r.data) : [];
  if (!list.length) console.error('bachs banks failed', r.status, r.text.slice(0, 300));
  else banks = { at: Date.now(), list };
  return list;
}

/** The account holder's name, or why there is none. */
async function lookup(bankCode: string, accountNumber: string): Promise<{ name: string } | { error: string; status: number }> {
  const r = await bachs('/v1/misc/bank-accounts/resolve', { account_number: accountNumber, bank_code: bankCode });
  const name = r.ok ? resolvedName(r.data) : null;
  if (name) return { name };
  if (r.status === 429) return { error: 'The bank network is busy. Try again in a minute.', status: 429 };
  if (r.status >= 500 || r.status === 0) {
    console.error('bachs resolve failed', r.status, r.text.slice(0, 300));
    return { error: 'We could not reach the bank just now. Try again in a minute.', status: 502 };
  }
  return { error: 'No account with that number at this bank. Check the number and the bank.', status: 404 };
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
  if (!user) return json(req, 401, { error: 'Sign in again.' });

  let input: Record<string, unknown>;
  try { input = await req.json(); } catch { return json(req, 400, { error: 'Send JSON.' }); }
  const str = (k: string) => (typeof input[k] === 'string' ? (input[k] as string).trim() : '');

  if (input.action === 'banks') {
    const list = await getBanks();
    return list.length ? json(req, 200, { banks: list, live: KEY.startsWith('sk_live_') }) : json(req, 502, { error: 'Could not load the list of banks. Try again in a minute.' });
  }

  // Where buyers pay: the bank says whose account it is. Works before the store exists (setting up).
  if (input.action === 'pay_to') {
    const number = str('account_number').replace(/\D/g, '');
    if (!/^[0-9]{10}$/.test(number)) return json(req, 400, { error: 'Account numbers have 10 digits.', code: 'bad_account_number' });
    const bank = (await getBanks()).find((b) => b.code === str('bank_code'));
    if (!bank) return json(req, 400, { error: 'Choose your bank from the list.', code: 'bad_bank' });
    const merchant = str('merchant_id') || null;
    const { data: may, error: mayError } = await admin.rpc('pay_check_allowed', { p_user: user.id, p_merchant: merchant });
    if (mayError) return json(req, 403, { error: 'Only the store owner can set where buyers pay.', code: 'owner_only' });
    if (!may) return json(req, 429, { error: 'Too many bank checks. Try again in an hour.', code: 'too_many_lookups' });
    const found = await lookup(bank.code, number);
    if ('error' in found) return json(req, found.status, { error: found.error, code: 'bank_lookup_failed' });
    const { data, error } = await admin.rpc('record_pay_check', { p_user: user.id, p_merchant: merchant, p_bank: bank.name, p_number: number, p_account_name: found.name, p_business_name: str('business_name') || null });
    if (error) return json(req, 500, { error: 'Could not check the account. Try again.' });
    return json(req, 200, data);
  }

  const merchantId = str('merchant_id');
  const bankCode = str('bank_code');
  const number = str('account_number').replace(/\D/g, '');
  if (!/^[0-9]{10}$/.test(number)) return json(req, 400, { error: 'Account numbers have 10 digits.', code: 'bad_account_number' });
  const bank = (await getBanks()).find((b) => b.code === bankCode);
  if (!bank) return json(req, 400, { error: 'Choose your bank from the list.', code: 'bad_bank' });

  // Saving a bank account needs the authenticator code; checked before any lookup is used up.
  if (input.action === 'save' && aalOf(req) !== 'aal2') return json(req, 403, { error: NEEDS_AUTHENTICATOR, code: 'needs_authenticator' });
  // Owner only, and a limited number of lookups per store per hour.
  const { data: allowed, error: limitError } = await admin.rpc('payout_lookup_allowed', { p_user: user.id, p_merchant: merchantId });
  if (limitError) return json(req, 403, { error: 'Only a store owner can add the bank account.', code: 'owner_only' });
  if (!allowed) return json(req, 429, { error: 'Too many bank lookups for this store. Try again in an hour.', code: 'too_many_lookups' });

  const found = await lookup(bank.code, number);
  if ('error' in found) return json(req, found.status, { error: found.error, code: 'bank_lookup_failed' });

  if (input.action === 'resolve') {
    const { data: check } = await admin.rpc('payout_name_check', { p_merchant: merchantId, p_account_name: found.name, p_business_name: str('business_name') || null });
    return json(req, 200, { account_name: found.name, bank: bank.name, match: check?.match ?? null, store_name: check?.store_name ?? null, looks_personal: !!check?.looks_personal });
  }

  if (input.action === 'save') {
    const { data, error } = await admin.rpc('payout_bank_begin', {
      p_user: user.id, p_merchant: merchantId, p_bank: bank.name, p_bank_code: bank.code, p_account_number: number,
      p_account_name: found.name, p_business_name: str('business_name') || null, p_business_number: str('business_number') || null,
    });
    if (error) return json(req, 409, { error: error.message === 'authenticator_cooling' ? COOLING : error.message, code: error.message });
    // Send the code now rather than at the next minute.
    fetch(`${SUPABASE_URL}/functions/v1/send-notifications`, { method: 'POST', headers: { Authorization: `Bearer ${SERVICE_KEY}`, 'Content-Type': 'application/json' }, body: '{}' })
      .catch((e) => console.error('send-notifications kick failed', e));
    return json(req, 200, { ...data, account_name: found.name });
  }

  return json(req, 400, { error: 'Unknown action.' });
});
