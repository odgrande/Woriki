import { useEffect, useMemo, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { Download, Printer, Share2 } from 'lucide-react';
import { useMerchant } from '../../lib/merchant';
import { naira } from '../../lib/money';
import { has } from '../../lib/plan';
import { PageHead } from './AppLayout';
import { useProducts } from './data';

type Row = { name: string; label: string; retail: number; wholesale: number; left: number };
const W = 1080, H = 1920, PER_PAGE = 13;

/** One Status-size picture (1080 × 1920): the store, the date, and up to 13 items with both prices. */
async function drawPage(rows: Row[], store: string, link: string, moq: number | null, page: number, pages: number): Promise<Blob> {
  await document.fonts?.ready;
  const c = document.createElement('canvas');
  c.width = W; c.height = H;
  const g = c.getContext('2d')!;
  g.fillStyle = '#E6E6E6'; g.fillRect(0, 0, W, H);
  g.fillStyle = '#000'; g.fillRect(0, 0, W, 300);
  g.fillStyle = '#FF3300'; g.fillRect(0, 300, W, 12);
  g.fillStyle = '#E6E6E6';
  g.font = '800 30px Inter, Arial, sans-serif';
  g.fillText(`PRICE LIST · ${new Date().toLocaleDateString('en-NG', { weekday: 'long', day: 'numeric', month: 'long' }).toUpperCase()}`, 64, 96);
  g.font = '800 84px Inter, Arial, sans-serif';
  let title = store.toUpperCase();
  while (g.measureText(title).width > W - 128 && title.length > 4) title = title.slice(0, -2);
  g.fillText(title === store.toUpperCase() ? title : `${title}…`, 64, 210);
  g.font = '700 26px "Space Mono", monospace';
  g.fillStyle = '#FF3300';
  g.fillText(pages > 1 ? `IN STOCK TODAY · ${page}/${pages}` : 'IN STOCK TODAY', 64, 262);

  // Column heads.
  let y = 390;
  g.fillStyle = '#1A1A1A'; g.font = '700 24px "Space Mono", monospace';
  g.fillText('ITEM', 64, y);
  g.textAlign = 'right';
  g.fillText('RETAIL', 760, y);
  g.fillText(moq ? `WHOLESALE (${moq}+)` : 'WHOLESALE', W - 64, y);
  g.textAlign = 'left';
  y += 24;
  for (const r of rows) {
    g.fillStyle = '#000'; g.fillRect(64, y, W - 128, 3);
    y += 62;
    g.fillStyle = '#1A1A1A'; g.font = '800 36px Inter, Arial, sans-serif';
    let name = r.name;
    while (g.measureText(name).width > 520 && name.length > 4) name = name.slice(0, -2);
    g.fillText(name === r.name ? name : `${name}…`, 64, y);
    g.font = '400 24px Inter, Arial, sans-serif'; g.fillStyle = '#5C5C5C';
    g.fillText([r.label, `${r.left} left`].filter(Boolean).join(' · ').slice(0, 44), 64, y + 34);
    g.textAlign = 'right'; g.fillStyle = '#1A1A1A'; g.font = '800 36px Inter, Arial, sans-serif';
    g.fillText(naira(r.retail), 760, y);
    g.fillStyle = '#FF3300';
    g.fillText(r.wholesale < r.retail ? naira(r.wholesale) : '—', W - 64, y);
    g.textAlign = 'left';
    y += 54;
  }
  // Where to order.
  g.fillStyle = '#000'; g.fillRect(0, H - 220, W, 220);
  g.fillStyle = '#E6E6E6'; g.font = '700 26px "Space Mono", monospace';
  g.fillText('ORDER HERE · PRICES TODAY ONLY', 64, H - 140);
  g.font = '800 40px Inter, Arial, sans-serif';
  g.fillText(link.replace(/^https?:\/\//, ''), 64, H - 80);
  return new Promise((res, rej) => c.toBlob((b) => (b ? res(b) : rej(new Error('image'))), 'image/png'));
}

/**
 * /app/price-list (Pro): today's stock with retail and wholesale prices, as Status-size
 * pictures to share on WhatsApp, or printed / saved as a PDF. The email at 7:30am links here.
 */
export default function PriceList() {
  const { current } = useMerchant();
  const products = useProducts(current?.id);
  const [busy, setBusy] = useState<string | null>(null);
  const [preview, setPreview] = useState<string | null>(null);
  const urlRef = useRef<string | null>(null);
  const pro = has(current?.plan, 'price_list') || !!current?.enterprise;
  const rows: Row[] = useMemo(() => (products.data ?? []).filter((p) => p.is_active).flatMap((p) => p.product_variants
    .filter((v) => v.is_active && v.stock_on_hand - v.stock_reserved > 0)
    .map((v) => ({ name: p.name, label: v.label, retail: v.retail_price_kobo, wholesale: v.wholesale_price_kobo, left: v.stock_on_hand - v.stock_reserved }))), [products.data]);
  const moq = useMemo(() => { const m = (products.data ?? []).map((p) => p.wholesale_moq); return m.length && m.every((x) => x === m[0]) ? m[0] : null; }, [products.data]);
  const pages = Math.max(1, Math.ceil(rows.length / PER_PAGE));
  const link = current ? `${window.location.origin}/s/${current.slug}` : '';

  const images = async () => current ? Promise.all(Array.from({ length: pages }, (_, i) => drawPage(rows.slice(i * PER_PAGE, (i + 1) * PER_PAGE), current.name, link, moq, i + 1, pages))) : [];

  useEffect(() => {
    if (!pro || !current || rows.length === 0) return;
    let live = true;
    drawPage(rows.slice(0, PER_PAGE), current.name, link, moq, 1, pages).then((b) => {
      if (!live) return;
      if (urlRef.current) URL.revokeObjectURL(urlRef.current);
      urlRef.current = URL.createObjectURL(b);
      setPreview(urlRef.current);
    });
    return () => { live = false; };
  }, [pro, current, rows, link, moq, pages]);
  useEffect(() => () => { if (urlRef.current) URL.revokeObjectURL(urlRef.current); }, []);

  if (!current) return null;
  const files = async () => (await images()).map((b, i) => new File([b], `${current.slug}-price-list${pages > 1 ? `-${i + 1}` : ''}.png`, { type: 'image/png' }));
  async function share() {
    setBusy('share');
    try {
      const f = await files();
      if (navigator.canShare?.({ files: f })) await navigator.share({ files: f, title: `${current!.name} price list`, text: `Today's prices · order here: ${link}` });
      else await download();
    } catch { /* the buyer closed the share sheet */ }
    setBusy(null);
  }
  async function download() {
    setBusy('download');
    for (const f of await files()) {
      const a = document.createElement('a');
      a.href = URL.createObjectURL(f); a.download = f.name; a.click(); URL.revokeObjectURL(a.href);
    }
    setBusy(null);
  }

  return (
    <>
      <PageHead title="Price list" sub="Today’s stock with your retail and wholesale prices: a picture for WhatsApp Status, or a PDF. On Pro it is ready every morning at 7:30, with an email." />
      {!pro ? (
        <div className="p-5 lg:p-8 max-w-xl grid gap-3">
          <p className="text-lg">A fresh price list every morning, made from your real stock, ready to post to your WhatsApp Status. It is part of Pro.</p>
          <Link to="/app/grow#upgrade" className="btn btn-accent justify-self-start">See Pro · free for 30 days</Link>
        </div>
      ) : rows.length === 0 ? (
        <p className="p-5 lg:p-8 muted">Nothing is in stock right now. Add stock and your price list fills itself.</p>
      ) : (
        <div className="p-5 lg:p-8 grid lg:grid-cols-[minmax(0,360px)_minmax(0,1fr)] gap-8 items-start">
          <div className="border-2 border-ink bg-paper">
            {preview ? <img src={preview} alt="Today's price list" className="w-full h-auto block" /> : <div className="aspect-[9/16] grid place-items-center label text-[10px]">Making it…</div>}
          </div>
          <div className="grid gap-4 content-start max-w-md">
            <p><b>{rows.length} item{rows.length === 1 ? '' : 's'} in stock</b>{pages > 1 ? `, on ${pages} pictures` : ''}. Prices and stock are today’s.</p>
            <button type="button" onClick={share} disabled={!!busy} className="btn btn-accent flex items-center gap-2 justify-center"><Share2 className="w-4 h-4" aria-hidden /> {busy === 'share' ? 'One moment…' : 'Share to WhatsApp Status'}</button>
            <button type="button" onClick={download} disabled={!!busy} className="btn flex items-center gap-2 justify-center"><Download className="w-4 h-4" aria-hidden /> {busy === 'download' ? 'One moment…' : `Download ${pages > 1 ? 'the pictures' : 'the picture'}`}</button>
            <button type="button" onClick={() => window.print()} className="btn flex items-center gap-2 justify-center"><Printer className="w-4 h-4" aria-hidden /> Print or save as PDF</button>
            <p className="muted">On a phone, Share opens WhatsApp: choose My status or a group.</p>
          </div>
          {/* What prints (and saves as a PDF): a plain table. */}
          <div className="hidden print:block print-doc col-span-full">
            <h1 className="text-2xl font-extrabold uppercase">{current.name} · price list</h1>
            <p className="text-sm mb-4">{new Date().toLocaleDateString('en-NG', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' })} · {link.replace(/^https?:\/\//, '')}</p>
            <table className="w-full text-sm border-collapse">
              <thead><tr className="border-b-2 border-black text-left"><th className="py-1">Item</th><th>Option</th><th className="text-right">Retail</th><th className="text-right">Wholesale{moq ? ` (${moq}+)` : ''}</th><th className="text-right">Left</th></tr></thead>
              <tbody>{rows.map((r, i) => <tr key={i} className="border-b border-black/30"><td className="py-1">{r.name}</td><td>{r.label}</td><td className="text-right">{naira(r.retail)}</td><td className="text-right">{r.wholesale < r.retail ? naira(r.wholesale) : '—'}</td><td className="text-right">{r.left}</td></tr>)}</tbody>
            </table>
          </div>
        </div>
      )}
    </>
  );
}
