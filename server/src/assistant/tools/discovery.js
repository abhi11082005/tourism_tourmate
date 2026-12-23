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
        if (ctx.tourId) {
          const row = await deps.db.queryOne(
            `SELECT id, title, slug, tour_type, base_price, duration_days, duration_nights, overview
               FROM tours WHERE id = $1 AND is_published`,
            [ctx.tourId]
          );
          if (row) rows = [row];
        } else if (term) {
          const found = await deps.tours.listTours({ q: term, limit: 5 });
          rows = found.items;
        } else {
          return { data: { needsTour: true } };
        }
        const tours = rows.map(card);
        const overviews = rows.slice(0, 3).map(t => ({
          title: t.title,
          text: typeof t.overview === 'string' ? t.overview : (typeof t.teaser === 'string' ? t.teaser : ''),
        }));
        return {
          data: { overviewRequest: true, tours, overviews, ...(!ctx.tourId || !rows.length ? { chooseTour: true } : {}), ...(term && !rows.length ? { noMatchForTerm: term } : {}) },
          ui: tours.length ? [{ type: 'tour_cards', tours }] : [],
        };
      },
    },
    {
      name: 'compare_tours', group: 'discovery',
      async run(_ctx, { terms = [] } = {}) {
        const explicit = terms.length >= 2;
        const groups = explicit
          ? await Promise.all(terms.map(async term => ({ term, ...(await deps.tours.listTours({ q: term, limit: 3 })) })))
          : [{ term: null, ...(await deps.tours.listTours({ sort: 'popular', limit: 5 })) }];
        const tours = [...new Map(groups.flatMap(g => g.items.map(t => [t.id, card(t)]))).values()];
        const missingTerms = groups.filter(g => g.term && !g.items.length).map(g => g.term);
        return { data: { comparison: true, tours, missingTerms },
          sources: [{ kind: 'tours', ref: 'comparison' }],
          ui: tours.length ? [{ type: 'tour_cards', tours }] : [] };
      },
    },
    {
      name: 'search_tours',
      group: 'discovery',
      async run(_ctx, { term, maxPrice, maxDays, sort = 'popular', forBooking = false } = {}) {
        let { items, total } = await deps.tours.listTours({
          q: term || undefined,
          maxPrice: maxPrice ?? undefined,
          maxDays: maxDays ?? undefined,
          sort,
          limit: 5,
        });

        // "tours in Ballia" with none in Ballia: say so, but still put real options in
        // front of the traveller instead of ending the conversation on "no results".
        let noMatchForTerm = null;
        if (!items.length && term) {
          noMatchForTerm = term;
          if (!forBooking) ({ items, total } = await deps.tours.listTours({ sort: 'popular', limit: 5 }));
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
      async run(_ctx, { maxPrice } = {}) {
        const { items } = await deps.tours.listTours({
          maxPrice: maxPrice ?? undefined,
          sort: 'price_asc',
          limit: 5,
        });
        const tours = items.map(card);
        return {
          data: { tours },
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

