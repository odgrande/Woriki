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
  window.addEventListener('appinstalled', () => { waiting = null; remember(); tell(); });
  if (isInstalled()) remember();
}

// Browsers never offer the install again once Woriki is installed, so the device remembers that it was.
const KEY = 'woriki-app-installed';
function remember() { try { localStorage.setItem(KEY, '1'); } catch { /* storage blocked */ } }

/** Woriki was installed on this device (remembered here, or the browser says so). */
export async function seemsInstalled(): Promise<boolean> {
  try { if (localStorage.getItem(KEY)) return true; } catch { /* storage blocked */ }
  const ask = (navigator as { getInstalledRelatedApps?: () => Promise<unknown[]> }).getInstalledRelatedApps;
  if (!ask) return false;
  try { return (await ask.call(navigator)).length > 0; } catch { return false; }
}

export type Where = 'inapp' | 'iphone' | 'android' | 'mac-safari' | 'firefox' | 'computer';
/** Where this visitor is, for the right install steps. Inside Instagram or Facebook nothing can be installed. */
export function whereNow(): Where {
  const ua = typeof navigator === 'undefined' ? '' : navigator.userAgent;
  if (/Instagram|FBAN|FBAV|FB_IAB|TikTok|musical_ly|Snapchat|Line\//i.test(ua)) return 'inapp';
  if (/iPhone|iPad|iPod/i.test(ua) || (/Macintosh/.test(ua) && navigator.maxTouchPoints > 1)) return 'iphone';
  if (/Android/i.test(ua)) return 'android';
  if (/Firefox\//.test(ua)) return 'firefox';
  if (/Macintosh/.test(ua) && /Safari\//.test(ua) && !/Chrome|Chromium|Edg\//.test(ua)) return 'mac-safari';
  return 'computer';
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
