/*
 * Snow pile and snowball rules, kept free of canvas and DOM so they can be tested.
 * A pile is an array of depths, one per COL px. A ball is { x, y, r } in screen px.
 */

export const COL = 4;
export const MIN_R = 7;
export const MAX_R = 26;

export function settle(pile, i, max) {
  for (let o = -2; o <= 2; o += 1) {
    const j = i + o;
    if (j >= 0 && j < pile.length) {
      // Thinner near the ends, so a pile looks rounded rather than boxed.
      const edge = Math.min(1, (Math.min(j, pile.length - 1 - j) + 1) / 4);
      pile[j] = Math.min(max * edge, pile[j] + (1.2 - Math.abs(o) * 0.4));
    }
  }
}

/** Removes the snow within `reach` px of x and returns how much was picked up. */
export function scoop(pile, left, x, reach) {
  const from = Math.max(0, Math.floor((x - reach - left) / COL));
  const to = Math.min(pile.length - 1, Math.floor((x + reach - left) / COL));
  let taken = 0;
  for (let i = from; i <= to; i += 1) {
    taken += pile[i];
    pile[i] = 0;
  }
  return taken;
}

/** A ball grows by area, so it gets harder to grow as it gets bigger. */
export const grow = (r, taken) => Math.min(MAX_R, Math.sqrt(r * r + taken * 1.6));

/**
 * Where a released ball comes to rest: on a smaller-or-similar ball's bigger
 * neighbour below (snapped to its centre, so stacking is easy), else on the floor.
 */
export function restingPlace(ball, others, floor) {
  let best = { y: floor - ball.r, x: ball.x, on: null };
  for (const o of others) {
    const top = o.y - o.r;
    const fits = ball.r <= o.r * 1.1;
    const over = Math.abs(ball.x - o.x) <= o.r;
    const y = top - ball.r * 0.75; // sink in a little
    if (fits && over && ball.y <= o.y && y < best.y) best = { y, x: o.x, on: o };
  }
  return best;
}

/** Slowly refills scooped columns, so there is always snow to roll again. */
export function regrow(pile, amount, upTo) {
  for (let i = 0; i < pile.length; i += 1) {
    if (pile[i] < upTo) pile[i] = Math.min(upTo, pile[i] + amount);
  }
}
