/*
 * Vector search finds candidate sections, not facts. Rebuild each candidate
 * from the current published tour row, so changes to the catalogue take effect
 * immediately even if embeddings have not been rebuilt.
 */
const DEFAULT_MIN_SIMILARITY = 0.50;
const MAX_EXCERPT_LENGTH = 2500;
const clean = value => typeof value === 'string' ? value.trim() : '';
const strings = value => Array.isArray(value) ? value.filter(x => typeof x === 'string' && x.trim()).map(x => x.trim()) : [];

export function currentPassages(rows, minSimilarity = DEFAULT_MIN_SIMILARITY) {
  const passages = [];
  for (const row of rows) {
    const similarity = row.similarity == null ? NaN : Number(row.similarity);
    if (!Number.isFinite(similarity) || similarity < minSimilarity || similarity > 1.000001) continue;
    if (!clean(row.tour_title) || !/^[a-z0-9]+(?:-[a-z0-9]+)*$/i.test(row.slug ?? '')) continue;
    let label, text;
    switch (row.kind) {
      case 'overview':
        label = 'Overview'; text = clean(row.overview); break;
      case 'itinerary_day': {
        const match = /^day:(\d+)$/.exec(row.ref ?? '');
        if (!match || !Array.isArray(row.itinerary)) continue;
        const day = row.itinerary.find((d, i) => String(d?.day ?? i + 1) === match[1]);
        if (!day) continue;
        label = 'Day ' + match[1];
        text = [clean(day.title), clean(day.summary), clean(day.description), ...strings(day.activities)].filter(Boolean).join('. ');
        break;
      }
      case 'inclusions':
        label = 'Inclusions'; text = strings(row.inclusions).join(', '); break;
      case 'exclusions':
        label = 'Exclusions'; text = strings(row.exclusions).join(', '); break;
      case 'pricing':
        // A base price is not a quote. Always label it as such.
        if (row.base_price == null || !Number.isFinite(Number(row.base_price)) || Number(row.base_price) < 0) continue;
        label = 'Base price'; text = '₹' + Number(row.base_price).toLocaleString('en-IN', { maximumFractionDigits: 2 }) + ' per seat before optional extras and date adjustments.'; break;
      case 'options':
        if (!row.options || typeof row.options !== 'object' || !Object.keys(row.options).length) continue;
        label = 'Upgrade options'; text = JSON.stringify(row.options); break;
      // Refunds are always answered using the current structured policy tool.
      default: continue;
    }
    if (!text || text.length > MAX_EXCERPT_LENGTH) continue;
    passages.push({ kind: row.kind, ref: row.ref ?? null, tour: row.tour_title, slug: row.slug, label, text });
  }
  return passages;
}

function dayText(item) {
  return [clean(item.title), clean(item.summary), clean(item.description), ...strings(item.activities), ...strings(item.stops)]
    .filter(Boolean).map((part, i, parts) => i === parts.length - 1 || /[.!?]$/.test(part) ? part : part + '.').join(' ');
}
function validCatalogue(row) {
  return row && clean(row.title) && /^[a-z0-9]+(?:-[a-z0-9]+)*$/i.test(row.slug ?? '');
}
function resolvedTour(row) {
  return validCatalogue(row) && typeof row.id === 'string' ? { tourId: row.id, title: row.title, slug: row.slug } : undefined;
}

