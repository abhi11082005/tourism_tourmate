/* Draws snowballs, and dresses any stack of two or more as a snowman. */

const circle = (ctx, x, y, r, fill) => {
  ctx.fillStyle = fill;
  ctx.beginPath();
  ctx.arc(x, y, r, 0, Math.PI * 2);
  ctx.fill();
};

const line = (ctx, points, width, stroke) => {
  ctx.strokeStyle = stroke;
  ctx.lineWidth = width;
  ctx.lineCap = 'round';
  ctx.beginPath();
  points.forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y)));
  ctx.stroke();
};

function dress(ctx, head, body) {
  const { x, y, r } = head;
  // Twig arms on the ball under the head.
  [-1, 1].forEach((side) => {
    const from = [x + side * body.r * 0.85, body.y - body.r * 0.2];
    const to = [x + side * (body.r + 18), body.y - body.r * 0.8];
    line(ctx, [from, to], 3, '#8b5e3c');
  });
  // Scarf with a hanging end.
  line(ctx, [[x - r * 0.75, y + r * 0.7], [x, y + r * 0.95], [x + r * 0.75, y + r * 0.7]], r * 0.35, '#0f9d8a');
  line(ctx, [[x + r * 0.45, y + r * 0.85], [x + r * 0.6, y + r * 1.7]], r * 0.3, '#0f9d8a');
  // Eyes, carrot nose, woollen cap.
  circle(ctx, x - r * 0.33, y - r * 0.2, r * 0.11, '#1f2433');
  circle(ctx, x + r * 0.33, y - r * 0.2, r * 0.11, '#1f2433');
  line(ctx, [[x, y + r * 0.1], [x + r * 0.7, y + r * 0.25]], r * 0.18, '#f4793b');
  ctx.fillStyle = '#c0392b';
  ctx.beginPath();
  ctx.arc(x, y - r * 0.55, r * 0.75, Math.PI, 0);
  ctx.fill();
  circle(ctx, x, y - r * 1.35, r * 0.2, '#f5e6d3');
}

export function drawBalls(ctx, balls, snow, held) {
  balls.forEach((b) => {
    circle(ctx, b.x, b.y, b.r, snow);
    ctx.strokeStyle = 'rgba(90,130,180,0.55)';
    ctx.lineWidth = 1.5;
    ctx.stroke();
  });
  // A head is a ball resting on another, with nothing on top of it.
  balls
    .filter((b) => b !== held && b.on && b.on !== held && !balls.some((o) => o.on === b))
    .forEach((head) => dress(ctx, head, head.on));
}
