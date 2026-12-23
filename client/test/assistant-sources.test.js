import { test } from 'node:test';
import assert from 'node:assert/strict';
import { assistantSources } from '../src/lib/assistantSources.js';
test('sources show safe internal tour and account references, deduplicated', () => {
  const a = {label:'Kedarnath · Day 1',href:'/tours/kedarnath-yatra'};
  const b = {label:'Payments & refunds',href:'/dashboard/payments'};
  assert.deepEqual(assistantSources([a,a,b]),[a,b]);
});
test('generated, external, encoded, and unknown links cannot navigate', () => {
  for (const href of ['https://evil.test','//evil.test','javascript:alert(1)','/tours/%2e%2e','/admin','/tours/x?redirect=evil','/dashboard/trips#x']) {
    assert.deepEqual(assistantSources([{label:'Source',href}]),[{label:'Source',href:null}]);
  }
  assert.deepEqual(assistantSources([{kind:'live',ref:'availability'},null]),[]);
  assert.deepEqual(assistantSources(null),[]);
});
