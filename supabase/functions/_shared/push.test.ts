import { test } from 'node:test';
import assert from 'node:assert/strict';
import { b64u, encrypt, pushMessage, unb64u, vapidHeader, vapidPublicKey } from './push.ts';

const subtle = globalThis.crypto.subtle;
const enc = new TextEncoder();
const hmac = async (key: Uint8Array, data: Uint8Array) =>
  new Uint8Array(await subtle.sign('HMAC', await subtle.importKey('raw', key, { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']), data));
const cat = (...p: Uint8Array[]) => { const o = new Uint8Array(p.reduce((n, x) => n + x.length, 0)); let i = 0; for (const x of p) { o.set(x, i); i += x.length; } return o; };

// What the phone's browser does with the body (RFC 8291, receiver side).
async function decrypt(body: Uint8Array, ua: CryptoKeyPair, auth: Uint8Array) {
  const salt = body.slice(0, 16), idlen = body[20], asPublic = body.slice(21, 21 + idlen), sealed = body.slice(21 + idlen);
  const uaPublic = new Uint8Array(await subtle.exportKey('raw', ua.publicKey));
  const as = await subtle.importKey('raw', asPublic, { name: 'ECDH', namedCurve: 'P-256' }, false, []);
  const shared = new Uint8Array(await subtle.deriveBits({ name: 'ECDH', public: as } as EcdhKeyDeriveParams, ua.privateKey, 256));
  const ikm = await hmac(await hmac(auth, shared), cat(enc.encode('WebPush: info\0'), uaPublic, asPublic, new Uint8Array([1])));
  const prk = await hmac(salt, ikm);
  const cek = (await hmac(prk, enc.encode('Content-Encoding: aes128gcm\0\x01'))).slice(0, 16);
  const nonce = (await hmac(prk, enc.encode('Content-Encoding: nonce\0\x01'))).slice(0, 12);
  const key = await subtle.importKey('raw', cek, 'AES-GCM', false, ['decrypt']);
  const plain = new Uint8Array(await subtle.decrypt({ name: 'AES-GCM', iv: nonce }, key, sealed));
  assert.equal(plain[plain.length - 1], 2, 'last-record delimiter');
  return new TextDecoder().decode(plain.slice(0, -1));
}

test('a phone can decrypt the alert, and nobody else can', async () => {
  const ua = await subtle.generateKey({ name: 'ECDH', namedCurve: 'P-256' }, true, ['deriveBits']) as CryptoKeyPair;
  const auth = crypto.getRandomValues(new Uint8Array(16));
  const p256dh = b64u(new Uint8Array(await subtle.exportKey('raw', ua.publicKey)));
  const msg = JSON.stringify({ title: 'New paid order · ₦72,000', body: 'Ada paid for WRK-1A2B3C4D.' });
  const body = await encrypt(msg, p256dh, b64u(auth));
  assert.equal(new DataView(body.buffer).getUint32(16), 4096);
  assert.equal(await decrypt(body, ua, auth), msg);
  await assert.rejects(decrypt(body, ua, crypto.getRandomValues(new Uint8Array(16))));
});

test('the VAPID header is a valid ES256 token for that push service', async () => {
  const pair = await subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, true, ['sign', 'verify']) as CryptoKeyPair;
  const jwk = await subtle.exportKey('jwk', pair.privateKey);
  const h = await vapidHeader('https://fcm.googleapis.com/fcm/send/abc', { jwk, subject: 'mailto:support@woriki.app' }, Date.UTC(2026, 10, 1));
  const [, t, k] = /^vapid t=([^,]+), k=(.+)$/.exec(h)!;
  assert.equal(k, vapidPublicKey(jwk));
  assert.equal(unb64u(k).length, 65);
  const [head, claims, sig] = t.split('.');
  const c = JSON.parse(new TextDecoder().decode(unb64u(claims)));
  assert.equal(c.aud, 'https://fcm.googleapis.com');
  assert.equal(c.sub, 'mailto:support@woriki.app');
  assert.equal(c.exp, Date.UTC(2026, 10, 1) / 1000 + 12 * 3600);
  assert.ok(await subtle.verify({ name: 'ECDSA', hash: 'SHA-256' }, pair.publicKey, unb64u(sig), enc.encode(`${head}.${claims}`)));
});

test('alerts say the same as the emails, and only for order events', () => {
  const order = { reference: 'WRK-1A2B3C4D', tracking_token: 'tok', subtotal_kobo: 7_200_000, channel: 'web', items: [] };
  const site = 'https://woriki.app';
  const paid = pushMessage('new_order', { order, customer: { name: 'Ada', business: null, phone: '0803' } }, site)!;
  assert.equal(paid.title, 'New paid order · ₦72,000');
  assert.equal(paid.url, 'https://woriki.app/app/orders');
  assert.match(pushMessage('new_order', { order, direct: true }, site)!.title, /WhatsApp order/);
  const sent = pushMessage('order_update', { order, status: 'dispatched', waybill: 'GIG-48213', courier: 'GIG Logistics', store: { name: 'Mama Bisi Beads', slug: 'mama-bisi' } }, site)!;
  assert.equal(sent.title, 'Your order is on the way');
  assert.equal(sent.url, 'https://woriki.app/t/tok');
  assert.match(sent.body, /GIG-48213/);
  assert.equal(pushMessage('order_update', { order, status: 'pending' }, site), null);
  // Security alerts go by email only: Chrome marks "New sign-in… Not you?" notifications as possible spam.
  for (const kind of ['new_sign_in', 'authenticator_added', 'authenticator_removed']) {
    assert.equal(pushMessage(kind, { device: 'Safari on iPhone' }, site), null, `${kind} is email only`);
  }
  assert.equal(pushMessage('push_test', {}, site)!.title, 'Woriki alerts are on');
  assert.equal(pushMessage('seller_birthday', {}, site), null);
  assert.equal(pushMessage('payout_code', { code: '123456' }, site), null, 'codes never go to a lock screen');
});

test('the 7pm summary pops up on the owner phone with late payers, and stays quiet on a quiet day', () => {
  const site = 'https://woriki.app';
  const m = pushMessage('daily_summary', { sales_kobo: 45_000_00, orders: 3, overdue: 2, owed_kobo: 180_000_00 }, site)!;
  assert.equal(m.title, 'Today: ₦45,000 sold');
  assert.match(m.body, /2 buyers late paying you \(₦180,000 owed\)/);
  assert.equal(m.url, `${site}/app#today`);
  assert.equal(pushMessage('daily_summary', { sales_kobo: 0, orders: 0, overdue: 0, owed_kobo: 0 }, site), null);
});
