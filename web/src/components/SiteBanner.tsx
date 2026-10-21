import { usePublicSettings } from '../lib/settings';

/** The strip the owners can put across Woriki and every dashboard. */
export default function SiteBanner() {
  const b = usePublicSettings().site_banner;
  if (!b?.text) return null;
  return (
    <div role="status" className={`px-4 py-2 text-center font-tech text-[11px] uppercase ${b.level === 'warning' ? 'bg-signal text-white' : 'bg-black text-white'}`}>
      {b.text}
    </div>
  );
}
