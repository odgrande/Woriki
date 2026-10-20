// Woriki marks. The brush face is a stand-in for the founder's original
// lettering; swap <Word> for the traced SVG when it arrives and every
// placement below updates with it.

function Word({ className = '' }: { className?: string }) {
  return (
    <span className={`font-brush leading-none whitespace-nowrap inline-block ${className}`} aria-hidden>
      wor<span className="wm-i">ı</span>k<span className="wm-i second">ı</span>
    </span>
  );
}

/** Study A: brush word over a boxed tagline. Used on the public website. */
export function LogoA({ size = 'md', tagline = true }: { size?: 'sm' | 'md' | 'lg'; tagline?: boolean }) {
  const word = { sm: 'text-[50px]', md: 'text-[56px]', lg: 'text-[104px]' }[size];
  return (
    <span className="inline-grid justify-items-center gap-2" role="img" aria-label="Woriki, Merchant Operating System">
      <Word className={`${word} -rotate-6`} />
      {tagline && (
        <span className="font-tech font-bold uppercase tracking-[.16em] border-2 border-current px-2 py-0.5 text-[9px] lg:text-[10px]">
          Merchant Operating System
        </span>
      )}
    </span>
  );
}

/** Study C: crate label. Used in the merchant dashboard. */
export function LogoC({ merchant }: { merchant?: string }) {
  return (
    <span className="inline-grid grid-cols-[auto_1fr] border-2 border-current" role="img" aria-label="Woriki">
      <span className="bg-signal text-white grid place-items-center px-3 border-r-2 border-current">
        <span className="font-brush text-[38px] leading-none -rotate-[8deg]">w</span>
      </span>
      <span className="px-3 py-1.5 grid gap-0.5 min-w-0">
        <Word className="text-[28px] -rotate-3 justify-self-start" />
        <span className="font-tech text-[9px] uppercase tracking-[.12em] truncate">
          {merchant ? merchant : 'Merchant Operating System'}
        </span>
      </span>
    </span>
  );
}
