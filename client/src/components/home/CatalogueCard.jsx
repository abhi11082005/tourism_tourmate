import { useState } from 'react';
import { Link } from 'react-router-dom';
import { ArrowRight, Clock, Heart, MoreHorizontal, Share2, Star, MapPin } from 'lucide-react';
import TourQuickView from '../TourQuickView.jsx';
import { durationLabel, formatTourType, ratingOf } from '../TourBits.jsx';
import { inr } from '../../lib/format.js';

export default function CatalogueCard({ tour, discount, saved, savePending, onToggleSave, compared, compareDisabled, onToggleCompare }) {
  const [failed, setFailed] = useState(false);
  const [quickOpen, setQuickOpen] = useState(false);
  const [notice, setNotice] = useState('');
  const rating = ratingOf(tour);
  const duration = durationLabel(tour);
  const to = `/tours/${tour.slug}`;
  const share = async () => {
    const url = new URL(to, window.location.origin).href;
    try {
      if (navigator.share) await navigator.share({ title: tour.title, url });
      else { await navigator.clipboard.writeText(url); setNotice('Link copied'); }
    } catch (err) { if (err?.name !== 'AbortError') setNotice('Could not share link'); }
  };
  return (
    <article className="card flex h-full min-w-0 flex-col overflow-hidden rounded-2xl">
      <div className="relative aspect-[3/2] overflow-hidden bg-sand-100 dark:bg-ink-800">
        <Link to={to} state={{ discount }} className="group block h-full w-full" aria-label={`View ${tour.title}`}>
          {tour.cover_url && !failed ? <img src={tour.cover_url} alt={tour.title} loading="lazy" decoding="async" onError={() => setFailed(true)} className="h-full w-full object-cover transition-transform duration-300 motion-safe:group-hover:scale-105" /> : <div className="grid h-full place-items-center"><MapPin className="h-9 w-9 opacity-50" aria-hidden /></div>}
        </Link>
        {discount && <span className="absolute left-3 top-3 rounded-lg bg-glow px-2 py-1 text-xs font-bold text-ink-950">{discount.percent}% off</span>}
        {onToggleSave && <button type="button" aria-label={saved ? 'Remove from saved tours' : 'Save tour'} aria-pressed={saved} disabled={savePending} onClick={() => onToggleSave(tour.id)} className="absolute right-3 top-3 grid h-11 w-11 place-items-center rounded-full bg-white text-ink-900 shadow-sm disabled:opacity-50"><Heart className={`h-5 w-5 ${saved ? 'fill-rose-500 text-rose-500' : ''}`} aria-hidden /></button>}
      </div>
      <div className="flex flex-1 flex-col p-4">
        <div className="flex items-center justify-between gap-2 text-sm">
          <span className="muted capitalize">{formatTourType(tour.tour_type)}</span>
          {rating && <span className="inline-flex items-center gap-1"><Star className="h-4 w-4 fill-glow text-glow" aria-hidden />{rating.toFixed(1)} <span className="muted">({tour.review_count ?? 0})</span></span>}
        </div>
        <h3 className="mt-2 line-clamp-2 min-h-[3rem] text-lg font-bold leading-6"><Link to={to} state={{ discount }} className="hover:underline">{tour.title}</Link></h3>
        {duration && <p className="muted mt-2 flex items-center gap-2 text-sm"><Clock className="h-4 w-4 shrink-0" aria-hidden />{duration}</p>}
        <div className="mt-auto pt-4">
          <div className="border-t border-sand-200 pt-3 dark:border-ink-600">
            <p className="muted text-xs">From</p>
            <p className="flex flex-wrap items-baseline gap-1"><strong className="text-xl tabular-nums">{inr(discount?.discounted ?? tour.base_price)}</strong><span className="muted text-xs">/person</span>{discount && <s className="muted text-xs">{inr(discount.original)}</s>}</p>
          </div>
          <div className="mt-3 flex items-center gap-2">
            <Link to={to} state={{ discount }} className="inline-flex min-h-11 flex-1 items-center justify-center gap-2 rounded-xl bg-glow px-3 text-sm font-bold text-ink-950 hover:brightness-95">View tour <ArrowRight className="h-4 w-4" aria-hidden /></Link>
            <details className="relative">
              <summary className="grid h-11 w-11 cursor-pointer list-none place-items-center rounded-xl border border-sand-200 dark:border-ink-600 [&::-webkit-details-marker]:hidden" aria-label="More tour actions"><MoreHorizontal className="h-5 w-5" aria-hidden /></summary>
              <div className="absolute bottom-full right-0 z-10 mb-2 w-40 rounded-xl border border-sand-200 bg-white p-1 shadow-lg dark:border-ink-600 dark:bg-ink-800">
                <button type="button" onClick={() => setQuickOpen(true)} className="block min-h-11 w-full rounded-lg px-3 text-left text-sm hover:bg-sand-100 dark:hover:bg-ink-700">Quick view</button>
                {onToggleCompare && <button type="button" aria-pressed={compared} disabled={compareDisabled && !compared} onClick={() => onToggleCompare(tour)} className="block min-h-11 w-full rounded-lg px-3 text-left text-sm disabled:opacity-50 hover:bg-sand-100 dark:hover:bg-ink-700">{compared ? 'Remove comparison' : 'Compare'}</button>}
                <button type="button" onClick={share} className="flex min-h-11 w-full items-center gap-2 rounded-lg px-3 text-left text-sm hover:bg-sand-100 dark:hover:bg-ink-700"><Share2 className="h-4 w-4" aria-hidden /> Share</button>
              </div>
            </details>
          </div>
          {notice && <p role="status" className="muted mt-2 text-xs">{notice}</p>}
        </div>
      </div>
      {quickOpen && <TourQuickView tour={tour} discount={discount} onClose={() => setQuickOpen(false)} />}
    </article>
  );
}
