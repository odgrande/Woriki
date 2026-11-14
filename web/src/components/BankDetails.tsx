import { useEffect, useState } from 'react';
import { Check, Landmark } from 'lucide-react';
import { supabase } from '../lib/supabase';

// Where buyers pay the store directly, as three plain answers instead of a sentence to type:
// the bank (picked), the 10-digit account number, and the name on the account. Saved as one
// line, "GTBank · 0123456789 · Ada Beads Ltd", the way it appears in the store's WhatsApp
// messages and invoices. A line typed before this (free text) is kept until it is replaced.

export const BANKS = ['Access Bank', 'Ecobank', 'Fidelity Bank', 'First Bank', 'FCMB', 'GTBank', 'Jaiz Bank', 'Keystone Bank', 'Kuda', 'Moniepoint',
  'OPay', 'PalmPay', 'Polaris Bank', 'Providus Bank', 'Stanbic IBTC', 'Sterling Bank', 'Union Bank', 'UBA', 'Unity Bank', 'Wema Bank', 'Zenith Bank'];
const OTHER = 'Other bank';

export const joinBank = (bank: string, number: string, name: string) => [bank.trim(), number.trim(), name.trim()].join(' · ');
export function splitBank(line: string | null | undefined): { bank: string; number: string; name: string } | null {
  const m = /^(.+?) · (\d{10}) · (.+)$/.exec((line ?? '').trim());
  return m ? { bank: m[1], number: m[2], name: m[3] } : null;
}

type Bank = { code: string; name: string };
type Checked = { line: string; account_name: string; matched: boolean };
/** Whether Woriki can ask the bank for account names (the payment provider's live key): asked once per page load. */
let banksOnce: Promise<Bank[] | null> | null = null;
function liveBanks(): Promise<Bank[] | null> {
  banksOnce ??= (supabase?.functions.invoke('payout-bank', { body: { action: 'banks' } })
    .then(({ data, error }) => (!error && data?.live && Array.isArray(data.banks) && data.banks.length ? data.banks as Bank[] : null))
    .catch(() => null)) ?? Promise.resolve(null);
  return banksOnce;
}

/**
 * Where buyers pay. When the bank can be asked (live key), the seller picks the bank and types the
 * 10-digit number; the bank says whose account it is and the seller confirms it: the name is never
 * typed, so a wrong digit shows at once and buyers see the bank's own name. Otherwise, the three
 * boxes below. Either way onChange gets the line "Bank · 0123456789 · Name".
 */
export default function BankDetails(props: { value: string; onChange: (line: string) => void; disabled?: boolean; input: string; merchantId?: string; businessName?: string }) {
  const [banks, setBanks] = useState<Bank[] | null | undefined>(undefined);
  useEffect(() => { liveBanks().then(setBanks); }, []);
  if (banks === undefined) return <p className="text-sm opacity-70">Loading banks…</p>;
  return banks ? <BankLookup {...props} banks={banks} /> : <TypedBank {...props} />;
}

