// Copying a product photo from another website (an imported Shopify or WooCommerce
// store, a spreadsheet's image links) into Woriki's own photo storage. Only plain
// web addresses, only real JPEG, PNG or WebP photos, at most 5 MB (the photo
// bucket's own limits), and nothing on the local network. Free of Supabase code,
// so the node tests can run it with a pretend fetch.

export const MAX_PHOTO_BYTES = 5 * 1024 * 1024;
export type Fetcher = (url: string, init: RequestInit) => Promise<Response>;
export type Photo = { ok: true; bytes: Uint8Array; type: 'image/jpeg' | 'image/png' | 'image/webp'; ext: 'jpg' | 'png' | 'webp' } | { ok: false; error: string };

/** A web address Woriki may fetch: http(s), a normal host name, no logins, no private addresses. */
export function safePhotoUrl(raw: string): URL | null {
  let u: URL;
  try { u = new URL(raw.trim()); } catch { return null; }
  if (u.protocol !== 'https:' && u.protocol !== 'http:') return null;
  if (u.username || u.password) return null;
  if (u.port && u.port !== '80' && u.port !== '443') return null;
  const host = u.hostname.toLowerCase().replace(/\.$/, '');
  if (!host.includes('.') || host.startsWith('[')) return null;                       // "localhost", IPv6 addresses
  if (/^\d+(\.\d+){3}$/.test(host) || /^0x/i.test(host) || /^\d+$/.test(host)) return null; // raw IP addresses in any spelling
  if (/(^|\.)(local|localhost|internal|lan|home|corp|intranet)$/.test(host)) return null;
  return u;
}

