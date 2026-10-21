import { useEffect, useState } from 'react';
import QRCode from 'qrcode';

/** A QR code as an image. Black on white with a quiet margin, so any phone camera reads it. */
export default function QR({ value, size = 160, className = '' }: { value: string; size?: number; className?: string }) {
  const [src, setSrc] = useState<string | null>(null);
  useEffect(() => {
    let live = true;
    QRCode.toDataURL(value, { margin: 1, width: size * 2, errorCorrectionLevel: 'M', color: { dark: '#000000', light: '#ffffff' } })
      .then((u) => { if (live) setSrc(u); }).catch(() => setSrc(null));
    return () => { live = false; };
  }, [value, size]);
  return src ? <img src={src} width={size} height={size} alt="QR code" className={className} /> : <span style={{ width: size, height: size }} className={`inline-block bg-neutral-100 ${className}`} />;
}

export const qrDataUrl = (value: string, size = 600) => QRCode.toDataURL(value, { margin: 1, width: size, errorCorrectionLevel: 'M' });
