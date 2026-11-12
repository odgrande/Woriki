import type { ImgHTMLAttributes } from 'react';

/**
 * A photo in the lightest file the browser can use: AVIF where it is supported
 * (about half the size), WebP otherwise, and a smaller copy on phones.
 * Files in public/img: <name>.webp and <name>.avif at full width, plus
 * <name>-<w>.avif and <name>-<w>.webp for each smaller width.
 * The <picture> takes no space of its own, so the img sizes exactly as before.
 *
 * The <picture> is written as one piece of HTML: React builds an <img> before
 * putting it in its <picture>, and the browser starts downloading the fallback
 * WebP in that moment, then the AVIF as well (twice the data on the hero photo).
 */
const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;');
// React prop → HTML attribute, for the few the site's photos use.
const ATTR: Record<string, string> = { className: 'class', alt: 'alt', loading: 'loading', decoding: 'decoding', fetchPriority: 'fetchpriority', width: 'width', height: 'height', title: 'title', draggable: 'draggable' };

export default function Photo({ name, full, widths = [480], sizes, ...img }:
  { name: string; full: number; widths?: number[]; sizes: string } & ImgHTMLAttributes<HTMLImageElement>) {
  const set = (ext: string) => [...widths.map((w) => `/img/${name}-${w}.${ext} ${w}w`), `/img/${name}.${ext} ${full}w`].join(', ');
  const attrs = Object.entries(img)
    .filter(([k, v]) => k in ATTR && v !== undefined && v !== null && v !== false)
    .map(([k, v]) => `${ATTR[k]}="${esc(String(v))}"`).join(' ');
  const html = `<source type="image/avif" srcset="${set('avif')}" sizes="${esc(sizes)}" />`
    + `<source type="image/webp" srcset="${set('webp')}" sizes="${esc(sizes)}" />`
    + `<img src="/img/${name}.webp" ${attrs} />`;
  return <picture className="contents" dangerouslySetInnerHTML={{ __html: html }} />;
}
