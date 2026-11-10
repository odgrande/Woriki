import { useEffect, useState, type ComponentType } from 'react';
import { Link } from 'react-router-dom';
import { BellRing, CheckCircle2, Download as DownloadIcon, HardDrive, Laptop, RefreshCw, Smartphone, Store, TabletSmartphone, type LucideProps } from 'lucide-react';
import PageShell from '../components/PageShell';
import { useSiteLang } from '../lib/siteLang';
import { canPrompt, isInstalled, onInstallChange, promptInstall, seemsInstalled, whereNow } from '../lib/install';

/**
 * woriki.app/download: everything about installing Woriki in one place. A one-tap
 * install where the browser offers it (Chrome, Edge), and plain steps for every
 * device, with the visitor's own device first and marked. Woriki installs from the
 * website (it is not in the Play Store or App Store), so the page says so plainly.
 */
type Device = 'android' | 'iphone' | 'computer';

function deviceNow(): Device {
  const ua = typeof navigator === 'undefined' ? '' : navigator.userAgent;
  if (/iPhone|iPad|iPod/i.test(ua) || (/Macintosh/.test(ua) && navigator.maxTouchPoints > 1)) return 'iphone';
  if (/Android/i.test(ua)) return 'android';
  return 'computer';
}

const WAYS: { id: Device; icon: ComponentType<LucideProps>; title: string; browser: string; steps: string[] }[] = [
  {
    id: 'android', icon: Smartphone, title: 'Android phone', browser: 'In Chrome',
    steps: [
      'Open woriki.app/download in Chrome.',
      'Tap Install Woriki on this page. No button? Tap Chrome’s menu (⋮), then Install app or Add to Home screen.',
      'Tap Install. Woriki appears on your home screen with its own icon.',
    ],
  },
  {
    id: 'iphone', icon: TabletSmartphone, title: 'iPhone or iPad', browser: 'In Safari',
    steps: [
      'Open woriki.app/download in Safari.',
      'Tap the Share button: the square with an arrow pointing up.',
      'Scroll down, tap Add to Home Screen, then Add.',
    ],
  },
  {
    id: 'computer', icon: Laptop, title: 'Computer', browser: 'In Chrome or Edge',
    steps: [
      'Open woriki.app/download in Chrome or Edge.',
      'Click Install Woriki on this page, or the install icon at the right end of the address bar (no icon: Chrome’s menu ⋮, Cast, save and share, Install).',
      'Click Install. Woriki opens in its own window, with an icon on your computer.',
    ],
  },
];

// The app stores: Woriki's own apps there are on the way. Shown as "coming soon", not links; when they are
// live, swap these for the stores' official badges linking to the listings (both stores require that).
const STORES = [
  { name: 'Google Play', path: 'M22.018 13.298l-3.919 2.218-3.515-3.493 3.543-3.521 3.891 2.202a1.49 1.49 0 0 1 0 2.594zM1.337.924a1.486 1.486 0 0 0-.112.568v21.017c0 .217.045.419.124.6l11.155-11.087L1.337.924zm12.207 10.065l3.258-3.238L3.45.195a1.466 1.466 0 0 0-.946-.179l11.04 10.973zm0 2.067l-11 10.933c.298.036.612-.016.906-.183l13.324-7.54-3.23-3.21z' },
  { name: 'App Store', path: 'M12.152 6.896c-.948 0-2.415-1.078-3.96-1.04-2.04.027-3.91 1.183-4.961 3.014-2.117 3.675-.546 9.103 1.519 12.09 1.013 1.454 2.208 3.09 3.792 3.039 1.52-.065 2.09-.987 3.935-.987 1.831 0 2.35.987 3.96.948 1.637-.026 2.676-1.48 3.676-2.948 1.156-1.688 1.636-3.325 1.662-3.415-.039-.013-3.182-1.221-3.22-4.857-.026-3.04 2.48-4.494 2.597-4.559-1.429-2.09-3.623-2.324-4.39-2.376-2-.156-3.675 1.09-4.61 1.09zM15.53 3.83c.843-1.012 1.4-2.427 1.245-3.83-1.207.052-2.662.805-3.532 1.818-.78.896-1.454 2.338-1.273 3.714 1.338.104 2.715-.688 3.559-1.701' },
];

const WHY = [
  { icon: Smartphone, text: 'Opens from your home screen, in its own window' },
  { icon: RefreshCw, text: 'Always the latest version: nothing to update' },
  { icon: HardDrive, text: 'Takes almost no space on your phone' },
  { icon: BellRing, text: 'New-order alerts work the same' },
];

