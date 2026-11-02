import { FlaskConical } from 'lucide-react';
import { isTestMode, usePublicSettings } from '../lib/settings';

/** Test mode, in the dashboard: practice money and no real couriers, so nobody ships goods for a test payment. */
export function TestModeBanner() {
  if (!isTestMode(usePublicSettings())) return null;
  return (
    <div role="status" className="px-5 py-2.5 bg-amber-300 text-black text-sm border-b-2 border-ink flex items-start gap-2">
      <FlaskConical className="w-4 h-4 shrink-0 mt-0.5" aria-hidden />
      <span>
        <b className="uppercase">Test mode.</b> Online payments use practice money and couriers book only with a Shipbubble test key, so no real money moves and no rider comes.
        Orders marked <b>Test</b> are practice orders: never send goods for them.
      </span>
    </div>
  );
}

/** The small mark on a test order. */
export function TestChip({ className = '' }: { className?: string }) {
  return <span className={`inline-block bg-amber-300 text-black border border-black px-1.5 font-tech text-[9px] uppercase leading-[1.6] ${className}`}>Test</span>;
}
