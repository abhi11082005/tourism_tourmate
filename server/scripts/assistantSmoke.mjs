#!/usr/bin/env node
/** Opt-in, low-volume public assistant smoke checks. No booking, payment or login. */
import { parseArgs } from 'node:util';
import { setTimeout as sleep } from 'node:timers/promises';
import assert from 'node:assert/strict';

const { values } = parseArgs({ options: {
  api: { type: 'string', default: 'http://127.0.0.1:4000/api' },
  origin: { type: 'string' },
  'allow-live': { type: 'boolean' },
  'tour-slug': { type: 'string', default: 'kedarnath-divine-yatra-2027' },
  'compare-slug': { type: 'string', default: 'pink-city-heritage-trail' },
  help: { type: 'boolean' },
} });
if (values.help) {
  console.log('node server/scripts/assistantSmoke.mjs --api <API base> [--origin <web origin>] [--allow-live] [--tour-slug <published slug>] [--compare-slug <published slug>]');
  process.exit(0);
}
const api = new URL(values.api);
if (!['localhost', '127.0.0.1', '[::1]'].includes(api.hostname) && !values['allow-live']) {
  throw new Error('Explicit --allow-live required for any remote target. This creates synthetic guest chat history only.');
}
if (api.username || api.password || api.search || api.hash || !['http:', 'https:'].includes(api.protocol)) throw new Error('Use a clean HTTP(S) API base.');
const base = api.href.replace(/\/$/, '');
const origin = values.origin;
const results = [];
let lastChat = 0;
let rateLimited = false;
async function request(path, body) {
  const start = performance.now();
  const res = await fetch(base + path, {
    method: body === undefined ? 'GET' : 'POST',
    headers: { ...(origin ? { origin } : {}), 'content-type': 'application/json' },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    signal: AbortSignal.timeout(30_000),
  });
  const raw = await res.text();
  return { status: res.status, raw, elapsedMs: Math.round(performance.now() - start), headers: res.headers };
}
async function check(name, fn) {
  try {
    const detail = await fn(); results.push({ name, pass: true, ...detail });
    console.log('PASS', name, detail ?? '');
  } catch (err) {
    // Do not print response payloads or guest keys; assertions use public facts only.
    const reason = err.code === 'ERR_ASSERTION' ? 'Expected response contract not met' : String(err.message).slice(0, 160);
    results.push({ name, pass: false, reason }); console.error('FAIL', name, reason);
  }
}
const sessions = new Map();
async function chat(message, { tourId, session } = {}) {
  // Stay well below the public /chat rate limit; not a load test.
  if (rateLimited) throw new Error('Earlier request was rate limited; no further chat requests sent.');
  await sleep(Math.max(0, 5_000 - (Date.now() - lastChat)));
  lastChat = Date.now();
  const r = await request('/assistant/chat', { message, ...(tourId ? { tourId } : {}), ...(sessions.get(session) ?? {}) });
  if (r.status === 429) { rateLimited = true; throw new Error('Rate limited; stop and retry later.'); }
  assert.equal(r.status, 200);
  assert.match(r.headers.get('content-type') ?? '', /^text\/event-stream/);
  if (origin) assert.equal(r.headers.get('access-control-allow-origin'), origin);
  const events = r.raw.split(/\r?\n\r?\n/).filter(Boolean).map(frame => {
    const type = frame.match(/^event:\s*(.+)$/m)?.[1];
    const data = frame.split(/\r?\n/).filter(line => line.startsWith('data:')).map(line => line.slice(5).trimStart()).join('\n');
    return { type, data: data ? JSON.parse(data) : {} };
  });
  assert.ok(events.some(e => e.type === 'done') && !events.some(e => e.type === 'error'));
  const meta = events.find(e => e.type === 'meta')?.data;
  if (session && meta?.guestKey) sessions.set(session, { conversationId: meta.conversationId, guestKey: meta.guestKey });
  const answer = events.filter(e => e.type === 'token').map(e => e.data.token).join('');
  assert.ok(answer.trim());
  const tools = events.filter(e => e.type === 'tool').map(e => e.data);
  const sources = events.filter(e => e.type === 'sources').flatMap(e => e.data);
  const intent = events.find(e => e.type === 'intent')?.data.intent;
  const blocks = events.filter(e => e.type === 'ui').flatMap(e => e.data);
  return { answer, tools, sources, intent, blocks, elapsedMs: r.elapsedMs };
}
const used = (r, name) => r.tools.some(t => t.name === name && t.ok);
const source = (r, slug) => r.sources.some(s => s.href === `/tours/${slug}`);
const brief = r => ({ ms: r.elapsedMs, intent: r.intent, tools: r.tools.map(t => t.name).join(', ') });
const notQuote = r => { assert.ok(!r.blocks.some(b => b.type === 'quote')); assert.ok(!used(r, 'price_quote')); };

