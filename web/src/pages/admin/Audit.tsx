import { useEffect, useMemo, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { Download, Search, X } from 'lucide-react';
import { api, type AuditRow } from '../../lib/admin';
import { toCsv } from '../../lib/importers';
import { AuditList } from './Stores';
import { Chips, Err, Head, Pager, RANGES, Scroll, since, useDebounced, useFlash, useLoad } from './ui';

const TYPES = [
  { v: null, label: 'All changes' }, { v: 'store', label: 'Stores' }, { v: 'user', label: 'Accounts' }, { v: 'order', label: 'Orders' },
  { v: 'setting', label: 'Switches' }, { v: 'announcement', label: 'Broadcasts' }, { v: 'coupon', label: 'Coupons' },
  { v: 'customer', label: 'Wholesalers' }, { v: 'undo', label: 'Undos' },
] as const;

// Downloads go in pages of 200, up to this many changes.
const MAX_DOWNLOAD = 10_000;

export default function Audit() {
  // One store's or account's full history, from its panel ("Full history and download").
  const [params, setParams] = useSearchParams();
  const target = params.get('target');
  const targetName = params.get('name') || (params.get('kind') === 'user' ? 'this account' : 'this store');
  const [q, setQ] = useState('');
  const search = useDebounced(q.trim());
  const [type, setType] = useState<string | null>(null);
  const [range, setRange] = useState<string | null>(target ? null : '30');
  const [downloading, setDownloading] = useState(false);
  const from = useMemo(() => since(range), [range]);
  const [offset, setOffset] = useState(0);
  const [size, setSize] = useState(50);
  useEffect(() => { setOffset(0); }, [search, type, range, size, target]);
  const log = useLoad(() => api.audit(offset, size, search, type, from, target), [offset, size, search, type, from, target]);
  const [flash, say] = useFlash();

  // Every change that matches what is on screen, as a spreadsheet.
  async function download() {
    setDownloading(true);
    try {
      const rows: AuditRow[] = [];
      for (let at = 0; at < MAX_DOWNLOAD; at += 200) {
        const page = await api.audit(at, 200, search, type, from, target);
        rows.push(...page);
        if (page.length < 200) break;
      }
      const a = document.createElement('a');
      a.href = URL.createObjectURL(new Blob([toCsv([['when', 'admin', 'action', 'about', 'id', 'what changed', 'reason', 'undone'],
        ...rows.map((r) => [r.created_at, r.admin, r.action, r.target_type, r.target_id ?? '', r.summary, r.reason ?? '', r.undone_at ?? ''])])], { type: 'text/csv;charset=utf-8' }));
      const slug = target ? targetName.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'history' : 'all';
      a.download = `woriki-admin-history-${slug}-${new Date().toISOString().slice(0, 10)}.csv`;
      a.click(); URL.revokeObjectURL(a.href);
      say(`Downloaded ${rows.length} change${rows.length === 1 ? '' : 's'}.`);
    } catch (e) { say((e as Error).message || 'Could not download. Try again.'); }
    setDownloading(false);
  }
  return (
    <>
      <Head title="Audit log" sub="Every change made from Woriki Control: who, what, when and why. Undo puts back exactly what was there, if nothing has changed it since.">
        <button type="button" className="btn flex items-center gap-2" onClick={download} disabled={downloading || !log.data?.length}>
          <Download className="w-4 h-4" aria-hidden /> {downloading ? 'Preparing…' : 'Download CSV'}
        </button>
      </Head>
      <div className="p-5 lg:px-8 border-beam-b grid gap-3">
        {target && (
          <p className="flex flex-wrap items-center gap-2 text-sm">
            <span className="label text-[10px]">Only</span><b className="min-w-0 break-words">{targetName}</b>
            <button type="button" onClick={() => setParams({})} className="label text-[10px] underline flex items-center gap-1"><X className="w-3 h-3" aria-hidden /> Show all changes</button>
          </p>
        )}
        <label className="relative max-w-md">
          <Search className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 opacity-50" aria-hidden />
          <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search: a store, an email, a reason, an order number…" className="field pl-9" aria-label="Search the log" />
        </label>
        <Chips value={range} onChange={setRange} options={RANGES.map((r) => ({ v: r.v, label: r.label }))} />
        <Chips value={type} onChange={setType} options={TYPES.map((t) => ({ v: t.v, label: t.label }))} />
      </div>
      {log.error && <Err>{log.error}</Err>}
      <Scroll>
        <div className="px-5 lg:px-8">
          <AuditList rows={log.data ?? []} onChanged={() => log.reload()} say={say} />
        </div>
      </Scroll>
      <Pager offset={offset} total={Number(log.data?.[0]?.total ?? 0)} size={size} onPage={setOffset} onSize={setSize} />
      {flash}
    </>
  );
}
