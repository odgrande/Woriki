import { useMemo, useState, type FormEvent } from 'react';
import { BookUser, MessageCircle } from 'lucide-react';
import { supabase } from '../lib/supabase';
import { useAppT } from '../lib/appLang';

type Contacts = { select: (props: string[], opts: { multiple: boolean }) => Promise<{ tel?: string[] }[]> };
const contactPicker = (): Contacts | null => (navigator as unknown as { contacts?: Contacts }).contacts ?? null;
const phoneOk = (p: string) => /^\+?\d{10,15}$/.test(p.replace(/[\s().-]/g, ''));

/**
 * A buyer saved by name only (a credit sale said without their number): type or pick their
 * WhatsApp number once, Woriki keeps it on every unpaid invoice of theirs and their buyer
 * record, then the WhatsApp button appears. Two taps, never asked again for that buyer.
 */
export default function AddNumber({ merchantId, name, link, label, onSaved }: {
  merchantId: string; name: string; link: (phone: string) => string; label: string; onSaved?: (phone: string) => void;
}) {
  const { t } = useAppT();
  const [phone, setPhone] = useState('');
  const [saved, setSaved] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const picker = useMemo(contactPicker, []);
  const first = name.split(/\s+/)[0];

  async function save(e: FormEvent) {
    e.preventDefault();
    if (!phoneOk(phone)) { setErr(t('Check the number, like 0803 123 4567.')); return; }
    setBusy(true); setErr(null);
    const { error } = await supabase!.rpc('set_debtor_phone', { p_merchant: merchantId, p_name: name, p_phone: phone });
    setBusy(false);
    if (error) { setErr(t('Could not save. Check your internet and try again.')); return; }
    const p = phone.replace(/[\s().-]/g, '');
    setSaved(p); onSaved?.(p);
  }

  if (saved) {
    return (
      <a href={link(saved)} target="_blank" rel="noreferrer" className="h-12 px-4 flex items-center justify-center gap-2 bg-signal text-white font-bold uppercase text-sm hover:bg-ink">
        <MessageCircle className="w-5 h-5" aria-hidden /> {label}
      </a>
    );
  }
  return (
    <form onSubmit={save} className="grid gap-2">
      <span className="text-sm">{t('Add {name}’s WhatsApp number to send it.', { name: first })}</span>
      <div className="flex gap-2">
        <input value={phone} onChange={(e) => setPhone(e.target.value)} type="tel" inputMode="tel" autoComplete="tel" placeholder="0803 123 4567"
          aria-label={t('Buyer’s WhatsApp number')} className="field h-12 min-w-0" />
        {picker && (
          <button type="button" className="btn h-12 shrink-0" aria-label={t('Pick from your contacts')}
            onClick={async () => { try { const [c] = await picker.select(['tel'], { multiple: false }); if (c?.tel?.[0]) setPhone(c.tel[0].replace(/[^\d+]/g, '')); } catch { /* closed */ } }}>
            <BookUser className="w-5 h-5" aria-hidden />
          </button>
        )}
        <button disabled={busy} className="btn btn-dark h-12 shrink-0">{busy ? '…' : t('Save')}</button>
      </div>
      {err && <p role="alert" className="text-sm text-signal">{err}</p>}
    </form>
  );
}
