// Cloudflare Pages Function for /s/<store> and /s/<store>/p/<product>.
//
// The site is a single-page app, so every link preview (WhatsApp, Instagram,
// X) would otherwise say "Woriki". This fills the preview tags with the
// store's own name, tagline and photo, or the product's name, price and
// photo, then serves the normal page. If anything fails, the page is served
// unchanged.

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

export const onRequest = async ({ request, params, next }: Ctx): Promise<Response> => {
  const page = await next();
  const [slug, kind, productId] = params.path ?? [];
  if (!slug || !/^[a-z0-9-]{3,40}$/.test(slug) || !(page.headers.get('content-type') ?? '').includes('text/html')) return page;
  try {
    const origin = new URL(request.url).origin;
    const head = (await rpc<Head[]>('storefront_merchant', { p_merchant_slug: slug }))?.[0];
    if (!head) return page;
    let title = `${head.name} · Shop online`;
    let description = head.tagline || `${head.name}${head.market ? `, ${head.market}` : ''}. Order online, pay by card or transfer, and track your delivery.`;
    let image = imageUrl(origin, head.banner_path) ?? imageUrl(origin, head.logo_path);
    const rows = (await rpc<Row[]>('storefront_catalog', { p_merchant_slug: slug })) ?? [];
    if (rows.length === 0) return page; // closed or empty store: keep the plain Woriki preview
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
      .on('meta[name="twitter:card"]', new SetContent('summary_large_image'));
    return rewriter.transform(page);
  } catch {
    return page;
  }
};
