import { useEffect, useState } from 'react';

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

/** The three fields; calls onChange with the joined line (or the old free text, untouched, until all three are filled). */
export default function BankDetails({ value, onChange, disabled, input }: { value: string; onChange: (line: string) => void; disabled?: boolean; input: string }) {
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
