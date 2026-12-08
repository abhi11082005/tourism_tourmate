import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { ArrowRight, Heart, Search, Trash2 } from 'lucide-react';
import CatalogueCard from '../components/home/CatalogueCard.jsx';
import TourCardSkeleton from '../components/TourCardSkeleton.jsx';
import { useWishlist } from '../hooks/useWishlist.js';
import { useActiveCampaign } from '../hooks/useActiveCampaign.js';

export default function Wishlist() {
  const wishlist = useWishlist();
  const { discountFor } = useActiveCampaign();
  const [search, setSearch] = useState('');
  const [sort, setSort] = useState('recent');
  const [removed, setRemoved] = useState(null);
  const items = wishlist.items;
  const visible = useMemo(() => {
    const term = search.trim().toLowerCase();
    const result = items.filter(t => !term || (t.title ?? '').toLowerCase().includes(term));
    const price = t => discountFor(t.base_price)?.discounted ?? Number(t.base_price);
    return [...result].sort((a,b) => {
      if (sort === 'price_asc') return price(a) - price(b);
      if (sort === 'price_desc') return price(b) - price(a);
      if (sort === 'duration') return Number(a.duration_days ?? Infinity) - Number(b.duration_days ?? Infinity);
      return new Date(b.saved_at ?? 0) - new Date(a.saved_at ?? 0);
    });
  }, [items, search, sort, discountFor]);

  const remove = async (tourId) => {
    const tour = items.find(t => t.id === tourId);
    if (!tour) return;
    if (await wishlist.setSaved(tourId, false)) setRemoved(tour);
  };
  const undo = async () => {
    if (removed && await wishlist.setSaved(removed.id, true)) setRemoved(null);
  };

  return (
    <div className="min-w-0 space-y-5">
      <header className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold tracking-tight sm:text-3xl">Saved tours</h1>
          {wishlist.list.isSuccess && <p className="muted mt-1 text-sm" role="status">{items.length} saved {items.length === 1 ? 'tour' : 'tours'}</p>}
        </div>
        <Link to="/" className="btn-ghost">Browse tours <ArrowRight className="h-4 w-4" aria-hidden /></Link>
      </header>
      {wishlist.notice && <p className="notice-error" role="alert">{wishlist.notice}</p>}
      {removed && <div className="card flex flex-wrap items-center justify-between gap-2 p-3 text-sm" role="status">
        <span>Removed from saved tours.</span>
        <div className="flex gap-3">
          {removed.is_published !== false && <button type="button" className="min-h-11 font-semibold underline" disabled={Boolean(wishlist.pendingId)} onClick={undo}>Undo</button>}
          <button type="button" className="min-h-11 px-2 muted" onClick={() => setRemoved(null)}>Dismiss</button>
        </div>
      </div>}
      {wishlist.list.isPending ? (
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-3" aria-busy="true">
          <span className="sr-only">Loading saved tours</span>
          {[0,1,2].map(i => <TourCardSkeleton key={i} />)}
        </div>
      ) : wishlist.list.isError && !wishlist.list.data ? (
        <div className="card p-6 text-center" role="alert">
          <p className="font-semibold">Could not load saved tours.</p>
          <button type="button" className="btn-primary mt-3" onClick={() => wishlist.list.refetch()}>Try again</button>
        </div>
      ) : items.length === 0 ? (
        <div className="card flex min-h-[260px] flex-col items-center justify-center gap-3 p-6 text-center">
          <span className="grid h-16 w-16 place-items-center rounded-full bg-glow/10 text-glow"><Heart className="h-7 w-7" aria-hidden /></span>
          <h2 className="text-xl font-semibold">No saved tours yet</h2>
          <p className="muted text-sm">Save tours you like to find them here.</p>
          <Link to="/" className="btn-primary">Explore tours <ArrowRight className="h-4 w-4" aria-hidden /></Link>
        </div>
      ) : (
        <>
          <div className="flex flex-wrap items-center gap-3">
            <label className="relative min-w-[180px] flex-1">
              <span className="sr-only">Search saved tours</span>
              <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2" aria-hidden />
              <input className="field w-full pl-9" type="search" placeholder="Search saved tours" value={search} onChange={e => setSearch(e.target.value)} />
            </label>
            <label className="w-full sm:w-auto">
              <span className="sr-only">Sort saved tours</span>
              <select className="field" value={sort} onChange={e => setSort(e.target.value)}>
                <option value="recent">Recently saved</option>
                <option value="price_asc">Price: low to high</option>
                <option value="price_desc">Price: high to low</option>
                <option value="duration">Shortest duration</option>
              </select>
            </label>
          </div>
          {visible.length === 0 ? <div className="card p-6 text-center"><p>No matching saved tours.</p><button type="button" className="btn-ghost mt-3" onClick={() => setSearch('')}>Clear search</button></div> :
            <ul className="grid grid-cols-1 items-stretch gap-4 sm:grid-cols-2 xl:grid-cols-3">
              {visible.map(tour => <li key={tour.id} className="min-w-0">
                {tour.is_published === false ? (
                  <article className="card flex h-full flex-col gap-3 p-4">
                    <h2 className="font-semibold">{tour.title}</h2>
                    <p className="muted text-sm">This tour is no longer available.</p>
                    <button type="button" className="btn-ghost mt-auto" disabled={Boolean(wishlist.pendingId)} onClick={() => remove(tour.id)}><Trash2 className="h-4 w-4" aria-hidden /> Remove</button>
                  </article>
                ) : <CatalogueCard tour={tour} discount={discountFor(tour.base_price)} saved savePending={Boolean(wishlist.pendingId)} onToggleSave={remove} />}
              </li>)}
            </ul>}
        </>
      )}
    </div>
  );
}
