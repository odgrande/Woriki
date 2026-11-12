// Cloudflare Pages Function for /s/<store> and /s/<store>/p/<product>.
//
// The site is a single-page app, so every link preview (WhatsApp, Instagram,
// X) would otherwise say "Woriki". This fills the preview tags with the
// store's own name, tagline and photo, or the product's name, price and
// photo, then serves the normal page. If anything fails, the page is served
// unchanged.
//
// It also makes each store installable as its own app: /s/<store>/manifest.webmanifest
// names the app after the store and opens it on the store, so a buyer who taps
// "Install" gets "Mama Bisi Beads" on their phone, not Woriki's seller dashboard.

// Public values: the same ones the website ships with.
const SUPABASE_URL = 'https://otftabzkboedhzxusxtv.supabase.co';
const ANON_KEY = 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6Im90ZnRhYnprYm9lZGh6eHVzeHR2Iiwicm9sZSI6ImFub24iLCJpYXQiOjE3OTI0NzgyMzksImV4cCI6MjEwODA1NDIzOX0.M9AKkFpynHjLTgOf7mf6wRGvihLfwogTvBRF7e1Sreg';

type Ctx = { request: Request; params: { path?: string[] }; next: () => Promise<Response> };
type Head = { name: string; tagline: string | null; market: string | null; logo_path: string | null; banner_path: string | null };
type Row = { product_id: string; product_name: string; description: string | null; image_path: string | null; retail_price_kobo: number };

