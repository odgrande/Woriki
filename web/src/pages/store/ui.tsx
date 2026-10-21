import { Minus, Plus } from 'lucide-react';

/** Quantity stepper in beams. `block` stretches it to the full width of its cell. */
export function Qty({ value, max, onChange, size = 'md', block = false }: {
  value: number; max: number; onChange: (q: number) => void; size?: 'sm' | 'md'; block?: boolean;
}) {
  const h = size === 'sm' ? 'h-9' : 'h-11';
  const btn = 'w-10 shrink-0 grid place-items-center hover:bg-black hover:text-white disabled:opacity-30 disabled:hover:bg-transparent disabled:hover:text-current';
  return (
    <div className={`${block ? 'flex w-full min-w-0' : 'inline-flex'} items-stretch border-2 border-black bg-concrete ${h}`}>
      <button type="button" onClick={() => onChange(value - 1)} disabled={value <= 0} className={btn} aria-label="One fewer"><Minus className="w-3.5 h-3.5" /></button>
      <input value={value} inputMode="numeric" aria-label="Quantity" onChange={(e) => onChange(Number(e.target.value.replace(/\D/g, '')) || 0)}
        className={`${block ? 'flex-1 w-0 min-w-0' : 'w-11'} text-center font-tech font-bold text-sm border-x-2 border-black bg-concrete outline-none tabular-nums`} />
      <button type="button" onClick={() => onChange(value + 1)} disabled={value >= max} className={btn} aria-label="One more"><Plus className="w-3.5 h-3.5" /></button>
    </div>
  );
}

/** A product photo, whole and never cropped, on the lighter grey. */
export function Thumb({ src, swatch, size = 'w-16 h-16', alt = '' }: { src: string | null; swatch?: string | null; size?: string; alt?: string }) {
  return (
    <span className={`${size} shrink-0 border-2 border-black bg-slab grid place-items-center overflow-hidden`} style={src ? undefined : { background: swatch ?? undefined }}>
      {src && <img src={src} alt={alt} className="w-full h-full object-contain p-1" loading="lazy" />}
    </span>
  );
}

export const STATES = ['Lagos', 'Abuja (FCT)', 'Abia', 'Adamawa', 'Akwa Ibom', 'Anambra', 'Bauchi', 'Bayelsa', 'Benue', 'Borno', 'Cross River', 'Delta', 'Ebonyi', 'Edo', 'Ekiti', 'Enugu', 'Gombe', 'Imo', 'Jigawa', 'Kaduna', 'Kano', 'Katsina', 'Kebbi', 'Kogi', 'Kwara', 'Nasarawa', 'Niger', 'Ogun', 'Ondo', 'Osun', 'Oyo', 'Plateau', 'Rivers', 'Sokoto', 'Taraba', 'Yobe', 'Zamfara'];
