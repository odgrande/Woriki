import { useEffect, useState, type FormEvent } from 'react';
import { Link } from 'react-router-dom';
import { Check } from 'lucide-react';
import PageShell from '../components/PageShell';
import { useSiteLang } from '../lib/siteLang';

// /partner: organisations that work with traders. Only what Woriki can
// really do for a partner today; the rest is agreed one by one.
const KINDS = [
  ['market', 'Market associations', 'Get your members’ stock, orders and deliveries in order, with set-up help in your market.'],
  ['logistics', 'Couriers and logistics', 'Reach sellers who send parcels every day, from the orders they already take on Woriki.'],
  ['finance', 'Banks and fintechs', 'Work with traders who keep clean records of stock, orders and sales.'],
  ['training', 'Trainers and consultants', 'Teach traders to sell online with a tool they can use the same afternoon.'],
  ['agency', 'Agencies and marketers', 'Set up and run stores for the businesses you already serve.'],
  ['supplier', 'Suppliers and manufacturers', 'Help the shops that resell your goods sell more of them.'],
] as const;

const GET = [
  'A direct line to the Woriki team',
  'Set-up sessions for your members or clients, in person or on a call',
  'Stores invited and set up with your traders (they stay the owners)',
  'Your name on our partners list, with your OK',
  'Early say in what we build next',
];

export default function Partner() {
  const { t } = useSiteLang();
  useEffect(() => { document.title = 'Become a partner · Woriki'; }, []);
  const [f, setF] = useState({ org: '', kind: 'market', contact: '', email: '', phone: '', website: '', city: '', reach: '', message: '' });
  const [state, setState] = useState<'idle' | 'sending' | 'sent' | { error: string }>('idle');
  const set = (k: keyof typeof f) => (e: { target: { value: string } }) => setF({ ...f, [k]: e.target.value });

  async function send(e: FormEvent) {
    e.preventDefault();
    if (f.org.trim().length < 2 || f.contact.trim().length < 2) return setState({ error: 'Add your organisation and your name.' });
    if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(f.email.trim())) return setState({ error: 'Check your email address.' });
    if (f.message.trim().length < 10) return setState({ error: 'Tell us a little about how you would like to work together.' });
    setState('sending');
    const { supabase } = await import('../lib/supabase');
    const { error } = await supabase!.rpc('submit_partner', {
      p_org: f.org, p_kind: f.kind, p_contact: f.contact, p_email: f.email, p_phone: f.phone, p_website: f.website, p_city: f.city, p_reach: f.reach, p_message: f.message,
    });
    if (!error) return setState('sent');
    const m = error.message;
    setState({ error: m.includes('too_many') ? 'We have your request already. We will be in touch soon.' : m.includes('bad_phone') ? 'Check the phone number.' : 'That did not go through. Check your connection and try again.' });
  }

  const field = 'field';
  return (
    <PageShell title="Grow with the traders you serve." kicker="Become a partner">
      <div className="grid gap-12">
        <p className="text-lg leading-relaxed max-w-[62ch] opacity-90">
          {t('Woriki is stock control, orders and delivery tracking for wholesalers and their shops. If your organisation works with traders, we would like to work with you.')}{' '}
          {t('Woriki never holds anyone’s money, and Free stays free for every seller you bring.')}
        </p>

        <section aria-labelledby="who"><h2 id="who" className="text-2xl font-extrabold uppercase tracking-tight mb-4">{t('Who we partner with')}</h2>
          <ul className="grid sm:grid-cols-2 lg:grid-cols-3 gap-0.5 bg-ink border-beam">
            {KINDS.map(([, title, b]) => <li key={title} className="bg-concrete p-5 grid gap-1 content-start"><h3 className="font-extrabold uppercase">{t(title)}</h3><p className="text-sm opacity-80">{t(b)}</p></li>)}
          </ul>
        </section>

        <section className="grid lg:grid-cols-2 gap-8" aria-labelledby="get">
          <div className="grid gap-3 content-start">
            <h2 id="get" className="text-2xl font-extrabold uppercase tracking-tight">{t('What partners get')}</h2>
            <ul className="grid gap-2">{GET.map((g) => <li key={g} className="flex gap-2"><Check className="w-4 h-4 text-signal shrink-0 mt-1" />{t(g)}</li>)}</ul>
            <h2 className="text-2xl font-extrabold uppercase tracking-tight mt-6">{t('How it works')}</h2>
            <ol className="grid gap-2 list-decimal pl-5">
              <li>{t('Tell us about your organisation below.')}</li>
              <li>{t('We reply by email within a few working days and set up a call.')}</li>
              <li>{t('We agree what we do together, then start with a few traders.')}</li>
            </ol>
            <p className="text-sm opacity-70">{t('Want to earn from the stores you bring instead? See')} <Link to="/affiliate" className="underline">{t('Woriki Affiliate')}</Link>.</p>
          </div>

          {state === 'sent' ? (
            <div className="border-beam bg-white p-6 grid gap-2 content-start" role="status">
              <p className="text-2xl font-extrabold uppercase tracking-tight">{t('Thank you.')}</p>
              <p className="opacity-80">{t('We have your request and will reply by email.')}</p>
            </div>
          ) : (
            <form onSubmit={send} className="border-beam bg-white p-5 grid gap-3 content-start" noValidate>
              <p className="label text-signal">{t('Apply')}</p>
              <input value={f.org} onChange={set('org')} maxLength={120} placeholder={t('Organisation')} aria-label={t('Organisation')} className={field} />
              <select value={f.kind} onChange={set('kind')} aria-label={t('What you do')} className={field}>
                {KINDS.map(([k, title]) => <option key={k} value={k}>{t(title)}</option>)}<option value="other">{t('Something else')}</option>
              </select>
              <div className="grid sm:grid-cols-2 gap-3">
                <input value={f.contact} onChange={set('contact')} maxLength={80} placeholder={t('Your name')} aria-label={t('Your name')} className={field} />
                <input value={f.email} onChange={set('email')} type="email" placeholder={t('Email')} aria-label={t('Email')} className={field} />
                <input value={f.phone} onChange={set('phone')} inputMode="tel" placeholder={t('Phone (optional)')} aria-label={t('Phone')} className={field} />
                <input value={f.city} onChange={set('city')} maxLength={80} placeholder={t('City')} aria-label={t('City')} className={field} />
                <input value={f.website} onChange={set('website')} maxLength={200} placeholder={t('Website or page (optional)')} aria-label={t('Website')} className={field} />
                <input value={f.reach} onChange={set('reach')} maxLength={80} placeholder={t('Traders you work with, e.g. 300')} aria-label={t('How many traders')} className={field} />
              </div>
              <textarea value={f.message} onChange={set('message')} maxLength={2000} rows={4} placeholder={t('How would you like to work together?')} aria-label={t('Message')} className={field} />
              {typeof state === 'object' && <p role="alert" className="text-sm text-signal font-bold">{t(state.error)}</p>}
              <button disabled={state === 'sending'} className="justify-self-start bg-signal text-white px-6 py-3.5 font-bold uppercase hover:bg-ink disabled:opacity-60">{state === 'sending' ? t('Sending…') : t('Send')}</button>
              <p className="font-tech text-[10px] uppercase opacity-60">{t('We use these details only to reply to you.')} <Link to="/privacy" className="underline">{t('Privacy')}</Link></p>
            </form>
          )}
        </section>
      </div>
    </PageShell>
  );
}
