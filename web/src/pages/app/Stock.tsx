import { useMemo, useState, type FormEvent } from 'react';
import { Link } from 'react-router-dom';
import { filterVariants, stockState, type VariantFilters } from '../../lib/listFilter';
import { FilterBar, NoMatch, Pick, useFilters, usePage } from './Filters';
import { useMerchant } from '../../lib/merchant';
import { enqueue, flush } from '../../lib/offline';
import { naira } from '../../lib/money';
import { PageHead } from './AppLayout';
import { useProducts } from './data';
import { VoiceStock, type SaleBuyer } from './VoiceStock';
import { useAppT } from '../../lib/appLang';
import { Mic } from 'lucide-react';
import RunningOut from './RunningOut';

type Move = 'sale' | 'restock' | 'count';
const MOVES: [Move, string][] = [['sale', 'Sold'], ['restock', 'Arrived'], ['count', 'Counted']];
const STATUS = { recount: 'Recount', out: 'Sold out', low: 'Low', in: '' } as const;

export function Stock() {
  const { current } = useMerchant();
  const { t } = useAppT();
  const { data, error, reload } = useProducts(current?.id);
  const [toast, setToast] = useState<string | null>(null);
  const rows = useMemo(() => (data ?? []).flatMap((p) => p.product_variants.map((v) => ({ ...v, product: p.name }))), [data]);
  const [open, setOpen] = useState<string | null>(null);
  // Opened straight from the home screen's Speak sale button (/app/stock?voice=1).
  const [voice, setVoice] = useState(() => new URLSearchParams(window.location.search).get('voice') === '1');
  const [f, setF, clearF, filtered] = useFilters<VariantFilters>({ q: '', stock: '' });
  const shown = useMemo(() => filterVariants(rows, f), [rows, f]);
  const [page, more] = usePage(shown, JSON.stringify(f), 50);

  const say = (m: string) => { setToast(m); window.setTimeout(() => setToast(null), 3000); };

  async function record(v: (typeof rows)[number], kind: Move, n: number, amountKobo: number | null = null, buyer: SaleBuyer = null) {
    if (!current) return;
    const delta = kind === 'sale' ? -n : kind === 'restock' ? n : n - v.stock_on_hand;
    if (delta === 0) { say(t('That is already the count.')); return; }
    enqueue(current.id, {
      variant_id: v.id, delta, reason: kind === 'count' ? 'count' : kind, note: kind === 'sale' ? 'Sold at the stall' : null,
      amount_kobo: kind === 'sale' ? amountKobo : null,
      buyer: kind === 'sale' ? buyer?.name ?? null : null, buyer_phone: kind === 'sale' ? buyer?.phone ?? null : null,
      label: `${v.product} · ${v.label}`,
    });
    const r = await flush(current.id);
    say(r.left > 0 ? t('Saved on this phone. It syncs when you are back online.') : t('Saved. Your store is up to date.'));
    setOpen(null);
    reload();
  }

  return (
    <>
      <PageHead title={t('Stock')} guide="stock" sub={t('One count for website, WhatsApp and stall. Tap an item to record a sale or new stock, or say it.')}>
        {rows.length > 0 && !voice && <button type="button" onClick={() => setVoice(true)} className="btn btn-dark flex items-center gap-2"><Mic className="w-4 h-4" /> {t('Speak sale')}</button>}
      </PageHead>
      {voice && current && rows.length > 0 && <VoiceStock storeId={current.id} rows={rows} onSave={(v, k, n, amount, buyer) => record(v, k, n, amount, buyer)} onChanged={reload} onClose={() => setVoice(false)} />}
      {error && <p className="px-5 lg:px-8 text-signal text-sm">{error}</p>}
      {current && rows.length > 0 && <RunningOut merchantId={current.id} store={current.name} refreshKey={data} />}
      {data && rows.length === 0 && (
        <p className="px-5 lg:px-8">{t('No products yet.')} <Link to={'/app/products/new'} className="underline font-semibold">{t('Add your first product')}</Link></p>
      )}
      {rows.length > 0 && (
        <FilterBar q={f.q} onQ={(q) => setF({ q })} placeholder={t('Search stock')} shown={shown.length} total={rows.length} active={filtered} onClear={clearF}>
          <Pick label={t('Stock')} value={f.stock} onChange={(stock) => setF({ stock })} options={[['', t('Any stock')], ['in', t('In stock')], ['low', t('Running low')], ['out', t('Sold out')], ['recount', t('Recount')]]} />
        </FilterBar>
      )}
      {rows.length > 0 && shown.length === 0 && <NoMatch onClear={clearF} />}
      {shown.length > 0 && (
        <div>
          <div className="border-b-2 border-ink">
            <div className="hidden sm:grid grid-cols-[1fr_90px_70px_100px_100px] gap-4 px-5 lg:px-8 py-3 bg-slab label font-tech text-[10px] uppercase opacity-60 border-b-2 border-ink">
              <span>{t('Item')}</span><span className="text-right">{t('Available')}</span><span className="text-right">{t('Held')}</span><span className="text-right">{t('Price')}</span><span className="text-right">{t('Wholesale')}</span>
            </div>
            <ul className="divide-y-2 divide-ink">
              {page.map((v) => {
                const available = Math.max(v.stock_on_hand - v.stock_reserved, 0);
                const s = stockState(v);
                return (
                  <li key={v.id}>
                    <button type="button" onClick={() => setOpen(open === v.id ? null : v.id)} aria-expanded={open === v.id}
                      className={`w-full text-left grid grid-cols-[1fr_auto] sm:grid-cols-[1fr_90px_70px_100px_100px] gap-4 items-center px-5 lg:px-8 py-3.5 hover:bg-paper ${open === v.id ? 'bg-concrete' : ''}`}>
                      <span className="flex items-center gap-3 min-w-0">
                        <span className="w-4 h-4 border-2 border-ink shrink-0" style={{ background: v.swatch_hex ?? undefined }} aria-hidden />
                        <span className="min-w-0">
                          <span className="block truncate font-semibold" title={v.product}>{v.product}</span>
                          <span className="block truncate text-sm"><span>{v.label}</span><span className="font-tech text-[10px] uppercase opacity-50"> · {v.sku}</span></span>
                        </span>
                      </span>
                      <span className="text-right tabular-nums">
                        <span className={`text-lg font-extrabold ${s === 'recount' || s === 'out' ? 'text-signal' : ''}`}>{s === 'recount' ? v.stock_on_hand : available}</span>
                        {STATUS[s] && <span className={`block text-[11px] ${s === 'low' ? 'opacity-60' : 'text-signal'}`}>{t(STATUS[s])}</span>}
                      </span>
                      <span className="hidden sm:block text-right tabular-nums opacity-60">{v.stock_reserved || '—'}</span>
                      <span className="hidden sm:block text-right tabular-nums">{naira(v.retail_price_kobo)}</span>
                      <span className="hidden sm:block text-right tabular-nums opacity-70">{naira(v.wholesale_price_kobo)}</span>
                    </button>
                    {open === v.id && <Recorder onDone={(k, n, amount) => record(v, k, n, amount)} onCancel={() => setOpen(null)} onHand={v.stock_on_hand} price={v.retail_price_kobo} />}
                  </li>
                );
              })}
            </ul>
          </div>
        </div>
      )}
      {more}
      {toast && <div role="status" className="fixed bottom-20 lg:bottom-6 left-1/2 -translate-x-1/2 bg-ink text-concrete px-5 py-3 text-sm max-w-[92vw] z-50 shadow-lg">{toast}</div>}
    </>
  );
}

