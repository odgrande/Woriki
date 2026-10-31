import { useEffect, useRef, useState } from 'react';
import { Check, Copy, Download, Lock, X } from 'lucide-react';
import { naira } from '../../lib/money';
import { has } from '../../lib/plan';
import QR, { qrDataUrl } from '../../components/QR';

type Item = { id: string; name: string; price: number; image: string | null; swatch: string | null; wholesale: number | null; moq: number };

/**
 * Promote one product. Free: its QR code (scan = it lands in the buyer's
 * cart) and links. Pro: finished ad images for Instagram, WhatsApp Status and
 * Facebook, drawn here in the browser at full size.
 */
export default function Promote({ item, store, slug, plan, accent, onClose }: { item: Item; store: string; slug: string; plan: string; accent: string; onClose: () => void }) {
  const link = `${window.location.origin}/s/${slug}/p/${item.id}`;
  const scan = `${link}?add=1`;
  const [copied, setCopied] = useState<string | null>(null);
  const pro = has(plan, 'ad_images');
  const copy = async (k: string, v: string) => { try { await navigator.clipboard.writeText(v); setCopied(k); setTimeout(() => setCopied(null), 1500); } catch { /* manual */ } };
  const downloadQr = async () => { const a = document.createElement('a'); a.href = await qrDataUrl(scan, 1000); a.download = `${slugify(item.name)}-qr.png`; a.click(); };
  useEffect(() => { const esc = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); }; document.addEventListener('keydown', esc); return () => document.removeEventListener('keydown', esc); }, [onClose]);

  return (
    <div className="fixed inset-0 z-50 bg-black/60 grid place-items-center p-4" role="dialog" aria-modal="true" aria-label={`Promote ${item.name}`} onClick={onClose}>
      <div className="bg-concrete text-rebar border-2 border-ink w-full max-w-3xl max-h-[92vh] overflow-y-auto" onClick={(e) => e.stopPropagation()}>
        <div className="flex items-center justify-between p-5 border-beam-b">
          <h2 className="text-xl font-extrabold uppercase tracking-tight truncate">Promote · {item.name}</h2>
          <button onClick={onClose} className="icon-btn" aria-label="Close"><X className="w-4 h-4" /></button>
        </div>
        <div className="grid md:grid-cols-[220px_1fr] gap-0.5 bg-ink">
          <div className="bg-concrete p-5 grid gap-3 content-start justify-items-center text-center">
            <div className="bg-white p-2"><QR value={scan} size={170} /></div>
            <p className="text-sm">Scan to buy: it opens on the phone already in the cart.</p>
            <button onClick={downloadQr} className="btn w-full"><Download className="w-4 h-4" /> QR image</button>
            <button onClick={() => copy('scan', scan)} className="btn w-full">{copied === 'scan' ? <Check className="w-4 h-4" /> : <Copy className="w-4 h-4" />} Scan-to-buy link</button>
            <button onClick={() => copy('link', link)} className="btn w-full">{copied === 'link' ? <Check className="w-4 h-4" /> : <Copy className="w-4 h-4" />} Product link</button>
          </div>
          <div className="bg-concrete p-5 grid gap-4 content-start">
            <p className="label text-[11px]">Ad images {!pro && <span className="text-signal"><Lock className="w-3 h-3 inline -mt-0.5" /> Pro</span>}</p>
            {pro ? (
              <div className="grid sm:grid-cols-2 gap-4">
                <AdImage item={item} store={store} scan={scan} accent={accent} w={1080} h={1080} label="Post · 1080 × 1080" />
                <AdImage item={item} store={store} scan={scan} accent={accent} w={1080} h={1920} label="Story / Status · 1080 × 1920" />
              </div>
            ) : (
              <p className="text-sm opacity-80">Pro makes finished ads for this product in one tap: a square post and a Story, with your photo, price, store name and a QR code to buy. <a href="/app/grow#upgrade" className="underline font-semibold">Get Pro</a></p>
            )}
            <p className="muted">Tip: post the Story to WhatsApp Status and Instagram. Buyers screenshot it and scan, or tap your link.</p>
          </div>
        </div>
      </div>
    </div>
  );
}

