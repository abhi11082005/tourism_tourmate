import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { computeQuote } from '../src/services/pricing.service.js';

const sql = readFileSync(new URL('../db/migrations/20261225_manali_snow_escape_draft.sql', import.meta.url), 'utf8');
const payloads = [...sql.matchAll(/\$json\$([\s\S]*?)\$json\$::jsonb/g)].map((match) => JSON.parse(match[1]));
const [itinerary, inclusions, exclusions, options, gallery, refundPolicy] = payloads;

test('migration inserts an unpublished package without overwriting an existing slug', () => {
  const statement = sql.replace(/^--.*$/gm, '').trim();
  assert.match(statement, /^INSERT INTO tours\s*\(/);
  assert.match(statement, /'Manali Snow Escape',\s*'manali-snow-escape'/);
  assert.match(statement, /'ADVENTURE',\s*12499,\s*16,\s*4,\s*3,/);
  assert.match(statement, /FALSE\s*\)\s*ON CONFLICT \(slug\) DO NOTHING;$/);
  assert.doesNotMatch(statement, /\b(?:INSERT INTO tour_slots|UPDATE tours|DELETE FROM)\b/i);
  assert.equal(payloads.length, 6);
  assert.deepEqual(refundPolicy, []);
});

test('draft itinerary and media conform to TourBuilder JSON shapes', () => {
  assert.deepEqual(itinerary.map((day) => day.day), [1, 2, 3, 4]);
  itinerary.forEach((day) => {
    assert.ok(day.title.length > 0 && day.summary.length > 0);
    assert.ok(day.stops.length > 0 && day.stops.every((stop) => typeof stop === 'string'));
  });
  assert.equal(itinerary[0].stops[0], 'Delhi');
  assert.equal(itinerary.at(-1).stops.at(-1), 'Delhi');
  assert.ok(inclusions.every((item) => typeof item === 'string' && item.length > 0));
  assert.ok(exclusions.every((item) => typeof item === 'string' && item.length > 0));
  assert.equal(gallery.length, 11);
  assert.equal(new Set(gallery.map(({ url }) => url)).size, gallery.length);
  gallery.forEach(({ url, alt }) => {
    assert.equal(new URL(url).protocol, 'https:');
    assert.match(alt, /CC BY(?:-SA)? 4\.0/);
  });
});

test('existing quote service accepts draft pricing defaults and upgrades', () => {
  const tour = { base_price: 12499, options };
  assert.equal(computeQuote({ tour, seatCount: 1 }).totalAmount, '12499.00');
  assert.equal(computeQuote({
    tour, seatCount: 2,
    selectedOptions: { hotelTier: 'deluxe', mealPlan: 'plusLunch', photographer: true },
  }).totalAmount, '31596.00');
  assert.throws(() => computeQuote({ tour, seatCount: 1, selectedOptions: { hotelTier: 'invalid' } }));
});
