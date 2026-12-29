import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { EventEmitter } from 'node:events';

Object.assign(process.env, {
  NODE_ENV: 'test', DATABASE_URL: 'postgresql://x:x@127.0.0.1:1/x',
  REDIS_URL: 'redis://127.0.0.1:1', JWT_SECRET: 'test-secret-test-secret-test-secret',
  OSRM_BASE_URL: 'http://127.0.0.1:1', LLM_PROVIDER: 'none', LOG_LEVEL: 'silent',
});
delete process.env.LLM_API_KEY;
const USER = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const OTHER = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
const GUEST = 'cccccccc-cccc-4ccc-8ccc-cccccccccccc';
const OWNED = 'dddddddd-dddd-4ddd-8ddd-dddddddddddd';
const FRESH = 'eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee';
const KEY = 'guest-credential-that-is-never-returned';
const hash = value => createHash('sha256').update(value).digest('hex');
const conversations = new Map([
  [GUEST, { id: GUEST, user_id: null, guest_key_hash: hash(KEY), state: {} }],
  [OWNED, { id: OWNED, user_id: USER, guest_key_hash: null, state: {} }],
]);
const readHistoryCalls = [];
const insertMessages = [];
let pool, redis, server, url, token, otherToken, revoked = false;
let originalQuery;

before(async () => {
  const { default: express } = await import('express');
  ({ pool } = await import('../src/db/pool.js'));
  ({ redis } = await import('../src/db/redis.js'));
  redis.disconnect();
  originalQuery = pool.query;
  pool.query = async (sql, args = []) => {
    if (sql.includes('FROM users WHERE id')) return { rows: [{ role: 'USER', pwd_changed_epoch: revoked ? Math.floor(Date.now() / 1000) + 60 : 0 }] };
    if (sql.includes('SELECT * FROM assistant_conversations')) return { rows: conversations.has(args[0]) ? [conversations.get(args[0])] : [] };
    if (sql.includes('INSERT INTO assistant_conversations')) return { rows: [{ id: FRESH, tour_id: null }] };
    if (sql.includes('FROM assistant_messages')) {
      readHistoryCalls.push(args[0]);
      return { rows: args[0] === FRESH ? [] : [{ role: 'assistant', content: 'private fixture', created_at: '2026-12-29', tool_calls: [] }] };
    }
    if (sql.includes('INSERT INTO assistant_messages')) { insertMessages.push(args); return { rows: [] }; }
    if (sql.includes('UPDATE assistant_conversations')) return { rows: [] };
    if (sql.includes('FROM tours')) return { rows: [] };
    throw new Error('Unexpected mock query: ' + sql);
  };
  const { signToken } = await import('../src/middleware/auth.js');
  token = signToken({ id: USER, role: 'USER', email: 'fixture@example.invalid' });
  otherToken = signToken({ id: OTHER, role: 'USER', email: 'other@example.invalid' });
  const { assistantRouter } = await import('../src/routes/assistant.routes.js');
  const { errorHandler } = await import('../src/middleware/index.js');
  const app = express();
  app.use(express.json({ limit: '256kb' }));
  app.use('/assistant', assistantRouter);
  app.use(errorHandler);
  await new Promise(resolve => { server = app.listen(0, '127.0.0.1', resolve); });
  url = 'http://127.0.0.1:' + server.address().port + '/assistant';
});
after(async () => {
  if (pool) pool.query = originalQuery;
  await new Promise(resolve => server?.close(resolve) ?? resolve());
  await pool?.end();
  redis?.disconnect();
});

const post = (path, body, bearer = null) => fetch(url + path, {
  method: 'POST', headers: { 'content-type': 'application/json', ...(bearer ? { authorization: 'Bearer ' + bearer } : {}) }, body: JSON.stringify(body),
});
const history = (id, body = {}, jwt = null) => post('/conversations/' + id + '/history', body, jwt);

