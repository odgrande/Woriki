import { useMemo, useState, type FormEvent } from 'react';
import { AlertTriangle, Boxes, Check, ClipboardList, LayoutGrid, Moon, Settings, Store, Sun, Users, Wifi, X } from 'lucide-react';
import { useTheme } from '../lib/theme';
import { LogoC } from '../components/Logo';
import { naira } from '../lib/money';

// Example data in the exact shape of the database, so swapping in live
// queries later changes where rows come from, not how they render.
type Variant = {
  sku: string; product: string; label: string; swatch: string;
  onHand: number; held: number; retail: number; wholesale: number; moq: number;
};
type Step = 'pending_payment' | 'paid' | 'packaged' | 'dispatched' | 'arrived' | 'delivered';
type Order = { reference: string; customer: string; channel: 'web' | 'whatsapp' | 'shop'; total: number; status: Step; tier: 'retail' | 'wholesale' };
type Request = { id: number; name: string; business: string; phone: string; market: string };

const exampleStock: Variant[] = [
  { sku: 'HOOP-GLD-M', product: 'Twisted hoop earrings', label: 'Gold / Medium', swatch: '#D4AF37', onHand: 240, held: 24, retail: 450000, wholesale: 300000, moq: 12 },
  { sku: 'HOOP-SLV-M', product: 'Twisted hoop earrings', label: 'Silver / Medium', swatch: '#C0C0C0', onHand: 96, held: 0, retail: 420000, wholesale: 280000, moq: 12 },
  { sku: 'HOOP-RSG-M', product: 'Twisted hoop earrings', label: 'Rose gold / Medium', swatch: '#B76E79', onHand: 18, held: 12, retail: 450000, wholesale: 300000, moq: 12 },
  { sku: 'BEAD-TRQ-L', product: 'Layered bead necklace', label: 'Turquoise', swatch: '#30B5A8', onHand: 60, held: 6, retail: 1250000, wholesale: 850000, moq: 6 },
  { sku: 'BEAD-CRL-L', product: 'Layered bead necklace', label: 'Coral', swatch: '#E8584A', onHand: -2, held: 0, retail: 1250000, wholesale: 850000, moq: 6 },
  { sku: 'CHRM-GLD-18', product: 'Charm bracelet', label: 'Gold / 18 cm', swatch: '#D4AF37', onHand: 5, held: 4, retail: 980000, wholesale: 700000, moq: 10 },
];
const exampleOrders: Order[] = [
  { reference: 'WRK-4F2A91C0', customer: 'Chioma Eze', channel: 'web', total: 3600000, status: 'paid', tier: 'wholesale' },
  { reference: 'WRK-77B03D1E', customer: 'Tunde Bakare', channel: 'whatsapp', total: 900000, status: 'packaged', tier: 'retail' },
  { reference: 'WRK-0C9E5A22', customer: 'Amaka Obi', channel: 'web', total: 5100000, status: 'dispatched', tier: 'wholesale' },
  { reference: 'WRK-D1A8F604', customer: 'Bola Ahmed', channel: 'web', total: 450000, status: 'pending_payment', tier: 'retail' },
  { reference: 'WRK-9E61B7F3', customer: 'Ifeoma Nwosu', channel: 'shop', total: 2500000, status: 'arrived', tier: 'wholesale' },
];
const exampleRequests: Request[] = [
  { id: 1, name: 'Kemi Adeyemi', business: 'Kemi Accessories', phone: '+234 803 555 0148', market: 'Yaba' },
  { id: 2, name: 'Musa Ibrahim', business: 'Northern Glow', phone: '+234 806 555 0192', market: 'Kano' },
];

const steps: { key: Step; label: string }[] = [
  { key: 'paid', label: 'Paid' },
  { key: 'packaged', label: 'Packaged' },
  { key: 'dispatched', label: 'Waybill sent' },
  { key: 'arrived', label: 'At the park' },
  { key: 'delivered', label: 'Delivered' },
];
const nextStep: Partial<Record<Step, Step>> = { paid: 'packaged', packaged: 'dispatched', dispatched: 'arrived', arrived: 'delivered' };

const sections = [
  { href: '#today', label: 'Today', icon: LayoutGrid },
  { href: '#stock', label: 'Stock', icon: Boxes },
  { href: '#orders', label: 'Orders', icon: ClipboardList },
  { href: '#wholesalers', label: 'Wholesalers', icon: Users },
];

