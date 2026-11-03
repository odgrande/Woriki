// Pictures on Woriki cannot be saved: no right-click "Save image", no long-press menu on
// phones, no dragging a photo out. Store photos included. Text stays copiable. (No website
// can stop a screenshot; this stops the easy ways.)
export function protectImages() {
  if (typeof document === 'undefined') return;
  const isPicture = (t: EventTarget | null) => t instanceof Element && (t.tagName === 'IMG' || t.tagName === 'CANVAS' || t.tagName === 'VIDEO' || !!t.closest('picture, svg image'));
  document.addEventListener('contextmenu', (e) => { if (isPicture(e.target)) e.preventDefault(); }, { capture: true });
  document.addEventListener('dragstart', (e) => { if (isPicture(e.target)) e.preventDefault(); }, { capture: true });
}
