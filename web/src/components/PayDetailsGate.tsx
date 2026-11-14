import { useState, type ReactNode } from 'react';
import { Landmark } from 'lucide-react';
import { supabase } from '../lib/supabase';
import { useMerchant } from '../lib/merchant';
import { useAppT } from '../lib/appLang';
import BankDetails from './BankDetails';

/**
 * Asking a buyer for money waits for "where buyers pay you". Until the store has bank details,
 * this shows the three boxes right where the seller is (owner), or asks for the owner (staff);
 * once saved, the button that was waiting appears. Recording a sale never waits for this.
 */
export default function PayDetailsGate({ children, what }: { children: ReactNode; what?: string }) {
  const { current, reload } = useMerchant();
  const { t } = useAppT();
  const [line, setLine] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  if (!current || current.pay_note) return <>{children}</>;
  const owner = current.role === 'owner';
  if (current.pay_note_pending) return (
    <div className="border-2 border-signal bg-paper p-4 grid gap-1" role="status">
      <p className="font-extrabold uppercase tracking-tight flex items-center gap-2"><Landmark className="w-5 h-5 text-signal" aria-hidden /> {t('Woriki is checking your bank details')}</p>
      <p className="text-sm">{t('For your buyers’ safety, new bank details are checked before buyers see them, usually within a working day. You can send this once they are approved.')}</p>
    </div>
  );
  async function save() {
    if (!/ · \d{10} · /.test(line)) { setErr(t('Pick your bank, type the 10-digit account number and the name on the account.')); return; }
    setBusy(true); setErr(null);
    const { error } = await supabase!.from('merchants').update({ pay_note: line }).eq('id', current!.id);
    setBusy(false);
    if (error) { setErr(error.message.includes('bank_check') ? t('Check the account with the bank first, then confirm it.') : t('Could not save. Try again.')); return; }
    await reload();
  }
  return (
    <div className="border-2 border-signal bg-paper p-4 grid gap-3" role="group" aria-label={t('Where buyers pay you')}>
      <p className="font-extrabold uppercase tracking-tight flex items-center gap-2"><Landmark className="w-5 h-5 text-signal" aria-hidden /> {t('First, where do buyers pay you?')}</p>
      <p className="text-sm">{what ?? t('Buyers pay you by bank transfer, so every invoice and order message carries your bank details. Add them once.')}</p>
      {owner ? (
        <>
          <BankDetails value={line} onChange={setLine} input="field" merchantId={current.id} />
          {err && <p role="alert" className="text-sm text-signal font-bold">{err}</p>}
          <button type="button" disabled={busy} onClick={save} className="h-14 bg-ink text-concrete font-bold uppercase hover:bg-signal disabled:opacity-60">{busy ? t('Saving…') : t('Save bank details')}</button>
        </>
      ) : <p className="text-sm font-bold">{t('Ask the store owner to add the bank details in Settings.')}</p>}
    </div>
  );
}
