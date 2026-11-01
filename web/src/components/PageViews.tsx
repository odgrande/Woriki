import { useEffect, useRef } from 'react';
import { useLocation } from 'react-router-dom';
import { isWorikiHost } from '../lib/domain';

/**
 * Counts page views for the owners' traffic numbers: the path only, no
 * cookies and nothing stored on the device. Admin pages are not counted.
 */
export default function PageViews() {
  const { pathname } = useLocation();
  const last = useRef<string | null>(null);
  useEffect(() => {
    if (pathname.startsWith('/admin') || pathname.startsWith('/auth') || last.current === pathname) return;
    // Test runs and robots are not visits: local copies, automated and headless browsers.
    if (/^(localhost|127.0.0.1)$/.test(window.location.hostname) || navigator.webdriver || /Headless/i.test(navigator.userAgent)) return;
    last.current = pathname;
    const own = isWorikiHost(window.location.hostname);
    const path = own ? pathname : `/domain${pathname}`;
    const ref = document.referrer && !document.referrer.startsWith(window.location.origin) ? document.referrer : null;
    const t = window.setTimeout(() => {
      import('../lib/supabase').then(({ supabase }) => supabase?.rpc('track_view', { p_path: path, p_referrer: ref }).then(() => {}, () => {}));
    }, 600);
    return () => window.clearTimeout(t);
  }, [pathname]);
  return null;
}
