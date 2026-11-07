import { useState, type FormEvent } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { ArrowRight, Check, Flag, Lightbulb } from 'lucide-react';
import PageShell from '../components/PageShell';
import { supabase } from '../lib/supabase';
import { friendlyError } from '../lib/auth';
import { useSiteLang } from '../lib/siteLang';

const STORE_REASONS = [
  ['fraud', 'I paid and think it is a scam'],
  ['not_delivered', 'I paid and never got my order'],
  ['counterfeit', 'Fake or copied goods'],
  ['wrong_item', 'Wrong or damaged item, and the store will not help'],
  ['abusive', 'Rude, threatening or abusive'],
  ['other', 'Something else'],
] as const;
const FEEDBACK_REASONS = [
  ['bug', 'Something on Woriki is broken'],
  ['idea', 'An idea to make Woriki better'],
  ['other', 'Something else'],
] as const;

// /report: report a store to Woriki, or send Woriki feedback. Linked from every store's footer.
export default function Report() {
  const { t } = useSiteLang();
  const [params] = useSearchParams();
  const [kind, setKind] = useState<'store' | 'feedback'>(params.get('about') === 'woriki' ? 'feedback' : 'store');
  const [store, setStore] = useState(params.get('store') ?? '');
  const [order, setOrder] = useState(params.get('order') ?? '');
  const [reason, setReason] = useState('');
  const [details, setDetails] = useState('');
  const [email, setEmail] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [sent, setSent] = useState(false);
  const reasons = kind === 'store' ? STORE_REASONS : FEEDBACK_REASONS;

  async function send(e: FormEvent) {
    e.preventDefault();
    if (!reason) { setErr('Choose what happened.'); return; }
    if (!supabase) { setErr('Reports are not available right now. Email support@woriki.app.'); return; }
    setBusy(true); setErr(null);
    const { error } = await supabase.rpc('submit_report', {
      p_kind: kind, p_reason: reason, p_details: details, p_store: kind === 'store' ? store : null,
      p_order_reference: kind === 'store' ? order || null : null, p_email: email || null,
    });
    setBusy(false);
    if (error) setErr(friendlyError(error.message)); else setSent(true);
  }

  if (sent) {
    return (
      <PageShell title="Thank you." kicker="Report sent">
        <div className="border-beam bg-paper p-6 lg:p-8 grid gap-4 max-w-2xl">
          <Check className="w-8 h-8 text-signal" />
          <p className="text-lg">{kind === 'store' ? t('Woriki reads every report, usually within one working day.') : t('Woriki reads every report.')}{email ? ` ${t('If we need more, we will email you.')}` : ''}</p>
          {kind === 'store' && <p className="text-sm opacity-80">{t('If you paid and did not get your order, also email')} <a className="underline" href="mailto:refunds@woriki.app">refunds@woriki.app</a> {t('with your order number, so we can look at the payment.')}</p>}
          <Link to="/" className="label text-[11px] underline justify-self-start">{t('Back to Woriki')}</Link>
        </div>
      </PageShell>
    );
  }

  const field = 'border-beam bg-paper px-4 py-3 font-tech text-sm w-full';
  return (
    <PageShell title="Report a problem." kicker="Report">
      {/* The form, and beside it on big screens (under it on phones) what happens next. */}
      <div className="grid lg:grid-cols-[minmax(0,1fr)_22rem] gap-10 lg:gap-12 items-start">
      <form onSubmit={send} className="grid gap-6 min-w-0">
        <div className="grid grid-cols-2 gap-0.5 bg-ink border-beam" role="radiogroup" aria-label={t('What is this about')}>
          {([['store', 'A store on Woriki', Flag], ['feedback', 'Woriki itself', Lightbulb]] as const).map(([v, label, Icon]) => (
            <button key={v} type="button" role="radio" aria-checked={kind === v} onClick={() => { setKind(v); setReason(''); }}
              className={`p-4 text-left flex items-center gap-3 font-bold uppercase text-sm ${kind === v ? 'bg-ink text-concrete' : 'bg-concrete hover:bg-paper'}`}>
              <Icon className="w-5 h-5 shrink-0" /> {t(label)}
            </button>
          ))}
        </div>

        {kind === 'store' && (
          <div className="grid sm:grid-cols-2 gap-4">
            <label className="grid gap-1"><span className="label text-[10px]">{t('The store · its name or link')}</span>
              <input required value={store} onChange={(e) => setStore(e.target.value)} maxLength={200} placeholder="woriki.app/s/store-name" className={field} /></label>
            <label className="grid gap-1"><span className="label text-[10px]">{t('Order number, if you have one')}</span>
              <input value={order} onChange={(e) => setOrder(e.target.value.toUpperCase())} maxLength={20} placeholder="WRK-…" className={field} /></label>
          </div>
        )}

        <fieldset className="grid gap-2">
          <legend className="label text-[10px] mb-2">{t('What happened')}</legend>
          {reasons.map(([v, label]) => (
            <label key={v} className={`flex items-center gap-3 border-beam px-4 py-3 cursor-pointer ${reason === v ? 'bg-ink text-concrete' : 'bg-paper hover:bg-concrete'}`}>
              <input type="radio" name="reason" value={v} checked={reason === v} onChange={() => setReason(v)} className="w-4 h-4 accent-[#FF3300]" /> {t(label)}
            </label>
          ))}
        </fieldset>

        <label className="grid gap-1"><span className="label text-[10px]">{t('Tell us what happened')}</span>
          <textarea required minLength={10} maxLength={2000} rows={6} value={details} onChange={(e) => setDetails(e.target.value)}
            placeholder={kind === 'store' ? t('When you ordered, how you paid, what the store said…') : t('What you were doing, what you expected, what happened…')} className={field} />
          <span className="font-tech text-[10px] opacity-60">{t('Never send card numbers, PINs or passwords.')}</span></label>

        <label className="grid gap-1"><span className="label text-[10px]">{t('Your email, so we can reply (optional)')}</span>
          <input type="email" value={email} onChange={(e) => setEmail(e.target.value)} maxLength={200} placeholder="you@example.com" className={field} /></label>

        {err && <p role="alert" className="text-sm text-signal font-bold">{t(err)}</p>}
        <button disabled={busy} className="justify-self-start bg-signal text-white px-8 py-3.5 font-bold uppercase hover:bg-ink disabled:opacity-60">{busy ? t('Sending…') : t('Send to Woriki')}</button>
        <p className="text-xs opacity-70 max-w-[60ch]">{t('Reports go to the Woriki team only, never to the store. We use them to keep Woriki safe, as our')} <Link to="/privacy" className="underline">{t('privacy policy')}</Link> {t('explains. In an emergency, call the police on 112.')}</p>
      </form>

      <aside className="grid gap-6 lg:sticky lg:top-24" aria-label={t('What happens next')}>
        <section className="border-beam bg-paper p-5 grid gap-3">
          <h2 className="label text-[11px]">{t('What happens next')}</h2>
          <ol className="grid gap-3 text-sm">
            {[
              'Woriki reads every report, usually within one working day.',
              'We look at the order and the payment, and talk to the store.',
              'A store that broke the rules can be paused or closed.',
              'If you left your email, we reply to you.',
            ].map((line, i) => (
              <li key={line} className="grid grid-cols-[1.75rem_1fr] gap-3 items-start">
                <span className="w-7 h-7 grid place-items-center bg-ink text-concrete font-tech text-xs" aria-hidden>{i + 1}</span>
                <span className="leading-snug pt-1">{t(line)}</span>
              </li>
            ))}
          </ol>
        </section>
        {kind === 'store' && (
          <section className="border-l-4 border-signal bg-paper p-5 grid gap-1 text-sm">
            <b className="uppercase tracking-tight">{t('Paid and no order?')}</b>
            <p className="opacity-85">{t('If you paid and did not get your order, also email')} <a className="underline" href="mailto:refunds@woriki.app">refunds@woriki.app</a> {t('with your order number, so we can look at the payment.')}</p>
          </section>
        )}
        <nav className="border-beam grid divide-y-2 divide-ink" aria-label={t('More help')}>
          {([['/track', 'Track an order'], ['/docs#buyer-problem', 'Step-by-step guides'], ['/status', 'Is Woriki working?'], ['/contact', 'Contact Woriki']] as const).map(([to, label]) => (
            <Link key={to} to={to} className="px-5 py-3.5 flex items-center justify-between gap-3 font-bold uppercase text-xs hover:bg-ink hover:text-concrete">{t(label)} <ArrowRight className="w-4 h-4 shrink-0" /></Link>
          ))}
        </nav>
      </aside>
      </div>
    </PageShell>
  );
}