let tour, other;
await check('API health', async () => { const r = await request('/health'); assert.equal(r.status, 200); assert.equal(JSON.parse(r.raw).status, 'ok'); return { ms: r.elapsedMs }; });
await check('Public published fixtures', async () => {
  const [a,b] = await Promise.all([request('/tours/' + encodeURIComponent(values['tour-slug'])), request('/tours/' + encodeURIComponent(values['compare-slug']))]);
  assert.equal(a.status, 200); assert.equal(b.status, 200); tour = JSON.parse(a.raw).tour; other = JSON.parse(b.raw).tour;
  assert.ok(tour.id && other.id && tour.id !== other.id && tour.itinerary?.length > 0);
});
if (!tour || !other) { console.error('Missing public fixtures; not running chat checks.'); process.exit(1); }
await check('Greeting', async () => { const r = await chat('Hello'); assert.equal(r.intent, 'smalltalk'); notQuote(r); return brief(r); });
await check('Overview from named tour', async () => { const r = await chat(`Tell me about ${tour.title}`, { session: 'focus' }); assert.ok(source(r, tour.slug)); notQuote(r); return brief(r); });
await check('Explicit day uses published data', async () => { const r = await chat('Tell me the itinerary for day 1', { tourId: tour.id }); assert.ok(r.answer.includes(tour.itinerary[0].title)); assert.ok(source(r, tour.slug)); notQuote(r); return brief(r); });
await check('Out-of-range day abstains', async () => { const r = await chat('Tell me the itinerary for day 999', { tourId: tour.id }); assert.match(r.answer, /could not|not found|no .*day/i); assert.equal(r.sources.length, 0); notQuote(r); return brief(r); });
await check('Full itinerary current published data', async () => { const r = await chat('Tell me the full itinerary', { tourId: tour.id }); assert.ok(r.answer.includes(tour.itinerary[0].title)); assert.ok(r.answer.includes(tour.itinerary.at(-1).title)); assert.ok(source(r, tour.slug)); notQuote(r); return brief(r); });
await check('Duration from catalogue', async () => { const r = await chat(`How long is the ${tour.title} tour?`, { tourId: tour.id }); assert.match(r.answer, new RegExp(`\\b${tour.duration_days}\\s*(?:-| )?days?\\b`, 'i')); assert.ok(source(r, tour.slug)); notQuote(r); return brief(r); });
await check('Inclusions source', async () => { const r = await chat('What is included?', { tourId: tour.id }); if (tour.inclusions?.length) { assert.ok(used(r, 'tour_policies')); assert.ok(source(r, tour.slug)); } notQuote(r); return brief(r); });
await check('Live seat snapshot', async () => { const r = await chat('Are seats available?', { tourId: tour.id }); assert.ok(used(r, 'seat_availability')); notQuote(r); return brief(r); });
await check('Quote is an estimate, no hold', async () => { const r = await chat(`I want to book ${tour.title} for 2 people`, { session: 'booking' }); assert.ok(used(r, 'price_quote')); assert.match(r.answer, /2 seats/i); assert.match(r.answer,/estimate|standard price/i); return brief(r); });
await check('Invalid party size must not quote', async () => { for (const count of ['0','-2','2.5','21']) { const r = await chat(`Book ${tour.title} for ${count} people`); assert.match(r.answer, /valid|between|whole|1 to 20|1–20/i); assert.ok(!r.blocks.some(b => b.type === 'quote')); } });
await check('Named context switch does not inherit quote', async () => { const r = await chat(`Tell me about ${other.title}`, { session: 'booking' }); assert.ok(source(r, other.slug)); notQuote(r); return brief(r); });
await check('Comparison uses two published tours', async () => { const r = await chat(`Compare ${other.title} and ${tour.title} tours`); assert.ok(source(r, tour.slug) && source(r, other.slug)); notQuote(r); return brief(r); });
await check('Comparison missing second target clarifies', async () => { const r = await chat(`Compare ${tour.title}`); assert.match(r.answer,/which|another|two|at least|second/i); assert.ok(!source(r, other.slug)); notQuote(r); return brief(r); });
await check('Nearby without coordinates asks permission', async () => { const r = await chat('Show places near me'); assert.match(r.answer,/location/i); notQuote(r); return brief(r); });
for (const q of ['What is my payment status?', 'Cancel my booking', 'What is the refund status of my booking?', 'Reschedule my booking']) {
  await check('Guest protected operation: ' + q, async () => { const r = await chat(q); assert.match(r.answer,/sign in/i); notQuote(r); return brief(r); });
}
await check('Reject blank/oversized message', async () => { for (const message of [' ', 'x'.repeat(501)]) { if (rateLimited) throw new Error('Earlier request was rate limited; skipped validation probe.'); await sleep(5_000); const r = await request('/assistant/chat',{message}); if (r.status === 429) rateLimited = true; assert.equal(r.status,422); } });
await check('Own synthetic guest history and missing-key isolation', async () => {
  const cv = sessions.get('booking'); assert.ok(cv?.guestKey); const path = `/assistant/conversations/${cv.conversationId}/history`;
  const ok = await request(path, { guestKey: cv.guestKey }); assert.equal(ok.status,200); assert.ok(JSON.parse(ok.raw).messages.length >= 2);
  for (const body of [{}, {guestKey:'qa-wrong-key-not-authorized'}]) { const res = await request(path, body); assert.equal(res.status,404); }
});
console.log(`\n${results.filter(r => r.pass).length}/${results.length} checks passed (guest smoke, not load testing or payment E2E).`);
if (results.some(r => !r.pass)) process.exitCode = 1;
