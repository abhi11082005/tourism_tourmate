import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { ArrowRight, MapPin, Search, Sparkles, X } from 'lucide-react';
import { api } from '../../lib/api.js';

export default function HomeHero({ query, onQueryChange, onSearch, tour }) {
  const [term, setTerm] = useState('');
  const [focused, setFocused] = useState(false);
  const [failedImage, setFailedImage] = useState('');
  useEffect(() => {
    const timer = setTimeout(() => setTerm(query.trim()), 250);
    return () => clearTimeout(timer);
  }, [query]);
  const suggestions = useQuery({
    queryKey: ['tour-suggestions', term],
    queryFn: ({ signal }) => api.suggestTours(term, signal),
    enabled: focused && term.length >= 2 && term.length <= 60,
    staleTime: 60_000,
  });
  const items = term === query.trim() ? suggestions.data?.items ?? [] : [];
  const show = focused && items.length > 0;
  return (
    <section className="relative isolate rounded-3xl bg-ink-800 text-white">
      <div className="absolute inset-0 -z-10 overflow-hidden rounded-3xl bg-ink-800" aria-hidden>
        {tour?.cover_url && failedImage !== tour.cover_url && <img src={tour.cover_url} alt="" fetchPriority="high" decoding="async" onError={() => setFailedImage(tour.cover_url)} className="h-full w-full object-cover object-center" />}
        <div className="absolute inset-0 bg-gradient-to-r from-black/85 via-black/60 to-black/20" />
        <div className="absolute inset-0 bg-gradient-to-t from-black/35 to-transparent" />
      </div>
      <div className="flex min-h-[360px] flex-col justify-center px-5 py-10 sm:min-h-[420px] sm:px-10 lg:px-14">
        <h1 className="max-w-xl text-4xl font-bold leading-tight tracking-tight sm:text-5xl lg:text-6xl">Where to next?</h1>
        <p className="mt-3 max-w-md text-base text-white/90 sm:text-lg">Discover and book small-group tours across India.</p>
        <div className="relative z-10 mt-7 max-w-xl">
          <form role="search" onSubmit={e => { e.preventDefault(); setFocused(false); onSearch(); }} className="flex min-w-0 items-center gap-2 rounded-2xl bg-white p-2 text-ink-900 shadow-lg" onBlur={e => { if (!e.currentTarget.parentElement.contains(e.relatedTarget)) setFocused(false); }}>
            <MapPin className="ml-2 h-5 w-5 shrink-0 text-ink-600" aria-hidden />
            <label htmlFor="tour-search" className="sr-only">Search destinations and tours</label>
            <input id="tour-search" value={query} maxLength={80} onChange={e => { onQueryChange(e.target.value); setFocused(true); }} onFocus={() => setFocused(true)} onKeyDown={e => { if (e.key === 'Escape') setFocused(false); }} className="min-w-0 flex-1 bg-transparent py-2 text-sm text-ink-900 placeholder:text-ink-500 sm:text-base" placeholder="Search destinations" autoComplete="off" />
            {query && <button type="button" aria-label="Clear search" className="grid h-11 w-8 shrink-0 place-items-center" onClick={() => onQueryChange('')}><X className="h-4 w-4" aria-hidden /></button>}
            <button type="submit" className="inline-flex min-h-11 shrink-0 items-center justify-center gap-2 rounded-xl bg-glow px-3 font-semibold text-ink-950 sm:px-5"><Search className="h-5 w-5" aria-hidden /><span className="hidden sm:inline">Search</span><span className="sr-only sm:hidden">Search</span></button>
          </form>
          {show && <ul aria-label="Suggested tours" className="absolute inset-x-0 top-full mt-2 overflow-hidden rounded-xl border border-sand-200 bg-white p-1 text-ink-900 shadow-xl" onBlur={e => { if (!e.currentTarget.parentElement.contains(e.relatedTarget)) setFocused(false); }}>
            {items.map(item => <li key={item.id}><Link to={`/tours/${item.slug}`} onClick={() => setFocused(false)} className="flex min-h-11 items-center gap-3 rounded-lg px-3 text-sm hover:bg-sand-100"><MapPin className="h-4 w-4 shrink-0" aria-hidden /><span className="flex-1">{item.title}</span><ArrowRight className="h-4 w-4 shrink-0" aria-hidden /></Link></li>)}
          </ul>}
        </div>
        <div className="mt-5 flex flex-wrap gap-2">
          <button type="button" onClick={() => window.dispatchEvent(new CustomEvent('tourmate:open-assistant'))} className="inline-flex min-h-11 items-center gap-2 rounded-xl border border-white/50 bg-black/20 px-4 text-sm font-semibold hover:bg-black/50"><Sparkles className="h-4 w-4" aria-hidden /> Ask TourMate</button>
          <Link to="/explore" className="inline-flex min-h-11 items-center gap-2 rounded-xl border border-white/50 bg-black/20 px-4 text-sm font-semibold hover:bg-black/50">Explore map <ArrowRight className="h-4 w-4" aria-hidden /></Link>
        </div>
      </div>
      {tour?.cover_url && failedImage !== tour.cover_url && <Link to={`/tours/${tour.slug}`} className="absolute bottom-3 right-4 hidden max-w-[35%] truncate rounded-lg bg-black/55 px-3 py-2 text-xs text-white hover:underline md:block">{tour.title} ↗</Link>}
    </section>
  );
}
