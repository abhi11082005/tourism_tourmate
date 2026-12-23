import { query } from '../db/pool.js';
import { env } from '../config/env.js';
import { redis } from '../db/redis.js';
import { HttpError } from '../utils/httpError.js';
import { createHash } from 'node:crypto';

/*
 * Query embeddings and published-catalogue retrieval for the assistant.
 * The vector index only identifies candidate sections; the grounding layer
 * uses current catalogue fields rather than stale embedded text.
 */

const EMBED_CACHE_PREFIX = 'rag:embed:';
const EMBED_CACHE_TTL = 60 * 60 * 24;

/**
 * Embed a query. Cached in Redis because travellers ask the same handful of
 * questions ("is the AC worth it?") and each embedding call costs ~200ms.
 */
export async function embed(text) {
  const key = `${EMBED_CACHE_PREFIX}${createHash('sha256').update(JSON.stringify([process.env.EMBEDDING_MODEL ?? 'nomic-embed-text', env.EMBEDDING_DIM, text])).digest('hex')}`;
  const cached = await redis.get(key).catch(() => null);
  if (cached) {
    try {
      const vector = JSON.parse(cached);
      if (validVector(vector)) return vector;
    } catch { /* malformed cached value: fetch a fresh embedding */ }
  }

  const vector = await embedViaProvider(text);
  await redis.set(key, JSON.stringify(vector), 'EX', EMBED_CACHE_TTL).catch(() => {});
  return vector;
}


const validVector = vector => Array.isArray(vector) && vector.length === env.EMBEDDING_DIM && vector.every(Number.isFinite) && vector.some(v => v !== 0);

async function embedViaProvider(text) {
  const embeddingUrl =
    process.env.EMBEDDING_URL ??
    'http://localhost:11434/api/embeddings';

  const embeddingToken = process.env.EMBEDDING_TOKEN;

  const headers = {
    'content-type': 'application/json',
  };

  if (embeddingToken) {
    headers.authorization = `Bearer ${embeddingToken}`;
  }

  const res = await fetch(embeddingUrl, {
    method: 'POST',
    signal: AbortSignal.timeout(2200),
    headers,
    body: JSON.stringify({
      model: process.env.EMBEDDING_MODEL ?? 'nomic-embed-text',
      prompt: text,
    }),
  }).catch(() => null);

  if (!res?.ok) {
    throw new HttpError(
      503,
      'The assistant is warming up, try again in a moment',
      { code: 'EMBEDDING_UNAVAILABLE' }
    );
  }

  const body = await res.json();
  const vector = body.embedding ?? body.data?.[0]?.embedding;

  if (!validVector(vector)) throw new HttpError(503, 'Embedding response was malformed');
  return vector;
}


/** pgvector literal: '[0.1,0.2,...]'. Passed as a bound parameter, never inlined. */
const toVectorLiteral = (v) => `[${v.join(',')}]`;

/** Top-k passages for this tour by cosine distance. */
export async function retrieve({ tourId, queryVector, k = 5 }) {
  const { rows } = await query(
    `SELECT c.kind, c.ref, t.title AS tour_title, t.slug, t.overview,
            t.itinerary, t.inclusions, t.exclusions, t.base_price, t.options,
            1 - (c.embedding <=> $2::vector) AS similarity
       FROM tour_chunks c
       JOIN tours t ON t.id = c.tour_id AND t.is_published
      WHERE c.tour_id = $1
        AND c.embedding IS NOT NULL
      ORDER BY c.embedding <=> $2::vector
      LIMIT $3`,
    [tourId, toVectorLiteral(queryVector), k]
  );
  return rows;
}