export function ragTools(deps) {
  async function readCatalogue(ctx) {
    let id = ctx.tourId;
    if (!id && ctx.catalogueLookupTerm && deps.tours?.listTours) {
      const match = await deps.tours.listTours({ q: ctx.catalogueLookupTerm, limit: 2 });
      // More than one catalogue match is ambiguous even if one is popular.
      if (match.total !== 1 || match.items?.length !== 1) return null;
      id = match.items[0].id;
    }
    if (!id) return null;
    return deps.db.queryOne(
      `SELECT id, title, slug, itinerary, duration_days, duration_nights, refund_policy, inclusions, exclusions
         FROM tours WHERE id = $1 AND is_published`, [id]);
  }
  async function retrieveAcrossTours(vector, k = 5) {
    const { rows } = await deps.db.query(
      `SELECT c.kind, c.ref, t.title AS tour_title, t.slug, t.overview,
              t.itinerary, t.inclusions, t.exclusions, t.base_price, t.options,
              1 - (c.embedding <=> $1::vector) AS similarity
         FROM tour_chunks c
         JOIN tours t ON t.id = c.tour_id AND t.is_published
        WHERE c.embedding IS NOT NULL
        ORDER BY c.embedding <=> $1::vector
        LIMIT $2`,
      [`[${vector.join(',')}]`, k]
    );
    return rows;
  }

  return [
    {
      name: 'tour_knowledge',
      group: 'rag',
      async run(ctx, { question }) {
        if (ctx.catalogueNeedsTour) return { data: { needsTour: true, passages: [] } };
        const vector = await deps.rag.embed(question);
        const rows = ctx.tourId
          ? await deps.rag.retrieve({ tourId: ctx.tourId, queryVector: vector, k: 5 })
          : await retrieveAcrossTours(vector, 5);
        return { data: { passages: currentPassages(rows) } };
      },
    },
    {
      name: 'tour_itinerary_day',
      group: 'rag',
      async run(ctx, { day }) {
        if (!Number.isSafeInteger(day)) return { data: { ambiguousDay: true, passages: [] } };
        const row = await readCatalogue(ctx);
        if (!validCatalogue(row)) return { data: { needsTour: true } };
        const matches = Array.isArray(row.itinerary) ? row.itinerary.filter((d, i) => d && Number(d.day ?? i + 1) === day) : [];
        const item = matches.length === 1 && day > 0 ? matches[0] : null;
        const text = item ? dayText(item) : '';
        const valid = text && text.length <= MAX_EXCERPT_LENGTH;
        return { data: { requestedDay: day, resolvedTour: resolvedTour(row), passages: valid ? [{ tour: row.title, slug: row.slug, label: 'Day ' + day, text }] : [] } };
      },
    },
    {
      name: 'tour_catalogue_section',
      group: 'rag',
      async run(ctx, { section }) {
        const row = await readCatalogue(ctx);
        if (!validCatalogue(row)) return { data: { needsTour: true } };
        const passages = [];
        let omitted = false;
        const add = (label,text) => {
          if (text && text.length <= MAX_EXCERPT_LENGTH) passages.push({ tour: row.title, slug: row.slug, label, text });
          else if (section === 'itinerary') omitted = true;
        };
        if (section === 'duration') {
          const days = Number(row.duration_days), nights = Number(row.duration_nights);
          if (row.duration_days != null && row.duration_nights != null && Number.isSafeInteger(days) && days > 0 && Number.isSafeInteger(nights) && nights >= 0) {
            add('Duration', days + ' day(s) / ' + nights + ' night(s).');
          }
        } else if (section === 'temples' || section === 'itinerary') {
          const days = Array.isArray(row.itinerary) ? row.itinerary : [];
          const byDay = new Map();
          for (const [i,d] of days.entries()) {
            if (!d || typeof d !== 'object') { omitted = true; continue; }
            const number = Number(d.day ?? i + 1);
            if (!Number.isSafeInteger(number) || number < 1) { omitted = true; continue; }
            const entries = byDay.get(number) ?? [];
            entries.push(d); byDay.set(number, entries);
          }
          for (const [number,entries] of [...byDay].sort(([a],[b]) => a-b)) {
            if (entries.length !== 1) { omitted = true; continue; } // conflicting day entries are not evidence.
            const d = entries[0];
            if (section === 'temples') {
              // Labels only; do not infer the religion or status of other places.
              const temples = strings(d.stops).filter(stop => /\b(?:temples?|mandirs?|dham)\b|मंदिर|धाम/iu.test(stop));
              add('Day ' + number, [...new Set(temples)].join(', '));
            } else add('Day ' + number, dayText(d));
          }
        }
        // Bound the response to verified whole excerpts without silent truncation.
        const safe = [];
        let length = 0;
        for (const p of passages) {
          length += p.text.length;
          if (safe.length >= 31 || length > 12000) break;
          safe.push(p);
        }
        return { data: { section, resolvedTour: resolvedTour(row), passages: safe,
          moreSections: passages.length > safe.length, incompleteSections: omitted } };
      },
    },
    {
      name: 'tour_policies',
      group: 'rag',
      async run(ctx) {
        const row = await readCatalogue(ctx);
        if (!validCatalogue(row)) return { data: { needsTour: true } };
        return {
          data: {
            tour: row.title,
            slug: row.slug,
            resolvedTour: resolvedTour(row),
            refundPolicy: row.refund_policy,
            inclusions: row.inclusions,
            exclusions: row.exclusions,
          },
        };
      },
    },
  ];
}
