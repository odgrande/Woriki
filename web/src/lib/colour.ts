// Colour from a product photo: the main colour of the item (not the
// background), and the nearest everyday colour name a buyer would use.

export type RGB = [number, number, number];

const NAMED: [string, RGB][] = [
  ['Black', [20, 20, 20]], ['White', [245, 245, 245]], ['Grey', [128, 128, 128]], ['Silver', [192, 192, 196]],
  ['Gold', [212, 175, 55]], ['Rose gold', [201, 139, 139]], ['Bronze', [140, 100, 50]], ['Brown', [120, 72, 40]],
  ['Beige', [222, 200, 160]], ['Cream', [240, 230, 200]], ['Red', [200, 30, 40]], ['Wine', [114, 22, 42]],
  ['Coral', [232, 88, 74]], ['Orange', [240, 130, 30]], ['Yellow', [240, 210, 40]], ['Green', [40, 140, 60]],
  ['Olive', [110, 115, 40]], ['Turquoise', [48, 181, 168]], ['Teal', [0, 120, 120]], ['Blue', [40, 90, 200]],
  ['Navy', [20, 35, 90]], ['Sky blue', [120, 180, 230]], ['Purple', [120, 50, 150]], ['Pink', [235, 120, 170]],
];

const lin = (c: number) => { const s = c / 255; return s <= 0.04045 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4; };
/** CIE Lab, so "nearest" matches what eyes see. */
function lab([r, g, b]: RGB): [number, number, number] {
  const R = lin(r), G = lin(g), B = lin(b);
  const x = (R * 0.4124 + G * 0.3576 + B * 0.1805) / 0.95047;
  const y = R * 0.2126 + G * 0.7152 + B * 0.0722;
  const z = (R * 0.0193 + G * 0.1192 + B * 0.9505) / 1.08883;
  const f = (t: number) => (t > 0.008856 ? Math.cbrt(t) : 7.787 * t + 16 / 116);
  return [116 * f(y) - 16, 500 * (f(x) - f(y)), 200 * (f(y) - f(z))];
}
const dist = (a: RGB, b: RGB) => { const p = lab(a), q = lab(b); return Math.hypot(p[0] - q[0], p[1] - q[1], p[2] - q[2]); };

export function nearestName(rgb: RGB): string {
  return NAMED.reduce((best, [name, c]) => (dist(rgb, c) < dist(rgb, best[1]) ? [name, c] : best), NAMED[0])[0];
}

export const toHex = ([r, g, b]: RGB) => `#${[r, g, b].map((v) => Math.round(v).toString(16).padStart(2, '0')).join('')}`.toUpperCase();

/**
 * Main colour of the item in an RGBA pixel buffer: drops pixels that look like
 * the background (sampled from the edges), then takes the most common
 * colour bucket, favouring saturated pixels.
 */
export function dominant(pixels: Uint8ClampedArray, width: number, height: number): RGB {
  const at = (x: number, y: number): RGB => { const i = (y * width + x) * 4; return [pixels[i], pixels[i + 1], pixels[i + 2]]; };
  const edge: RGB[] = [];
  for (let x = 0; x < width; x += Math.max(1, Math.floor(width / 12))) { edge.push(at(x, 0), at(x, height - 1)); }
  for (let y = 0; y < height; y += Math.max(1, Math.floor(height / 12))) { edge.push(at(0, y), at(width - 1, y)); }
  const bg = edge.reduce((s, c) => [s[0] + c[0], s[1] + c[1], s[2] + c[2]] as RGB, [0, 0, 0] as RGB).map((v) => v / edge.length) as RGB;
  const buckets = new Map<string, { n: number; sum: RGB }>();
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
    const i = (y * width + x) * 4;
    if (pixels[i + 3] < 128) continue;
    const c: RGB = [pixels[i], pixels[i + 1], pixels[i + 2]];
    if (dist(c, bg) < 14) continue; // background
    const max = Math.max(...c), min = Math.min(...c);
    const weight = 1 + 3 * ((max - min) / 255); // colourful pixels count more than shadows and glare
    const key = c.map((v) => v >> 5).join(',');
    const b = buckets.get(key) ?? { n: 0, sum: [0, 0, 0] };
    b.n += weight; b.sum = [b.sum[0] + c[0] * weight, b.sum[1] + c[1] * weight, b.sum[2] + c[2] * weight];
    buckets.set(key, b);
  }
  const best = [...buckets.values()].sort((a, b) => b.n - a.n)[0];
  return best ? (best.sum.map((v) => v / best.n) as RGB) : bg;
}

/** "twisted-hoops_gold 2.jpg" -> { name: "Twisted hoops", colour: "Gold" }. */
export function fromFileName(file: string): { name: string; colour: string | null } {
  const words = file.replace(/\.[a-z0-9]+$/i, '').replace(/[_\-.]+/g, ' ').replace(/\b(img|image|photo|dsc|whatsapp|wa\d*|\d+)\b/gi, ' ').replace(/\s+/g, ' ').trim().split(' ');
  const names = NAMED.map(([n]) => n.toLowerCase());
  let colour: string | null = null;
  const rest: string[] = [];
  for (let i = 0; i < words.length; i++) {
    const two = `${words[i]} ${words[i + 1] ?? ''}`.toLowerCase();
    if (!colour && names.includes(two)) { colour = NAMED[names.indexOf(two)][0]; i++; continue; }
    if (!colour && names.includes(words[i].toLowerCase())) { colour = NAMED[names.indexOf(words[i].toLowerCase())][0]; continue; }
    rest.push(words[i]);
  }
  const name = rest.join(' ').toLowerCase();
  return { name: name ? name[0].toUpperCase() + name.slice(1) : '', colour };
}

const fromHex = (hex: string): RGB => [parseInt(hex.slice(1, 3), 16), parseInt(hex.slice(3, 5), 16), parseInt(hex.slice(5, 7), 16)];

/**
 * A colour option's name for buyers: what the seller typed, otherwise the
 * everyday name of its swatch (#D4AF37 is "Gold"), so carts, checkout and
 * receipts never show a blank colour.
 */
export function colourLabel(label: string | null | undefined, hex: string | null | undefined): string {
  const typed = (label ?? '').trim();
  if (typed) return typed;
  return hex && /^#[0-9a-f]{6}$/i.test(hex) ? nearestName(fromHex(hex)) : '';
}
