import type { ImgHTMLAttributes } from 'react';

/**
 * A photo in the lightest file the browser can use: AVIF where it is supported
 * (about half the size), WebP otherwise, and a smaller copy on phones.
 * Files in public/img: <name>.webp and <name>.avif at full width, plus
 * <name>-<w>.avif and <name>-<w>.webp for each smaller width.
 * The <picture> takes no space of its own, so the img sizes exactly as before.
 */
export default function Photo({ name, full, widths = [480], sizes, ...img }:
  { name: string; full: number; widths?: number[]; sizes: string } & ImgHTMLAttributes<HTMLImageElement>) {
  const set = (ext: string) => [...widths.map((w) => `/img/${name}-${w}.${ext} ${w}w`), `/img/${name}.${ext} ${full}w`].join(', ');
  return (
    <picture className="contents">
      <source type="image/avif" srcSet={set('avif')} sizes={sizes} />
      <source type="image/webp" srcSet={set('webp')} sizes={sizes} />
      <img src={`/img/${name}.webp`} {...img} />
    </picture>
  );
}
