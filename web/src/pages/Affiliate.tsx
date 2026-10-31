import { useEffect, useState, type FormEvent } from 'react';
import { Link, Navigate, useParams } from 'react-router-dom';
import { Check, Copy, MessageCircle } from 'lucide-react';
import PageShell from '../components/PageShell';
import { supabase } from '../lib/supabase';
import { useSession } from '../lib/auth';
import { nairaExact } from '../lib/money';
import { waLink } from '../lib/whatsapp';
import { saveAffiliate } from '../lib/affiliate';
import { useSiteLang } from '../lib/siteLang';

// /affiliate: Woriki Affiliate. Anyone approved by Woriki earns 20% of the Pro
// payments of the stores they bring, for each store's first 12 months, paid
// monthly once ₦10,000 is owed. Separate from the seller invite link.

type Mine = {
  id: string; code: string; name: string; status: 'pending' | 'approved' | 'declined' | 'paused'; admin_note: string | null;
  bank: string | null; bank_account_last4: string | null; bank_name: string | null;
  stores: number; pro_stores: number; earned_kobo: number; paid_kobo: number; owed_kobo: number;
  recent: { name: string; joined: string; earned_kobo: number }[]; payouts: { amount_kobo: number; reference: string; paid_at: string }[];
};
const day = (iso: string) => new Date(iso).toLocaleDateString('en-NG', { day: 'numeric', month: 'short', year: 'numeric' });

/** woriki.app/a/CODE: remember who sent this visitor (30 days), then show them Woriki. */
export function AffiliateLink() {
  const { code = '' } = useParams();
  saveAffiliate(code);
  return <Navigate to="/start" replace />;
}

const STEPS = [
  ['Apply', 'Tell us how you reach sellers. We reply within a few working days.'],
  ['Share your link', 'woriki.app/a/YOURCODE on WhatsApp, Instagram, in your market or your trainings.'],
  ['Get paid', '20% of their Pro payments for 12 months, sent to your bank each month.'],
];

export default function Affiliate() {
  const { t } = useSiteLang();
  const session = useSession();
  const [mine, setMine] = useState<Mine | null | undefined>(undefined);
  const load = () => { if (supabase && session) supabase.rpc('my_affiliate').then(({ data }) => setMine((data as Mine) ?? null)); };
  useEffect(() => { if (session === null) setMine(null); else load(); }, [session]); // eslint-disable-line react-hooks/exhaustive-deps

  return (
    <PageShell title="Earn with Woriki." kicker="Woriki Affiliate">
      <div className="grid gap-12">
        <section className="grid lg:grid-cols-[1.2fr_1fr] gap-8 items-start">
          <div className="grid gap-4">
            <p className="text-lg leading-relaxed max-w-[60ch] opacity-90">{t('Know sellers who need their stock, orders and deliveries in order? Send them your Woriki link. For every store that opens from it, you earn')} <b>{t('20% of every Pro payment it makes in its first 12 months')}</b>{t(', paid to your bank account every month once you are owed ₦10,000.')}</p>
            <p className="text-sm opacity-70 max-w-[60ch]">{t('Already selling on Woriki? Your store’s invite link (in Market & Pro) gives the sellers you invite 20% off Pro and you free Pro months. Woriki Affiliate is separate: it pays you money, for anyone who brings sellers.')}</p>
          </div>
          <ol className="grid gap-0.5 bg-ink border-beam">
            {STEPS.map(([title, d], i) => (
              <li key={title} className="bg-concrete p-5 grid grid-cols-[auto_1fr] gap-4 items-start"><span className="text-3xl font-extrabold text-signal leading-none">{i + 1}</span><span><b className="uppercase block">{t(title)}</b><span className="text-sm opacity-80">{t(d)}</span></span></li>
            ))}
          </ol>
        </section>

        {session === null && (
          <div className="border-beam bg-white p-6 grid gap-3 justify-items-start">
            <p className="font-bold uppercase">{t('Sign in to apply')}</p>
            <p className="text-sm opacity-80">{t('With your email and a code. No password, and you do not need a store.')}</p>
            <Link to="/login?next=/affiliate" className="bg-signal text-white px-6 py-3.5 font-bold uppercase hover:bg-ink">{t('Sign in to apply')}</Link>
          </div>
        )}
        {session && mine === null && <Apply onDone={load} />}
        {mine && mine.status !== 'approved' && (
          <div className="border-beam bg-white p-6 grid gap-2">
            <p className="font-bold uppercase">{mine.status === 'pending' ? t('Thank you. We are looking at your application.') : mine.status === 'paused' ? t('Your link is paused') : t('Not approved this time')}</p>
            <p className="text-sm opacity-80">{mine.status === 'pending' ? t('We reply by email within a few working days.') : mine.admin_note ?? t('Contact us if you have questions.')}</p>
          </div>
        )}
        {mine && mine.status === 'approved' && <Dashboard m={mine} onChange={load} />}

        <p className="text-sm opacity-70">{t('By applying you agree to the')} <Link to="/terms#woriki-affiliate" className="underline">{t('Woriki Affiliate terms')}</Link>. {t('Organisations working with traders can also')} <Link to="/partner" className="underline">{t('become a partner')}</Link>.</p>
      </div>
    </PageShell>
  );
}