test('missing/wrong guest key and unknown ID return same not-found status before history query', async () => {
  const count = readHistoryCalls.length;
  for (const [id, body] of [[GUEST, {}], [GUEST, { guestKey: 'incorrect-guest-token-long' }], [FRESH, { guestKey: KEY }]]) {
    const res = await history(id, body);
    assert.equal(res.status, 404);
    assert.match((await res.json()).error.message, /^Conversation not found$/);
  }
  assert.equal(readHistoryCalls.length, count);
});
test('correct guest key and signed-in owner can replay history without caching or exposing key', async () => {
  for (const [id, body, bearer] of [[GUEST, {guestKey: KEY}, null],[OWNED, {}, token]]) {
    const r = await history(id, body, bearer);
    assert.equal(r.status, 200);
    assert.match(r.headers.get('cache-control'), /no-store/);
    const raw = await r.text();
    assert.match(raw, /private fixture/);
    assert.ok(!raw.includes(KEY) && !raw.includes(hash(KEY)));
  }
});
test('other user cannot read private history or guest conversation even with guest credential', async () => {
  const count = readHistoryCalls.length;
  assert.equal((await history(OWNED, {}, otherToken)).status, 404);
  assert.equal((await history(GUEST, {guestKey: KEY}, otherToken)).status, 404);
  assert.equal(readHistoryCalls.length, count);
});
test('password-revoked token cannot read history or invoke private assistant chat', async () => {
  revoked = true;
  try {
    const count = readHistoryCalls.length;
    const writes = insertMessages.length;
    assert.equal((await history(OWNED, {}, token)).status, 401);
    assert.equal((await post('/chat', {message: 'refund status for my booking', conversationId: OWNED}, token)).status, 401);
    assert.equal(readHistoryCalls.length, count);
    assert.equal(insertMessages.length, writes);
  } finally { revoked = false; }
});
test('invalid requests do not reach a tool or store a user message', async () => {
  const count = insertMessages.length;
  for (const body of [{message:' '},{message:'x'.repeat(501)},{message:'hi',location:{lat:91,lng:0}},{message:'hi',conversationId:'bad-id'},{message:'hi',guestKey:'short'}]) {
    assert.equal((await post('/chat', body)).status, 422);
  }
  assert.equal(insertMessages.length, count);
});
test('malformed JSON and oversized bodies have safe 400/413 errors without private payloads', async () => {
  const privateText = 'private-fixture-credential';
  for (const [data, status, code] of [
    ['{"guestKey":"' + privateText + '"', 400, 'INVALID_JSON'],
    [JSON.stringify({ message: privateText.repeat(13000) }), 413, 'PAYLOAD_TOO_LARGE'],
  ]) {
    const res = await fetch(url + '/chat', { method: 'POST', headers: {'content-type':'application/json'}, body:data });
    assert.equal(res.status,status);
    assert.match(res.headers.get('cache-control'), /no-store/);
    const raw = await res.text();
    assert.equal(JSON.parse(raw).error.code,code);
    assert.ok(!raw.includes(privateText));
  }
});
test('wrong guest key cannot append chat messages or expose conversation SSE', async () => {
  const count = insertMessages.length;
  const r = await post('/chat', {message:'hello',conversationId:GUEST,guestKey:'not-correct-credential'});
  assert.equal(r.status,404);
  assert.match(r.headers.get('content-type'),/application\/json/);
  assert.equal(insertMessages.length,count);
});
test('guest deterministic chat still streams when model is unconfigured and key is private/no-store', async () => {
  const res = await post('/chat', { message:'hello' });
  assert.equal(res.status, 200);
  assert.match(res.headers.get('content-type'), /text\/event-stream/);
  assert.match(res.headers.get('cache-control'), /no-store/);
  const body = await res.text();
  assert.match(body, /event: meta/);
  assert.match(body, /guestKey/);
  assert.match(body, /Hello!/);
  assert.match(body, /event: done/);
});
test('history endpoint enforces a separate bounded rate limit', async () => {
  let foundLimit = false;
  for (let i=0;i<31;i++) {
    const response = await history(GUEST, {guestKey: KEY});
    if (response.status === 429) { foundLimit = true; break; }
    assert.equal(response.status, 200);
  }
  assert.ok(foundLimit);
});
test('SSE abort captures early disconnect but leaves normal completed response alone', async () => {
  const { responseAbortController, sendEvent } = await import('../src/assistant/sse.js');
  const early = Object.assign(new EventEmitter(), { destroyed: true, writableEnded: false, write: () => assert.fail() });
  assert.ok(responseAbortController(early).signal.aborted);
  sendEvent(early, 'token', { token: 'ignored' });
  const response = Object.assign(new EventEmitter(), { destroyed: false, writableEnded: false });
  const c = responseAbortController(response);
  response.emit('close');
  assert.ok(c.signal.aborted);
  const normal = Object.assign(new EventEmitter(), { destroyed: false, writableEnded: true });
  const n = responseAbortController(normal);
  normal.emit('close');
  assert.equal(n.signal.aborted, false);
});
