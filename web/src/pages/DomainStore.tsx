import { lazy, useEffect, useState } from 'react';
import { supabase } from '../lib/supabase';

const Store = lazy(() => import('./Store'));

/** The home page on a store's own domain: that store, without the Woriki site around it. */
export default function DomainStore() {
  const [slug, setSlug] = useState<string | null | undefined>(undefined);
  useEffect(() => {
    if (!supabase) { setSlug(null); return; }
    supabase.rpc('store_for_domain', { p_host: window.location.hostname }).then(({ data }) => setSlug(typeof data === 'string' ? data : null));
  }, []);
  if (slug === undefined) return <div className="min-h-screen grid place-items-center font-tech text-xs uppercase">Opening the store…</div>;
  if (!slug) {
    return (
      <div className="min-h-screen grid place-items-center p-6">
        <div className="border-beam bg-white p-8 max-w-md">
          <h1 className="text-2xl font-extrabold uppercase tracking-tight mb-3">Store not connected yet</h1>
          <p className="opacity-80 mb-6">This address is not linked to a Woriki store yet. If it is yours, it can take up to a day after you add it.</p>
          <a href="https://woriki.pages.dev" className="label underline">Go to Woriki</a>
        </div>
      </div>
    );
  }
  return <Store slug={slug} />;
}
