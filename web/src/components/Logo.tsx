import { W_GLYPH_PATH, W_GLYPH_VIEWBOX, WORDMARK_DOTS, WORDMARK_PATH, WORDMARK_VIEWBOX } from './wordmark';

// Woriki marks, drawn from the traced founder logo. Letters take the current
// text colour; the dots are always signal orange unless `dot` says otherwise.

export function Wordmark({ className = '', dot = '#FF3300', title }: { className?: string; dot?: string; title?: string }) {
  return (
    <svg viewBox={WORDMARK_VIEWBOX} className={className} role={title ? 'img' : undefined}
      aria-hidden={title ? undefined : true} aria-label={title}>
      <path fill="currentColor" fillRule="evenodd" d={WORDMARK_PATH} />
      <g fill={dot}>
        {WORDMARK_DOTS.map((d) => <circle key={d.cx} cx={d.cx} cy={d.cy} r={d.r} />)}
      </g>
    </svg>
  );
}

/** The "w" on its own, for app icons and tight spaces. */
export function Glyph({ className = '' }: { className?: string }) {
  return (
    <svg viewBox={W_GLYPH_VIEWBOX} className={className} aria-hidden>
      <path fill="currentColor" fillRule="evenodd" d={W_GLYPH_PATH} />
    </svg>
  );
}

/** The app icon (as on the favicon): black tile, concrete "w", orange dot top right. */
export function AppIcon({ className = 'w-16' }: { className?: string }) {
  return (
    <span className={`relative inline-grid place-items-center aspect-square bg-[#000] text-[#E6E6E6] ${className}`} role="img" aria-label="Woriki">
      <Glyph className="w-[69%] h-auto -translate-x-[6%] translate-y-[8%]" />
      <span className="absolute w-[19%] aspect-square rounded-full bg-signal top-[17%] right-[9%]" aria-hidden />
    </span>
  );
}

/** Study A: the founder lockup. Word over a two-line tagline. Public website. */
export function LogoA({ className = 'w-40', tagline = true }: { className?: string; tagline?: boolean }) {
  return (
    <span className={`inline-flex flex-col items-center ${className}`} role="img" aria-label="Woriki, Merchant Operating System">
      <Wordmark className="w-full h-auto" />
      {tagline && (
        <span className="font-sans font-extrabold uppercase text-center leading-[1.05] tracking-tight text-[0.62em] mt-[0.4em] ml-[8%]">
          Merchant Operating<br />System
        </span>
      )}
    </span>
  );
}

/** Study C: crate label. Merchant dashboard. */
export function LogoC({ merchant }: { merchant?: string }) {
  return (
    <span className="inline-grid grid-cols-[auto_1fr] border-2 border-current" role="img" aria-label="Woriki">
      <span className="bg-signal text-white grid place-items-center px-2.5 border-r-2 border-current">
        <Glyph className="w-8 h-auto" />
      </span>
      <span className="px-3 py-1.5 grid gap-1 min-w-0">
        <Wordmark className="h-7 w-auto justify-self-start" />
        <span className="font-tech text-[9px] uppercase tracking-[.12em] truncate">
          {merchant ? merchant : 'Merchant Operating System'}
        </span>
      </span>
    </span>
  );
}
