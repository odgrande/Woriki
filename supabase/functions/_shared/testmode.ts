// Test mode (Woriki Control → Switches), while invited testers try Woriki before launch:
// online payments are Bachs sandbox (practice money) and couriers can only be booked with
// a Shipbubble test key, so no real rider is ever sent. With the live Bachs key it is
// always off. No dependencies, so the Node tests can load it.

const env = (k: string) => (globalThis as { Deno?: { env: { get(k: string): string | undefined } } }).Deno?.env.get(k)?.trim() ?? '';

/** Real money: the live Bachs key is on the server. */
export const paymentsLive = () => env('BACHS_API_KEY').startsWith('sk_live_');

let cache: { on: boolean; at: number } | null = null;

/** Is test mode on? Read from the database, kept for 30 seconds. If it cannot be read, it counts as on (no real courier is booked by mistake). */
export async function testModeOn(): Promise<boolean> {
  if (paymentsLive()) return false;
  if (cache && Date.now() - cache.at < 30_000) return cache.on;
  try {
    const key = env('SUPABASE_SERVICE_ROLE_KEY');
    const res = await fetch(`${env('SUPABASE_URL')}/rest/v1/rpc/test_mode_on`, {
      method: 'POST', headers: { apikey: key, Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' }, body: '{}',
      signal: AbortSignal.timeout(5_000),
    });
    if (!res.ok) return true;
    const on = (await res.json()) !== false;
    cache = { on, at: Date.now() };
    return on;
  } catch {
    return true;
  }
}

/** Which Shipbubble keys may book: test keys in test mode, live keys otherwise. Null when this key is fine. */
export function courierKeyProblem(key: string, test: boolean): string | null {
  const sandbox = key.startsWith('sb_sandbox_');
  if (test && !sandbox) return 'Woriki is in test mode, so couriers are booked only with a Shipbubble test key (sb_sandbox_…) and no real rider comes. Connect your test key in Settings → Delivery.';
  if (!test && sandbox) return 'This store is connected with a Shipbubble test key. Connect your live key (sb_prod_…) in Settings → Delivery to book real couriers.';
  return null;
}
