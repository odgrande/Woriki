import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fetchPhoto, isPrivateIp, MAX_PHOTO_BYTES, photoPath, safePhotoUrl, sniffPhoto, type Fetcher } from './photos.ts';

const JPEG = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3]);
const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0]);
const WEBP = new Uint8Array([...'RIFF'].map((c) => c.charCodeAt(0)).concat([0, 0, 0, 0], [...'WEBP'].map((c) => c.charCodeAt(0))));

test('only ordinary web addresses are fetched', () => {
  assert.ok(safePhotoUrl('https://cdn.shopify.com/s/files/1/beads.jpg?v=1'));
  assert.ok(safePhotoUrl('http://adabeads.com.ng/wp-content/uploads/gold.png'));
  for (const bad of ['ftp://x.com/a.jpg', 'file:///etc/passwd', 'http://localhost/a.jpg', 'http://127.0.0.1/a.jpg', 'http://169.254.169.254/latest',
    'http://10.0.0.5/a.jpg', 'http://[::1]/a.jpg', 'http://2130706433/a.jpg', 'http://0x7f000001/a.jpg', 'https://user:pw@x.com/a.jpg',
    'https://x.com:8443/a.jpg', 'http://printer.local/a.jpg', 'http://db.internal/a.jpg', 'not a link']) {
    assert.equal(safePhotoUrl(bad), null, bad);
  }
});

test('the first bytes decide the photo type, not the label', () => {
  assert.equal(sniffPhoto(JPEG), 'image/jpeg');
  assert.equal(sniffPhoto(PNG), 'image/png');
  assert.equal(sniffPhoto(WEBP), 'image/webp');
  assert.equal(sniffPhoto(new TextEncoder().encode('<html>not found</html>')), null);
  assert.equal(sniffPhoto(new TextEncoder().encode('GIF89a......')), null, 'GIFs are not accepted by the photo store');
});

const reply = (body: Uint8Array | string | null, init: ResponseInit & { headers?: Record<string, string> } = {}) =>
  new Response(body as BodyInit | null, init);

test('a photo is fetched, checked and named the same way every time', async () => {
  const seen: string[] = [];
  const f: Fetcher = async (url) => { seen.push(url); return reply(JPEG, { status: 200, headers: { 'content-type': 'text/plain' } }); };
  const p = await fetchPhoto('https://cdn.shopify.com/a.jpg', f);
  assert.ok(p.ok);
  assert.equal(p.ok && p.type, 'image/jpeg');
  assert.equal(p.ok && p.ext, 'jpg');
  assert.deepEqual(seen, ['https://cdn.shopify.com/a.jpg']);
  const a = await photoPath('11111111-1111-1111-1111-111111111111', 'https://cdn.shopify.com/a.jpg', 'jpg');
  assert.match(a, /^11111111-1111-1111-1111-111111111111\/imported-[0-9a-f]{16}\.jpg$/);
  assert.equal(a, await photoPath('11111111-1111-1111-1111-111111111111', 'https://cdn.shopify.com/a.jpg', 'jpg'));
  assert.notEqual(a, await photoPath('11111111-1111-1111-1111-111111111111', 'https://cdn.shopify.com/b.jpg', 'jpg'));
});

test('redirects are followed and checked again; a redirect into the local network is refused', async () => {
  const hops: Record<string, Response> = {};
  const f: Fetcher = async (url) => hops[url] ?? reply('missing', { status: 404 });
  hops['https://old.example.com/p.png'] = reply(null, { status: 301, headers: { location: 'https://cdn.example.com/p.png' } });
  hops['https://cdn.example.com/p.png'] = reply(PNG, { status: 200 });
  const ok = await fetchPhoto('https://old.example.com/p.png', f);
  assert.equal(ok.ok && ok.type, 'image/png');

  const g: Fetcher = async () => reply(null, { status: 302, headers: { location: 'http://127.0.0.1/admin' } });
  const no = await fetchPhoto('https://evil.example.com/p.png', g);
  assert.equal(no.ok, false);
});

test('pages, missing photos and huge files are not copied', async () => {
  assert.equal((await fetchPhoto('https://x.com/a.jpg', async () => reply('<html>', { status: 200 }))).ok, false);
  const gone = await fetchPhoto('https://x.com/a.jpg', async () => reply('no', { status: 404 }));
  assert.equal(gone.ok, false);
  assert.match(!gone.ok ? gone.error : '', /404/);
  const big = await fetchPhoto('https://x.com/a.jpg', async () => reply(new Uint8Array(MAX_PHOTO_BYTES + 10), { status: 200 }));
  assert.equal(big.ok, false);
  const said = await fetchPhoto('https://x.com/a.jpg', async () => reply(JPEG, { status: 200, headers: { 'content-length': String(MAX_PHOTO_BYTES + 1) } }));
  assert.equal(said.ok, false);
  const down = await fetchPhoto('https://x.com/a.jpg', async () => { throw new Error('ECONNREFUSED'); });
  assert.equal(down.ok, false);
});

test('names that lead to private addresses are refused, whatever they are called', async () => {
  for (const ip of ['10.0.0.5', '127.0.0.1', '169.254.169.254', '172.20.1.1', '192.168.1.1', '100.64.0.1', '0.0.0.0', '::1', 'fd00::1', 'fe80::1', '::ffff:10.0.0.1']) assert.equal(isPrivateIp(ip), true, ip);
  for (const ip of ['::a00:5', '::10.0.0.5', '2002:a00:5::1', '2001::1', '2001:db8::1', '100::1', '0:0:0:0:0:0:0:1', '64:ff9b::a00:5', 'not-an-ip']) assert.equal(isPrivateIp(ip), true, ip);
  for (const ip of ['102.89.33.4', '151.101.1.1', '2606:4700::1111', '2a03:2880:f12f:83:face:b00c:0:25de']) assert.equal(isPrivateIp(ip), false, ip);
  let fetched = 0;
  const f: Fetcher = async () => { fetched++; return reply(JPEG, { status: 200 }); };
  const lookup = (map: Record<string, string[]>) => async (h: string) => map[h] ?? [];
  // 169.254.169.254.nip.io, or a seller's own name pointing inside: refused before any request.
  assert.equal((await fetchPhoto('http://169.254.169.254.nip.io/latest', f, 1000, lookup({ '169.254.169.254.nip.io': ['169.254.169.254'] }))).ok, false);
  assert.equal((await fetchPhoto('https://evil.example.com/a.jpg', f, 1000, lookup({ 'evil.example.com': ['151.101.1.1', '10.0.0.5'] }))).ok, false);
  assert.equal((await fetchPhoto('https://gone.example.com/a.jpg', f, 1000, lookup({}))).ok, false, 'a name that does not exist');
  assert.equal((await fetchPhoto('https://flaky.example.com/a.jpg', f, 1000, async () => { throw new Error('SERVFAIL'); })).ok, false, 'a failed lookup is a refusal, not a pass');
  assert.equal(fetched, 0);
  // A redirect to a private name is checked again.
  const g: Fetcher = async (url) => url.includes('cdn.example.com') ? reply(null, { status: 302, headers: { location: 'http://inside.example.com/x.jpg' } }) : reply(JPEG, { status: 200 });
  assert.equal((await fetchPhoto('https://cdn.example.com/a.jpg', g, 1000, lookup({ 'cdn.example.com': ['151.101.1.1'], 'inside.example.com': ['192.168.0.9'] }))).ok, false);
  assert.equal((await fetchPhoto('https://cdn2.example.com/a.jpg', f, 1000, lookup({ 'cdn2.example.com': ['151.101.1.1'] }))).ok, true);
});
