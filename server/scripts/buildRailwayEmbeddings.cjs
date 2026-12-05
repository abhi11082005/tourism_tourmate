const { Client } = require('pg');
const DB = {
  host: 'viaduct.proxy.rlwy.net',
  port: 28530,
  database: 'tourmate',
  user: 'tourmate',
  password: process.env.RAILWAY_PGPASSWORD,
  ssl: false,
};
const OLLAMA_URL = 'http://localhost:11434/api/embeddings';
const MODEL = 'nomic-embed-text';
function chunksForTour(tour) {
  const out = [];
  const push = (kind, ref, content) => {
    const text = String(content ?? '').trim();
    if (text.length >= 20) out.push({ kind, ref, content: text });
  };
  push('overview', null, `${tour.title}\n${tour.overview}`);
  push(
    'pricing',
    null,
    `${tour.title} costs Rs.${tour.base_price} per seat for ${tour.duration_days} days and ${tour.duration_nights} nights.`
  );
  for (const [i, day] of (tour.itinerary ?? []).entries()) {
    const dayNo = day.day ?? i + 1;
    const body = [day.summary, day.description, ...(day.activities ?? [])]
      .filter(Boolean)
      .join('. ');
    push('itinerary_day', `day:${dayNo}`, `Day ${dayNo} - ${day.title ?? ''}: ${body}`);
  }
  if (tour.inclusions?.length) {
    push('inclusions', null, `Included: ${tour.inclusions.join(', ')}.`);
  }
  if (tour.exclusions?.length) {
    push('exclusions', null, `Not included: ${tour.exclusions.join(', ')}.`);
  }
  push('options', null, `Upgrade options and per-seat prices: ${JSON.stringify(tour.options)}`);
  if (tour.refund_policy?.length) {
    const tiers = tour.refund_policy
      .map(t => `${t.refundPercent}% back if cancelled ${t.daysBefore}+ days before departure`)
      .join('; ');
    push('refund', null, `Cancellation policy: ${tiers}.`);
  }
  return out;
}
async function embed(text) {
  const response = await fetch(OLLAMA_URL, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ model: MODEL, prompt: text }),
  });
  if (!response.ok) {
    throw new Error(`Ollama error: ${response.status} ${await response.text()}`);
  }
  const data = await response.json();
  const vector = data.embedding;
  if (!Array.isArray(vector) || vector.length !== 768) {
    throw new Error(`Expected 768 dimensions, received ${vector?.length}`);
  }
  return `[${vector.join(',')}]`;
}
async function main() {
  if (!DB.password) throw new Error('RAILWAY_PGPASSWORD is not set');
  const client = new Client(DB);
  await client.connect();
  console.log('Connected to Railway PostgreSQL');
  try {
    const result = await client.query(`
      SELECT id, title, slug, overview, base_price, duration_days,
             duration_nights, itinerary, inclusions, exclusions,
             options, refund_policy
      FROM tours
      ORDER BY created_at
    `);
    console.log(`Found ${result.rows.length} tours`);
    for (const tour of result.rows) {
      const chunks = chunksForTour(tour);
      console.log(`\nProcessing: ${tour.title} (${chunks.length} chunks)`);
      await client.query('BEGIN');
      try {
        const existingResult = await client.query(
          `SELECT kind, ref, content
           FROM tour_chunks
           WHERE tour_id = $1`,
          [tour.id]
        );
        const existing = new Map(
          existingResult.rows.map(row => [`${row.kind}|${row.ref ?? ''}`, row])
        );
        for (const chunk of chunks) {
          const key = `${chunk.kind}|${chunk.ref ?? ''}`;
          const previous = existing.get(key);
          if (previous && previous.content === chunk.content) {
            const check = await client.query(
              `SELECT embedding IS NOT NULL AS has_embedding
               FROM tour_chunks
               WHERE tour_id = $1 AND kind = $2
                 AND ref IS NOT DISTINCT FROM $3`,
              [tour.id, chunk.kind, chunk.ref]
            );
            if (check.rows[0]?.has_embedding) {
              existing.delete(key);
              continue;
            }
          }
          const vector = await embed(chunk.content);
          if (previous) {
            await client.query(
              `UPDATE tour_chunks
               SET content = $1, embedding = $2::vector
               WHERE tour_id = $3 AND kind = $4
                 AND ref IS NOT DISTINCT FROM $5`,
              [chunk.content, vector, tour.id, chunk.kind, chunk.ref]
            );
          } else {
            await client.query(
              `INSERT INTO tour_chunks (tour_id, kind, ref, content, embedding)
               VALUES ($1, $2, $3, $4, $5::vector)`,
              [tour.id, chunk.kind, chunk.ref, chunk.content, vector]
            );
          }
          existing.delete(key);
          console.log(`  Embedded: ${chunk.kind} ${chunk.ref ?? ''}`);
        }
        for (const stale of existing.values()) {
          await client.query(
            `DELETE FROM tour_chunks
             WHERE tour_id = $1 AND kind = $2
               AND ref IS NOT DISTINCT FROM $3`,
            [tour.id, stale.kind, stale.ref]
          );
        }
        const summary = chunks
          .filter(c => c.kind === 'overview' || c.kind === 'itinerary_day')
          .map(c => c.content)
          .join(' ')
          .slice(0, 4000);
        const tourVector = await embed(summary);
        await client.query(
          'UPDATE tours SET embedding = $2::vector WHERE id = $1',
          [tour.id, tourVector]
        );
        await client.query('COMMIT');
        console.log(`SUCCESS: ${tour.slug}`);
      } catch (error) {
        await client.query('ROLLBACK');
        throw error;
      }
    }
    console.log('\nAll tour embeddings processed successfully!');
  } finally {
    await client.end();
  }
}
main().catch(error => {
  console.error('\nFAILED:', error);
  process.exitCode = 1;
});
