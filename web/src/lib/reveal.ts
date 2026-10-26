// Shared timing for text animations (A16).

export const BOOT_OUT = 'woriki-boot-out';

/** Resolves once the opening cover starts lifting, so nothing animates unseen under it. */
export function afterBoot(): Promise<void> {
  const el = typeof document === 'undefined' ? null : document.getElementById('boot');
  if (!el || el.classList.contains('out')) return Promise.resolve();
  return new Promise((done) => {
    const go = () => { window.removeEventListener(BOOT_OUT, go); done(); };
    window.addEventListener(BOOT_OUT, go);
    window.setTimeout(go, 4500);   // the cover never stays longer than 4s
  });
}

export const reducedMotion = () =>
  typeof window !== 'undefined' && window.matchMedia('(prefers-reduced-motion: reduce)').matches;

/** Pages that never animate: work screens, Woriki Control, stores, tracking, print. */
export function revealsOn(path: string): boolean {
  return !/^\/(app|admin|s|t|auth)(\/|$)/.test(path);
}

/** Big, plain headings rise word by word; anything else fades up. */
export function revealKind(fontPx: number, chars: number, hasIcon: boolean): 'words' | 'up' {
  return fontPx >= 28 && chars <= 120 && !hasIcon ? 'words' : 'up';
}
