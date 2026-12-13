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
  const wrapperRef = useRef(null);
  const measureRef = useRef(null);
  const measureTextRef = useRef(null);
  const measureTailRef = useRef(null);
  const [preview, setPreview] = useState(null);

  // Fit the actual text AND the inline "... Read more" suffix into three
  // rendered lines, using the same width, typography and wrapping as the UI.
  useLayoutEffect(() => {
    const wrapper = wrapperRef.current;
    const probe = measureRef.current;
    const text = measureTextRef.current;
    const tail = measureTailRef.current;
    if (!wrapper || !probe || !text || !tail) return;

    const measure = () => {
      if (!wrapper.clientWidth) return;
      const lineHeight = Number.parseFloat(window.getComputedStyle(probe).lineHeight);
      if (!Number.isFinite(lineHeight)) return;
      const maxHeight = lineHeight * PREVIEW_LINES + 1;
      tail.style.display = 'none';
      text.textContent = overview;
      if (probe.scrollHeight <= maxHeight) {
        setPreview(null);
        return;
      }

      tail.style.display = '';
      // Prefer whole-word boundaries; fall back to character boundaries for
      // unusually long unbroken words on very narrow screens.
      const ends = Array.from(overview.matchAll(/\S+/g), (m) => m.index + m[0].length);
      const fit = (boundaries) => {
        let lo = 0;
        let hi = boundaries.length - 1;
        let best = '';
        while (lo <= hi) {
          const mid = Math.floor((lo + hi) / 2);
          const candidate = overview.slice(0, boundaries[mid]).trimEnd();
          text.textContent = candidate;
          if (probe.scrollHeight <= maxHeight) {
            best = candidate;
            lo = mid + 1;
          } else {
            hi = mid - 1;
          }
        }
        return best;
      };
      const result = fit(ends) || fit(Array.from({ length: overview.length }, (_, i) => i + 1));
      setPreview(result);
    };

    measure();
    const observer = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(measure);
    observer?.observe(wrapper);
    window.addEventListener('resize', measure);
    document.fonts?.addEventListener?.('loadingdone', measure);
    return () => {
      observer?.disconnect();
      window.removeEventListener('resize', measure);
      document.fonts?.removeEventListener?.('loadingdone', measure);
    };
  }, [overview]);

  const textClass = 'muted whitespace-pre-line break-words text-[15px] leading-relaxed';
  const linkClass = 'inline whitespace-nowrap rounded font-semibold text-glow underline underline-offset-4 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2';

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
          <div ref={wrapperRef} className="relative mt-3 max-w-2xl">
            <p id={overviewId} className={textClass}>
              {expanded || preview === null ? overview : preview}
              {(preview !== null || expanded) && (
                <span className="inline-block whitespace-nowrap">
                  {expanded ? '\u00a0' : '...\u00a0'}
                  <button
                    type="button"
                    onClick={() => setExpanded((value) => !value)}
                    aria-expanded={expanded}
                    aria-controls={overviewId}
                    className={linkClass}
                  >
                    {expanded ? 'Show less' : 'Read more'}
                  </button>
                </span>
              )}
            </p>
            <p
              ref={measureRef}
              aria-hidden="true"
              className={`pointer-events-none invisible absolute inset-x-0 top-0 ${textClass}`}
            >
              <span ref={measureTextRef} />
              <span ref={measureTailRef} className="inline-block whitespace-nowrap">
                {'...\u00a0'}<span className={linkClass}>Read more</span>
              </span>
            </p>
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
