// POST /functions/v1/health-check
//
// Woriki checks itself: the website, a store page, the database, its own server functions,
// payments (Bachs) and couriers (Shipbubble), plus what the database sees inside (stuck
// emails, overdue courier bookings, photo copies, scheduled jobs). The round is saved, the
// founders are emailed when something fails twice in a row or recovers, and woriki.app/status
// shows the public picture.
//
// Woriki's every-15-minutes job calls it with the public key: it runs at most every 10 minutes.
// A Woriki admin (Control, "Run checks now") gets a fresh round at most every 30 seconds.
import { createClient } from 'npm:@supabase/supabase-js@2';
import { corsHeaders, json, SITE_URL } from '../_shared/http.ts';
import { plan, runAll } from '../_shared/health.ts';
import { BACHS_LIVE_API, BACHS_SANDBOX_API } from '../_shared/bachs.ts';
import { SHIPBUBBLE_API } from '../_shared/shipbubble.ts';

const SUPABASE_URL = Deno.env.get('SUPABASE_URL')!;
const ANON_KEY = Deno.env.get('SUPABASE_ANON_KEY')!;
const admin = createClient(SUPABASE_URL, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, { auth: { persistSession: false } });
const BACHS = (Deno.env.get('BACHS_API_KEY') ?? '').startsWith('sk_live_') ? BACHS_LIVE_API : BACHS_SANDBOX_API;

// Tables Woriki's server functions read directly (not through a database function). If the server
// loses access to one (as it once did to the bank accounts), withdrawals or bookings break.
const SERVER_TABLES = ['merchants', 'merchant_members', 'orders', 'product_variants', 'merchant_shipping', 'woriki_pickups',
  'delivery_quotes', 'platform_settings', 'payment_events', 'store_payout_banks', 'store_payouts'];
async function serverTables() {
  const t0 = Date.now();
  const failed: string[] = [];
  await Promise.all(SERVER_TABLES.map(async (t) => {
    const { error } = await admin.from(t).select('*', { count: 'exact', head: true }).limit(1);
    if (error) failed.push(t);
  }));
  return { name: 'Server access to tables', ok: failed.length === 0, ms: Date.now() - t0,
    note: failed.length ? 'The server cannot read: ' + failed.sort().join(', ') : 'The server can read every table it uses' };
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders(req) });
  if (req.method !== 'POST') return json(req, 405, { error: 'Use POST.' });

  // A signed-in Woriki admin, or the scheduled job. The key itself says which (the gateway has
  // already checked its signature): a signed-in person's token says "authenticated".
  const auth = req.headers.get('Authorization') ?? '';
  const token = auth.replace(/^Bearer\s+/i, '');
  let role: string | null = null;
  try { role = JSON.parse(atob(token.split('.')[1].replace(/-/g, '+').replace(/_/g, '/'))).role ?? null; } catch { /* not a token */ }
  // The website's public key, for the checks that knock like a visitor: sent by the website as
  // "apikey", or the job's own key. (The server's stored key may be in a newer form.)
  const publicKey = req.headers.get('apikey') || (role === 'anon' ? token : '') || ANON_KEY;
  let byAdmin = false;
  if (role === 'authenticated') {
    const caller = createClient(SUPABASE_URL, ANON_KEY, { auth: { persistSession: false }, global: { headers: { Authorization: auth } } });
    const { data: isAdmin } = await caller.rpc('is_platform_admin');
    if (isAdmin !== true) return json(req, 403, { error: 'Only Woriki admins can run the checks.' });
    byAdmin = true;
  }
  const { data: may } = await admin.rpc('job_may_run', { p_job: byAdmin ? 'health_check_admin' : 'health_check', p_seconds: byAdmin ? 30 : 600 });
  if (may !== true) return json(req, 429, { error: byAdmin ? 'Checks ran a moment ago. Try again in 30 seconds.' : 'Checked recently.' });

  // A real store page to open: the first store on Woriki Market, if any.
  const { data: market } = await admin.rpc('market_directory');
  const slug = Array.isArray(market) && market.length ? String((market[0] as { slug?: string }).slug ?? '') || null : null;

  const results: Record<string, { ok: boolean; note: string; name?: string; ms?: number }> = await runAll(plan(SITE_URL, SUPABASE_URL, publicKey, BACHS, SHIPBUBBLE_API, slug));
  results.tables = await serverTables();
  const { data: saved, error } = await admin.rpc('record_health', { p_results: results });
  if (error) { console.error('record_health failed', error.message); return json(req, 500, { error: 'Could not save the checks.' }); }
  // The scheduled job only needs to know it ran; an admin sees everything.
  return json(req, 200, byAdmin ? saved : { ok: (saved as { ok?: boolean })?.ok ?? false });
});
