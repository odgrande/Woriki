import { useEffect } from 'react';
import { useLocation } from 'react-router-dom';
import pageMeta from '../content/pageMeta.json';

// Each public page's own description and canonical address, kept up to date as
// the app moves between pages (the built HTML files carry the same, for crawlers
// that do not run the app). Store pages name their own address; private pages none.
const META = pageMeta as Record<string, { title: string; description: string }>;
const PRIVATE = /^\/(app|admin|me|t|i|a|join|test|unsubscribe|auth)(\/|$)/;

function setTag(selector: string, make: () => HTMLElement, attr: string, value: string | null) {
  let el = document.head.querySelector<HTMLElement>(selector);
  if (value === null) { el?.remove(); return; }
  if (!el) { el = make(); document.head.appendChild(el); }
  el.setAttribute(attr, value);
}

export default function SeoMeta() {
  const { pathname } = useLocation();
  useEffect(() => {
    const m = META[pathname];
    if (m) {
      setTag('meta[name="description"]', () => Object.assign(document.createElement('meta'), { name: 'description' }), 'content', m.description);
      setTag('meta[property="og:description"]', () => { const e = document.createElement('meta'); e.setAttribute('property', 'og:description'); return e; }, 'content', m.description);
    }
    const url = PRIVATE.test(pathname) ? null : window.location.origin + pathname;
    setTag('link[rel="canonical"]', () => Object.assign(document.createElement('link'), { rel: 'canonical' }), 'href', url);
  }, [pathname]);
  return null;
}