function Apply({ onDone }: { onDone: () => void }) {
  const { t } = useSiteLang();
  const [f, setF] = useState({ name: '', phone: '', how: '', website: '' });
  const [agree, setAgree] = useState(false);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  async function send(e: FormEvent) {
    e.preventDefault();
    if (!agree) { setErr('Tick the box to agree to the affiliate terms.'); return; }
    setBusy(true); setErr(null);
    const { error } = await supabase!.rpc('apply_affiliate', { p_name: f.name, p_phone: f.phone, p_how: f.how, p_website: f.website });
    setBusy(false);
    if (error) { setErr(error.message.includes('say_more') ? 'Tell us a little more about how you reach sellers.' : error.message.includes('name_required') ? 'Type your name.' : error.message.includes('bad_phone') ? 'Check the phone number.' : 'That did not go through. Try again.'); return; }
    onDone();
  }
  const set = (k: keyof typeof f) => (e: { target: { value: string } }) => setF({ ...f, [k]: e.target.value });
  return (
    <form onSubmit={send} className="border-beam bg-white p-6 grid gap-3 max-w-2xl" noValidate>
      <p className="label text-signal">{t('Apply')}</p>
      <div className="grid sm:grid-cols-2 gap-3">
        <input value={f.name} onChange={set('name')} maxLength={80} placeholder={t('Your full name')} aria-label={t('Your full name')} className="field" />
        <input value={f.phone} onChange={set('phone')} inputMode="tel" placeholder={t('WhatsApp number')} aria-label={t('WhatsApp number')} className="field" />
      </div>
      <textarea value={f.how} onChange={set('how')} maxLength={600} rows={3} placeholder={t('How will you reach sellers? e.g. I run a WhatsApp group of traders in Onitsha.')} aria-label={t('How you will reach sellers')} className="field" />
      <input value={f.website} onChange={set('website')} maxLength={200} placeholder={t('Instagram, page or website (optional)')} aria-label={t('Website')} className="field" />
      <label className="flex items-start gap-3 text-sm"><input type="checkbox" checked={agree} onChange={(e) => setAgree(e.target.checked)} className="mt-0.5 w-5 h-5 accent-[#FF3300]" />
        <span>{t('I agree to the')} <Link to="/terms#woriki-affiliate" className="underline" target="_blank">{t('Woriki Affiliate terms')}</Link>{t(': honest claims only, no spam, no paying for my own store.')}</span></label>
      {err && <p role="alert" className="text-sm font-bold text-signal">{t(err)}</p>}
      <button disabled={busy} className="justify-self-start bg-signal text-white px-6 py-3.5 font-bold uppercase hover:bg-ink disabled:opacity-60">{busy ? t('Sending…') : t('Apply')}</button>
    </form>
  );
}

