import { useRef, useState } from 'react';
import { Play } from 'lucide-react';
import { useSiteLang } from '../lib/siteLang';

// "Woriki in 2 minutes": the explainer film (a wholesaler's day, before and after Woriki).
// Wide screens get the square cut, phones the tall one. Neither downloads until it is played:
// only the small poster loads. The words are burned into the film, and the script is here too
// for anyone who cannot play sound. Files: public/video/woriki-in-2-minutes-{square,tall}.{mp4,webp}.
const SCRIPT = [
  'You sell in bulk. Cartons, dozens, pieces. Your buyers are on WhatsApp, at your stall, and online.',
  'But keeping count is hard. You sell the same piece twice, and your notebook can’t keep up.',
  'Then the calls start. Has my order left? Where is it now? And is this payment even real?',
  'Meet Woriki. Built in Nigeria, to make life easier for Nigerian wholesalers.',
  'One store, and one stock count, for your website, your WhatsApp and your stall.',
  'Wholesale and retail prices on one link. Your resellers see their price. Everyone else sees yours.',
  'Selling in WhatsApp chats? Each order gets a number, the pieces are held, and payment is confirmed in one tap.',
  'Buyers pay by card or transfer, straight into your own account. Woriki never holds your money.',
  'Need delivery? Buyers see live courier prices at checkout, and Woriki books the courier the moment they pay.',
  'Sending to another state? Your buyer picks the motor park, you type the waybill, and they follow it all the way.',
  'Every buyer gets a tracking link, so nobody calls to ask.',
  'Sell on credit, and late payers get reminded for you. See your real profit every day, and what is running out.',
  'No network at the market? Keep selling. Stall sales sync when the data comes back.',
  'And you hear about everything. An alert for every new order, an email for every step, and your sales every evening.',
  'Security is built in. A code from your phone before any withdrawal, an alert for every new sign-in, and fake payments can be undone.',
  'Your store speaks English, Yorùbá, Hausa and Igbo, and installs on any phone like an app.',
  'Woriki is free forever. No card, and no cut of your sales. Open your store today, at woriki.app/start.',
];

function Clip({ name, className }: { name: 'square' | 'tall'; className: string }) {
  const { t } = useSiteLang();
  const ref = useRef<HTMLVideoElement>(null);
  const [started, setStarted] = useState(false);
  return (
    <div className={`relative border-beam bg-black shadow-[6px_6px_0_#000] ${className}`}>
      <video
        ref={ref}
        className="block w-full h-full"
        src={`/video/woriki-in-2-minutes-${name}.mp4`}
        poster={`/video/woriki-in-2-minutes-${name}.webp`}
        preload="none"
        playsInline
        controls={started}
        aria-label={t('Woriki in 2 minutes')}
        onPlay={() => setStarted(true)}
      />
      {!started && (
        <button
          type="button"
          onClick={() => { setStarted(true); void ref.current?.play(); }}
          className="absolute inset-0 grid place-items-center group"
          aria-label={t('Play the video')}
        >
          <span className="w-20 h-20 grid place-items-center rounded-full bg-signal text-white border-2 border-black shadow-[4px_4px_0_#000] group-hover:scale-105 transition-transform">
            <Play className="w-8 h-8 translate-x-0.5" fill="currentColor" aria-hidden />
          </span>
        </button>
      )}
    </div>
  );
}

export default function WorikiFilm({ id = 'film', className = '' }: { id?: string; className?: string }) {
  const { t, lang } = useSiteLang();
  return (
    <section id={id} aria-labelledby={`${id}-title`} className={`grid lg:grid-cols-[1fr_1.1fr] gap-8 lg:gap-12 items-center scroll-mt-24 ${className}`}>
      <div className="grid gap-5 content-center min-w-0">
        <p className="label text-signal">{t('Watch')} · 2:00</p>
        <h2 id={`${id}-title`} className="text-3xl lg:text-5xl font-extrabold uppercase tracking-tightest leading-[0.9]">{t('Woriki in 2 minutes')}</h2>
        <p className="text-lg leading-relaxed opacity-80 max-w-[48ch]">{t('A wholesaler’s day, before and after Woriki. Sound on; the words are on screen too.')}</p>
        <details className="border-beam bg-paper">
          <summary className="cursor-pointer px-4 py-3 label text-[11px]">{t('Read the script')}</summary>
          {lang !== 'en' && <p className="px-4 font-tech text-[10px] uppercase opacity-60">{t('The video is in English.')}</p>}
          <ol lang="en" className="px-4 pt-2 pb-4 grid gap-2 text-sm leading-relaxed list-decimal list-inside">
            {SCRIPT.map((line) => <li key={line}>{line}</li>)}
          </ol>
        </details>
      </div>
      <div className="justify-self-center w-full max-w-[400px] md:max-w-[560px]">
        <Clip name="square" className="hidden md:block aspect-square" />
        <Clip name="tall" className="md:hidden aspect-[9/16]" />
      </div>
    </section>
  );
}
