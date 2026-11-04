import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fetchPhoto, MAX_PHOTO_BYTES, photoPath, safePhotoUrl, sniffPhoto, type Fetcher } from './photos.ts';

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