function Dashboard({ m, onChange }: { m: Mine; onChange: () => void }) {
  const { t } = useSiteLang();
  const link = `${window.location.origin}/a/${m.code}`;
  const [copied, setCopied] = useState(false);
  const [bank, setBank] = useState({ bank: m.bank ?? '', account: '', name: m.bank_name ?? '' });
  const [msg, setMsg] = useState<string | null>(null);
  const share = t('Running a shop? Woriki keeps your stock, orders and deliveries in one place, and your money goes straight to you. Free forever: {link}', { link });
  async function saveBank(e: FormEvent) {
    e.preventDefault();
    const { error } = await supabase!.rpc('set_affiliate_bank', { p_bank: bank.bank, p_account: bank.account.replace(/\D/g, ''), p_name: bank.name });
    setMsg(error ? (error.message.includes('bad_account_number') ? 'Account numbers have 10 digits.' : 'Could not save. Check the details.') : 'Saved. Woriki checks the name before paying.');
    if (!error) { setBank({ ...bank, account: '' }); onChange(); }
  }
  return (
    <div className="grid gap-6">
      <div className="border-beam bg-ink text-concrete p-6 grid gap-3">
        <p className="label text-signal">{t('Your link')}</p>
        <p className="text-2xl font-extrabold tracking-tight [overflow-wrap:anywhere]">{link.replace(/^https?:\/\//, '')}</p>
        <div className="flex flex-wrap gap-2">
          <button onClick={async () => { try { await navigator.clipboard.writeText(link); setCopied(true); } catch { /* manual */ } }} className="border-2 border-concrete px-4 py-2 label text-[10px] flex items-center gap-2">{copied ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />} {copied ? t('Copied') : t('Copy link')}</button>
          <a href={waLink('', share)} target="_blank" rel="noreferrer" className="bg-[#25D366] text-black px-4 py-2 label text-[10px] flex items-center gap-2"><MessageCircle className="w-3.5 h-3.5" /> {t('Share on WhatsApp')}</a>
        </div>
      </div>
      <dl className="grid grid-cols-2 lg:grid-cols-4 gap-0.5 bg-ink border-beam">
        {[['Stores from your link', String(m.stores)], ['On Pro', String(m.pro_stores)], ['Earned', nairaExact(m.earned_kobo)], ['To be paid', nairaExact(m.owed_kobo)]].map(([k, v]) => (
          <div key={k} className="bg-concrete p-5"><dt className="label text-[10px]">{t(k)}</dt><dd className="text-2xl font-extrabold tabular-nums">{v}</dd></div>
        ))}
      </dl>
      <p className="text-sm opacity-70">{t('Paid each month once ₦10,000 is owed')}{m.owed_kobo > 0 && m.owed_kobo < 1000000 ? ` ${t('({amount} to go)', { amount: nairaExact(1000000 - m.owed_kobo) })}` : ''}. {t('Paid so far: {amount}.', { amount: nairaExact(m.paid_kobo) })}</p>
      <div className="grid lg:grid-cols-2 gap-6">
        <section className="border-beam bg-white p-5 grid gap-2 content-start">
          <p className="font-bold uppercase">{t('Stores from your link')}</p>
          {m.recent.length === 0 ? <p className="text-sm opacity-70">{t('None yet. Share your link to start.')}</p> : (
            <ul className="divide-y-2 divide-ink/10 text-sm">{m.recent.map((s) => <li key={s.name + s.joined} className="py-2 flex justify-between gap-3"><span>{s.name} <span className="opacity-60">· {day(s.joined)}</span></span><span className="tabular-nums">{nairaExact(s.earned_kobo)}</span></li>)}</ul>
          )}
        </section>
        <form onSubmit={saveBank} className="border-beam bg-white p-5 grid gap-2 content-start">
          <p className="font-bold uppercase">{t('Where we pay you')}</p>
          {m.bank && <p className="text-sm opacity-80">{m.bank} · ••••{m.bank_account_last4} · {m.bank_name}</p>}
          <input value={bank.bank} onChange={(e) => setBank({ ...bank, bank: e.target.value })} maxLength={80} placeholder={t('Bank, e.g. GTBank')} aria-label={t('Bank')} className="field" />
          <input value={bank.account} onChange={(e) => setBank({ ...bank, account: e.target.value })} inputMode="numeric" maxLength={10} placeholder={t('Account number (10 digits)')} aria-label={t('Account number')} className="field" />
          <input value={bank.name} onChange={(e) => setBank({ ...bank, name: e.target.value })} maxLength={120} placeholder={t('Account name, as your bank shows it')} aria-label={t('Account name')} className="field" />
          <p className="text-xs opacity-70">{t('It must be in your own name. Woriki checks before paying.')}</p>
          <button className="justify-self-start btn btn-dark">{t('Save')}</button>
          {msg && <p role="status" className="text-sm">{t(msg)}</p>}
        </form>
      </div>
      {m.payouts.length > 0 && (
        <section className="border-beam bg-paper p-5 grid gap-1 text-sm"><p className="label text-[10px]">{t('Payments to you')}</p>
          {m.payouts.map((p) => <p key={p.reference}>{day(p.paid_at)} · {nairaExact(p.amount_kobo)} · {t('ref {ref}', { ref: p.reference })}</p>)}</section>
      )}
    </div>
  );
}
