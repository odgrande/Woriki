import { useEffect, useRef, useState, type ReactNode } from 'react';
import { CheckCircle2, LoaderCircle, RotateCcw } from 'lucide-react';
import { useSiteLang } from '../lib/siteLang';

// A little thermal printer: the screen works through the stages, then the
// receipt feeds out in steps with a torn edge. Plays when it comes into view;
// people who turn motion off see the finished receipt straight away.
// (Idea from dqnamo.com's receipt printer experiment, built our own way.)

type Stage = { label: string; ms: number };
const DEFAULT_STAGES: Stage[] = [
  { label: 'Holding the stock', ms: 900 },
  { label: 'Payment confirmed', ms: 900 },
  { label: 'Printing your receipt', ms: 1900 },
];

export default function ReceiptPrinter({ screen, children, stages = DEFAULT_STAGES, done = 'Done · nobody oversold', className = '' }:
  { screen: ReactNode; children: ReactNode; stages?: Stage[]; done?: string; className?: string }) {
  const { t } = useSiteLang();
  const reduced = typeof window !== 'undefined' && (window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false);
  const [step, setStep] = useState(reduced ? stages.length : -1);   // -1 waiting, 0..n-1 working, n done
  const [run, setRun] = useState(0);
  const box = useRef<HTMLDivElement>(null);

  // Start once it is on screen.
  useEffect(() => {
    if (reduced || step !== -1) return;
    const el = box.current;
    if (!el || !('IntersectionObserver' in window)) { setStep(0); return; }
    const io = new IntersectionObserver(([e]) => { if (e.isIntersecting) { setStep(0); io.disconnect(); } }, { threshold: 0.4 });
    io.observe(el);
    return () => io.disconnect();
  }, [reduced, step, run]);
  useEffect(() => {
    if (step < 0 || step >= stages.length) return;
    const id = window.setTimeout(() => setStep(step + 1), stages[step].ms);
    return () => window.clearTimeout(id);
  }, [step, stages]);

  const printing = step >= stages.length - 1;          // the last stage feeds the paper
  const finished = step >= stages.length;
  const label = t(finished ? done : step < 0 ? stages[0].label : stages[step].label);
  return (
    <div ref={box} className={`grid justify-items-center w-full max-w-sm ${className}`}>
      {/* The machine */}
      <div className="relative w-full bg-[#2a2a2a] border-2 border-black rounded-[20px] p-3 pb-7 shadow-[6px_6px_0_#000]">
        <div className="flex items-center justify-between h-8 px-1">
          <span className="flex items-center gap-1.5" aria-hidden><span className="w-2.5 h-2.5 rounded-full bg-signal" /><span className="font-tech text-[9px] uppercase text-white/60">Woriki</span></span>
          <span className={`w-2 h-2 rounded-full ${finished ? 'bg-emerald-400' : 'bg-amber-400 animate-pulse'}`} aria-hidden />
        </div>
        <div className="rounded-[12px] bg-black text-[#E6E6E6] p-4 shadow-[inset_0_0_18px_rgba(0,0,0,.9)] grid gap-3">
          <div className="font-tech text-xs">{screen}</div>
          <div className="flex items-center gap-2 font-tech text-[11px] uppercase" role="status" aria-live="polite">
            {finished ? <CheckCircle2 className="w-4 h-4 text-emerald-400" aria-hidden /> : <LoaderCircle className="w-4 h-4 spin text-white/60" aria-hidden />}
            <span key={label} className="film-rise">{label}</span>
          </div>
        </div>
        {/* The slot */}
        <div className="absolute inset-x-6 bottom-3 h-2 rounded bg-black shadow-inner" aria-hidden />
      </div>
      {/* The paper, fed out of the slot */}
      <div className="relative -mt-4 w-[86%] overflow-hidden">
        <div className="absolute inset-x-0 top-0 h-2 bg-black/40 blur-[3px] z-10" aria-hidden />
        <div key={run} className={reduced || finished ? '' : printing ? 'receipt-feed' : 'receipt-out'} aria-hidden={!finished && !reduced}>
          <div className="receipt-tear keep-light bg-white text-black pb-6">{children}</div>
        </div>
      </div>
      {finished && !reduced && (
        <button onClick={() => { setRun(run + 1); setStep(0); }} className="mt-3 font-tech text-[10px] uppercase flex items-center gap-1.5 opacity-60 hover:opacity-100"><RotateCcw className="w-3 h-3" /> {t('Print again')}</button>
      )}
    </div>
  );
}
