import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useQuery, useQueries } from '@tanstack/react-query';
import { Compass, Search, Undo2, X } from 'lucide-react';
import { api } from '../lib/api.js';
import { useGeolocation } from '../hooks/useGeolocation.js';
import { useMediaQuery } from '../hooks/useMediaQuery.js';
import {
  CHIPS,
  DEFAULT_RADIUS,
  RADII,
  curatedToPlace,
  googleToPlace,
  radiusLabel,
  resolveSelection,
  round,
} from '../lib/discovery.js';
import { LocationControl, LocationNotice } from '../components/explore/LocationControl.jsx';
import NavigationCard from '../components/explore/NavigationCard.jsx';
import PlaceCard, { PlaceCardSkeleton } from '../components/explore/PlaceCard.jsx';
import PlaceDetail from '../components/explore/PlaceDetail.jsx';
import PlacePreview from '../components/explore/PlacePreview.jsx';
import SortFilter from '../components/explore/SortFilter.jsx';
import DraggableSheet from '../components/explore/DraggableSheet.jsx';
import { DEFAULT_FILTERS, filterPlaces, mergePlaces, sortPlaces } from '../lib/placeFilters.js';
import { shouldCommitOrigin } from '../lib/geo.js';

// The Google Maps JS loader and clusterer stay out of the main bundle: they download
// only when this page (or the tour map / admin pin manager) actually mounts a map.
const MapCanvas = lazy(() => import('../components/MapCanvas.jsx'));

// Discovery and Google directions only; tour itineraries belong on tour pages.
const MAX_LIST = 60;

const isNotConfigured = (err) => err?.code === 'GOOGLE_NOT_CONFIGURED';

function ChipButton({ active, onClick, children, color }) {
  return (
    <button
      type="button"
      aria-pressed={active}
      onClick={onClick}
      className={`chip min-h-9 shrink-0 gap-1.5 text-xs ${
        active ? 'border-ink-800 bg-ink-800 text-sand-50 dark:border-sand-300 dark:bg-sand-300 dark:text-ink-900' : ''
      }`}
    >
      {color && <span aria-hidden className="h-2 w-2 rounded-full" style={{ backgroundColor: color }} />}
      {children}
    </button>
  );
}

