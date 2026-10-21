import { useEffect, useRef } from 'react';
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';

export type MapPoint = { lat: number; lng: number; label: string; detail?: string };

/**
 * The trip on a map: the shop, where the parcel is now, and where it is
 * going. Hover or tap a marker for details. Esri light grey tiles: free, no account,
 * and reachable where the main OpenStreetMap tile server is not.
 */
export default function TrackMap({ from, to, now, exact, accent = '#FF3300' }: {
  from: MapPoint | null; to: MapPoint | null; now: MapPoint | null; exact: boolean; accent?: string;
}) {
  const box = useRef<HTMLDivElement>(null);
  const map = useRef<L.Map | null>(null);

  useEffect(() => {
    if (!box.current) return;
    const m = L.map(box.current, { zoomControl: true, attributionControl: true, scrollWheelZoom: false });
    // Light grey base, no key needed; falls back to an OpenStreetMap mirror if it fails.
    const base = L.tileLayer('https://server.arcgisonline.com/ArcGIS/rest/services/Canvas/World_Light_Gray_Base/MapServer/tile/{z}/{y}/{x}', {
      maxZoom: 16, attribution: 'Esri, HERE, Garmin, © OpenStreetMap contributors',
    }).addTo(m);
    let swapped = false;
    base.on('tileerror', () => {
      if (swapped) return;
      swapped = true;
      m.removeLayer(base);
      L.tileLayer('https://tile.openstreetmap.de/{z}/{x}/{y}.png', { maxZoom: 18, attribution: '© OpenStreetMap contributors' }).addTo(m);
    });
    map.current = m;
    return () => { m.remove(); map.current = null; };
  }, []);

  useEffect(() => {
    const m = map.current;
    if (!m) return;
    m.eachLayer((l) => { if (!(l instanceof L.TileLayer)) m.removeLayer(l); });
    const dot = (color: string, size: number, pulse = false) => L.divIcon({
      className: '', iconSize: [size, size], iconAnchor: [size / 2, size / 2],
      html: `<span style="display:block;width:${size}px;height:${size}px;border-radius:9999px;background:${color};border:3px solid #fff;box-shadow:0 1px 6px rgba(0,0,0,.35)${pulse ? ';animation:woriki-pulse 1.6s ease-out infinite' : ''}"></span>`,
    });
    const tip = (p: MapPoint) => `<b>${escapeHtml(p.label)}</b>${p.detail ? `<br>${escapeHtml(p.detail)}` : ''}`;
    const pts: L.LatLngExpression[] = [];
    if (from && to) {
      L.polyline([[from.lat, from.lng], [to.lat, to.lng]], { color: '#111', weight: 2, dashArray: '6 8', opacity: 0.6 }).addTo(m);
      if (now) L.polyline([[from.lat, from.lng], [now.lat, now.lng]], { color: accent, weight: 4 }).addTo(m);
    }
    if (from) { L.marker([from.lat, from.lng], { icon: dot('#111', 16) }).bindTooltip(tip(from), { direction: 'top' }).addTo(m); pts.push([from.lat, from.lng]); }
    if (to) { L.marker([to.lat, to.lng], { icon: dot('#fff', 16) }).bindTooltip(tip(to), { direction: 'top' }).addTo(m); pts.push([to.lat, to.lng]); }
    if (now) {
      L.marker([now.lat, now.lng], { icon: dot(accent, 22, true), zIndexOffset: 1000 })
        .bindTooltip(tip({ ...now, detail: [now.detail, exact ? 'Position from the courier' : 'Approximate, by delivery step'].filter(Boolean).join(' · ') }), { direction: 'top', permanent: true }).addTo(m);
      pts.push([now.lat, now.lng]);
    }
    if (pts.length === 1) m.setView(pts[0], 12);
    else if (pts.length > 1) m.fitBounds(L.latLngBounds(pts), { padding: [40, 40], maxZoom: 13 });
    else m.setView([9.08, 8.68], 5); // Nigeria
  }, [from, to, now, exact, accent]);

  return <div ref={box} className="w-full h-[320px] sm:h-[400px] bg-neutral-100 z-0" role="img" aria-label="Map of the delivery" />;
}

const escapeHtml = (s: string) => s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]!));
