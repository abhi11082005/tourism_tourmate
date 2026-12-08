import { useId, useLayoutEffect, useRef, useState } from 'react';
import { Star } from 'lucide-react';
import PriceTag from './PriceTag.jsx';
import TourQuickFacts, { prettyCategory } from './TourQuickFacts.jsx';

/*
 * Title block under the hero: category, headline, rating, overview, "from" price and
 * the quick facts. Rating and category only render when the tour actually has them.
 */

const PREVIEW_LINES = 3;

export default function TourOverview({ tour, discountCampaign, onJumpToReviews }) {
  const [expanded, setExpanded] = useState(false);
  const category = prettyCategory(tour.tour_type);
  const hasRating = Boolean(tour.avg_rating);
  const overview = tour.overview ?? '';
  const overviewId = useId();
  const overviewRef = useRef(null);
  const [hasOverflow, setHasOverflow] = useState(false);

  // Measure the rendered lines rather than guessing from character count.
  // A short description can still overflow on a narrow mobile screen.
  useLayoutEffect(() => {
    const node = overviewRef.current;
    if (!node) {
      setHasOverflow(false);
      return;
    }
    const measure = () => {
      const lineHeight = Number.parseFloat(window.getComputedStyle(node).lineHeight);
      setHasOverflow(node.scrollHeight > lineHeight * PREVIEW_LINES + 1);
    };
    measure();
    const observer = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(measure);
    observer?.observe(node);
    window.addEventListener('resize', measure);
    return () => {
      observer?.disconnect();
      window.removeEventListener('resize', measure);
    };
  }, [overview, expanded]);

  return (
    <div className="space-y-5">
      <div>
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-sm">
          {category && (
            <span className="text-xs font-bold uppercase tracking-[0.14em] text-glow">{category}</span>
          )}
          {hasRating && (
            <button
              type="button"
              onClick={onJumpToReviews}
              className="inline-flex min-h-8 items-center gap-1.5 rounded-lg font-semibold hover:underline"
              aria-label={`Rated ${Number(tour.avg_rating).toFixed(1)} out of 5 from ${tour.review_count} reviews. Jump to reviews`}
            >
              <Star className="h-4 w-4 fill-glow text-glow" aria-hidden />
              <span className="tabular-nums">{Number(tour.avg_rating).toFixed(1)}</span>
              <span className="faint font-normal">({tour.review_count})</span>
            </button>
          )}
        </div>

        <h1 className="mt-2 text-3xl font-black leading-[1.1] tracking-tight text-balance sm:text-4xl lg:text-[2.75rem]">
          {tour.title}
        </h1>

        {overview && (
          <div className="mt-3 max-w-2xl">
            <p
              ref={overviewRef}
              id={overviewId}
              className={`muted whitespace-pre-line break-words text-[15px] leading-relaxed ${
                !expanded ? 'line-clamp-3' : ''
              }`}
            >
              {overview}
            </p>
            {hasOverflow && (
              <button
                type="button"
                onClick={() => setExpanded((v) => !v)}
                aria-expanded={expanded}
                aria-controls={overviewId}
                className="mt-1 inline-flex min-h-11 items-center rounded text-sm font-semibold underline underline-offset-4 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2"
              >
                {expanded ? 'Show less' : 'Read more'}
              </button>
            )}
          </div>
        )}
      </div>

      <div>
        <p className="faint mb-1 text-[11px] font-semibold uppercase tracking-wide">
          Starting price per seat
        </p>
        <PriceTag basePrice={tour.base_price} discountCampaign={discountCampaign} size="lg" />
      </div>

      <TourQuickFacts tour={tour} />
    </div>
  );
}
