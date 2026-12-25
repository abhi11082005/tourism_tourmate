import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const sql = readFileSync(new URL('../db/migrations/20261225_manali_snow_escape_map_points.sql', import.meta.url), 'utf8');
const tour = readFileSync(new URL('../db/migrations/20261225_manali_snow_escape_draft.sql', import.meta.url), 'utf8');
const itinerary = JSON.parse([...tour.matchAll(/\$json\$([\s\S]*?)\$json\$::jsonb/g)][0][1]);
const points = [...sql.matchAll(/\((\d+), '([\da-f-]+)'::uuid, '([^']+)', '([^']+)', ([\d.]+), ([\d.]+),/g)]
  .map(([, order, id, name, city, lng, lat]) => ({ order: Number(order), id, name, city, lng: Number(lng), lat: Number(lat) }));

test('eight ordered map points cover every itinerary stop including the return journey', () => {
  const stops = [...new Set(itinerary.flatMap((day) => day.stops))];
  assert.deepEqual(points.map((p) => p.name), stops);
  assert.deepEqual(points.map((p) => p.order), [1, 2, 3, 4, 5, 6, 7, 8]);
  assert.equal(new Set(points.map((p) => p.id)).size, 8);
});

test('map points use longitude/latitude in India and accurate Delhi pickup reference', () => {
  assert.ok(points.every(({ lat, lng }) => lat >= 28 && lat <= 33 && lng >= 76 && lng <= 78));
  assert.match(sql, /ST_SetSRID\(ST_MakePoint\(77\.2196, 28\.6327\), 4326\)/);
  assert.match(sql, /ST_MakePoint\(p\.lng, p\.lat\)/);
  assert.equal(points[0].name, 'Delhi');
  assert.equal(points.at(-1).name, 'Solang Valley');
});

test('map migration preserves published tours, existing links and original attraction rows', () => {
  assert.match(sql, /AND NOT is_published\s+AND start_point IS NULL/);
  assert.match(sql, /AND NOT t\.is_published\s+AND NOT EXISTS/);
  assert.match(sql, /ST_DWithin\(/);
  assert.match(sql, /ON CONFLICT \(id\) DO NOTHING/);
  assert.match(sql, /INSERT INTO tour_attractions \(tour_id, attraction_id, visit_order\)/);
  assert.match(sql, /ON CONFLICT \(tour_id, attraction_id\) DO NOTHING/);
  assert.doesNotMatch(sql, /\bUPDATE attractions\b|\bDELETE FROM\b/i);
});
