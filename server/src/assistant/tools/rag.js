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

export function ragTools(deps) {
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
        if (!ctx.tourId) return { data: { needsTour: true } };
        const row = await deps.db.queryOne(
          `SELECT title, slug, itinerary FROM tours WHERE id = $1 AND is_published`,
          [ctx.tourId]
        );
        if (!row) return { data: { needsTour: true } };
        const matches = Array.isArray(row.itinerary) ? row.itinerary.filter((d, i) => d && Number(d.day ?? i + 1) === day) : [];
        const item = matches.length === 1 && day > 0 ? matches[0] : null;
        const text = item ? [
          clean(item.title), clean(item.summary), clean(item.description),
          ...strings(item.activities), ...strings(item.stops),
        ].filter(Boolean).map((part, i, parts) => i === parts.length - 1 || /[.!?]$/.test(part) ? part : part + '.').join(' ') : '';
        const valid = clean(row.title) && /^[a-z0-9]+(?:-[a-z0-9]+)*$/i.test(row.slug ?? '') && text && text.length <= MAX_EXCERPT_LENGTH;
        return { data: { requestedDay: day, passages: valid ? [{ tour: row.title, slug: row.slug, label: 'Day ' + day, text }] : [] } };
      },
    },
    {
      name: 'tour_policies',
      group: 'rag',
      async run(ctx) {
        if (!ctx.tourId) return { data: { needsTour: true } };
        const row = await deps.db.queryOne(
          `SELECT title, slug, refund_policy, inclusions, exclusions
             FROM tours WHERE id = $1 AND is_published`,
          [ctx.tourId]
        );
        if (!row) return { data: { needsTour: true } };
        return {
          data: {
            tour: row.title,
            slug: row.slug,
            refundPolicy: row.refund_policy,
            inclusions: row.inclusions,
            exclusions: row.exclusions,
          },
        };
      },
    },
  ];
}