/** A private, local or reserved address (IPv4 or IPv6), which Woriki never fetches. */
export function isPrivateIp(ip: string): boolean {
  const a = ip.trim().toLowerCase().replace(/^\[|\]$/g, '');
  const v4 = /^(?:::ffff:)?(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(a);
  if (v4) {
    const [x, y] = [Number(v4[1]), Number(v4[2])];
    return x === 0 || x === 10 || x === 127 || x >= 224 || (x === 169 && y === 254) || (x === 172 && y >= 16 && y <= 31)
      || (x === 192 && y === 168) || (x === 100 && y >= 64 && y <= 127) || (x === 192 && y === 0) || (x === 198 && (y === 18 || y === 19));
  }
  if (a.includes(':')) {
    // Only ordinary public IPv6 (2000::/3) passes. Forms carrying an IPv4 address, tunnels
    // (6to4 2002::, Teredo 2001:0::) and documentation space are refused, however they are spelled.
    if (a.includes('.') || a.includes('%')) return true;
    const [head, tail = ''] = a.split('::');
    const left = head ? head.split(':') : [], right = tail ? tail.split(':') : [];
    if (!a.includes('::') && left.length !== 8) return true;
    const full = [...left, ...Array(Math.max(0, 8 - left.length - right.length)).fill('0'), ...right].map((x) => parseInt(x || '0', 16));
    if (full.length !== 8 || full.some((x) => !Number.isFinite(x) || x < 0 || x > 0xffff)) return true;
    const [h0, h1] = full;
    if ((h0 & 0xe000) !== 0x2000) return true;
    return h0 === 0x2002 || (h0 === 0x2001 && (h1 === 0 || h1 === 0x0db8));
  }
  return true; // not an address at all: refuse
}

/**
 * The host's addresses (Deno on Supabase), or null where the runtime has no lookup at all (node tests).
 * A lookup that fails for any reason other than "no such name" throws, so the photo is refused (and
 * tried again later), never fetched unchecked.
 */
export type Resolver = (host: string) => Promise<string[] | null>;
export const resolveHost: Resolver = async (host) => {
  const dns = (globalThis as { Deno?: { resolveDns?: (h: string, t: 'A' | 'AAAA') => Promise<string[]> } }).Deno?.resolveDns;
  // Node (the tests) has no Deno at all; Deno without a lookup must not fetch unchecked.
  if (!dns) { if ((globalThis as { Deno?: unknown }).Deno) throw new Error('no lookup'); return null; }
  const results = await Promise.allSettled([dns(host, 'A'), dns(host, 'AAAA')]);
  const found = results.flatMap((r) => (r.status === 'fulfilled' ? r.value : []));
  if (found.length) return found;
  // Nothing found: "no such name" is an answer (nothing to fetch); anything else is a failed check.
  if (results.every((r) => r.status === 'rejected' && (r.reason as { name?: string })?.name === 'NotFound')) return [];
  if (results.some((r) => r.status === 'fulfilled')) return [];
  throw new Error('lookup failed');
};

/** What the first bytes say the file is (the server's own label is not trusted). */
export function sniffPhoto(b: Uint8Array): Extract<Photo, { ok: true }>['type'] | null {
  if (b.length >= 3 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return 'image/jpeg';
  if (b.length >= 8 && b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47 && b[4] === 0x0d && b[5] === 0x0a && b[6] === 0x1a && b[7] === 0x0a) return 'image/png';
  if (b.length >= 12 && String.fromCharCode(...b.slice(0, 4)) === 'RIFF' && String.fromCharCode(...b.slice(8, 12)) === 'WEBP') return 'image/webp';
  return null;
}
const EXT = { 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp' } as const;

/** Reads at most `max` bytes; null if the body is bigger. */
async function readCapped(res: Response, max: number): Promise<Uint8Array | null> {
  if (!res.body) { const all = new Uint8Array(await res.arrayBuffer()); return all.length > max ? null : all; }
  const reader = res.body.getReader();
  const parts: Uint8Array[] = [];
  let n = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    n += value.length;
    if (n > max) { await reader.cancel().catch(() => {}); return null; }
    parts.push(value);
  }
  const out = new Uint8Array(n);
  let i = 0; for (const p of parts) { out.set(p, i); i += p.length; }
  return out;
}

/** Fetches one photo, following up to 3 redirects (each one checked again). */
export async function fetchPhoto(raw: string, fetcher: Fetcher = fetch, timeoutMs = 15_000, resolve: Resolver = resolveHost): Promise<Photo> {
  let url = safePhotoUrl(raw);
  for (let hop = 0; hop <= 3; hop++) {
    if (!url) return { ok: false, error: 'Not a web address Woriki can copy from.' };
    // The name must lead to public addresses only (a name can point anywhere, whatever it is called).
    const ips = await resolve(url.hostname).catch(() => [] as string[]);
    if (ips !== null && (ips.length === 0 || ips.some(isPrivateIp))) return { ok: false, error: 'That website could not be found, or is not a public website.' };
    let res: Response;
    try {
      res = await fetcher(url.href, { redirect: 'manual', signal: AbortSignal.timeout(timeoutMs), headers: { Accept: 'image/jpeg,image/png,image/webp,image/*;q=0.8' } });
    } catch {
      return { ok: false, error: 'The website did not answer.' };
    }
    if (res.status >= 300 && res.status < 400) {
      const next = res.headers.get('location');
      await res.body?.cancel().catch(() => {});
      if (!next) return { ok: false, error: 'The website sent the photo elsewhere without saying where.' };
      try { url = safePhotoUrl(new URL(next, url).href); } catch { url = null; }
      continue;
    }
    if (!res.ok) { await res.body?.cancel().catch(() => {}); return { ok: false, error: `The website answered ${res.status} (the photo may be gone).` }; }
    if (Number(res.headers.get('content-length') ?? 0) > MAX_PHOTO_BYTES) { await res.body?.cancel().catch(() => {}); return { ok: false, error: 'The photo is bigger than 5 MB.' }; }
    const bytes = await readCapped(res, MAX_PHOTO_BYTES).catch(() => null);
    if (!bytes) return { ok: false, error: 'The photo is bigger than 5 MB, or did not finish downloading.' };
    const type = sniffPhoto(bytes);
    if (!type) return { ok: false, error: 'Not a JPEG, PNG or WebP photo.' };
    return { ok: true, bytes, type, ext: EXT[type] };
  }
  return { ok: false, error: 'Too many redirects.' };
}

/** The copy's name in the store's own folder: the same link always gives the same name. */
export async function photoPath(merchantId: string, src: string, ext: string): Promise<string> {
  const d = new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(src)));
  return `${merchantId}/imported-${Array.from(d.slice(0, 8)).map((b) => b.toString(16).padStart(2, '0')).join('')}.${ext}`;
}
