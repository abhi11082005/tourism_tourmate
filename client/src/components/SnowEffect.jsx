import { useEffect, useRef } from 'react';
import { useTheme } from '../context/ThemeContext.jsx';

/*
 * Falling snow on a click-through canvas. Flakes settle on the top edge of any
 * element marked `data-snow`, and on the bottom of the screen. Moving the mouse
 * or a finger over a pile brushes it away.
 */

const COL = 4; // px width of one pile column
const MAX_DEPTH = 12;
const GROUND_DEPTH = 28;

function settle(pile, i, max) {
  for (let o = -2; o <= 2; o += 1) {
    const j = i + o;
    if (j >= 0 && j < pile.length) {
      // Thinner near the ends, so a pile looks rounded rather than boxed.
      const edge = Math.min(1, (Math.min(j, pile.length - 1 - j) + 1) / 4);
      pile[j] = Math.min(max * edge, pile[j] + (1.2 - Math.abs(o) * 0.4));
    }
  }
}

// On phones the tab bar covers the bottom 64px.
const floorY = () => window.innerHeight - (window.innerWidth < 768 ? 64 : 0);

export default function SnowEffect() {
  const ref = useRef(null);
  const { isDark } = useTheme();
  const color = useRef('#fff');
  color.current = isDark ? 'rgba(255,255,255,0.9)' : 'rgba(125,165,215,0.85)';

  useEffect(() => {
    const canvas = ref.current;
    const ctx = canvas.getContext('2d');
    const piles = new Map(); // element -> Float32Array of depths
    let ground = new Float32Array(0);
    let flakes = [];
    let surfaces = [];
    let width = 0;
    let height = 0;
    let frame = 0;
    let last = performance.now();
    let scanned = 0;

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
      ground = new Float32Array(Math.ceil(width / COL));
      const count = width < 768 ? 45 : 130;
      flakes = Array.from({ length: count }, () => newFlake(Math.random() * height));
    };

    const scan = () => {
      const found = new Set(document.querySelectorAll('[data-snow]'));
      found.forEach((el) => {
        const cols = Math.floor(el.offsetWidth / COL);
        if (piles.get(el)?.length !== cols) piles.set(el, new Float32Array(cols));
      });
      piles.forEach((_, el) => !found.has(el) && piles.delete(el));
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
      const floor = floorY();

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
        const g = Math.floor(f.x / COL);
        if (f.y >= floor - ground[g]) {
          settle(ground, g, GROUND_DEPTH);
          flakes[n] = newFlake(-5);
          return;
        }
        ctx.beginPath();
        ctx.arc(f.x, f.y, f.r, 0, Math.PI * 2);
        ctx.fill();
      });

      surfaces.forEach(({ pile, box }) => drawPile(pile, box.left, box.top + 1));
      drawPile(ground, 0, floor);
      frame = requestAnimationFrame(tick);
    };

    const brushPile = (pile, left, base, x, y) => {
      if (y > base + 8 || y < base - GROUND_DEPTH - 8) return;
      const centre = Math.floor((x - left) / COL);
      for (let i = Math.max(0, centre - 5); i <= Math.min(pile.length - 1, centre + 5); i += 1) {
        pile[i] = 0;
      }
    };

    const brush = (e) => {
      surfaces.forEach(({ pile, box }) => brushPile(pile, box.left, box.top, e.clientX, e.clientY));
      brushPile(ground, 0, floorY(), e.clientX, e.clientY);
    };

    resize();
    window.addEventListener('resize', resize);
    window.addEventListener('pointermove', brush, { passive: true });
    frame = requestAnimationFrame(tick);

    return () => {
      cancelAnimationFrame(frame);
      window.removeEventListener('resize', resize);
      window.removeEventListener('pointermove', brush);
    };
  }, []);

  return <canvas ref={ref} aria-hidden className="pointer-events-none fixed inset-0 z-10 h-full w-full" />;
}
