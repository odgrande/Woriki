// After the build: one HTML file per public page (dist/pricing.html for /pricing, which
// Cloudflare Pages serves without a redirect), each with its own title, description,
// canonical address and share preview. Search engines that do not run the app (and
// WhatsApp, Facebook and X previews) read these; the app takes over as usual.
import { readdirSync, readFileSync, writeFileSync } from 'node:fs';
const SITE = 'https://woriki.app';
const dist = new URL('../dist/', import.meta.url);
const meta = JSON.parse(readFileSync(new URL('../src/content/pageMeta.json', import.meta.url), 'utf8'));

// The fonts every page shows first, fetched at once instead of after the CSS and the
// app's code: text then draws in its own font straight away and the page does not jump.
const assets = readdirSync(new URL('assets/', dist));
const FIRST = ['inter-latin-400-normal', 'inter-latin-700-normal', 'inter-latin-800-normal', 'space-mono-latin-400-normal'];
const preloads = FIRST.map((f) => assets.find((x) => x.startsWith(f + '-') && x.endsWith('.woff2')))
  .filter(Boolean).map((f) => `<link rel="preload" href="/assets/${f}" as="font" type="font/woff2" crossorigin />`).join('\n    ');
if (!preloads) throw new Error('build-pages: no fonts to preload');
// The Pro offer as it stands at build time, so its bar is drawn with the page instead of
// pushing everything down when the live numbers arrive (the app still refreshes them).
// A JSON data block, not a script: the site's security policy runs no inline code.
let offer = 'null';
try {
  const key = readFileSync(new URL('../.env.production', import.meta.url), 'utf8').match(/VITE_SUPABASE_ANON_KEY=(.+)/)?.[1]?.trim();
  const res = await fetch('https://otftabzkboedhzxusxtv.supabase.co/rest/v1/rpc/launch_offer_status', { method: 'POST', headers: { apikey: key, 'Content-Type': 'application/json' }, body: '{}' });
  if (res.ok) offer = JSON.stringify(await res.json()).replace(/</g, '\\u003c');
} catch { /* offline build: the bar waits for the live numbers */ }
const shell = readFileSync(new URL('index.html', dist), 'utf8')
  .replace('</title>', `</title>\n    ${preloads}\n    <script type="application/json" id="woriki-offer">${offer}</script>`);
const esc = (s) => s.replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;');

// index.html is also the fallback for every other address (stores, the dashboard), so it never names
// a canonical address of its own; the app sets one on each page as it opens.
function page(path, { title, description }) {
  const url = SITE + (path === '/' ? '/' : path);
  const swap = (html, re, to) => { if (!re.test(html)) throw new Error(`build-pages: ${re} not in index.html`); return html.replace(re, to); };
  let html = shell;
  html = swap(html, /<title>[^<]*<\/title>/, `<title>${esc(title)}</title>`);
  html = swap(html, /<meta name="description" content="[^"]*" \/>/, `<meta name="description" content="${esc(description)}" />${path === '/' ? '' : `\n    <link rel="canonical" href="${url}" />\n    <meta property="og:url" content="${url}" />`}`);
  html = swap(html, /<meta property="og:title" content="[^"]*" \/>/, `<meta property="og:title" content="${esc(title)}" />`);
  html = swap(html, /<meta property="og:description" content="[^"]*" \/>/, `<meta property="og:description" content="${esc(description)}" />`);
  return html;
}

let n = 0;
for (const [path, m] of Object.entries(meta)) {
  if (m.description.length > 170) throw new Error(`build-pages: description too long for ${path}`);
  writeFileSync(new URL(path === '/' ? 'index.html' : `${path.slice(1)}.html`, dist), page(path, m));
  n++;
}
console.log(`pages: ${n} with their own title and description`);
