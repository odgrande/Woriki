// POST /functions/v1/admin   (Woriki Control: owners only)
//
// { action: 'user_status', user_id, status: 'active' | 'suspended' | 'banned', until?, reason? }
// { action: 'undo', audit_id }
// { action: 'reset_authenticator', email, reason }  lost phone: switch off a seller's authenticator
// { action: 'bachs_status' }  read-only: is Bachs Connect active on Woriki's own Bachs account?
//
// The database decides who may do this (a listed admin whose session passed
// the authenticator-app step) and writes the audit log; this function only
// adds what the database cannot do on its own: stopping a suspended or banned
// account from signing in, and letting it sign in again when restored.
import { createClient } from 'npm:@supabase/supabase-js@2';
import { corsHeaders, json } from '../_shared/http.ts';
import { BACHS_LIVE_API, BACHS_SANDBOX_API } from '../_shared/bachs.ts';

const SUPABASE_URL = Deno.env.get('SUPABASE_URL')!;
const ANON_KEY = Deno.env.get('SUPABASE_ANON_KEY')!;
const service = createClient(SUPABASE_URL, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, { auth: { persistSession: false } });

const ERRORS: Record<string, [number, string]> = {
  admin_only: [403, 'Admins only, after the authenticator code.'],
  cannot_change_admin: [403, 'Admins cannot be suspended or banned from here.'],
  user_not_found: [404, 'That account does not exist.'],
  bad_status: [400, 'Choose active, suspended or banned.'],
  bad_until: [400, 'Pick a date in the future.'],
  already_undone: [409, 'That was already undone.'],
  not_undoable: [409, 'That change cannot be undone.'],
  changed_since: [409, 'It has changed since; undo the newer change first.'],
  coupon_in_use: [409, 'That coupon is already being used.'],
  reason_required: [400, 'Write how you checked it is really them (at least 10 characters).'],
};

/** Matches the sign-in ban to the account's state. */
async function syncBan(userId: string, state: { status?: string; until?: string | null }) {
  let ban = 'none';
  if (state.status === 'banned') ban = '876000h'; // 100 years
  else if (state.status === 'suspended') {
    const hours = state.until ? Math.ceil((Date.parse(state.until) - Date.now()) / 36e5) : 876000;
    ban = `${Math.max(1, hours)}h`;
  }
  const { error } = await service.auth.admin.updateUserById(userId, { ban_duration: ban });
  return error ? error.message : null;
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders(req) });
  if (req.method !== 'POST') return json(req, 405, { error: 'Use POST.' });
  const caller = createClient(SUPABASE_URL, ANON_KEY, { auth: { persistSession: false }, global: { headers: { Authorization: req.headers.get('Authorization') ?? '' } } });
  const { data: { user } } = await caller.auth.getUser();
  if (!user) return json(req, 401, { error: 'Sign in again.' });

  let input: Record<string, unknown>;
  try { input = await req.json(); } catch { return json(req, 400, { error: 'Send JSON.' }); }
  const str = (k: string, max = 500) => (typeof input[k] === 'string' ? (input[k] as string).trim().slice(0, max) : '');
  const fail = (message: string) => {
    const known = ERRORS[message];
    if (!known) console.error('admin action failed', message);
    return json(req, known?.[0] ?? 500, { error: known?.[1] ?? 'That did not work. Try again.' });
  };

  if (input.action === 'user_status') {
    // As the caller: the database checks admin + second step and logs it.
    const { data, error } = await caller.rpc('admin_set_user', {
      p_id: str('user_id', 40), p_status: str('status', 20), p_until: str('until', 40) || null, p_reason: str('reason') || null,
    });
    if (error) return fail(error.message);
    const state = data as { status: string; until: string | null; user_id: string };
    const banError = await syncBan(state.user_id, state);
    return json(req, 200, { ok: true, state, sign_in: banError ? `Saved, but sign-in was not updated: ${banError}` : 'updated' });
  }

  if (input.action === 'undo') {
    const { data, error } = await caller.rpc('admin_undo', { p_audit: Number(input.audit_id) });
    if (error) return fail(error.message);
    const out = data as { target_type: string; target_id: string; status?: string; until?: string | null };
    if (out.target_type === 'user' && out.status) await syncBan(out.target_id, out);
    return json(req, 200, { ok: true, result: out });
  }

  if (input.action === 'reset_authenticator') {
    // As the caller: the database checks admin + second step, finds the account and logs it.
    const { data: id, error } = await caller.rpc('admin_authenticator_reset', { p_email: str('email', 200), p_reason: str('reason') });
    if (error) return fail(error.message);
    const { data: f, error: le } = await service.auth.admin.mfa.listFactors({ userId: id as string });
    if (le) return fail(le.message);
    let removed = 0;
    for (const x of f?.factors ?? []) {
      const { error: de } = await service.auth.admin.mfa.deleteFactor({ id: x.id, userId: id as string });
      if (!de) removed++;
    }
    return json(req, 200, { ok: true, removed });
  }

  if (input.action === 'bachs_status') {
    // Read-only. Admins after the authenticator step only; nothing is created or changed at Bachs.
    const { data: me } = await caller.rpc('admin_whoami');
    const who = me as { is_admin?: boolean; aal?: string } | null;
    if (!who?.is_admin || who.aal !== 'aal2') return fail('admin_only');
    const key = Deno.env.get('BACHS_API_KEY') ?? '';
    if (!key) return json(req, 200, { env: null, connect: false, capabilities: [], note: 'No Bachs key is saved on the server.' });
    const env = key.startsWith('sk_live_') ? 'live' : 'sandbox';
    const res = await fetch(`${env === 'live' ? BACHS_LIVE_API : BACHS_SANDBOX_API}/v1/accounts/me`, { headers: { Authorization: `Bearer ${key}`, Accept: 'application/json' } });
    const body = await res.json().catch(() => ({})) as { id?: unknown; enabled_capabilities?: unknown; capabilities?: unknown; type?: unknown; business_type?: unknown };
    if (!res.ok) { console.error('bachs accounts/me failed', res.status); return json(req, 200, { env, connect: false, capabilities: [], note: `Bachs answered ${res.status}.` }); }
    const raw = body.enabled_capabilities;
    const capabilities = Array.isArray(raw) ? raw.map(String) : raw && typeof raw === 'object' ? Object.keys(raw as object) : [];
    // accounts/me does not list connect; being allowed to list connected accounts is the real sign it is on.
    const base = env === 'live' ? BACHS_LIVE_API : BACHS_SANDBOX_API;
    const list = await fetch(`${base}/v1/accounts?limit=100`, { headers: { Authorization: `Bearer ${key}`, Accept: 'application/json' } });
    const listed = await list.json().catch(() => ({})) as { data?: unknown[] };
    const stores = list.ok && Array.isArray(listed.data) ? listed.data.length : null;
    const caps = body.capabilities && typeof body.capabilities === 'object' ? body.capabilities as Record<string, { status?: string } | string> : {};
    const connectStatus = typeof caps.connect === 'string' ? caps.connect : caps.connect?.status ?? null;
    return json(req, 200, { env, account: typeof body.id === 'string' ? body.id : null, connect: list.ok || capabilities.includes('connect') || connectStatus === 'active', connect_status: connectStatus, stores, capabilities, type: typeof body.business_type === 'string' ? body.business_type : typeof body.type === 'string' ? body.type : null });
  }

  return json(req, 400, { error: 'Unknown action.' });
});
