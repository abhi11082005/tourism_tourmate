/*
 * Discovery tools: "find me something". Read-only wrappers over the existing
 * tours and attractions services. Guest-safe: only published tours are visible.
 */

const card = (t) => ({
  id: t.id,
  title: t.title,
  slug: t.slug,
  tourType: t.tour_type,
  basePrice: t.base_price,
  days: t.duration_days,
  nights: t.duration_nights,
  rating: t.avg_rating ?? null,
  reviews: t.review_count ?? 0,
  teaser: t.teaser,
});

export function discoveryTools(deps) {
  return [
    {
      // Information only: current published overview + catalogue cards, no booking call.
      name: 'tour_overview', group: 'discovery',
      async run(ctx, { term } = {}) {
        let rows = [];
        let verifiedTour = false;
        if (ctx.tourId) {
          const row = await deps.db.queryOne(
            `SELECT id, title, slug, tour_type, base_price, duration_days, duration_nights, overview
               FROM tours WHERE id = $1 AND is_published`,
            [ctx.tourId]
          );
          if (row) { rows = [row]; verifiedTour = true; }
        } else if (term) {
          const found = await deps.tours.listTours({ q: term, limit: 5 });
          rows = found.items;
          if (found.total === 1 && rows.length === 1) {
            const current = await deps.db.queryOne(
              `SELECT id, title, slug, tour_type, base_price, duration_days, duration_nights, overview
                 FROM tours WHERE id = $1 AND is_published`, [rows[0].id]);
            rows = current ? [current] : [];
            verifiedTour = Boolean(current);
          }
        } else {
          return { data: { needsTour: true } };
        }
        const tours = rows.map(card);
        const overviews = rows.slice(0, 3).map(t => ({
          title: t.title,
          text: typeof t.overview === 'string' ? t.overview : (typeof t.teaser === 'string' ? t.teaser : ''),
        }));
        return {
          data: { overviewRequest: true, tours, overviews,
            ...(!verifiedTour || !rows.length ? { chooseTour: true } : {}),
            ...(verifiedTour && rows[0]?.id && /^[a-z0-9]+(?:-[a-z0-9]+)*$/i.test(rows[0].slug ?? '')
              ? { resolvedTour: { tourId: rows[0].id, title: rows[0].title, slug: rows[0].slug } } : {}),
            ...(term && !rows.length ? { noMatchForTerm: term } : {}) },
          ui: tours.length ? [{ type: 'tour_cards', tours }] : [],
        };
      },
    },
    {
      name: 'compare_tours', group: 'discovery',
      async run(_ctx, { terms = [] } = {}) {
        if (terms.length > 3) return { data: { comparison: true, tooManyComparisonTerms: true, chooseTour: true, tours: [] } };
        if (terms.length < 2) return { data: { comparison: true, needsComparisonTerms: true, chooseTour: true, tours: [] } };
        const groups = await Promise.all(terms.map(async term => ({ term, ...(await deps.tours.listTours({ q: term, limit: 3 })) })));
        const tours = [...new Map(groups.flatMap(g => g.items.map(t => [t.id, card(t)]))).values()];
        const missingTerms = groups.filter(g => g.term && !g.items.length).map(g => g.term);
        const ambiguousTerms = groups.filter(g => g.items.length > 1 || g.total > 1).map(g => g.term);
        const sameTour = !missingTerms.length && !ambiguousTerms.length && tours.length < groups.length;
        return { data: { comparison: true, tours, missingTerms, ambiguousTerms, sameTour,
            ...(ambiguousTerms.length || sameTour ? { chooseTour: true } : {}) },
          sources: [{ kind: 'tours', ref: 'comparison' }],
          ui: tours.length ? [{ type: 'tour_cards', tours }] : [] };
      },
    },
    {
      name: 'search_tours',
      group: 'discovery',
      async run(_ctx, { term, maxPrice, maxDays, sort = 'popular', forBooking = false, allowSuggestions = false } = {}) {
        let { items, total } = await deps.tours.listTours({
          q: term || undefined,
          maxPrice: maxPrice ?? undefined,
          maxDays: maxDays ?? undefined,
          sort,
          limit: 5,
        });

        // A clear, unconstrained discovery question may show alternatives only
        // when the answer explicitly states that the original term did not match.
        // Never drop price/day constraints or show arbitrary suggestions for
        // unrelated/unsupported messages or a booking target.
        const noMatchForTerm = !items.length && term ? term : null;
        if (noMatchForTerm && allowSuggestions && !forBooking && maxPrice == null && maxDays == null) {
          ({ items, total } = await deps.tours.listTours({ sort: 'popular', limit: 5 }));
        }

        const tours = items.map(card);
        return {
          data: {
            total,
            tours,
            ...(noMatchForTerm ? { noMatchForTerm } : {}),
            // Wants to book / check seats but has not said which tour.
            ...(forBooking ? { chooseTour: true } : {}),
          },
          sources: [{ kind: 'tours' }],
          ui: tours.length ? [{ type: 'tour_cards', tours }] : [],
        };
      },
    },
    {
      name: 'cheapest_tours',
      group: 'discovery',
      async run(_ctx, { term, maxPrice, maxDays } = {}) {
        const { items } = await deps.tours.listTours({
          q: term || undefined,
          maxPrice: maxPrice ?? undefined,
          maxDays: maxDays ?? undefined,
          sort: 'price_asc',
          limit: 5,
        });
        const tours = items.map(card);
        return {
          data: { tours, ...(!items.length && term ? { noMatchForTerm: term } : {}) },
          sources: [{ kind: 'tours', ref: 'cheapest' }],
          ui: tours.length ? [{ type: 'tour_cards', tours }] : [],
        };
      },
    },
    {
      name: 'nearby_attractions',
      group: 'discovery',
      async run(ctx, { radiusMeters = 5000 } = {}) {
        if (!ctx.location) {
          return { data: { needsLocation: true } };
        }
        const rows = await deps.attractions.findNearby({
          lat: ctx.location.lat,
          lng: ctx.location.lng,
          radiusMeters,
          limit: 6,
        });
        const attractions = rows.map((a) => ({
          id: a.id,
          name: a.name,
          category: a.category,
          city: a.city,
          distanceMeters: a.distance_m,
        }));
        return {
          data: { attractions },
          sources: [{ kind: 'attractions', ref: 'nearby' }],
          ui: attractions.length ? [{ type: 'nearby', attractions }] : [],
        };
      },
    },
    {
      // "which tour is near my location": tours have no coordinates of their own, so
      // find the city the traveller is in from the nearest places, then list that city's tours.
      name: 'tours_near_me',
      group: 'discovery',
      async run(ctx) {
        if (!ctx.location) return { data: { needsLocation: true } };
        const places = await deps.attractions.findNearby({
          lat: ctx.location.lat,
          lng: ctx.location.lng,
          radiusMeters: 50_000,
          limit: 5,
        });
        const city = places.find((p) => p.city)?.city ?? null;
        if (!city) return { data: { nearCity: null, tours: [] } };

        const { items } = await deps.tours.listTours({ q: city, sort: 'popular', limit: 5 });
        const tours = items.map(card);
        return {
          data: { nearCity: city, tours },
          sources: [{ kind: 'tours', ref: 'near_me' }],
          ui: tours.length ? [{ type: 'tour_cards', tours }] : [],
        };
      },
    },
  ];
}

