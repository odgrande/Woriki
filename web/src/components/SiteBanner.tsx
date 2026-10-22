import { usePublicSettings } from '../lib/settings';

/**
 * The strip the owners can put across Woriki and every dashboard. It scrolls
 * like a ticker (and pauses under the finger or mouse); people who turn off
 * motion on their phone see it still, in full.
 */
export default function SiteBanner() {
  const b = usePublicSettings().site_banner;
  if (!b?.text) return null;
  const tone = b.level === 'warning' ? 'bg-signal text-white' : 'bg-black text-white';
  // Two identical halves, each wide enough to fill a big screen, slide left by half: an endless loop.
  const half = (hidden: boolean) => (
    <div className="flex shrink-0" aria-hidden={hidden || undefined}>
      {Array.from({ length: 4 }, (_, i) => (
        <span key={i} className="px-10 whitespace-nowrap">{b.text}<span className="ml-10 opacity-50" aria-hidden>●</span></span>
      ))}
    </div>
  );
  return (
    <div role="status" className={`banner-wrap overflow-hidden py-2 font-tech text-[11px] uppercase ${tone}`}>
      {/* Read once by screen readers; the moving copies are for the eyes only. */}
      <span className="sr-only">{b.text}</span>
      <div className="banner-track flex w-max" aria-hidden>{half(false)}{half(true)}</div>
    </div>
  );
}
