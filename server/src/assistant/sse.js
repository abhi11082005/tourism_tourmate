/** Server-Sent Events helpers shared by the assistant routes. */

export function openSse(res) {
  res.writeHead(200, {
    'content-type': 'text/event-stream',
    'cache-control': 'private, no-store, no-transform',
    connection: 'keep-alive',
    'x-accel-buffering': 'no',
  });
}

/** No-op once the client has gone, so a dropped tab never throws mid-graph. */
export function sendEvent(res, event, data) {
  if (res.writableEnded || res.destroyed) return;
  res.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
}

/** Track disconnects before any awaited DB/graph preparation, not only after
 * SSE opens (which may be too late if a visitor closes the chat immediately). */
export function responseAbortController(res) {
  const controller = new AbortController();
  if (res.destroyed && !res.writableEnded) controller.abort();
  res.once('close', () => { if (!res.writableEnded) controller.abort(); });
  return controller;
}
