// Installing Woriki (or a store) as an app. Chrome and Edge offer a one-tap install through the
// "beforeinstallprompt" event, which fires once, early: it is kept here until a button asks for it.
// iPhones install from Safari's Share menu only, so they get a short how-to instead.

type InstallPrompt = Event & { prompt: () => Promise<void>; userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }> };
let waiting: InstallPrompt | null = null;
const listeners = new Set<() => void>();
const tell = () => listeners.forEach((f) => f());

/** Call once at start-up. */
export function watchInstall() {
  if (typeof window === 'undefined') return;
  window.addEventListener('beforeinstallprompt', (e) => { e.preventDefault(); waiting = e as InstallPrompt; tell(); });
  window.addEventListener('appinstalled', () => { waiting = null; tell(); });
}

export const canPrompt = () => waiting !== null;
export function onInstallChange(f: () => void) { listeners.add(f); return () => { listeners.delete(f); }; }

/** Shows the browser's own install box. True if the person installed. */
export async function promptInstall(): Promise<boolean> {
  const w = waiting;
  if (!w) return false;
  await w.prompt();
  const { outcome } = await w.userChoice;
  waiting = null; tell();
  return outcome === 'accepted';
}

/** Already opened as an installed app. */
export const isInstalled = () => typeof window !== 'undefined'
  && (window.matchMedia?.('(display-mode: standalone)').matches || (navigator as { standalone?: boolean }).standalone === true);

/** An iPhone or iPad in Safari (no install prompt there: Share, then Add to Home Screen). */
export const isAppleMobile = () => typeof navigator !== 'undefined' && /iPhone|iPad|iPod/i.test(navigator.userAgent) && !isInstalled();
