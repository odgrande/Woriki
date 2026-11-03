import { useEffect, useState, type FormEvent } from 'react';
import { Star } from 'lucide-react';
import type { SupabaseClient } from '@supabase/supabase-js';

type Tr = (s: string, v?: Record<string, string | number>) => string;

/** Five stars, filled up to the rating. */
export function Stars({ value, className = 'w-4 h-4' }: { value: number; className?: string }) {
  return (
    <span className="inline-flex gap-0.5 text-signal" aria-label={`${value} / 5`}>
      {[1, 2, 3, 4, 5].map((n) => <Star key={n} className={className} fill={n <= Math.round(value) ? 'currentColor' : 'none'} aria-hidden />)}
    </span>
  );
}

/**
 * The tracking page, once delivered: the buyer rates the order. Only this order's own link can,
 * once, so every review on Woriki comes from a real purchase.
 */
export function ReviewBox({ client, token, tr }: { client: SupabaseClient; token: string; tr: Tr }) {
  const [state, setState] = useState<{ can: boolean; review: { rating: number; comment: string | null } | null } | null>(null);
  const [rating, setRating] = useState(0);
  const [comment, setComment] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState(false);
  useEffect(() => { client.rpc('order_review', { p_tracking_token: token }).then(({ data }) => setState((data as typeof state) ?? null)); }, [client, token]);
  if (!state || (!state.can && !state.review)) return null;

  async function send(e: FormEvent) {
    e.preventDefault();
    if (!rating) return;
    setBusy(true); setErr(false);
    const { error } = await client.rpc('leave_review', { p_tracking_token: token, p_rating: rating, p_comment: comment.trim() || null });
    setBusy(false);
    if (error && !error.message.includes('already_reviewed')) { setErr(true); return; }
    setState({ can: false, review: { rating, comment: comment.trim() || null } });
  }

  return (
    <section id="review" className="border-beam mb-6 p-4 grid gap-3 scroll-mt-24">
      <h2 className="label">{tr('How was your order?')}</h2>
      {state.review ? (
        <div className="grid gap-1">
          <Stars value={state.review.rating} className="w-6 h-6" />
          <p className="text-sm">{tr('Thank you! Your review is on the store.')}</p>
          {state.review.comment && <p className="text-sm opacity-70">“{state.review.comment}”</p>}
        </div>
      ) : (
        <form onSubmit={send} className="grid gap-3">
          <p className="text-sm opacity-80">{tr('Tap a star. Only buyers who really ordered can review, so other buyers can trust it.')}</p>
          <div className="flex gap-1" role="radiogroup" aria-label={tr('How was your order?')}>
            {[1, 2, 3, 4, 5].map((n) => (
              <button key={n} type="button" role="radio" aria-checked={rating === n} aria-label={`${n} / 5`} onClick={() => setRating(n)}
                className="w-12 h-12 grid place-items-center border-2 border-black hover:bg-black/5 text-[var(--accent)]">
                <Star className="w-7 h-7" fill={n <= rating ? 'currentColor' : 'none'} aria-hidden />
              </button>
            ))}
          </div>
          {rating > 0 && (
            <>
              <textarea value={comment} onChange={(e) => setComment(e.target.value)} maxLength={400} rows={3} placeholder={tr('Add a few words (optional)')}
                className="w-full border-2 border-black bg-white px-3 py-2 text-sm outline-none focus:border-[var(--accent)]" />
              <button disabled={busy} className="justify-self-start bg-black text-white px-5 py-3 font-bold uppercase text-sm hover:bg-[var(--accent)] disabled:opacity-60">{tr('Send my review')}</button>
            </>
          )}
          {err && <p role="alert" className="text-sm text-[var(--accent)]">{tr('Could not send. Try again.')}</p>}
        </form>
      )}
    </section>
  );
}

type StoreReviews = { count: number; average: number | null; latest: { rating: number; comment: string | null; buyer: string; created_at: string }[] };

/** The store page: the average, how many, and the latest reviews. Nothing shows until the first one. */
export function StoreReviewsSection({ client, slug, tr }: { client: SupabaseClient; slug: string; tr: Tr }) {
  const [r, setR] = useState<StoreReviews | null>(null);
  useEffect(() => { client.rpc('store_reviews', { p_merchant_slug: slug, p_limit: 6 }).then(({ data }) => setR((data as StoreReviews) ?? null)); }, [client, slug]);
  if (!r || !r.count) return null;
  return (
    <section id="reviews" className="grid gap-4 scroll-mt-24" aria-labelledby="reviews-title">
      <div className="flex flex-wrap items-baseline gap-x-4 gap-y-1">
        <h2 id="reviews-title" className="text-2xl font-extrabold uppercase tracking-tight">{tr('Reviews from real buyers')}</h2>
        <span className="flex items-center gap-2"><Stars value={Number(r.average)} /> <b className="tabular-nums">{Number(r.average).toFixed(1)}</b>
          <span className="font-tech text-[11px] uppercase opacity-70">{tr('{n} reviews', { n: r.count })}</span></span>
      </div>
      <ul className="grid sm:grid-cols-2 lg:grid-cols-3 gap-0.5 bg-black border-2 border-black">
        {r.latest.map((x, i) => (
          <li key={i} className="bg-white p-4 grid gap-2 content-start">
            <Stars value={x.rating} />
            {x.comment && <p className="text-sm break-words">“{x.comment}”</p>}
            <p className="font-tech text-[10px] uppercase opacity-60">{x.buyer} · {new Date(x.created_at).toLocaleDateString('en-NG', { day: 'numeric', month: 'short', year: 'numeric' })}</p>
          </li>
        ))}
      </ul>
      <p className="font-tech text-[10px] uppercase opacity-60">{tr('Every review comes from a delivered order.')}</p>
    </section>
  );
}