export default function Dashboard() {
  const [stock, setStock] = useState(exampleStock);
  const [orders, setOrders] = useState(exampleOrders);
  const [requests, setRequests] = useState(exampleRequests);
  const [toast, setToast] = useState<string | null>(null);
  // Example data until merchant sign-in loads a real store. Never claim "live" before then.
  const live = false;
  const [theme, toggleTheme] = useTheme();

  const say = (msg: string) => { setToast(msg); window.setTimeout(() => setToast(null), 2800); };

  const counts = useMemo(() => ({
    toPack: orders.filter((o) => o.status === 'paid').length,
    awaiting: orders.filter((o) => o.status === 'pending_payment').length,
    requests: requests.length,
    recount: stock.filter((v) => v.onHand < 0).length,
  }), [orders, requests, stock]);

  function recordShopSale(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const data = new FormData(e.currentTarget);
    const sku = String(data.get('sku'));
    const qty = Number(data.get('qty'));
    if (!Number.isInteger(qty) || qty < 1) { say('Enter how many pieces were sold.'); return; }
    // Same rule as record_stock_movement: a shop sale is always recorded.
    setStock((s) => s.map((v) => (v.sku === sku ? { ...v, onHand: v.onHand - qty } : v)));
    say(`Recorded: ${qty} × ${sku} sold at the shop. Website stock updated.`);
    e.currentTarget.reset();
  }

  function advance(ref: string) {
    setOrders((os) => os.map((o) => (o.reference === ref && nextStep[o.status] ? { ...o, status: nextStep[o.status]! } : o)));
  }

  function decide(id: number, approve: boolean) {
    const r = requests.find((x) => x.id === id);
    setRequests((rs) => rs.filter((x) => x.id !== id));
    if (r) say(approve ? `${r.business} approved. They now see wholesale prices at any quantity.` : `${r.business} declined.`);
  }

  return (
    <div data-theme={theme} className="min-h-screen lg:grid lg:grid-cols-[240px_1fr] bg-concrete text-rebar">
      <aside className="border-beam-b lg:border-b-0 lg:border-beam-r bg-concrete lg:sticky lg:top-0 lg:h-screen flex lg:flex-col">
        <div className="p-4 border-beam-r lg:border-r-0 lg:border-beam-b shrink-0">
          <LogoC merchant="Ada Bead House" />
        </div>
        <nav aria-label="Dashboard" className="flex lg:flex-col overflow-x-auto label flex-1">
          {sections.map(({ href, label, icon: Icon }) => (
            <a key={href} href={href}
              className="flex items-center gap-3 px-5 py-4 border-r-2 lg:border-r-0 lg:border-b-2 border-ink hover:bg-ink hover:text-concrete whitespace-nowrap">
              <Icon className="w-4 h-4" /> {label}
            </a>
          ))}
          <a href="/" className="flex items-center gap-3 px-5 py-4 lg:mt-auto lg:border-t-2 border-ink hover:bg-ink hover:text-concrete whitespace-nowrap">
            <Store className="w-4 h-4" /> Website
          </a>
          <button onClick={toggleTheme} aria-label={`Switch to ${theme === 'dark' ? 'light' : 'dark'} mode`}
            className="flex items-center gap-3 px-5 py-4 border-r-2 lg:border-r-0 lg:border-t-2 border-ink hover:bg-ink hover:text-concrete whitespace-nowrap">
            {theme === 'dark' ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />} {theme === 'dark' ? 'Light' : 'Dark'} mode
          </button>
          <span className="hidden lg:flex items-center gap-3 px-5 py-4 border-t-2 border-ink opacity-50">
            <Settings className="w-4 h-4" /> Settings
          </span>
        </nav>
      </aside>

      <main className="min-w-0">
        <div className={`${live ? 'bg-ink text-concrete' : 'bg-signal text-white'} px-5 py-2 label flex flex-wrap justify-between gap-2`}>
          <span className="flex items-center gap-2">
            <Wifi className="w-3 h-3" /> {live ? 'Connected' : 'Example data · nothing here is saved'}
          </span>
          <span>{live ? 'Stock sync: live' : 'Your own store appears here once you sign in'}</span>
        </div>

        <section id="today" className="border-beam-b scroll-mt-4">
          <h1 className="p-5 border-beam-b text-3xl font-extrabold uppercase tracking-tight">Today</h1>
          <div className="grid grid-cols-2 xl:grid-cols-4 gap-0.5 bg-ink">
            <Tally label="Orders to pack" value={counts.toPack} href="#orders" hot={counts.toPack > 0} />
            <Tally label="Waiting for payment" value={counts.awaiting} href="#orders" />
            <Tally label="Wholesaler requests" value={counts.requests} href="#wholesalers" hot={counts.requests > 0} />
            <Tally label="Items to recount" value={counts.recount} href="#stock" hot={counts.recount > 0} />
          </div>
        </section>

        <section id="stock" className="border-beam-b scroll-mt-4">
          <div className="p-5 border-beam-b flex flex-wrap justify-between items-end gap-4">
            <div>
              <h2 className="text-2xl font-extrabold uppercase tracking-tight">Stock</h2>
              <p className="text-sm opacity-70 mt-1">One count per item. Website, WhatsApp and shop sales all come off it.</p>
            </div>
            <form onSubmit={recordShopSale} className="flex flex-wrap gap-2 items-end">
              <label className="grid gap-1">
                <span className="label text-[10px]">Item sold at the shop</span>
                <select name="sku" id="sale-sku" className="border-beam bg-paper px-3 py-2 font-tech text-xs">
                  {stock.map((v) => <option key={v.sku} value={v.sku}>{v.sku} · {v.label}</option>)}
                </select>
              </label>
              <label className="grid gap-1">
                <span className="label text-[10px]">Pieces</span>
                <input name="qty" id="sale-qty" type="number" min={1} defaultValue={1} className="border-beam bg-paper px-3 py-2 font-tech text-xs w-20" />
              </label>
              <button className="bg-ink text-concrete px-4 py-2.5 label hover:bg-signal">Record sale</button>
            </form>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-sm min-w-[860px]">
              <thead className="label text-[10px] text-left bg-slab">
                <tr className="border-beam-b">
                  {['SKU', 'Item', 'On hand', 'Held', 'Available', 'Retail', 'Wholesale', 'Status'].map((h, i) => (
                    <th key={h} className={`px-4 py-3 font-normal ${i >= 2 && i <= 6 ? 'text-right' : ''}`}>{h}</th>
                  ))}
                </tr>
              </thead>
              <tbody className="[font-variant-numeric:tabular-nums]">
                {stock.map((v) => {
                  const available = Math.max(v.onHand - v.held, 0);
                  const status = v.onHand < 0 ? 'Recount needed' : available === 0 ? 'Sold out' : available <= 5 ? 'Running low' : 'In stock';
                  const tone = v.onHand < 0 ? 'bg-signal text-white border-signal' : available <= 5 ? 'border-ink' : 'border-ink/30 opacity-70';
                  return (
                    <tr key={v.sku} className="border-b-2 border-ink last:border-b-0 hover:bg-paper">
                      <td className="px-4 py-3 font-tech text-xs font-bold">{v.sku}</td>
                      <td className="px-4 py-3">
                        <span className="flex items-center gap-3">
                          <span className="w-5 h-5 border-2 border-ink shrink-0" style={{ background: v.swatch }} aria-hidden />
                          <span><span className="font-semibold">{v.product}</span><span className="opacity-60"> · {v.label}</span></span>
                        </span>
                      </td>
                      <td className={`px-4 py-3 text-right font-tech ${v.onHand < 0 ? 'text-signal font-bold' : ''}`}>{v.onHand}</td>
                      <td className="px-4 py-3 text-right font-tech opacity-70">{v.held}</td>
                      <td className="px-4 py-3 text-right font-tech font-bold">{available}</td>
                      <td className="px-4 py-3 text-right font-tech">{naira(v.retail)}</td>
                      <td className="px-4 py-3 text-right font-tech">{naira(v.wholesale)}<span className="block text-[10px] opacity-60">from {v.moq} pcs</span></td>
                      <td className="px-4 py-3"><span className={`font-tech text-[10px] uppercase border-2 px-2 py-1 whitespace-nowrap inline-flex items-center gap-1 ${tone}`}>
                        {v.onHand < 0 && <AlertTriangle className="w-3 h-3" />}{status}</span></td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </section>

        <section id="orders" className="border-beam-b scroll-mt-4">
          <div className="p-5 border-beam-b">
            <h2 className="text-2xl font-extrabold uppercase tracking-tight">Orders</h2>
            <p className="text-sm opacity-70 mt-1">Each step you tick shows on the customer's tracking link.</p>
          </div>
          <ul>
            {orders.map((o) => {
              const at = steps.findIndex((s) => s.key === o.status);
              const next = nextStep[o.status];
              return (
                <li key={o.reference} className="grid lg:grid-cols-[1.2fr_2fr_auto] gap-4 lg:items-center p-5 border-b-2 border-ink last:border-b-0">
                  <div className="min-w-0">
                    <p className="font-tech text-xs font-bold">{o.reference}</p>
                    <p className="font-semibold">{o.customer}</p>
                    <p className="font-tech text-[10px] uppercase opacity-60">
                      {o.channel} · {o.tier} · {naira(o.total)}
                    </p>
                  </div>
                  {o.status === 'pending_payment' ? (
                    <p className="font-tech text-xs uppercase border-2 border-dashed border-ink px-3 py-2 justify-self-start">
                      Stock held · waiting for payment
                    </p>
                  ) : (
                    <ol className="grid grid-cols-5 gap-1" aria-label={`Delivery progress for ${o.reference}`}>
                      {steps.map((s, i) => (
                        <li key={s.key} className="grid gap-1">
                          <span className={`h-2 ${i <= at ? 'bg-signal' : 'bg-ink/15'}`} />
                          <span className={`font-tech text-[9px] uppercase ${i === at ? 'font-bold' : 'opacity-50'}`}>{s.label}</span>
                        </li>
                      ))}
                    </ol>
                  )}
                  <div className="lg:justify-self-end">
                    {next ? (
                      <button onClick={() => advance(o.reference)} className="border-beam px-4 py-2 label hover:bg-ink hover:text-concrete whitespace-nowrap">
                        Mark {steps.find((s) => s.key === next)!.label.toLowerCase()}
                      </button>
                    ) : o.status === 'delivered' ? (
                      <span className="label text-[10px] flex items-center gap-1"><Check className="w-3 h-3" /> Done</span>
                    ) : null}
                  </div>
                </li>
              );
            })}
          </ul>
        </section>

        <section id="wholesalers" className="scroll-mt-4">
          <div className="p-5 border-beam-b">
            <h2 className="text-2xl font-extrabold uppercase tracking-tight">Wholesaler requests</h2>
            <p className="text-sm opacity-70 mt-1">Approved buyers see wholesale prices at any quantity, even below your minimum.</p>
          </div>
          {requests.length === 0 ? (
            <p className="p-5 font-tech text-xs uppercase opacity-60">No requests waiting.</p>
          ) : (
            <ul>
              {requests.map((r) => (
                <li key={r.id} className="flex flex-wrap justify-between items-center gap-4 p-5 border-b-2 border-ink">
                  <div>
                    <p className="font-semibold">{r.business}</p>
                    <p className="font-tech text-[10px] uppercase opacity-60">{r.name} · {r.phone} · {r.market}</p>
                  </div>
                  <div className="flex gap-2">
                    <button onClick={() => decide(r.id, true)} className="bg-signal text-white px-4 py-2 label hover:bg-ink hover:text-concrete flex items-center gap-1">
                      <Check className="w-3 h-3" /> Approve
                    </button>
                    <button onClick={() => decide(r.id, false)} className="border-beam px-4 py-2 label hover:bg-ink hover:text-concrete flex items-center gap-1">
                      <X className="w-3 h-3" /> Decline
                    </button>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </section>
      </main>

      {toast && (
        <div role="status" className="fixed bottom-4 left-1/2 -translate-x-1/2 bg-ink text-concrete px-5 py-3 font-tech text-xs uppercase max-w-[92vw] z-50">
          {toast}
        </div>
      )}
    </div>
  );
}

function Tally({ label, value, href, hot = false }: { label: string; value: number; href: string; hot?: boolean }) {
  return (
    <a href={href} className={`group p-5 flex flex-col gap-6 ${hot ? 'bg-concrete hover:bg-signal hover:text-white' : 'bg-concrete hover:bg-paper'}`}>
      <span className="label text-[10px]">{label}</span>
      <span className={`text-5xl font-extrabold tracking-tightest [font-variant-numeric:tabular-nums] ${hot && value > 0 ? 'text-signal group-hover:text-white' : ''}`}>{value}</span>
    </a>
  );
}
