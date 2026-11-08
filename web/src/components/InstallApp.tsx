import { useEffect, useState } from 'react';
import { Download } from 'lucide-react';
import { canPrompt, isAppleMobile, isInstalled, onInstallChange, promptInstall } from '../lib/install';

/**
 * "Install the app": a one-tap install where the browser offers it (Chrome, Edge), the how-to on
 * iPhones, and nothing once installed. `label` says what is installed (Woriki, or a store).
 */
export default function InstallApp({ label, help, t = (s) => s, className = '' }: {
  label: string; help: string; t?: (s: string) => string; className?: string;
}) {
  const [, redraw] = useState(0);
  useEffect(() => onInstallChange(() => redraw((n) => n + 1)), []);
  if (isInstalled()) return null;
  if (canPrompt()) {
    return (
      <button type="button" onClick={() => promptInstall()} className={`inline-flex items-center gap-2 ${className}`}>
        <Download className="w-4 h-4 shrink-0" aria-hidden /> {t(label)}
      </button>
    );
  }
  if (isAppleMobile()) {
    return <a href={help} className={`inline-flex items-center gap-2 ${className}`}><Download className="w-4 h-4 shrink-0" aria-hidden /> {t('How to install on iPhone')}</a>;
  }
  return null;
}
