import { useState } from 'react';
import { Wand2 } from 'lucide-react';
import { guessHex } from '../../lib/importers';
import { combine, listOf as list } from '../../lib/options';
import { blankVariant, type VariantRow } from './ProductForm';

// Colours × sizes in one go: type or tap the colours, pick a size set, give
// one price and stock, and every combination becomes an option to check.
const COLOURS = ['Black', 'White', 'Red', 'Blue', 'Green', 'Gold', 'Silver', 'Pink', 'Brown', 'Wine', 'Cream', 'Grey'];
export const SIZE_SETS: [string, string[]][] = [
  ['Clothing', ['S', 'M', 'L', 'XL', 'XXL']],
  ['Shoes', ['38', '39', '40', '41', '42', '43', '44', '45']],
  ['Kids', ['2y', '4y', '6y', '8y', '10y', '12y']],
  ['Rings', ['6', '7', '8', '9', '10']],
  ['Bottles', ['30ml', '50ml', '100ml']],
  ['Hair (inches)', ['10"', '12"', '14"', '16"', '18"', '20"']],
];

export default function QuickOptions({ onMake }: { onMake: (rows: VariantRow[]) => void }) {
  const [open, setOpen] = useState(false);
  const [colours, setColours] = useState('');
  const [sizes, setSizes] = useState('');
  const [retail, setRetail] = useState('');
  const [wholesale, setWholesale] = useState('');
  const [stock, setStock] = useState('');
  const rows = combine(list(colours), list(sizes));
  const toggle = (c: string) => {
    const now = list(colours);
    setColours((now.includes(c) ? now.filter((x) => x !== c) : [...now, c]).join(', '));
  };
  const input = 'field';

  if (!open) {
    return (
      <button type="button" onClick={() => setOpen(true)} className="btn btn-dark justify-self-start">
        <Wand2 className="w-4 h-4" /> Quick colours and sizes
      </button>
    );
  }
  return (
    <div className="border-2 border-ink bg-paper p-4 grid gap-4">
      <div className="flex items-center justify-between gap-2">
        <p className="font-extrabold uppercase text-sm flex items-center gap-2"><Wand2 className="w-4 h-4" /> Quick colours and sizes</p>
        <button type="button" onClick={() => setOpen(false)} className="label text-[10px] underline">Close</button>
      </div>
      <div className="grid gap-2">
        <span className="label text-[10px]">Colours (tap, or type them with commas)</span>
        <div className="flex flex-wrap gap-1.5">
          {COLOURS.map((c) => (
            <button key={c} type="button" aria-pressed={list(colours).includes(c)} onClick={() => toggle(c)}
              className={`px-2.5 py-1.5 border-2 border-ink text-xs flex items-center gap-1.5 ${list(colours).includes(c) ? 'bg-ink text-concrete' : 'hover:bg-concrete'}`}>
              <span className="w-3 h-3 border border-ink/40" style={{ background: guessHex(c) }} aria-hidden />{c}
            </button>
          ))}
        </div>
        <input value={colours} onChange={(e) => setColours(e.target.value)} placeholder="Red, Royal blue, Lemon" className={input} aria-label="Colours" />
      </div>
      <div className="grid gap-2">
        <span className="label text-[10px]">Sizes (pick a set, or type them)</span>
        <div className="flex flex-wrap gap-1.5">
          {SIZE_SETS.map(([name, set]) => (
            <button key={name} type="button" onClick={() => setSizes(set.join(', '))}
              className={`px-2.5 py-1.5 border-2 border-ink text-xs ${sizes === set.join(', ') ? 'bg-ink text-concrete' : 'hover:bg-concrete'}`}>{name}</button>
          ))}
          {sizes && <button type="button" onClick={() => setSizes('')} className="px-2.5 py-1.5 text-xs underline">No sizes</button>}
        </div>
        <input value={sizes} onChange={(e) => setSizes(e.target.value)} placeholder="S, M, L" className={input} aria-label="Sizes" />
      </div>
      <div className="grid grid-cols-3 gap-2">
        <label className="grid gap-1"><span className="label text-[10px]">Price ₦ (each)</span><input inputMode="decimal" value={retail} onChange={(e) => setRetail(e.target.value)} placeholder="4500" className={input} /></label>
        <label className="grid gap-1"><span className="label text-[10px]">Wholesale ₦</span><input inputMode="decimal" value={wholesale} onChange={(e) => setWholesale(e.target.value)} placeholder="3000" className={input} /></label>
        <label className="grid gap-1"><span className="label text-[10px]">Stock (each)</span><input inputMode="numeric" value={stock} onChange={(e) => setStock(e.target.value.replace(/\D/g, ''))} placeholder="10" className={input} /></label>
      </div>
      <div className="flex flex-wrap items-center gap-3">
        <button type="button" disabled={!rows.length || rows.length > 60} onClick={() => {
          onMake(rows.map((r) => ({ ...blankVariant(r.label), swatch: r.swatch, retail, wholesale, stock: stock || '0' })));
          setColours(''); setSizes(''); setOpen(false);
        }} className="btn btn-accent disabled:opacity-40">Make {rows.length || ''} option{rows.length === 1 ? '' : 's'}</button>
        <span className="muted">{rows.length > 60 ? 'That is more than 60 options: split it into two products.' : rows.length ? rows.slice(0, 4).map((r) => r.label).join(' · ') + (rows.length > 4 ? ` … and ${rows.length - 4} more` : '') : 'Pick at least one colour or size.'}</span>
      </div>
    </div>
  );
}
