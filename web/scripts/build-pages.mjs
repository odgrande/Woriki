// After the build: one HTML file per public page (dist/pricing.html for /pricing, which
// Cloudflare Pages serves without a redirect), each with its own title, description,
// canonical address and share preview. Search engines that do not run the app (and
// WhatsApp, Facebook and X previews) read these; the app takes over as usual.
import { readFileSync, writeFileSync } from 'node:fs';
const SITE = 'https://woriki.app';
const dist = new URL('../dist/', import.meta.url);
const meta = JSON.parse(readFileSync(new URL('../src/content/pageMeta.json', import.meta.url), 'utf8'));
const shell = readFileSync(new URL('index.html', dist), 'utf8');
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