const slugify = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 40) || 'product';

function AdImage({ item, store, scan, accent, w, h, label }: { item: Item; store: string; scan: string; accent: string; w: number; h: number; label: string }) {
  const ref = useRef<HTMLCanvasElement>(null);
  const [ready, setReady] = useState(false);
  useEffect(() => {
    let live = true;
    (async () => {
      const c = ref.current!; c.width = w; c.height = h;
      const g = c.getContext('2d')!;
      g.fillStyle = '#ffffff'; g.fillRect(0, 0, w, h);
      // Photo area: the whole photo, never cropped, on a soft ground.
      const photoH = Math.round(h * (h > w ? 0.62 : 0.66));
      g.fillStyle = item.swatch ?? '#f3f3f3'; g.globalAlpha = item.image ? 0.08 : 1; g.fillRect(0, 0, w, photoH); g.globalAlpha = 1;
      if (item.image) {
        const img = await load(item.image).catch(() => null);
        if (img && live) {
          const pad = 60, s = Math.min((w - pad * 2) / img.width, (photoH - pad * 2) / img.height);
          g.drawImage(img, (w - img.width * s) / 2, (photoH - img.height * s) / 2, img.width * s, img.height * s);
        }
      }
      g.fillStyle = accent; g.fillRect(0, photoH, w, 12);
      const x = 72;
      let y = photoH + 110;
      g.fillStyle = '#111'; g.font = '800 78px Inter, Arial, sans-serif';
      y = wrap(g, item.name, x, y, w - x * 2 - 300, 86, 2);
      g.font = '800 96px Inter, Arial, sans-serif'; g.fillStyle = accent;
      g.fillText(naira(item.price), x, y + 40);
      if (item.wholesale) { g.font = '500 38px Inter, Arial, sans-serif'; g.fillStyle = '#555'; g.fillText(`Wholesale ${naira(item.wholesale)} from ${item.moq} pcs`, x, y + 110); }
      g.font = '700 40px Inter, Arial, sans-serif'; g.fillStyle = '#111';
      g.fillText(store, x, h - 80);
      const qr = await load(await qrDataUrl(scan, 600));
      const q = 250;
      g.drawImage(qr, w - q - 60, h - q - 60, q, q);
      g.font = '600 26px Inter, Arial, sans-serif'; g.fillStyle = '#555'; g.textAlign = 'center';
      g.fillText('Scan to buy', w - q / 2 - 60, h - q - 76); g.textAlign = 'left';
      if (live) setReady(true);
    })();
    return () => { live = false; };
  }, [item, store, scan, accent, w, h]);
  const download = () => { const a = document.createElement('a'); a.href = ref.current!.toDataURL('image/jpeg', 0.92); a.download = `${slugify(item.name)}-${w}x${h}.jpg`; a.click(); };
  return (
    <div className="grid gap-2">
      <canvas ref={ref} className="w-full border-2 border-ink bg-white" style={{ aspectRatio: `${w} / ${h}` }} aria-label={label} />
      <button onClick={download} disabled={!ready} className="btn btn-accent"><Download className="w-4 h-4" /> {label}</button>
    </div>
  );
}

function load(src: string) {
  return new Promise<HTMLImageElement>((res, rej) => { const i = new Image(); i.crossOrigin = 'anonymous'; i.onload = () => res(i); i.onerror = rej; i.src = src; });
}
function wrap(g: CanvasRenderingContext2D, text: string, x: number, y: number, max: number, line: number, lines: number) {
  const words = text.split(' ');
  let cur = '', n = 0;
  for (const word of words) {
    const test = cur ? `${cur} ${word}` : word;
    if (g.measureText(test).width > max && cur) { g.fillText(cur, x, y); y += line; cur = word; if (++n >= lines - 1) break; } else cur = test;
  }
  g.fillText(n >= lines - 1 && words.join(' ') !== cur ? `${cur}…` : cur, x, y);
  return y + line;
}