const rpc = async <T,>(fn: string, body: unknown): Promise<T | null> => {
  const res = await fetch(`${SUPABASE_URL}/rest/v1/rpc/${fn}`, {
    method: 'POST',
    headers: { apikey: ANON_KEY, Authorization: `Bearer ${ANON_KEY}`, 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
    cf: { cacheTtl: 300, cacheEverything: true },
  } as RequestInit);
  return res.ok ? ((await res.json()) as T) : null;
};

const imageUrl = (origin: string, path: string | null) =>
  !path ? null : path.startsWith('http') ? path : path.startsWith('/') ? origin + path : `${SUPABASE_URL}/storage/v1/object/public/products/${path}`;
const naira = (kobo: number) => `₦${Math.round(kobo / 100).toLocaleString('en-NG')}`;

class SetContent {
  constructor(private value: string) {}
  element(el: { setAttribute(n: string, v: string): void }) { el.setAttribute('content', this.value); }
}
class Remove {
  element(el: { remove(): void }) { el.remove(); }
}
class SetTitle {
  constructor(private value: string) {}
  element(el: { setInnerContent(v: string): void }) { el.setInnerContent(this.value); }
}

/** The store as an app: its name, opening on its own page. */
// public/_headers does not reach responses made here, so they carry the same safety headers themselves.
const BASICS = {
  'X-Content-Type-Options': 'nosniff',
  'Strict-Transport-Security': 'max-age=31536000; includeSubDomains',
  'Content-Security-Policy': "default-src 'none'; frame-ancestors 'none'",
  'X-Frame-Options': 'DENY',
  'Referrer-Policy': 'strict-origin-when-cross-origin',
  'Permissions-Policy': 'camera=(), microphone=(), geolocation=(), payment=(), usb=(), interest-cohort=()',
};

async function storeManifest(slug: string): Promise<Response> {
  const head = (await rpc<Head[]>('storefront_merchant', { p_merchant_slug: slug }))?.[0];
  if (!head) return new Response('Not found', { status: 404, headers: BASICS });
  const name = head.name.slice(0, 45);
  const body = {
    id: `/s/${slug}/`,
    name,
    short_name: name.length > 12 ? name.split(/\s+/)[0].slice(0, 12) : name,
    description: head.tagline || `Shop ${head.name} online: live stock, pay by card or transfer, track your delivery.`,
    start_url: `/s/${slug}/`,
    scope: `/s/${slug}/`,
    display: 'standalone',
    background_color: '#E6E6E6',
    theme_color: '#000000',
    icons: [{ src: '/woriki-icon-512.png', sizes: '512x512', type: 'image/png', purpose: 'any maskable' }],
  };
  return new Response(JSON.stringify(body), { headers: { ...BASICS, 'Content-Type': 'application/manifest+json', 'Cache-Control': 'public, max-age=3600' } });
}

/** Adds tags at the end of <head>. */
class Append {
  constructor(private html: string) {}
  element(el: { append(v: string, o: { html: boolean }): void }) { el.append(this.html, { html: true }); }
}
// A store that does not exist, or has nothing on sale, is never listed by search engines.
const noindex = (page: Response) => new HTMLRewriter().on('head', new Append('<meta name="robots" content="noindex" />')).transform(page);

class SetHref {
  constructor(private value: string) {}
  element(el: { setAttribute(n: string, v: string): void }) { el.setAttribute('href', this.value); }
}

export const onRequest = async ({ request, params, next }: Ctx): Promise<Response> => {
  const [slugIn, fileIn] = params.path ?? [];
  if (fileIn === 'manifest.webmanifest' && slugIn && /^[a-z0-9-]{3,40}$/.test(slugIn)) {
    try { return await storeManifest(slugIn); } catch { return next(); }
  }
  const page = await next();
  const [slug, kind, productId] = params.path ?? [];
  if (!slug || !/^[a-z0-9-]{3,40}$/.test(slug) || !(page.headers.get('content-type') ?? '').includes('text/html')) return page;
  try {
    const origin = new URL(request.url).origin;
    const head = (await rpc<Head[]>('storefront_merchant', { p_merchant_slug: slug }))?.[0];
    if (!head) return noindex(page);
    let title = `${head.name} · Shop online`;
    let description = head.tagline || `${head.name}${head.market ? `, ${head.market}` : ''}. Order online, pay by card or transfer, and track your delivery.`;
    let image = imageUrl(origin, head.banner_path) ?? imageUrl(origin, head.logo_path);
    const rows = (await rpc<Row[]>('storefront_catalog', { p_merchant_slug: slug })) ?? [];
    if (rows.length === 0) return noindex(page); // closed or empty store: plain Woriki preview, not listed
    if (kind === 'p' && productId) {
      const mine = rows.filter((r) => r.product_id === productId);
      if (mine.length) {
        const from = Math.min(...mine.map((r) => r.retail_price_kobo));
        title = `${mine[0].product_name} · ${naira(from)} · ${head.name}`;
        description = mine[0].description || `${mine.length} option${mine.length === 1 ? '' : 's'} · from ${naira(from)} at ${head.name}.`;
        image = imageUrl(origin, mine.find((r) => r.image_path)?.image_path ?? null) ?? image;
      }
    }
    image ??= imageUrl(origin, rows.find((r) => r.image_path)?.image_path ?? null) ?? `${origin}/woriki-icon-512.png`;
    // The page's own address (without ?query), so search engines list it once.
    const canonical = origin + new URL(request.url).pathname.replace(/\/$/, '');
    const esc = (v: string) => v.replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;');
    const rewriter = new HTMLRewriter()
      .on('title', new SetTitle(title))
      .on('meta[name="description"]', new SetContent(description))
      .on('meta[property="og:title"]', new SetContent(title))
      .on('meta[property="og:description"]', new SetContent(description))
      .on('meta[property="og:image"]', new SetContent(image))
      .on('meta[name="twitter:image"]', new SetContent(image))
      .on('meta[property="og:image:alt"]', new SetContent(title))
      // The store's own photo: its type and size are not those of Woriki's card.
      .on('meta[property="og:image:type"]', new Remove())
      .on('meta[property="og:image:width"]', new Remove())
      .on('meta[property="og:image:height"]', new Remove())
      .on('meta[name="twitter:card"]', new SetContent('summary_large_image'))
      // Installing from a store page installs that store.
      .on('link[rel="manifest"]', new SetHref(`/s/${slug}/manifest.webmanifest`))
      .on('head', new Append(`<link rel="canonical" href="${esc(canonical)}" /><meta property="og:url" content="${esc(canonical)}" />`));
    return rewriter.transform(page);
  } catch {
    return page;
  }
};
