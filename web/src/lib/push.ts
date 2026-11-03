// Phone alerts (web push) on this phone. Sellers: new orders (Free), plus stock,
// wholesaler and message alerts on Pro. Buyers of a Pro store: their order's steps.
// Sent by send-notifications; the service worker (public/sw.js) shows them.
import type { SupabaseClient } from '@supabase/supabase-js';

/** Woriki's public push key (the private half is the VAPID_PRIVATE_KEY secret). */
export const VAPID_PUBLIC_KEY = 'BG2FcfeS4uZO-dvc4YCLJ7S6r2zumROl9La8oQlLaicQQ0IFNcdXiwj126-YJ7h_koZkrq7e4JjgtyjFL7eMt7s';

export type PushState = 'unsupported' | 'ios-home-screen' | 'blocked' | 'off' | 'on';

const isIos = () => /iPad|iPhone|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
const standalone = () => window.matchMedia?.('(display-mode: standalone)').matches || (navigator as { standalone?: boolean }).standalone === true;

const keyBytes = (b64: string) => {
  const s = atob(b64.replace(/-/g, '+').replace(/_/g, '/') + '==='.slice((b64.length + 3) % 4));
  return Uint8Array.from(s, (c) => c.charCodeAt(0));
};
const b64u = (buf: ArrayBuffer | null) => (buf ? btoa(String.fromCharCode(...new Uint8Array(buf))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '') : '');

async function registration() {
  const existing = await navigator.serviceWorker.getRegistration();
  return existing ?? navigator.serviceWorker.register('/sw.js');
}

/** Can this phone get alerts, and has it already said yes? (iPhone needs Woriki on the home screen first.) */
export async function pushState(): Promise<PushState> {
  if (typeof window === 'undefined' || !('serviceWorker' in navigator)) return 'unsupported';
  if (!('PushManager' in window) || !('Notification' in window)) return isIos() && !standalone() ? 'ios-home-screen' : 'unsupported';
  if (Notification.permission === 'denied') return 'blocked';
  const reg = await navigator.serviceWorker.getRegistration();
  const sub = await reg?.pushManager.getSubscription();
  return sub && Notification.permission === 'granted' ? 'on' : 'off';
}

/** Asks the phone (must follow a tap), then returns its address for Woriki. */
async function subscribeHere() {
  if (await Notification.requestPermission() !== 'granted') throw new Error('blocked');
  const reg = await registration();
  await navigator.serviceWorker.ready;
  const sub = await reg.pushManager.getSubscription()
    ?? await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: keyBytes(VAPID_PUBLIC_KEY) });
  return { endpoint: sub.endpoint, p256dh: b64u(sub.getKey('p256dh')), auth: b64u(sub.getKey('auth')) };
}

/** A signed-in seller turns on alerts on this phone. */
export async function turnOnSellerAlerts(client: SupabaseClient) {
  const s = await subscribeHere();
  const { error } = await client.rpc('push_subscribe', { p_endpoint: s.endpoint, p_p256dh: s.p256dh, p_auth: s.auth });
  if (error) throw error;
}

/** A buyer turns on alerts for the order behind this tracking link. */
export async function turnOnOrderAlerts(client: SupabaseClient, trackingToken: string) {
  const s = await subscribeHere();
  const { error } = await client.rpc('push_subscribe_order', { p_tracking_token: trackingToken, p_endpoint: s.endpoint, p_p256dh: s.p256dh, p_auth: s.auth });
  if (error) throw error;
}

/** Remembered on the phone: this person turned on their seller alerts here (per person: two sellers can share a phone). */
export const sellerAlertsKey = (userId: string) => `woriki-alerts-seller-${userId}`;

/** "Sign out everywhere else": every other phone stops getting this person's alerts too. This phone keeps its own. */
export async function turnOffAlertsElsewhere(client: SupabaseClient) {
  let keep: string | null = null;
  try { keep = (await (await navigator.serviceWorker?.getRegistration())?.pushManager.getSubscription())?.endpoint ?? null; } catch { /* no alerts here */ }
  const { error } = await client.rpc('push_forget_others', { p_keep_endpoint: keep });
  if (error) throw error;
}

/**
 * Every dashboard visit: a phone whose seller alerts are on registers itself again. So a sign-out
 * elsewhere, or the browser changing its push address, never leaves alerts silently off.
 */
export async function resyncSellerAlerts(client: SupabaseClient, userId: string) {
  if (typeof window === 'undefined' || !('serviceWorker' in navigator) || !('Notification' in window) || Notification.permission !== 'granted' || !sellerAlertsMarked(userId)) return;
  const sub = await (await navigator.serviceWorker.getRegistration())?.pushManager.getSubscription();
  if (!sub) return;
  await client.rpc('push_subscribe', { p_endpoint: sub.endpoint, p_p256dh: b64u(sub.getKey('p256dh')), p_auth: b64u(sub.getKey('auth')) });
}
export function sellerAlertsMarked(userId: string) { try { return localStorage.getItem(sellerAlertsKey(userId)) === '1'; } catch { return false; } }

/** A test alert to this phone only, sent at once. */
export async function sendTestAlert(client: SupabaseClient) {
  const sub = await (await navigator.serviceWorker.getRegistration())?.pushManager.getSubscription();
  if (!sub) throw new Error('not_on_here');
  const { error } = await client.rpc('push_test', { p_endpoint: sub.endpoint });
  if (error) throw new Error(error.message);
  await client.functions.invoke('send-notifications', { body: {} }).catch(() => undefined);
}

/** Turns this phone's alerts off: the seller's own (no token) or one order's. The browser keeps its address for the other kind. */
export async function turnOffAlerts(client: SupabaseClient, trackingToken?: string) {
  const sub = await (await navigator.serviceWorker.getRegistration())?.pushManager.getSubscription();
  if (!sub) return;
  const { error } = await client.rpc('push_unsubscribe', { p_endpoint: sub.endpoint, p_tracking_token: trackingToken ?? null });
  if (error) throw error;
}
