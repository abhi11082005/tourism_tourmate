import { test } from 'node:test';
import assert from 'node:assert/strict';
import { MAX_R, grow, regrow, scoop, settle, stackBalls } from '../src/lib/snow.js';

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

test('a small ball over a big one sits on its centre', () => {
  const big = { x: 100, y: 0, r: 26 };
  const small = { x: 115, y: -200, r: 14 };
  const places = stackBalls([small, big], 0);
  assert.equal(places.get(small).on, big);
  assert.equal(places.get(small).x, 100);
});

test('a big ball dropped on a small one goes underneath and lifts it', () => {
  const small = { x: 100, y: -10, r: 10 };
  const big = { x: 104, y: -200, r: 25 };
  const places = stackBalls([small, big], 0);
  assert.equal(places.get(big).y, -25);
  assert.equal(places.get(small).on, big);
});

test('balls in one column never share a place, whatever the order', () => {
  const balls = [10, 26, 18, 18].map((r) => ({ x: 100, y: 0, r }));
  const ys = [...stackBalls(balls, 0).values()].map((p) => p.y);
  assert.equal(new Set(ys).size, balls.length);
});

test('balls far apart each rest on the floor', () => {
  const a = { x: 100, y: 0, r: 20 };
  const b = { x: 300, y: 0, r: 8 };
  const places = stackBalls([a, b], 0);
  assert.equal(places.get(a).y, -20);
  assert.equal(places.get(b).y, -8);
});

test('scooped snow grows back without lowering deeper columns', () => {
  const pile = new Float32Array([0, 4.5, 11]);
  regrow(pile, 1, 5);
  assert.deepEqual([...pile], [1, 5, 11]);
});
