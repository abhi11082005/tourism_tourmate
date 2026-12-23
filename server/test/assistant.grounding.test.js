import { test } from 'node:test';
import assert from 'node:assert/strict';
import { groundedAnswer } from '../src/assistant/grounding.js';
import { currentPassages, ragTools } from '../src/assistant/tools/rag.js';

const row = { kind: 'overview', similarity: 0.85, tour_title: 'Kedarnath Yatra', slug: 'kedarnath-yatra',
  content: 'Old description saying a helicopter is included.', overview: 'Travel by road to the base camp.' };
const make = (rows = [row]) => ({ question: 'How do we travel?', intent: 'rag', tour: { title: row.tour_title, slug: row.slug },
  history: [{ role: 'assistant', content: 'The helicopter is free.' }],
  toolResults: [{ name: 'tour_knowledge', group: 'rag', ok: true, status: 'success', data: { passages: currentPassages(rows) } }] });
const llm = raw => ({ configured: true, completeJson: async () => raw });
const noEvidence = /could not find verified information/;

test('vector hits use current published catalogue fields, not stale indexed text', () => {
  const [passage] = currentPassages([row]);
  assert.equal(passage.text, row.overview);
  assert.ok(!passage.text.includes('helicopter'));
});
test('low, invalid or missing similarity, deleted itinerary, unsupported kinds, unsafe slugs are rejected', () => {
  assert.deepEqual(currentPassages([
    {...row, similarity: 0.1}, {...row, similarity: null}, {...row, similarity: NaN}, {...row, similarity: Infinity},
    {...row, kind: 'itinerary_day', ref: 'day:2', itinerary: []}, {...row, kind: 'refund'},
    {...row, slug: '//evil.test'}, {...row, overview: ''},
  ]), []);
});
test('RAG selects existing evidence and links the exact tour, never trusts chat history', async () => {
  const r = await groundedAnswer(make(), { configured: true, completeJson: async messages => {
    assert.ok(!JSON.stringify(messages).includes('helicopter'));
    return '{"ids":[1]}';
  } });
  assert.match(r.answer, /Travel by road to the base camp/);
  assert.deepEqual(r.sources.map(s => [s.label, s.href]), [['Kedarnath Yatra · Overview','/tours/kedarnath-yatra']]);
});
test('model prose, fabricated ID, duplicate, malformed JSON, extra fields and empty selection abstain', async () => {
  for (const raw of ['Helicopter is free', '{"ids":[99]}', '{"ids":[1,1]}', '{"ids": [1], "answer": "Free!"}', '{"ids":[]}', '{"ids":["1"]}', '{']) {
    const r = await groundedAnswer(make(), llm(raw));
    assert.match(r.answer, noEvidence);
    assert.deepEqual(r.sources, []);
  }
});
test('no relevant evidence does not even call the model', async () => {
  const r = await groundedAnswer(make([{...row, similarity: 0.2}]), { configured: true, completeJson: async () => { assert.fail('no evidence'); } });
  assert.match(r.answer, noEvidence);
});
test('RAG provider outage and disabled model abstain, never return an arbitrary top chunk', async () => {
  for (const model of [{configured:false}, {configured:true, completeJson:async()=>{throw Error('429')}}]) {
    const r = await groundedAnswer(make(), model);
    assert.match(r.answer, noEvidence);
    assert.deepEqual(r.sources, []);
  }
});
test('direct current policy uses real tiers, not stale refund passage', async () => {
  const state = { ...make(), question: 'refund policy?', toolResults: [
    { name:'tour_policies', group:'rag', ok:true, status:'success', data:{tour:row.tour_title, slug:row.slug, refundPolicy:[{daysBefore:7,refundPercent:70}]} }
  ] };
  const r = await groundedAnswer(state, {configured:true, completeJson: async()=>assert.fail('policy must be deterministic')});
  assert.match(r.answer, /70% refund.*7 days/);
  assert.equal(r.sources[0].href, '/tours/kedarnath-yatra');
});
test('no source citation for an unavailable or failed lookup', async () => {
  for (const status of ['failed','unavailable']) {
    const r = await groundedAnswer({intent:'live',toolResults:[{name:'seat_availability',group:'live',ok:false,status}]},llm(''));
    assert.match(r.answer,/could not verify|not reachable/);
    assert.deepEqual(r.sources,[]);
  }
});
test('checkout total cannot turn an existing booking into a fabricated quote', async () => {
  const r = await groundedAnswer({intent:'booking',toolResults:[{name:'checkout_state',group:'booking',ok:true,status:'success',data:{reference:'TM-AAAA1111',status:'PENDING',totalAmount:'9999',seats:2,holdActive:false}}]},llm(''));
  assert.equal(r.answer,'Booking TM-AAAA1111: pending.');
  assert.equal(r.sources[0].href,'/dashboard/trips');
});
test('cross-tour vector retrieval is restricted to published tours and references real data', async () => {
  const tool = ragTools({ rag:{embed:async()=>[1]}, db:{query:async sql=>{
    assert.match(sql,/JOIN tours t ON t.id = c.tour_id AND t.is_published/);
    return {rows:[row]};
  }}})[0];
  const result = await tool.run({}, {question:'Overview'});
  assert.equal(result.data.passages[0].slug,row.slug);
});