/** Opens under a stock row: what happened, how many, save. */
function Recorder({ onDone, onCancel, onHand, price }: { onDone: (k: Move, n: number, amountKobo: number | null) => void; onCancel: () => void; onHand: number; price: number }) {
  const { t } = useAppT();
  const [kind, setKind] = useState<Move>('sale');
  const [qty, setQty] = useState(kind === 'count' ? String(onHand) : '1');
  // Money received at the stall: starts at pieces × the normal price, change it if you gave a discount.
  const [paid, setPaid] = useState<string | null>(null);
  const suggested = Math.round((Number(qty) || 0) * price / 100);
  const [err, setErr] = useState<string | null>(null);
  const submit = (e: FormEvent) => {
    e.preventDefault();
    const n = Number(qty);
    if (!Number.isInteger(n) || n < 0 || (kind !== 'count' && n === 0)) { setErr(t('Enter a whole number.')); return; }
    const naira = paid === null ? suggested : Number(paid.replace(/[^\d]/g, ''));
    if (kind === 'sale' && (!Number.isFinite(naira) || naira < 0)) { setErr(t('Enter the money you received.')); return; }
    onDone(kind, n, kind === 'sale' ? naira * 100 : null);
  };
  return (
    <form onSubmit={submit} className="px-5 lg:px-8 pb-4 pt-1 bg-paper flex flex-wrap items-center gap-2">
      <div className="flex w-full sm:w-auto border-2 border-ink bg-paper" role="radiogroup" aria-label={t('What happened')}>
        {MOVES.map(([k, label]) => (
          <button type="button" key={k} role="radio" aria-checked={kind === k} onClick={() => { setKind(k); if (k === 'count') setQty(String(Math.max(onHand, 0))); }}
            className={`h-12 px-3 flex-1 sm:flex-none label text-[11px] ${kind === k ? 'bg-ink text-concrete' : 'hover:bg-concrete'}`}>{t(label)}</button>
        ))}
      </div>
      <input autoFocus inputMode="numeric" value={qty} onChange={(e) => setQty(e.target.value.replace(/\D/g, ''))} aria-label={kind === 'count' ? t('Pieces counted') : t('Pieces')}
        className="field w-20 h-12 text-center text-lg font-bold" />
      <span className="muted">{kind === 'count' ? t('pieces counted') : t('pieces')}</span>
      {kind === 'sale' && (
        <label className="flex items-center gap-2"><span className="muted">{t('for ₦')}</span>
          <input inputMode="numeric" value={paid ?? String(suggested)} onChange={(e) => setPaid(e.target.value.replace(/[^\d]/g, ''))} aria-label={t('Money received ₦')} className="field w-28 h-12 text-right text-lg font-bold tabular-nums" /></label>
      )}
      <button className="btn btn-dark h-12 ml-auto px-6">{t('Save')}</button>
      <button type="button" onClick={onCancel} className="btn h-12">{t('Cancel')}</button>
      {err && <p role="alert" className="w-full text-xs text-signal">{err}</p>}
    </form>
  );
}
