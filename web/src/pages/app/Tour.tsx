import { useCallback, useEffect, useLayoutEffect, useState } from 'react';
import { ArrowLeft, ArrowRight, X } from 'lucide-react';

// A short guided tour for a business's first visit to the dashboard. Each
// step points at a menu item (sidebar on computers, bottom tabs on phones);
// when the item is tucked in the phone menu, the card says where to find it.
type Step = { to: string; title: string; body: string };
const STEPS: Step[] = [
  { to: '/app', title: 'Today', body: 'Your day at a glance: sales, orders to send and what is running low. Start here every morning.' },
  { to: '/app/products', title: 'Products', body: 'Add what you sell, with a photo and price for every colour. Your store opens to buyers at 3 products.' },
  { to: '/app/switch', title: 'Switch & import', body: 'The fastest way in: products from phone photos, a WhatsApp price list or a Shopify spreadsheet, all at once.' },
  { to: '/app/orders', title: 'Orders', body: 'Every order from your website, WhatsApp and the stall. Pack, print receipts and book couriers here, one or hundreds at a time.' },
  { to: '/app/stock', title: 'Stock', body: 'One count for every channel. A sale at the stall comes off the website at once; record restocks here.' },
  { to: '/app/whatsapp', title: 'WhatsApp order', body: 'Took an order in a chat? Log it here so the stock is right and the buyer gets a tracking link.' },
  { to: '/app/design', title: 'Store design', body: 'Logo, banner, colours, columns, your about text and your shipping and returns words.' },
  { to: '/app/settings', title: 'Settings', body: 'Your store details, staff, pickup shops and delivery. Connect a courier account to book deliveries without typing waybills.' },
  { to: '/app/grow', title: 'Market & Pro', body: 'List your store on Woriki Market, invite other sellers to earn free Pro months, and upgrade when you grow.' },
];
const KEY = 'woriki-tour-done';

export const tourDone = () => { try { return localStorage.getItem(KEY) === '1'; } catch { return true; } };
export const resetTour = () => { try { localStorage.removeItem(KEY); } catch { /* fine */ } };

function visibleTarget(to: string): HTMLElement | null {
  const all = [...document.querySelectorAll<HTMLElement>(`[data-tour="${to}"]`)];
  return all.find((el) => { const r = el.getBoundingClientRect(); return r.width > 0 && r.height > 0; }) ?? null;
}

export default function Tour({ open, onClose }: { open: boolean; onClose: () => void }) {
  const [i, setI] = useState(0);
  const [box, setBox] = useState<DOMRect | null>(null);
  const step = STEPS[i];
  const measure = useCallback(() => { setBox(visibleTarget(step.to)?.getBoundingClientRect() ?? null); }, [step.to]);
  useLayoutEffect(() => { if (open) measure(); }, [open, measure]);
  useEffect(() => {
    if (!open) return;
    visibleTarget(step.to)?.scrollIntoView({ block: 'nearest' });
    const on = () => measure();
    window.addEventListener('resize', on); window.addEventListener('scroll', on, true);
    const key = (e: KeyboardEvent) => { if (e.key === 'Escape') finish(); if (e.key === 'ArrowRight') next(); if (e.key === 'ArrowLeft') setI((x) => Math.max(0, x - 1)); };
    document.addEventListener('keydown', key);
    return () => { window.removeEventListener('resize', on); window.removeEventListener('scroll', on, true); document.removeEventListener('keydown', key); };
  }); // re-bind every step
  if (!open) return null;

  function finish() { try { localStorage.setItem(KEY, '1'); } catch { /* fine */ } setI(0); onClose(); }
  function next() { if (i < STEPS.length - 1) setI(i + 1); else finish(); }

  // Card beside the item on wide screens, above the bottom tabs on phones, centred when the item is in the menu.
  const wide = window.innerWidth >= 1024;
  const pad = 6;
  let card: React.CSSProperties;
  if (box && wide) card = { left: Math.min(box.right + 16, window.innerWidth - 376), top: Math.max(16, Math.min(box.top - 8, window.innerHeight - 280)) };
  else if (box) card = { left: 16, right: 16, bottom: window.innerHeight - box.top + 16 };
  else card = { left: 16, right: 16, top: '50%', transform: 'translateY(-50%)' };

  return (
    <div className="fixed inset-0 z-[60]" role="dialog" aria-modal="true" aria-label="Dashboard tour">
      {box ? (
        // The highlighted item stays bright; everything else dims.
        <div className="absolute border-[3px] border-signal pointer-events-none transition-all duration-200"
          style={{ left: box.left - pad, top: box.top - pad, width: box.width + pad * 2, height: box.height + pad * 2, boxShadow: '0 0 0 9999px rgba(0,0,0,.55)' }} />
      ) : <div className="absolute inset-0 bg-black/55" />}
      <div className="absolute w-auto lg:w-[360px] max-w-[calc(100vw-32px)] bg-concrete text-rebar border-2 border-ink shadow-[6px_6px_0_#000] fade-in" style={card}>
        <div className="flex items-center justify-between border-b-2 border-ink">
          <span className="px-4 font-tech text-[10px] uppercase">Tour · {i + 1} of {STEPS.length}</span>
          <button onClick={finish} className="px-3 py-2.5 border-l-2 border-ink hover:bg-ink hover:text-concrete" aria-label="End the tour"><X className="w-4 h-4" /></button>
        </div>
        <div className="p-4 grid gap-2">
          <p className="text-xl font-extrabold uppercase tracking-tight">{step.title}</p>
          <p className="text-sm leading-relaxed opacity-85">{step.body}</p>
          {!box && <p className="font-tech text-[10px] uppercase text-signal">On a phone: tap the menu ☰ at the top to find it.</p>}
        </div>
        <div className="grid grid-cols-[auto_1fr_auto] items-stretch border-t-2 border-ink">
          <button onClick={() => setI(Math.max(0, i - 1))} disabled={i === 0} className="px-4 h-11 border-r-2 border-ink disabled:opacity-30 hover:bg-ink hover:text-concrete" aria-label="Previous step"><ArrowLeft className="w-4 h-4" /></button>
          <button onClick={finish} className="font-tech text-[10px] uppercase underline">Skip the tour</button>
          <button onClick={next} className="px-5 h-11 bg-signal text-white label text-[11px] flex items-center gap-2 hover:bg-ink">{i === STEPS.length - 1 ? 'Done' : 'Next'} <ArrowRight className="w-4 h-4" /></button>
        </div>
      </div>
    </div>
  );
}
