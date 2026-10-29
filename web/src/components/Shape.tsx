import { SHAPES, type ShapeName } from '../lib/shapes';

/** One of Woriki's geometric shapes, in the colour of the text around it (orange with text-signal). */
export default function Shape({ name, className = '', title }: { name: ShapeName; className?: string; title?: string }) {
  const s = SHAPES[name];
  return (
    <svg viewBox={s.viewBox} className={className} role={title ? 'img' : undefined} aria-label={title} aria-hidden={title ? undefined : true} fill="currentColor">
      {s.paths.map((p, i) => <path key={i} d={p.d} fillRule={'evenodd' in p ? 'evenodd' : undefined} />)}
    </svg>
  );
}
