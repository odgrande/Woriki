import { REVIEWS } from '../lib/reviews';

/** Real sellers, in their own words. Shows nothing until a seller has agreed to be quoted. */
export default function Reviews({ className = '' }: { className?: string }) {
  if (REVIEWS.length === 0) return null;
  return (
    <section className={`border-b-2 border-black ${className}`} aria-labelledby="reviews-title">
      <div className="px-5 sm:px-10 pt-12 pb-8">
        <p className="label text-signal mb-2">What sellers say</p>
        <h2 id="reviews-title" className="text-3xl lg:text-5xl font-extrabold uppercase tracking-tightest leading-[0.9]">In their own words.</h2>
      </div>
      <ul className={`grid gap-0.5 bg-black border-t-2 border-black ${REVIEWS.length > 1 ? 'md:grid-cols-2 xl:grid-cols-3' : ''}`}>
        {REVIEWS.map((r) => (
          <li key={r.name} data-x-item className={`group bg-concrete grid content-start ${r.photo ? 'sm:grid-cols-[140px_1fr]' : ''}`}>
            {r.photo && <div className="aspect-square sm:aspect-auto overflow-hidden border-b-2 sm:border-b-0 sm:border-r-2 border-black"><img src={r.photo} alt={r.name} loading="lazy" className="mono-img w-full h-full object-cover object-top" /></div>}
            <figure className="p-6 grid gap-4 content-start">
              <blockquote className="text-lg leading-snug font-medium">“{r.quote}”</blockquote>
              <figcaption className="grid gap-0.5">
                <span className="font-extrabold uppercase">{r.name}</span>
                <span className="font-tech text-[10px] uppercase opacity-70">{r.role} · {r.what}</span>
              </figcaption>
            </figure>
          </li>
        ))}
      </ul>
    </section>
  );
}
