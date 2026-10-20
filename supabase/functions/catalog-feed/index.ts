// GET /functions/v1/catalog-feed?store=<slug>   (public, Pro stores only)
//
// The store's products as a Meta catalogue CSV, for Instagram and Facebook
// shopping. Only what the public store page already shows is included.
import { createClient } from 'npm:@supabase/supabase-js@2';
import { catalogCsv, type CatalogRow } from '../_shared/catalog.ts';
import { SITE_URL } from '../_shared/http.ts';

const SUPABASE_URL = Deno.env.get('SUPABASE_URL')!;
const anon = createClient(SUPABASE_URL, Deno.env.get('SUPABASE_ANON_KEY')!, { auth: { persistSession: false } });
// Site images (/img/...) live on the website; uploads live in Storage.
const photo = (path: string) => path.startsWith('http') ? path : path.startsWith('/') ? SITE_URL + path : `${SUPABASE_URL}/storage/v1/object/public/products/${path}`;

Deno.serve(async (req) => {
  if (req.method !== 'GET') return new Response('Use GET', { status: 405 });
  const slug = new URL(req.url).searchParams.get('store') ?? '';
  if (!/^[a-z0-9-]{3,40}$/.test(slug)) return new Response('Add ?store=your-store-link', { status: 400 });

  const { data: shop } = await anon.rpc('storefront_merchant', { p_merchant_slug: slug });
  const m = (shop as { name: string; plan: string; logo_path: string | null }[] | null)?.[0];
  if (!m) return new Response('Store not found', { status: 404 });
  if (m.plan !== 'pro') return new Response('The Instagram and Facebook catalogue feed is part of Woriki Pro.', { status: 402 });

  const { data, error } = await anon.rpc('storefront_catalog', { p_merchant_slug: slug });
  if (error) return new Response('Try again shortly', { status: 503 });
  const csv = catalogCsv((data ?? []) as CatalogRow[], {
    site: SITE_URL, slug, brand: m.name, photo, logo: m.logo_path ? photo(m.logo_path) : null,
  });
  return new Response(csv, {
    headers: {
      'Content-Type': 'text/csv; charset=utf-8',
      'Content-Disposition': `inline; filename="${slug}-catalogue.csv"`,
      'Cache-Control': 'public, max-age=900',
    },
  });
});