function BankLookup({ value, onChange, disabled, input, merchantId, businessName, banks }: { value: string; onChange: (line: string) => void; disabled?: boolean; input: string; merchantId?: string; businessName?: string; banks: Bank[] }) {
  const [code, setCode] = useState('');
  const [number, setNumber] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [found, setFound] = useState<Checked | null>(null);
  const [yes, setYes] = useState(false);
  const saved = splitBank(value);
  async function check() {
    setErr(null); setFound(null); setYes(false);
    if (!code) { setErr('Pick your bank.'); return; }
    if (!/^\d{10}$/.test(number)) { setErr('Type the 10-digit account number.'); return; }
    setBusy(true);
    const { data, error } = await supabase!.functions.invoke('payout-bank', { body: { action: 'pay_to', bank_code: code, account_number: number, merchant_id: merchantId ?? null, business_name: businessName ?? null } });
    setBusy(false);
    if (error) {
      let m = 'Could not check the account. Try again.';
      try { const b = await (error as { context?: Response }).context?.json(); if (b?.error) m = b.error; } catch { /* keep */ }
      setErr(m); return;
    }
    setFound(data as Checked);
  }
  return (
    <div className="grid gap-3">
      {saved && !found && <p className="text-sm">Now: <b>{value}</b></p>}
      <label className="grid gap-1"><span className="label text-[10px]">Bank</span>
        <select disabled={disabled} value={code} onChange={(e) => { setCode(e.target.value); setFound(null); }} className={`${input} h-12`}>
          <option value="">Pick your bank</option>
          {banks.map((b) => <option key={b.code} value={b.code}>{b.name}</option>)}
        </select>
      </label>
      <label className="grid gap-1"><span className="label text-[10px]">Account number (10 digits)</span>
        <input disabled={disabled} value={number} onChange={(e) => { setNumber(e.target.value.replace(/\D/g, '').slice(0, 10)); setFound(null); }} inputMode="numeric" placeholder="0123456789"
          className={`${input} h-12 text-lg tracking-widest tabular-nums`} />
      </label>
      {!found && <button type="button" disabled={disabled || busy} onClick={check} className="btn btn-dark h-12 justify-self-start"><Landmark className="w-4 h-4" aria-hidden /> {busy ? 'Asking the bank…' : 'Check with the bank'}</button>}
      {err && <p role="alert" className="text-sm text-signal font-bold">{err}</p>}
      {found && (
        <div className="border-2 border-ink bg-paper p-3 grid gap-2" role="status">
          <span className="label text-[10px]">The bank says this account belongs to</span>
          <span className="text-xl font-extrabold uppercase tracking-tight">{found.account_name}</span>
          <span className="text-sm">{found.matched ? 'It matches your store.' : 'It does not match your store name, so Woriki checks it before buyers see it (usually within a working day).'}</span>
          {yes
            ? <span className="text-sm font-bold flex items-center gap-2"><Check className="w-4 h-4 text-signal" aria-hidden /> Confirmed. Save to use it.</span>
            : <div className="flex flex-wrap gap-2">
                <button type="button" onClick={() => { setYes(true); onChange(found.line); }} className="btn btn-accent h-12">Yes, this is my account</button>
                <button type="button" onClick={() => { setFound(null); setNumber(''); }} className="btn h-12">No, change it</button>
              </div>}
        </div>
      )}
    </div>
  );
}

/** The three typed fields (when the bank cannot be asked); calls onChange with the joined line (or the old free text, untouched, until all three are filled). */
function TypedBank({ value, onChange, disabled, input }: { value: string; onChange: (line: string) => void; disabled?: boolean; input: string }) {
  const parsed = splitBank(value);
  const [bank, setBank] = useState(parsed ? (BANKS.includes(parsed.bank) ? parsed.bank : OTHER) : '');
  const [otherBank, setOtherBank] = useState(parsed && !BANKS.includes(parsed.bank) ? parsed.bank : '');
  const [number, setNumber] = useState(parsed?.number ?? '');
  const [name, setName] = useState(parsed?.name ?? '');
  const legacy = value.trim() && !parsed ? value : null;

  useEffect(() => {
    const b = bank === OTHER ? otherBank : bank;
    if (b.trim() && /^\d{10}$/.test(number) && name.trim().length >= 2) onChange(joinBank(b, number, name));
  }, [bank, otherBank, number, name]); // eslint-disable-line react-hooks/exhaustive-deps

  return (
    <div className="grid gap-3">
      {legacy && <p className="text-xs opacity-75">Now saved: “{legacy}”. Fill in the three boxes below to replace it.</p>}
      <label className="grid gap-1"><span className="label text-[10px]">Bank</span>
        <select disabled={disabled} value={bank} onChange={(e) => setBank(e.target.value)} className={`${input} h-12`}>
          <option value="">Pick your bank</option>
          {BANKS.map((b) => <option key={b}>{b}</option>)}
          <option>{OTHER}</option>
        </select>
      </label>
      {bank === OTHER && (
        <input disabled={disabled} value={otherBank} onChange={(e) => setOtherBank(e.target.value)} maxLength={60} placeholder="Bank name" aria-label="Bank name" className={`${input} h-12`} />
      )}
      <label className="grid gap-1"><span className="label text-[10px]">Account number (10 digits)</span>
        <input disabled={disabled} value={number} onChange={(e) => setNumber(e.target.value.replace(/\D/g, '').slice(0, 10))} inputMode="numeric" placeholder="0123456789"
          className={`${input} h-12 text-lg tracking-widest tabular-nums`} />
        {number.length > 0 && number.length < 10 && <span className="text-xs text-signal">{10 - number.length} more digit{10 - number.length === 1 ? '' : 's'}</span>}
      </label>
      <label className="grid gap-1"><span className="label text-[10px]">Account name (as the bank shows it)</span>
        <input disabled={disabled} value={name} onChange={(e) => setName(e.target.value)} maxLength={120} placeholder="Ada Beads Ltd" className={`${input} h-12`} />
      </label>
    </div>
  );
}
