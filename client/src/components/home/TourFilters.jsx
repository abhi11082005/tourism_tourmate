import { LayoutGrid, Mountain, Sun, Landmark, Trees, Utensils, Moon, SlidersHorizontal } from 'lucide-react';
const categories = [
  ['', 'All tours', LayoutGrid], ['ADVENTURE', 'Adventure', Mountain],
  ['SPIRITUAL', 'Spiritual', Sun], ['HERITAGE', 'Heritage', Landmark],
  ['NATURE', 'Nature', Trees], ['CULINARY', 'Culinary', Utensils], ['NIGHTLIFE', 'Nightlife', Moon],
];
export default function TourFilters({ tourType, onType, maxPrice, onPrice, maxDays, onDays, sort, onSort, sorts, count, busy, onClear }) {
  return (
    <div className="mt-5 space-y-4">
      <div role="group" aria-label="Tour categories" className="flex gap-2 overflow-x-auto pb-2">
        {categories.map(([value, label, Icon]) => <button key={value} data-snow type="button" aria-pressed={tourType === value} onClick={() => onType(value)} className={`flex min-w-[82px] shrink-0 flex-col items-center gap-2 rounded-xl border px-3 py-3 text-xs font-medium transition-colors sm:min-w-[100px] ${tourType === value ? 'border-glow bg-glow/10' : 'border-transparent hover:bg-sand-100 dark:hover:bg-ink-800'}`}><Icon className={`h-6 w-6 ${tourType === value ? 'text-glow' : ''}`} aria-hidden />{label}</button>)}
      </div>
      <div data-snow="floor" className="flex flex-wrap items-center gap-2 border-t border-sand-200 pt-4 dark:border-ink-600">
        <SlidersHorizontal className="mr-1 hidden h-5 w-5 sm:block" aria-hidden />
        <label className="min-w-[130px] flex-1 sm:flex-none"><span className="sr-only">Maximum base price</span><select className="field" value={maxPrice} onChange={e => onPrice(e.target.value)}><option value="">Any budget</option><option value="5000">Under ₹5,000</option><option value="10000">Up to ₹10,000</option><option value="15000">Up to ₹15,000</option><option value="20000">Up to ₹20,000</option></select></label>
        <label className="min-w-[120px] flex-1 sm:flex-none"><span className="sr-only">Maximum duration</span><select className="field" value={maxDays} onChange={e => onDays(e.target.value)}><option value="">Any duration</option><option value="3">Up to 3 days</option><option value="5">Up to 5 days</option><option value="7">Up to 7 days</option></select></label>
        <label className="min-w-[120px] flex-1 sm:ml-auto sm:flex-none"><span className="sr-only">Sort tours</span><select className="field" value={sort} onChange={e => onSort(e.target.value)}>{sorts.map(([value,label]) => <option key={value} value={value}>{label}</option>)}</select></label>
        {(tourType || maxPrice || maxDays || sort !== 'popular') && <button type="button" onClick={onClear} className="min-h-11 px-2 text-sm font-semibold underline">Clear</button>}
      </div>
      <p className="muted text-sm" role="status">{busy ? 'Updating tours…' : count == null ? '' : `${count} ${count === 1 ? 'tour' : 'tours'}`}</p>
    </div>
  );
}
