import { Wordmark } from './Logo';
import ReceiptPrinter from './ReceiptPrinter';
import { useSiteLang } from '../lib/siteLang';

// The rules Woriki runs on, printed like a till receipt by the little printer.
const receipt = [
  ['Stock count per item', '1'],
  ['Unpaid cart hold', '15 MIN'],
  ['Same payment message twice', 'CHARGED ONCE'],
  ['Card details we store', 'NONE'],
  ['Store money Woriki holds', '₦0'],
  ['Verified badge without ID', 'NEVER'],
];

export default function WorikiReceipt({ className = '' }: { className?: string }) {
  const { t } = useSiteLang();
  return (
    <ReceiptPrinter className={className} screen={<div className="flex justify-between gap-3"><span>{t('WRK-48213 · 24 pcs')}</span><b>₦72,000</b></div>}>
      <div className="px-6 pt-6 pb-4 text-center border-b-2 border-dashed border-black/40">
        <Wordmark className="w-28 h-auto mx-auto mb-2" />
        <p className="font-tech text-[10px] uppercase">{t('Stall 14 · Balogun · Lagos')}</p>
      </div>
      <ul className="px-6 py-4 font-tech text-xs uppercase space-y-2">
        {receipt.map(([k, v]) => (
          <li key={k} className="flex items-end gap-2">
            <span className="min-w-0">{t(k)}</span>
            <span className="flex-1 min-w-[12px] h-3 leaders opacity-40" aria-hidden />
            <span className="shrink-0 font-bold">{t(v)}</span>
          </li>
        ))}
      </ul>
      <div className="mx-6 border-t-2 border-black pt-3 flex items-end justify-between font-tech uppercase">
        <span className="text-sm font-bold">{t('Total oversold')}</span>
        <span className="text-4xl font-bold text-signal">0</span>
      </div>
      <p className="px-6 mt-4 font-tech text-[9px] uppercase opacity-60 text-center">{t('Thank you. Come again on market day.')}</p>
    </ReceiptPrinter>
  );
}
