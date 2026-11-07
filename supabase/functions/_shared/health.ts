// Woriki's self-checks: what each check asks, and how an answer is judged. Free of Supabase
// code so the node tests can run it with a pretend fetch.

export type Result = { ok: boolean; note: string; ms?: number };
export type Fetcher = (url: string, init: RequestInit) => Promise<Response>;
export type Check = {
  key: string;
  /** What the founders read in Woriki Control. */
  name: string;
  url: string;
  init?: RequestInit;
  /** Judges the answer. Any status not listed counts as a failure. */
  expect: number[];
  /** Optional: the body must contain this (a real page, not an error page). */
  contains?: string;
};

/** The checks run from outside, like a visitor would. */
export function plan(site: string, supabaseUrl: string, anonKey: string, bachsApi: string, shipbubbleApi: string, storeSlug: string | null): Check[] {
  const fn = (name: string) => `${supabaseUrl}/functions/v1/${name}`;
  const anon = { Authorization: `Bearer ${anonKey}`, apikey: anonKey, 'Content-Type': 'application/json' };
  return [
    { key: 'site', name: 'Website (woriki.app)', url: `${site}/`, expect: [200], contains: 'id="root"' },
    { key: 'store', name: 'Store pages', url: `${site}/s/${storeSlug ?? 'woriki'}`, expect: [200], contains: 'id="root"' },
    { key: 'api', name: 'Database (public stores list)', url: `${supabaseUrl}/rest/v1/rpc/market_directory`, init: { method: 'POST', headers: anon, body: '{}' }, expect: [200] },
    // Server functions: a harmless request each, answered by the function itself (not the gateway).
    { key: 'checkout', name: 'Checkout function', url: fn('create-checkout'), init: { method: 'POST', headers: anon, body: '{}' }, expect: [400, 503] },
    { key: 'shipping', name: 'Courier booking function', url: fn('shipping'), init: { method: 'POST', headers: anon, body: '{}' }, expect: [401] },
    { key: 'webhook', name: 'Payment notices function (Bachs webhook)', url: fn('bachs-webhook'), init: { method: 'GET' }, expect: [405] },
    { key: 'copier', name: 'Photo copier function', url: fn('copy-photos'), init: { method: 'GET', headers: anon }, expect: [405] },
    // Outside services: reachable means any answer that is not a server error.
    { key: 'bachs', name: 'Payments provider (Bachs)', url: bachsApi, init: { method: 'GET' }, expect: [200, 301, 302, 400, 401, 403, 404, 405] },
    { key: 'shipbubble', name: 'Couriers provider (Shipbubble)', url: shipbubbleApi, init: { method: 'GET' }, expect: [200, 301, 302, 400, 401, 403, 404, 405] },
  ];
}

/** Runs one check with a time limit. Never throws. */
export async function run(c: Check, fetcher: Fetcher = fetch, timeoutMs = 12_000): Promise<Result> {
  const t0 = Date.now();
  try {
    const res = await fetcher(c.url, { ...c.init, redirect: 'manual', signal: AbortSignal.timeout(timeoutMs) });
    const body = c.contains ? await res.text() : (await res.body?.cancel(), '');
    const ms = Date.now() - t0;
    if (!c.expect.includes(res.status)) return { ok: false, note: `Answered ${res.status}`, ms };
    if (c.contains && !body.includes(c.contains)) return { ok: false, note: 'Answered, but not with the real page', ms };
    return { ok: true, note: ms > 8000 ? `Working, but slow (${(ms / 1000).toFixed(1)}s)` : 'Working', ms };
  } catch (e) {
    const ms = Date.now() - t0;
    const timedOut = (e as { name?: string })?.name === 'TimeoutError' || ms >= timeoutMs;
    return { ok: false, note: timedOut ? `No answer within ${Math.round(timeoutMs / 1000)} seconds` : 'Could not be reached', ms };
  }
}

/** All checks at once. */
export async function runAll(checks: Check[], fetcher: Fetcher = fetch, timeoutMs = 12_000): Promise<Record<string, Result & { name: string }>> {
  const done = await Promise.all(checks.map(async (c) => [c.key, { name: c.name, ...(await run(c, fetcher, timeoutMs)) }] as const));
  return Object.fromEntries(done);
}

/** Plain words for each part of Woriki, as the status page shows them. */
export const PARTS: Record<string, string> = {
  website: 'Website and stores', checkout: 'Checkout', payments: 'Payments', delivery: 'Delivery and tracking', notifications: 'Emails and phone alerts',
};
