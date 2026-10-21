import { useEffect, useState } from 'react';
import { supabase } from '../lib/supabase';
import StoreLayout, { Plain } from './store/StoreLayout';

/** A store on its own domain (shop.adabeads.com): the store frame at the root, no Woriki around it. */
export default function DomainStore() {
  const [slug, setSlug] = useState<string | null | undefined>(undefined);
  useEffect(() => {
    if (!supabase) { setSlug(null); return; }
    supabase.rpc('store_for_domain', { p_host: window.location.hostname }).then(({ data }) => setSlug(typeof data === 'string' ? data : null));
  }, []);
  if (slug === undefined) return <Plain title="Opening the store…" body="One moment." />;
  if (!slug) return <Plain title="Store not connected yet" body="This address is not linked to a store yet. If it is yours, it can take up to a day after you add it." />;
  return <StoreLayout slug={slug} base="" />;
}
