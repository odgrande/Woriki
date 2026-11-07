import { test } from 'node:test';
import assert from 'node:assert/strict';
import { plan, run, runAll, type Fetcher } from './health.ts';

const checks = plan('https://woriki.app', 'https://x.supabase.co', 'anon', 'https://api.bachs.io', 'https://api.shipbubble.com/v1', 'ada-beads');

test('every part of Woriki is checked, each with a harmless request', () => {
  assert.deepEqual(checks.map((c) => c.key), ['site', 'store', 'api', 'checkout', 'shipping', 'webhook', 'copier', 'bachs', 'shipbubble']);
  assert.equal(checks.find((c) => c.key === 'store')!.url, 'https://woriki.app/s/ada-beads');
  // No check sends anything that could place an order, book a courier or send an email.
  for (const c of checks) assert.ok(!c.init?.body || c.init.body === '{}', c.key);
});

const reply = (status: number, body = '') => new Response(body || null, { status });

test('a check passes only on the answer it expects', async () => {
  const site = checks[0];
  assert.deepEqual((await run(site, async () => reply(200, '<div id="root"></div>'))).ok, true);
  assert.equal((await run(site, async () => reply(200, '<h1>Cloudflare error</h1>'))).ok, false, 'an error page is not the site');
  assert.match((await run(site, async () => reply(522))).note, /522/);
  const webhook = checks.find((c) => c.key === 'webhook')!;
  assert.equal((await run(webhook, async () => reply(405))).ok, true, 'the function answers "use POST": it is alive');
  assert.equal((await run(webhook, async () => reply(500))).ok, false, 'a crashed function');
  assert.equal((await run(webhook, async () => reply(404))).ok, false, 'a function that is not deployed');
});

test('no answer, or a very slow one, is reported in plain words', async () => {
  const down = await run(checks[0], async () => { throw new TypeError('fetch failed'); });
  assert.deepEqual([down.ok, down.note], [false, 'Could not be reached']);
  // A website that never answers (a timer keeps the test waiting until the time limit fires).
  const never: Fetcher = (_u, init) => new Promise((_r, reject) => { const keep = setTimeout(() => {}, 2000); init.signal?.addEventListener('abort', () => { clearTimeout(keep); reject(Object.assign(new Error('timeout'), { name: 'TimeoutError' })); }); });
  const slow = await run(checks[0], never, 50);
  assert.equal(slow.ok, false);
  assert.match(slow.note, /No answer within/);
});

test('all checks run together and each keeps its name', async () => {
  const all = await runAll(checks, async (url) => (url.startsWith('https://api.bachs.io') ? reply(502) : reply(url.endsWith('webhook') || url.endsWith('copy-photos') ? 405 : url.includes('create-checkout') ? 400 : url.includes('shipping') && url.includes('functions') ? 401 : 200, '<div id="root"></div>')));
  assert.equal(all.bachs.ok, false);
  assert.equal(all.bachs.name, 'Payments provider (Bachs)');
  assert.equal(Object.values(all).filter((r) => !r.ok).length, 1);
});
