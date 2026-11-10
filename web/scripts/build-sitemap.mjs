// Writes public/sitemap.xml: Woriki's own pages plus every store listed on
// Woriki Market (read from the public directory at build time).
import { writeFileSync } from 'node:fs';
const SITE = 'https://woriki.app';
const pages = ['/', '/switch', '/market', '/pricing', '/security', '/download', '/track', '/about', '/faq', '/contact', '/updates', '/status', '/docs', '/terms', '/privacy', '/cookies', '/shipping', '/refunds', '/start', '/partner', '/founders', '/features', '/affiliate'];
let stores = [];
try {
  const url = 'https://otftabzkboedhzxusxtv.supabase.co';
  const key = (await import('node:fs')).readFileSync(new URL('../.env.production', import.meta.url), 'utf8').match(/VITE_SUPABASE_ANON_KEY=(.+)/)?.[1]?.trim();
  const res = await fetch(`${url}/rest/v1/rpc/market_directory`, { method: 'POST', headers: { apikey: key, 'Content-Type': 'application/json' }, body: '{}' });
  if (res.ok) stores = (await res.json()).map((s) => `/s/${s.slug}`);
} catch { /* offline build: Woriki pages only */ }
const xml = `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${[...pages, ...stores].map((p) => `  <url><loc>${SITE}${p}</loc></url>`).join('\n')}\n</urlset>\n`;
writeFileSync(new URL('../public/sitemap.xml', import.meta.url), xml);
console.log(`sitemap: ${pages.length} pages, ${stores.length} stores`);
