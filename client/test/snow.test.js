import { test } from 'node:test';
import assert from 'node:assert/strict';
import { MAX_R, grow, regrow, restingPlace, scoop, settle } from '../src/lib/snow.js';

test('a pile never exceeds its maximum depth', () => {
  const pile = new Float32Array(20);
  for (let n = 0; n < 500; n += 1) settle(pile, 10, 12);
  assert.ok(Math.max(...pile) <= 12);
});

test('settling at the edges stays inside the pile', () => {
  const pile = new Float32Array(3);
  settle(pile, 0, 12);
  settle(pile, 2, 12);
  assert.equal(pile.length, 3);
});

test('scoop removes snow once and ignores places outside the pile', () => {
  const pile = new Float32Array(10).fill(5);
  assert.ok(scoop(pile, 100, 120, 8) > 0);
  assert.equal(scoop(pile, 100, 120, 8), 0);
  assert.equal(scoop(pile, 100, 900, 8), 0);
});

test('a ball grows with snow but stops at the maximum', () => {
  assert.ok(grow(8, 40) > 8);
  assert.equal(grow(8, 1e6), MAX_R);
});

test('a small ball dropped over a big one stacks on its centre', () => {
  const base = { x: 100, y: 470, r: 30 };
  const rest = restingPlace({ x: 115, y: 300, r: 20 }, [base], 500);
  assert.equal(rest.on, base);
  assert.equal(rest.x, 100);
  assert.ok(rest.y < base.y - base.r);
});

test('a big ball does not stack on a small one, and a miss lands on the floor', () => {
  const small = { x: 100, y: 490, r: 10 };
  assert.equal(restingPlace({ x: 100, y: 300, r: 30 }, [small], 500).on, null);
  assert.equal(restingPlace({ x: 300, y: 300, r: 8 }, [small], 500).y, 492);
});

test('scooped snow grows back without lowering deeper columns', () => {
  const pile = new Float32Array([0, 4.5, 11]);
  regrow(pile, 1, 5);
  assert.deepEqual([...pile], [1, 5, 11]);
});
