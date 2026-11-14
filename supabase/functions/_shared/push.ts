// Web push without a paid service: the browser's own push service (Google,
// Mozilla, Apple) carries an alert that only the subscribed phone can read.
// RFC 8291 encryption (aes128gcm) and RFC 8292 VAPID, with WebCrypto only,
// so it runs the same in Supabase (Deno) and in the node tests.
import { naira, type EmailData } from './emails.ts';

export type PushSubscriptionKeys = { endpoint: string; p256dh: string; auth: string };
export type PushMessage = { title: string; body: string; url: string; tag: string };
/** VAPID_PRIVATE_KEY is the private key as a JWK (JSON); the public key is in it (x, y). */
export type Vapid = { jwk: JsonWebKey; subject: string };

const enc = new TextEncoder();
const subtle = globalThis.crypto.subtle;

export const b64u = (b: Uint8Array) => btoa(String.fromCharCode(...b)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
export const unb64u = (s: string) => Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/') + '==='.slice((s.length + 3) % 4)), (c) => c.charCodeAt(0));
const cat = (...parts: Uint8Array[]) => {
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let i = 0; for (const p of parts) { out.set(p, i); i += p.length; }
  return out;
};
const hmac = async (key: Uint8Array, data: Uint8Array) =>
  new Uint8Array(await subtle.sign('HMAC', await subtle.importKey('raw', key as BufferSource, { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']), data as BufferSource));
/** The public key as the 65 raw bytes browsers use (applicationServerKey). */
export const vapidPublicKey = (jwk: JsonWebKey) => b64u(cat(new Uint8Array([4]), unb64u(jwk.x!), unb64u(jwk.y!)));

/** Encrypts one message for one subscription (RFC 8291, a single aes128gcm record). */
export async function encrypt(payload: string, p256dh: string, auth: string, salt = crypto.getRandomValues(new Uint8Array(16))) {
  const uaPublic = unb64u(p256dh);
  const local = await subtle.generateKey({ name: 'ECDH', namedCurve: 'P-256' }, true, ['deriveBits']) as CryptoKeyPair;
  const asPublic = new Uint8Array(await subtle.exportKey('raw', local.publicKey));
  const ua = await subtle.importKey('raw', uaPublic, { name: 'ECDH', namedCurve: 'P-256' }, false, []);
  const shared = new Uint8Array(await subtle.deriveBits({ name: 'ECDH', public: ua } as EcdhKeyDeriveParams, local.privateKey, 256));
  const ikm = await hmac(await hmac(unb64u(auth), shared), cat(enc.encode('WebPush: info\0'), uaPublic, asPublic, new Uint8Array([1])));
  const prk = await hmac(salt, ikm);
  const cek = (await hmac(prk, enc.encode('Content-Encoding: aes128gcm\0\x01'))).slice(0, 16);
  const nonce = (await hmac(prk, enc.encode('Content-Encoding: nonce\0\x01'))).slice(0, 12);
  const key = await subtle.importKey('raw', cek, 'AES-GCM', false, ['encrypt']);
  const sealed = new Uint8Array(await subtle.encrypt({ name: 'AES-GCM', iv: nonce }, key, cat(enc.encode(payload), new Uint8Array([2]))));
  const header = new Uint8Array(21); header.set(salt); new DataView(header.buffer).setUint32(16, 4096); header[20] = 65;
  return cat(header, asPublic, sealed);
}

/** "vapid t=…, k=…" for one push service, valid 12 hours. */
export async function vapidHeader(endpoint: string, v: Vapid, now = Date.now()) {
  const head = b64u(enc.encode(JSON.stringify({ typ: 'JWT', alg: 'ES256' })));
  const claims = b64u(enc.encode(JSON.stringify({ aud: new URL(endpoint).origin, exp: Math.floor(now / 1000) + 12 * 3600, sub: v.subject })));
  const key = await subtle.importKey('jwk', { ...v.jwk, key_ops: ['sign'] }, { name: 'ECDSA', namedCurve: 'P-256' }, false, ['sign']);
  const sig = new Uint8Array(await subtle.sign({ name: 'ECDSA', hash: 'SHA-256' }, key, enc.encode(`${head}.${claims}`)));
  return `vapid t=${head}.${claims}.${b64u(sig)}, k=${vapidPublicKey(v.jwk)}`;
}

/** Sends one alert. `gone` means the phone unsubscribed or the browser dropped it: delete it. */
export async function sendPush(sub: PushSubscriptionKeys, msg: PushMessage, v: Vapid): Promise<{ ok: boolean; gone: boolean; status: number }> {
  const body = await encrypt(JSON.stringify(msg), sub.p256dh, sub.auth);
  const res = await fetch(sub.endpoint, {
    method: 'POST',
    headers: { Authorization: await vapidHeader(sub.endpoint, v), 'Content-Encoding': 'aes128gcm', 'Content-Type': 'application/octet-stream', TTL: '86400', Urgency: 'high' },
    body,
    signal: AbortSignal.timeout(10_000),
  });
  await res.body?.cancel();
  return { ok: res.ok, gone: res.status === 404 || res.status === 410, status: res.status };
}

const STEP: Record<string, string> = {
  paid: 'Payment received', packaged: 'Your order is packed', dispatched: 'Your order is on the way',
  arrived: 'Ready at the park', delivered: 'Delivered', refund_due: 'A refund is on the way',
};

/** The alert for a queued email, or null when that email has no phone alert. Words match the emails. */
export function pushMessage(kind: string, d: EmailData, site: string): PushMessage | null {
  const o = d.order;
  switch (kind) {
    case 'new_order':
      if (!o) return null;
      return d.direct
        ? { title: `New WhatsApp order · ${naira(o.subtotal_kobo)}`, body: `${d.customer?.name ?? 'A buyer'} sent ${o.reference}. Agree payment on WhatsApp, then confirm it in Orders.`, url: `${site}/app/orders`, tag: `order-${o.reference}` }
        : { title: `New paid order · ${naira(o.subtotal_kobo)}`, body: `${d.customer?.name ?? 'A buyer'} paid for ${o.reference}. Pack it and mark it packed.`, url: `${site}/app/orders`, tag: `order-${o.reference}` };
    case 'order_update': {
      const step = STEP[d.status ?? ''];
      if (!step || !o) return null;
      const way = d.status === 'dispatched' && d.waybill ? ` Waybill ${d.waybill}${d.courier ? ` · ${d.courier}` : ''}.` : '';
      return { title: step, body: `${o.reference} from ${d.store?.name ?? 'the store'}.${way}`, url: `${site}/t/${o.tracking_token}`, tag: `track-${o.reference}` };
    }
    case 'buyer_says_paid':
      return { title: `${d.buyer_name ?? 'A buyer'} says they paid ${naira(Number(d.amount_kobo ?? 0))}`, body: `${d.reference ?? ''}: check your bank app before you confirm.`, url: `${site}/app/alert`, tag: `paid-${d.reference ?? ''}` };
    case 'low_stock':
      return { title: `Running low: ${d.product ?? 'a product'}`, body: `${d.label ? `${d.label}: ` : ''}${d.left ?? 0} left across your website, WhatsApp and stall.`, url: `${site}/app/stock`, tag: `stock-${d.sku ?? d.product ?? ''}` };
    case 'wholesale_request':
      return { title: 'New wholesaler request', body: `${d.customer?.business || d.customer?.name || 'A buyer'} asked for wholesale prices.`, url: `${site}/app/wholesalers`, tag: 'wholesale' };
    // Sign-in and authenticator alerts go by email only. Chrome on Android marks account-security
    // style notifications ("New sign-in… Not you? Tap…") as possible spam, and the phone that just
    // signed in was alerted about itself. Phone alerts are for business news.
    case 'new_sign_in':
    case 'authenticator_added':
    case 'authenticator_removed':
      return null;
    case 'push_test':
      return { title: 'Woriki alerts are on', body: 'This phone will pop up like this the moment an order comes in.', url: `${site}/app/settings`, tag: 'push-test' };
    // 7pm, to the owner (free): today's sales, and who is late paying, with a tap to remind them.
    case 'daily_summary': {
      const late = Number(d.overdue ?? 0), owed = Number(d.owed_kobo ?? 0), sold = Number(d.sales_kobo ?? 0);
      if (!sold && !late && !Number(d.orders ?? 0)) return null;   // a quiet day: no pop-up, like the email
      const body = late > 0
        ? `${late} buyer${late === 1 ? '' : 's'} late paying you (${naira(owed)} owed). Tap to remind them.`
        : owed > 0 ? `Buyers owe you ${naira(owed)}. Tap to see today.` : 'Tap to see who sold what today.';
      return { title: `Today: ${naira(sold)} sold`, body, url: `${site}/app#today`, tag: 'daily-summary' };
    }
    case 'store_message':
      return { title: `${d.buyer_name ?? 'A buyer'} replied`, body: (d.preview ?? '').slice(0, 140), url: `${site}/app/messages`, tag: 'messages' };
    default:
      return null;
  }
}