const FAQ = [
  ['Is this the real Woriki app?', 'Yes. Today Woriki installs from its own website. Our Play Store and App Store apps are coming; until they arrive, an app there calling itself Woriki is not ours: do not give it your codes.'],
  ['Does it cost money or data?', 'No money: it is free. It is the website itself, so it takes almost no space and uses data only while you use it.'],
  ['Will I still get new-order alerts?', 'Yes, once you turn on phone alerts in your dashboard. On iPhone, alerts only work after Woriki is installed on the home screen.'],
  ['How do I remove it?', 'Hold the icon and choose Uninstall or Remove. Your store, stock and orders stay safe online.'],
];

export default function Download() {
  const { t } = useSiteLang();
  const [, redraw] = useState(0);
  useEffect(() => onInstallChange(() => redraw((n) => n + 1)), []);
  const device = deviceNow();
  const ways = [...WAYS].sort((a, b) => Number(b.id === device) - Number(a.id === device));
  const installed = isInstalled();
  const where = whereNow();
  // Browsers stop offering the install once Woriki is on the device, so say so instead of "cannot install".
  const [had, setHad] = useState(false);
  useEffect(() => { seemsInstalled().then(setHad); }, []);
  // Chrome offers its one-tap install only after a little time on the page, so the menu way always comes first.
  const later = <p className="font-tech text-[10px] uppercase opacity-60">{t('The Install Woriki button can also appear here after a short while on the page.')}</p>;

  return (
    <PageShell title="Get the Woriki app." kicker="Download">
      <div className="grid gap-12 lg:gap-16">
        {/* What this device can do, right now */}
        <div className="grid lg:grid-cols-[1.2fr_1fr] gap-8 items-center">
          <div className="grid gap-6">
            <p className="text-lg lg:text-xl leading-relaxed max-w-[60ch] opacity-90">
              {t('Woriki installs on your phone or computer straight from this page, like any app: its own icon, its own window. No Play Store or App Store needed, nothing to update, and it takes almost no space.')}
            </p>
            <div className="grid gap-3">
              <ul className="flex flex-wrap gap-3" aria-label={t('App stores')}>
                {STORES.map((st) => (
                  <li key={st.name} className="flex items-center gap-3 bg-black text-white border-beam pl-4 pr-5 py-2.5 min-w-[200px] select-none" aria-label={`${st.name}: ${t('Coming soon')}`}>
                    <svg viewBox="0 0 24 24" className="w-7 h-7 fill-current shrink-0" aria-hidden><path d={st.path} /></svg>
                    <span className="grid leading-tight">
                      <span className="font-tech text-[10px] uppercase text-signal">{t('Coming soon')}</span>
                      <span className="font-bold text-xl tracking-tight">{st.name}</span>
                    </span>
                  </li>
                ))}
              </ul>
              <p className="font-tech text-[10px] uppercase opacity-60">{t('Until then, install Woriki from this page: it is the same Woriki, with everything in it.')}</p>
            </div>
          </div>
          <div className="border-beam bg-white p-6 grid gap-4 shadow-[6px_6px_0_#000]">
            {installed ? (
              <p className="flex items-start gap-3 font-bold"><CheckCircle2 className="w-6 h-6 text-emerald-600 shrink-0" aria-hidden />{t('Woriki is already installed on this device. Open it from your home screen.')}</p>
            ) : canPrompt() ? (
              <>
                <button type="button" onClick={() => promptInstall()} className="flex items-center justify-center gap-3 bg-signal text-white px-7 py-4 font-bold uppercase hover:bg-black">
                  <DownloadIcon className="w-5 h-5" aria-hidden /> {t('Install Woriki')}
                </button>
                <p className="font-tech text-[10px] uppercase opacity-60 text-center">{t('One tap. Free. No app store needed.')}</p>
              </>
            ) : where === 'inapp' ? (
              <p className="font-bold">{t('You are inside another app’s browser (Instagram, Facebook or similar), which cannot install apps. Tap its menu (⋯) and choose Open in Chrome or Open in browser, then install from there.')}</p>
            ) : had ? (
              <p className="flex items-start gap-3 font-bold"><CheckCircle2 className="w-6 h-6 text-emerald-600 shrink-0" aria-hidden />{t('Woriki looks installed on this device already: look for the Woriki icon on your home screen or among your apps. Not there? Follow the steps below.')}</p>
            ) : where === 'iphone' ? (
              <p className="font-bold">{t('On iPhone and iPad, Woriki installs from Safari. Follow the three steps below.')}</p>
            ) : where === 'android' ? (
              <><p className="font-bold">{t('In Chrome, tap the menu (⋮) at the top right, then Install app or Add to Home screen. In Samsung Internet: menu (≡), Add page to, Home screen.')}</p>{later}</>
            ) : where === 'mac-safari' ? (
              <p className="font-bold">{t('In Safari on a Mac: open the File menu, then Add to Dock.')}</p>
            ) : where === 'firefox' ? (
              <p className="font-bold">{t('Firefox cannot install apps like this. Open woriki.app/download in Chrome or Edge.')}</p>
            ) : (
              <><p className="font-bold">{t('Click the install icon at the right end of the address bar. No icon? In Chrome: menu (⋮), Cast, save and share, Install. In Edge: menu (⋯), Apps, Install this site as an app. If the browser says Open in app, Woriki is already installed.')}</p>{later}</>
            )}
          </div>
        </div>

        {/* Steps for every device, this one first */}
        <ol className="grid md:grid-cols-3 gap-0.5 bg-black border-beam">
          {ways.map(({ id, icon: Icon, title, browser, steps }) => (
            <li key={id} id={id} className={`p-6 lg:p-8 grid gap-5 content-start scroll-mt-24 ${id === device ? 'bg-white' : 'bg-concrete'}`}>
              <div className="flex items-start justify-between gap-3">
                <span className="w-12 h-12 border-beam bg-white grid place-items-center shrink-0"><Icon className="w-6 h-6" aria-hidden /></span>
                {id === device && <span className="bg-signal text-white font-tech text-[10px] uppercase px-2 py-1">{t('Your device')}</span>}
              </div>
              <div>
                <h2 className="text-2xl font-extrabold uppercase tracking-tight leading-tight">{t(title)}</h2>
                <p className="label text-[10px] opacity-60 mt-1">{t(browser)}</p>
              </div>
              <ol className="grid gap-4">
                {steps.map((s, i) => (
                  <li key={s} className="grid grid-cols-[auto_1fr] gap-3 items-start">
                    <span className="w-7 h-7 bg-black text-white font-tech text-xs grid place-items-center">{i + 1}</span>
                    <span className="leading-snug">{t(s)}</span>
                  </li>
                ))}
              </ol>
            </li>
          ))}
        </ol>

        {/* Why bother */}
        <section aria-labelledby="why-title" className="grid gap-6">
          <h2 id="why-title" className="text-3xl lg:text-4xl font-extrabold uppercase tracking-tightest leading-[0.95]">{t('Why install it')}</h2>
          <ul className="grid sm:grid-cols-2 lg:grid-cols-4 gap-0.5 bg-black border-beam">
            {WHY.map(({ icon: Icon, text }) => (
              <li key={text} className="bg-concrete p-6 grid gap-3 content-start">
                <Icon className="w-7 h-7 text-signal" aria-hidden />
                <p className="font-bold leading-snug">{t(text)}</p>
              </li>
            ))}
          </ul>
        </section>

        {/* Buyers install a single store */}
        <section id="store" aria-labelledby="store-title" className="border-beam bg-black text-white p-6 lg:p-10 grid md:grid-cols-[auto_1fr] gap-6 items-start scroll-mt-24">
          <Store className="w-10 h-10 text-signal" aria-hidden />
          <div className="grid gap-3">
            <h2 id="store-title" className="text-2xl lg:text-3xl font-extrabold uppercase tracking-tight">{t('Buying from a store?')}</h2>
            <p className="leading-relaxed opacity-90 max-w-[70ch]">{t('Install the store itself: open the store, scroll to the bottom and tap Install (on iPhone: Share, then Add to Home Screen). The store gets its own icon and opens straight on its page.')}</p>
          </div>
        </section>

        {/* Plain answers */}
        <section aria-labelledby="dl-faq-title" className="grid gap-6">
          <h2 id="dl-faq-title" className="text-3xl lg:text-4xl font-extrabold uppercase tracking-tightest leading-[0.95]">{t('Questions')}</h2>
          <dl className="grid md:grid-cols-2 gap-0.5 bg-black border-beam">
            {FAQ.map(([q, a]) => (
              <div key={q} className="bg-concrete p-6 grid gap-2 content-start">
                <dt className="font-extrabold uppercase tracking-tight">{t(q)}</dt>
                <dd className="leading-relaxed opacity-85">{t(a)}</dd>
              </div>
            ))}
          </dl>
          <p className="font-tech text-xs uppercase">
            <Link to="/docs#install-app" className="border-b-2 border-black pb-0.5 hover:text-signal hover:border-signal">{t('Guides and documentation')}</Link>
          </p>
        </section>
      </div>
    </PageShell>
  );
}
