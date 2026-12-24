import { useEffect, useRef } from 'react';
import { useTheme } from '../context/ThemeContext.jsx';
import { COL, MIN_R, grow, regrow, scoop, settle, stackBalls } from '../lib/snow.js';
import { drawBalls } from '../lib/snowDraw.js';

/*
 * Falling snow on a click-through canvas. Flakes settle on the top edge of any
 * element marked `data-snow`. Drag across a pile to roll a snowball; drop smaller
 * balls on bigger ones to build a snowman on the `data-snow="floor"` line. Ball
 * positions are relative to that line, so the snowman scrolls with the page.
 */

const MAX_DEPTH = 12;
const MAX_BALLS = 9;

export default function SnowEffect() {
  const ref = useRef(null);
  const { isDark } = useTheme();
  const color = useRef('#fff');
  color.current = isDark ? 'rgba(255,255,255,0.9)' : 'rgba(125,165,215,0.85)';

  useEffect(() => {
    const canvas = ref.current;
    const ctx = canvas.getContext('2d');
    const piles = new Map(); // element -> Float32Array of depths
    let flakes = [];
    let surfaces = [];
    let width = 0;
    let height = 0;
    let frame = 0;
    let last = performance.now();
    let scanned = 0;
    let balls = [];
    let held = null; // the ball being rolled or moved
    let stage = null; // the line the balls stand on

    const newFlake = (y) => ({
      x: Math.random() * width,
      y,
      r: 1 + Math.random() * 2.2,
      speed: 30 + Math.random() * 50,
      phase: Math.random() * Math.PI * 2,
    });

    const resize = () => {
      const ratio = window.devicePixelRatio || 1;
      width = window.innerWidth;
      height = window.innerHeight;
      canvas.width = width * ratio;
      canvas.height = height * ratio;
      ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
      const count = width < 768 ? 45 : 130;
      flakes = Array.from({ length: count }, () => newFlake(Math.random() * height));
    };

    const scan = () => {
      const found = new Set(document.querySelectorAll('[data-snow]'));
      found.forEach((el) => {
        const cols = Math.floor(el.offsetWidth / COL);
        // Start with a thin layer so there is something to roll straight away.
        if (piles.get(el)?.length !== cols) {
          piles.set(el, Float32Array.from({ length: cols }, () => 3.5 + Math.random() * 3));
        }
      });
      piles.forEach((_, el) => !found.has(el) && piles.delete(el));
      stage = document.querySelector('[data-snow="floor"]');
      if (!stage) {
        balls = [];
        held = null;
      }
    };

    const drawPile = (pile, left, base) => {
      ctx.beginPath();
      ctx.moveTo(left, base);
      pile.forEach((depth, i) => ctx.lineTo(left + i * COL + COL / 2, base - depth));
      ctx.lineTo(left + pile.length * COL, base);
      ctx.fill();
    };

    const tick = (now) => {
      const dt = Math.min((now - last) / 1000, 0.05);
      last = now;
      if (now - scanned > 500) {
        scan();
        scanned = now;
      }
      surfaces = [...piles].map(([el, pile]) => ({ pile, box: el.getBoundingClientRect() }));

      // Not while rolling, or one spot could be scooped forever.
      if (!held) piles.forEach((pile) => regrow(pile, dt * 0.7, 5));

      ctx.clearRect(0, 0, width, height);
      ctx.fillStyle = color.current;

      flakes.forEach((f, n) => {
        const before = f.y;
        f.phase += dt;
        f.y += f.speed * dt;
        f.x = (f.x + Math.sin(f.phase) * 14 * dt + width) % width;

        // Only about half the flakes stick to elements, so snow also reaches lower ones.
        if (n % 2 === 0) {
          const hit = surfaces.find(({ pile, box }) => {
            const i = Math.floor((f.x - box.left) / COL);
            if (i < 0 || i >= pile.length) return false;
            const top = box.top - pile[i];
            return before <= top && f.y >= top;
          });
          if (hit) {
            settle(hit.pile, Math.floor((f.x - hit.box.left) / COL), MAX_DEPTH);
            flakes[n] = newFlake(-5);
            return;
          }
        }
        if (f.y > height) {
          flakes[n] = newFlake(-5);
          return;
        }
        ctx.beginPath();
        ctx.arc(f.x, f.y, f.r, 0, Math.PI * 2);
        ctx.fill();
      });

      surfaces.forEach(({ pile, box }) => drawPile(pile, box.left, box.top + 1));

      if (stage) {
        const box = stage.getBoundingClientRect();
        const loose = balls.filter((ball) => ball !== held);
        const places = stackBalls(loose, 0);
        loose.forEach((ball) => {
          const place = places.get(ball);
          ball.x = Math.min(box.width - ball.r, Math.max(ball.r, place.x));
          if (ball.y < place.y) {
            ball.vy = (ball.vy || 0) + 900 * dt; // fall
            ball.y = Math.min(place.y, ball.y + ball.vy * dt);
          } else {
            ball.vy = 0;
            ball.y = Math.max(place.y, ball.y - 300 * dt); // lift onto a bigger ball
          }
          ball.on = ball.y === place.y ? place.on : null;
        });
        // Draw from the bottom up, so each ball overlaps the one beneath it.
        balls.sort((a, b) => b.y - a.y);
        ctx.save();
        ctx.translate(box.left, box.top);
        drawBalls(ctx, balls, '#f7faff', held);
        ctx.restore();
      }
      frame = requestAnimationFrame(tick);
    };

    const allPiles = () =>
      surfaces.map(({ pile, box }) => ({ pile, left: box.left, base: box.top }));

    // Pointer position measured from the start of the floor line.
    const local = (e) => {
      const box = stage.getBoundingClientRect();
      return { x: e.clientX - box.left, y: e.clientY - box.top };
    };

    const ballAt = ({ x, y }) =>
      [...balls].reverse().find((b) => Math.hypot(x - b.x, y - b.y) <= b.r + 6);

    // Is there enough snow under this point to pick up?
    const snowAt = (x, y) =>
      allPiles().some(({ pile, left, base }) => {
        const depth = pile[Math.floor((x - left) / COL)] ?? 0;
        return depth > 3 && y >= base - depth - 10 && y <= base + 4;
      });

    const down = (e) => {
      if (e.button !== 0 || !stage) return;
      // The header and tab bar sit above the canvas; leave their taps alone.
      if (e.target.closest('header, nav, [role="dialog"]')) return;
      held = ballAt(local(e)) ?? null;
      if (!held && balls.length < MAX_BALLS && snowAt(e.clientX, e.clientY)) {
        held = { ...local(e), r: MIN_R };
        balls.push(held);
      }
      if (held) e.preventDefault(); // no text selection while dragging
    };

    const move = (e) => {
      if (!held || !stage) return;
      Object.assign(held, local(e));
      held.vy = 0;
      held.moved = true;
      for (const { pile, left, base } of allPiles()) {
        if (Math.abs(e.clientY - base) <= held.r + MAX_DEPTH) {
          held.r = grow(held.r, scoop(pile, left, e.clientX, held.r * 0.6));
        }
      }
    };

    const swallow = (e) => {
      e.preventDefault();
      e.stopPropagation();
    };

    const up = () => {
      if (!held) return;
      // A drag must not also click the button underneath.
      if (held.moved) {
        window.addEventListener('click', swallow, { capture: true, once: true });
        setTimeout(() => window.removeEventListener('click', swallow, { capture: true }), 0);
      }
      held.moved = false;
      held = null;
    };

    // Stops a finger drag on snow from scrolling the page instead.
    const touch = (e) => {
      if (held && e.cancelable) e.preventDefault();
    };

    resize();
    window.addEventListener('resize', resize);
    window.addEventListener('pointerdown', down);
    window.addEventListener('pointermove', move, { passive: true });
    window.addEventListener('pointerup', up);
    window.addEventListener('pointercancel', up);
    window.addEventListener('touchmove', touch, { passive: false });
    frame = requestAnimationFrame(tick);

    return () => {
      cancelAnimationFrame(frame);
      window.removeEventListener('resize', resize);
      window.removeEventListener('pointerdown', down);
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
      window.removeEventListener('pointercancel', up);
      window.removeEventListener('touchmove', touch);
    };
  }, []);

  return <canvas ref={ref} aria-hidden className="pointer-events-none fixed inset-0 z-10 h-full w-full" />;
}