export default function Explore() {
  const geo = useGeolocation();
  const isDesktop = useMediaQuery('(min-width: 1024px)');

  // --- discovery state -----------------------------------------------------
  const [radius, setRadius] = useState(DEFAULT_RADIUS);
  const [chips, setChips] = useState([]); // selected chip ids; empty = everything
  const [anchor, setAnchor] = useState(null); // a place we are exploring around, or null = me
  const [selected, setSelected] = useState(null);
  const [detailPlace, setDetailPlace] = useState(null);
  const [focus, setFocus] = useState(null);
  const [sheetState, setSheetState] = useState('peek'); // mobile sheet: peek | half | full
  const [sort, setSort] = useState('nearest');
  const [filters, setFilters] = useState(DEFAULT_FILTERS);
  const [optedIn, setOptedIn] = useState(false); // asked for external places at an approximate centre

  // --- search ----------------------------------------------------------------
  const [text, setText] = useState('');
  const [term, setTerm] = useState('');
  const [searchOpen, setSearchOpen] = useState(false);

  // --- navigation (Google Routes) -------------------------------------------
  const [navDest, setNavDest] = useState(null);
  const [navMode, setNavMode] = useState('drive');

  const moveCamera = useCallback((to) => setFocus((prev) => ({ ...to, token: (prev?.token ?? 0) + 1 })), []);

  /*
   * The discovery centre. A real GPS fix, or a place the traveller chose to explore
   * around, are both "exact". Anything else is the fallback hierarchy (last known →
   * home city → Jaipur) and is labelled approximate everywhere it is shown.
   */
  const center = useMemo(() => {
    if (anchor) return { lat: anchor.lat, lng: anchor.lng, kind: 'place', label: anchor.name, approximate: false };
    if (geo.isPrecise) return { lat: geo.coords.lat, lng: geo.coords.lng, kind: 'me', label: 'your location', approximate: false };
    return { lat: geo.coords.lat, lng: geo.coords.lng, kind: 'fallback', label: geo.fallbackLabel, approximate: true };
  }, [anchor, geo.isPrecise, geo.coords.lat, geo.coords.lng, geo.fallbackLabel]);

  // Rounded to ~110 m so GPS jitter never becomes a new query key (or a new Google call).
  const cLat = round(center.lat);
  const cLng = round(center.lng);

  const googleEnabled = optedIn || geo.isPrecise || Boolean(anchor);
  const { groups, curated: curatedFilter } = useMemo(() => resolveSelection(chips), [chips]);

  /* ---------------------------------------------------------------- queries */

  const curatedQuery = useQuery({
    queryKey: ['explore', 'curated', cLat, cLng, radius],
    queryFn: ({ signal }) => api.nearby({ lat: cLat, lng: cLng, radius, limit: 100 }, signal),
    staleTime: 5 * 60_000,
  });

  // One query per category: a slow or failing category never blanks the others, each
  // is cached on its own, and switching chips only fetches the groups not seen before.
  const groupQueries = useQueries({
    queries: groups.map((g) => ({
      queryKey: ['explore', 'google', cLat, cLng, radius, g],
      queryFn: ({ signal }) => api.placesNearby({ lat: cLat, lng: cLng, radius, groups: [g] }, signal),
      enabled: googleEnabled,
      staleTime: 5 * 60_000,
      gcTime: 15 * 60_000,
      retry: (count, err) => !isNotConfigured(err) && (err?.status ?? 500) >= 500 && count < 1,
    })),
  });
  const groupErrors = groupQueries
    .map((q, i) => ({ group: groups[i], error: q.error, refetch: q.refetch }))
    .filter((x) => x.error && !isNotConfigured(x.error));
  const googleOffFromGroups = groupQueries.some((q) => isNotConfigured(q.error));
  const googlePending = googleEnabled && groupQueries.some((q) => q.isFetching);

  const searchQuery = useQuery({
    queryKey: ['explore', 'search', term.toLowerCase(), round(center.lat, 2), round(center.lng, 2)],
    queryFn: ({ signal }) => api.placesSearch({ q: term, lat: cLat, lng: cLng }, signal),
    enabled: term.length >= 2,
    staleTime: 10 * 60_000,
    retry: false,
  });

  /* ----------------------------------------------------------------- places */

  const curatedNearby = useMemo(() => (curatedQuery.data?.items ?? []).map(curatedToPlace), [curatedQuery.data]);

  // React Query's results array is not stable. Derive from current group data
  // instead of timestamps, which can collide across category changes.
  const googlePlaces = googleEnabled
    ? Array.from(new Map(groupQueries.flatMap(q => q.data?.items ?? []).map(p => [p.id, googleToPlace(p)])).values())
    : [];

  const allowed = useCallback((p) => !curatedFilter || curatedFilter.has(p.category), [curatedFilter]);

  // What the list shows: radius + filters, then the chosen sort. The map uses this same
  // array, so sorting and filtering can never disagree between list and map.
  const { listPlaces, hiddenUnrated } = useMemo(() => {
    const curated = curatedNearby.filter(allowed);
    const withDistance = mergePlaces(curated, googlePlaces).filter((p) => p.straightLineMeters != null);
    const f = filterPlaces(withDistance, { radiusMeters: radius, ...filters });
    return { listPlaces: sortPlaces(f.places, sort), hiddenUnrated: f.hiddenUnrated };
  }, [curatedNearby, googlePlaces, allowed, radius, filters, sort]);

  // The same capped, filtered result set drives both the list and markers.
  const visiblePlaces = listPlaces.slice(0, MAX_LIST);
  const mapPlaces = new Map(visiblePlaces.map(p => [p.id, p]));
  const mapPins = [...mapPlaces.values()];
  for (const extra of [selected, anchor, navDest]) {
    if (extra && !mapPins.some(p => p.id === extra.id)) mapPins.push(extra);
  }

  const searchPlaces = useMemo(() => (searchQuery.data?.items ?? []).map(googleToPlace), [searchQuery.data]);
  const localMatches = useMemo(() => {
    const needle = text.trim().toLowerCase();
    if (needle.length < 2) return [];
    return [...mapPlaces.values()].filter((p) => p.name?.toLowerCase().includes(needle)).slice(0, 5);
  }, [text, mapPlaces]);

  /* -------------------------------------------------------------- distances */

  // Display / deep-link origin: the freshest precise fix, else the labelled fallback.
  const navOrigin = useMemo(
    () => ({
      lat: geo.coords.lat,
      lng: geo.coords.lng,
      accuracy: geo.accuracy,
      approximate: !geo.isPrecise,
      label: geo.fallbackLabel,
    }),
    [geo.coords.lat, geo.coords.lng, geo.accuracy, geo.isPrecise, geo.fallbackLabel]
  );

  // Route origin: committed, not live. A route is recomputed only on start, mode change,
  // first precise fix, or after moving > 150 m and >= 20 s — never per GPS tick.
  const [committed, setCommitted] = useState(null);
  useEffect(() => {
    if (!navDest) {
      setCommitted(null);
      return;
    }
    if (geo.precise && shouldCommitOrigin(committed, geo.precise)) setCommitted(geo.precise);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [navDest, geo.precise]);
  const routeOrigin = committed ?? { lat: geo.coords.lat, lng: geo.coords.lng };

  const navRoute = useQuery({
    queryKey: [
      'explore',
      'route',
      navMode,
      round(routeOrigin.lat, 4),
      round(routeOrigin.lng, 4),
      navDest && round(navDest.lat, 5),
      navDest && round(navDest.lng, 5),
    ],
    queryFn: ({ signal }) =>
      api.googleRoute(
        { from: { lat: routeOrigin.lat, lng: routeOrigin.lng }, to: { lat: navDest.lat, lng: navDest.lng }, mode: navMode },
        signal
      ),
    enabled: Boolean(navDest) && geo.isPrecise,
    staleTime: 10 * 60_000,
    retry: false,
  });

  const travelById = useMemo(() => {
    const map = new Map();
    if (navDest && navRoute.data?.provider === 'google' && navRoute.data.mode === navMode) map.set(navDest.id, navRoute.data);
    return map;
  }, [navDest, navRoute.data, navMode]);

  /* ---------------------------------------------------------------- actions */

  const goToMyLocation = useCallback(async () => {
    const fix = geo.isPrecise ? geo.precise : await geo.request();
    if (!fix) return; // the reason is in geo.state and shown to the traveller
    setAnchor(null);
    moveCamera({ lat: fix.lat, lng: fix.lng, fitRadius: radius });
  }, [geo.isPrecise, geo.precise, geo.request, moveCamera, radius]);

  const refreshLocation = useCallback(async () => {
    const fix = await geo.request({ fresh: true, highAccuracy: true });
    if (fix && !anchor) moveCamera({ lat: fix.lat, lng: fix.lng, fitRadius: radius });
  }, [geo.request, anchor, moveCamera, radius]);

  const changeRadius = (next) => {
    setRadius(next);
    moveCamera({ lat: center.lat, lng: center.lng, fitRadius: next });
  };

  const toggleChip = (id) => { setChips(prev => prev.includes(id) ? [] : [id]); setSelected(null); };
  const clearCategory = () => { setChips([]); setSelected(null); };

  const selectPlace = useCallback(
    (place) => {
      setSelected(place);
      setSearchOpen(false);
      if (!isDesktop) setSheetState('peek'); // get the list out of the way of the map
      moveCamera({ lat: place.lat, lng: place.lng, zoom: 15 });
    },
    [isDesktop, moveCamera]
  );

  const exploreAround = useCallback(
    (place) => {
      setAnchor(place);
      setSelected(place);
      setDetailPlace(null);
      setSearchOpen(false);
        moveCamera({ lat: place.lat, lng: place.lng, fitRadius: radius });
    },
    [moveCamera, radius]
  );

  const backToMe = useCallback(() => {
    setAnchor(null);
    setSelected(null);
    moveCamera({ lat: geo.coords.lat, lng: geo.coords.lng, fitRadius: radius });
  }, [geo.coords.lat, geo.coords.lng, moveCamera, radius]);

  const startDirections = useCallback((place) => {
    setNavDest(place);
    setSelected(place);
    setDetailPlace(null);
    setSearchOpen(false);
    setSheetState('peek');
    moveCamera({ lat: place.lat, lng: place.lng, zoom: 14 });
  }, [moveCamera]);

  const resetNavigation = useCallback(() => {
    setNavDest(null);
    setSelected(null);
  }, []);

  const placeIndex = mapPlaces;
  const onPinSelect = useCallback(
    (picked) => {
      const place = placeIndex.get(String(picked.id)) ?? [selected, anchor, navDest].find(p => p?.id === String(picked.id));
      if (place) {
        setSelected(place);
        setSearchOpen(false);
        if (!isDesktop) setSheetState('peek');
        requestAnimationFrame(() =>
          document.querySelector(`[data-place-id="${CSS.escape(String(place.id))}"]`)?.scrollIntoView({ block: 'nearest', behavior: 'smooth' })
        );
      }
    },
    [placeIndex, isDesktop, selected, anchor, navDest]
  );

  const submitSearch = (event) => {
    event.preventDefault();
    const next = text.trim();
    if (next.length < 2) return;
    setTerm(next);
    setSearchOpen(true);
  };

  const clearSearch = () => {
    setText('');
    setTerm('');
    setSearchOpen(false);
  };

  // A different fallback arriving after sign-in (last known position / home city)
  // moves the camera there — but never once a real fix or an anchor is in charge.
  const fallbackKey = `${geo.coords.lat},${geo.coords.lng}`;
  const firstFallback = useRef(true);
  useEffect(() => {
    if (firstFallback.current) {
      firstFallback.current = false;
      return;
    }
    if (!geo.isPrecise && !anchor) moveCamera({ lat: geo.coords.lat, lng: geo.coords.lng, fitRadius: radius });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [fallbackKey]);

  // The camera the map is built with. Held constant so props can never rebuild it.
  const [initialView] = useState(() => ({ latitude: geo.coords.lat, longitude: geo.coords.lng, zoom: 12.5 }));

  const drawnRoute = navRoute.data?.geometry ?? null;

  /* ------------------------------------------------------------------ status */

  const loadingList = listPlaces.length === 0 && (curatedQuery.isPending || googlePending);
  const googleOff = googleOffFromGroups || isNotConfigured(searchQuery.error);
  const aroundLabel = anchor ? anchor.name : geo.isPrecise ? 'you' : `${geo.fallbackLabel} (approximate)`;

  /* ------------------------------------------------------------------- panel */

  const panel = (
    <div className="space-y-3 p-3 sm:p-4" aria-label="Discovery panel">
      {isDesktop && (
        <div>
          <h2 className="text-lg font-bold tracking-tight">{anchor ? anchor.name : geo.isPrecise ? 'Near you' : geo.fallbackLabel}</h2>
          <p className="muted text-xs" role="status">{loadingList ? 'Finding places…' : `${Math.min(listPlaces.length, MAX_LIST)} places · ${radiusLabel(radius)} radius${center.approximate ? ' · Approximate area' : ''}`}</p>
        </div>
      )}

      {anchor ? (
        <button type="button" className="btn-ghost min-h-11 w-full text-sm" onClick={backToMe}><Undo2 className="h-4 w-4" aria-hidden /> Back to {geo.isPrecise ? 'my location' : geo.fallbackLabel}</button>
      ) : <LocationNotice geo={geo} />}

      <div className="flex items-center gap-2">
        <label className="min-w-0 flex-1"><span className="sr-only">Search radius</span><select className="field" value={radius} onChange={e => changeRadius(Number(e.target.value))}>{RADII.map(r => <option key={r} value={r}>Within {radiusLabel(r)}</option>)}</select></label>
        {!googleEnabled && <button type="button" className="btn-ghost shrink-0" onClick={() => setOptedIn(true)}><Compass className="h-4 w-4" aria-hidden /> More places</button>}
      </div>
      <div role="group" aria-label="Categories" className="flex flex-wrap gap-1.5">
        <ChipButton active={chips.length === 0} onClick={clearCategory}>All</ChipButton>
        {CHIPS.map(c => <ChipButton key={c.id} active={chips.includes(c.id)} onClick={() => toggleChip(c.id)}>{c.label}</ChipButton>)}
      </div>

      {googleOff && (
        <p className="notice-error" role="status">
          Google Places isn&apos;t configured on this server, so only TourMate picks are shown.
        </p>
      )}
      {groupErrors.length > 0 && <p className="notice-error text-xs" role="alert">Some nearby places are unavailable. <button type="button" className="font-semibold underline" onClick={() => groupErrors.forEach(g => g.refetch())}>Retry</button></p>}
      {curatedQuery.isError && (
        <p className="notice-error" role="alert">
          Couldn&apos;t load TourMate picks.{' '}
          <button type="button" className="font-semibold underline" onClick={() => curatedQuery.refetch()}>
            Try again
          </button>
        </p>
      )}

      <SortFilter sort={sort} onSort={setSort} filters={filters} onFilters={setFilters} hiddenUnrated={hiddenUnrated} />

      <ul className="space-y-2" aria-busy={loadingList}>
        {loadingList && Array.from({ length: 4 }, (_, i) => <PlaceCardSkeleton key={i} />)}
        {!loadingList &&
          visiblePlaces.map((place) => (
            <PlaceCard
              key={place.id}
              place={place}
              travel={travelById.get(place.id)}
              mode={navMode}
              selected={selected?.id === place.id}
              onSelect={selectPlace}
              onDetails={setDetailPlace}
              onDirections={startDirections}
            />
          ))}
      </ul>

      {!loadingList && listPlaces.length === 0 && !curatedQuery.isError && groupErrors.length === 0 && (
        <div className="rounded-2xl bg-sand-100 p-4 text-center text-sm dark:bg-ink-800">
          <p className="font-semibold">No matching places</p>
          <p className="faint mt-1 text-xs">Try a wider radius, fewer filters or another category.</p>
          {radius < RADII[RADII.length - 1] && (
            <button
              type="button"
              className="btn-ghost mt-3 min-h-9 text-xs"
              onClick={() => changeRadius(RADII[RADII.indexOf(radius) + 1])}
            >
              Search {radiusLabel(RADII[RADII.indexOf(radius) + 1])}
            </button>
          )}
        </div>
      )}

      {googleEnabled && !googleOff && <p className="faint text-center text-[10px]">External places and photos from Google Maps.</p>}
    </div>
  );

  /* ------------------------------------------------------------------ render */

  const floatingBottom = isDesktop ? 'bottom-3' : 'bottom-[7rem]';
  const showFloating = isDesktop || sheetState === 'peek';

  return (
    <div className="min-w-0 pb-20 md:pb-0">
      <div className="space-y-3">
        <header className="flex items-center justify-between gap-2 px-1">
          <h1 className="text-xl font-bold tracking-tight sm:text-2xl">Explore places</h1>
          <span className="muted truncate text-xs sm:text-sm">{aroundLabel}</span>
        </header>
        <div className="relative flex h-[calc(100dvh-12rem)] min-h-[26rem] overflow-hidden rounded-2xl border border-sand-200 bg-white dark:border-ink-600 dark:bg-ink-900 md:h-[calc(100dvh-8rem)] lg:min-h-[32rem]">
          {isDesktop && (
            <aside className="w-[clamp(320px,30vw,400px)] shrink-0 overflow-y-auto overscroll-contain border-r border-sand-200 dark:border-ink-600">{panel}</aside>
          )}

          <div className="relative min-w-0 flex-1">
            <div className="absolute inset-0">
              <Suspense fallback={<div className="h-full w-full animate-pulse bg-sand-100 dark:bg-ink-800" />}>
                <MapCanvas
                  className="h-full w-full"
                  pins={mapPins}
                  selectedId={selected?.id ?? null}
                  userLocation={geo.precise}
                  discovery={{ lat: center.lat, lng: center.lng, radius }}
                  focus={focus}
                  route={drawnRoute}
                  fitRoute={Boolean(drawnRoute)}
                  initialView={initialView}
                  onPinSelect={onPinSelect}
                  popup={false}
                  gestureHandling="greedy"
                />
              </Suspense>
            </div>

            {/* Floating controls. The wrapper ignores the pointer so the map stays draggable. */}
            <div className="pointer-events-none absolute inset-0 z-10">
              <div className="pointer-events-auto absolute left-3 right-16 top-3 max-w-md">
                <form onSubmit={submitSearch} role="search" className="relative">
                  <label htmlFor="explore-search" className="sr-only">
                    Search places
                  </label>
                  <Search className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-sand-500" aria-hidden />
                  <input
                    id="explore-search"
                    type="search"
                    maxLength={100}
                    value={text}
                    onChange={(e) => {
                      setText(e.target.value);
                      setSearchOpen(true);
                    }}
                    onFocus={() => setSearchOpen(true)}
                    onKeyDown={(e) => {
                      if (e.key === 'Escape') setSearchOpen(false);
                    }}
                    placeholder="Search a city or place"
                    autoComplete="off"
                    enterKeyHint="search"
                    className="field h-12 w-full rounded-full border-0 pl-10 pr-[4.75rem] shadow-lg [&::-webkit-search-cancel-button]:appearance-none"
                  />
                  {text && (
                    <button
                      type="button"
                      onClick={clearSearch}
                      aria-label="Clear search"
                      className="absolute right-11 top-1/2 grid h-8 w-8 -translate-y-1/2 place-items-center rounded-full hover:bg-sand-100 dark:hover:bg-ink-700"
                    >
                      <X className="h-4 w-4" aria-hidden />
                    </button>
                  )}
                  <button type="submit" aria-label="Search places" className="absolute right-1 top-1/2 grid h-10 w-10 -translate-y-1/2 place-items-center rounded-full bg-glow text-ink-950"><Search className="h-4 w-4" aria-hidden /></button>
                </form>

                {searchOpen && text.trim().length >= 2 && (
                  <div className="mt-2 max-h-[60vh] overflow-y-auto rounded-2xl border border-sand-200 bg-white p-1.5 shadow-xl dark:border-ink-600 dark:bg-ink-900">
                    {localMatches.length > 0 && (
                      <ul aria-label="Places on the map">
                        {localMatches.map((p) => (
                          <li key={p.id}>
                            <button
                              type="button"
                              onClick={() => selectPlace(p)}
                              className="flex w-full flex-col rounded-xl px-3 py-2 text-left hover:bg-sand-100 dark:hover:bg-ink-800"
                            >
                              <span className="text-sm font-semibold">{p.name}</span>
                              <span className="faint text-xs">{p.source === 'tourmate' ? 'TourMate pick' : 'Google Places'} · {p.label}</span>
                            </button>
                          </li>
                        ))}
                      </ul>
                    )}

                    {term === text.trim() && term.length >= 2 ? (
                      searchQuery.isFetching ? (
                        <p className="faint animate-pulse px-3 py-2 text-xs">Searching…</p>
                      ) : searchQuery.isError ? (
                        <p className="px-3 py-2 text-xs text-red-700 dark:text-red-300">
                          {isNotConfigured(searchQuery.error)
                            ? 'Place search isn’t configured on this server.'
                            : 'Search failed. Try again.'}
                        </p>
                      ) : searchPlaces.length > 0 ? (
                        <ul aria-label="Search results from Google Places">
                          {searchPlaces.map((p) => (
                            <li key={p.id}>
                              <button
                                type="button"
                                onClick={() => selectPlace(p)}
                                className="flex w-full flex-col rounded-xl px-3 py-2 text-left hover:bg-sand-100 dark:hover:bg-ink-800"
                              >
                                <span className="text-sm font-semibold">{p.name}</span>
                                <span className="faint truncate text-xs">{p.address ?? 'Google Places'}</span>
                              </button>
                            </li>
                          ))}
                        </ul>
                      ) : (
                        localMatches.length === 0 && <p className="faint px-3 py-2 text-xs">No places found for “{term}”.</p>
                      )
                    ) : (
                      <p className="faint px-3 py-2 text-xs">Search Google Maps</p>
                    )}
                  </div>
                )}
              </div>

              <div className="pointer-events-auto absolute right-3 top-3">
                <LocationControl geo={geo} onUse={goToMyLocation} onRefresh={refreshLocation} />
              </div>


              {showFloating && (navDest || selected) && (
                <div
                  className={`pointer-events-auto absolute left-3 ${floatingBottom} flex max-h-[52%] w-[min(22rem,calc(100%-1.5rem))] flex-col gap-2 overflow-y-auto`}
                >
                  {navDest && (
                    <NavigationCard
                      destination={navDest}
                      origin={navOrigin}
                      mode={navMode}
                      onMode={setNavMode}
                      route={navRoute.data}
                      pending={navRoute.isFetching && geo.isPrecise}
                      error={navRoute.isError ? navRoute.error : null}
                      onReset={resetNavigation}
                      onUseLocation={goToMyLocation}
                      tracking={geo.tracking}
                      onToggleTracking={geo.tracking ? geo.stopTracking : geo.startTracking}
                      locating={geo.state === 'locating'}
                      denied={geo.permission === 'denied' || geo.state === 'denied'}
                    />
                  )}
                  {selected && selected.id !== navDest?.id && (
                    <PlacePreview
                      place={selected}
                      travel={travelById.get(selected.id)}
                      mode={navMode}
                      onClose={() => setSelected(null)}
                      onDetails={setDetailPlace}
                      onDirections={startDirections}
                      onExploreNearby={exploreAround}
                    />
                  )}
                </div>
              )}
            </div>

            {/* Phone: the discovery panel is a bottom sheet over the map. */}
            {!isDesktop && (
              <DraggableSheet
                state={sheetState}
                onState={setSheetState}
                title={anchor ? `Around ${anchor.name}` : geo.isPrecise ? 'Around you' : `Around ${geo.fallbackLabel}`}
                subtitle={loadingList ? 'Finding places…' : `${visiblePlaces.length} places · ${radiusLabel(radius)}${center.approximate ? ' · Approx.' : ''}`}
                peekContent={
                  <div className="flex gap-1.5 overflow-x-auto px-4 pb-3 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
                    <ChipButton active={chips.length === 0} onClick={clearCategory}>All</ChipButton>
                    {CHIPS.map((c) => (
                      <ChipButton key={c.id} active={chips.includes(c.id)} color={c.color} onClick={() => toggleChip(c.id)}>
                        {c.label}
                      </ChipButton>
                    ))}
                  </div>
                }
              >
                {panel}
              </DraggableSheet>
            )}
          </div>
        </div>

      </div>

      <PlaceDetail
        place={detailPlace}
        travel={detailPlace ? travelById.get(detailPlace.id) : undefined}
        mode={navMode}
        origin={navOrigin}
        onClose={() => setDetailPlace(null)}
        onDirections={startDirections}
        onExploreNearby={exploreAround}
      />
    </div>
  );
}
