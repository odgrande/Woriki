// Builds public/rss.xml from src/content/updates.json. Runs before every build.
import { readFileSync, writeFileSync } from 'node:fs';

const SITE = (process.env.SITE_URL ?? 'https://woriki.app').replace(/\/+$/, '');
const updates = JSON.parse(readFileSync(new URL('../src/content/updates.json', import.meta.url), 'utf8'))
  .sort((a, b) => b.date.localeCompare(a.date));

// Each release day is one version, counted from the first (as on /updates).
const VERSION = Object.fromEntries([...new Set(updates.map((u) => u.date))].sort().map((d, i) => [d, `1.${i}`]));

const esc = (s) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
// Updates on the same day keep their list order: newest first, an hour apart.
const pubDate = (u, i) => new Date(new Date(`${u.date}T12:00:00Z`).getTime() - i * 3600_000).toUTCString();

const items = updates.map((u, i) => `    <item>
      <title>${esc(`${u.title} (version ${VERSION[u.date]})`)}</title>
      <link>${SITE}/updates#${u.id}</link>
      <guid isPermaLink="false">woriki-${u.id}</guid>
      <pubDate>${pubDate(u, i)}</pubDate>
      <description>${esc(u.summary)}</description>
    </item>`).join('\n');

const xml = `<?xml version="1.0" encoding="UTF-8"?>
<rss version="2.0" xmlns:atom="http://www.w3.org/2005/Atom">
  <channel>
    <title>Woriki updates</title>
    <link>${SITE}/updates</link>
    <atom:link href="${SITE}/rss.xml" rel="self" type="application/rss+xml" />
    <description>What is new on Woriki, the merchant operating system for wholesalers and retailers.</description>
    <language>en-ng</language>
    <lastBuildDate>${pubDate(updates[0], 0)}</lastBuildDate>
${items}
  </channel>
</rss>
`;
writeFileSync(new URL('../public/rss.xml', import.meta.url), xml);
console.log(`rss.xml: ${updates.length} items`);
