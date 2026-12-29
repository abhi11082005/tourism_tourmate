// POSTed SSE responses can split Unicode, line endings and events at arbitrary
// byte boundaries. A closed network connection is NOT a successful answer until
// the server emits its explicit terminal "done" event.
export class AssistantStreamError extends Error {
  constructor(code, message) {
    super(message);
    this.name = 'AssistantStreamError';
    this.code = code;
  }
}

function abortReason(signal) {
  return signal?.reason ?? new DOMException('Aborted', 'AbortError');
}

export async function readAssistantStream(body, { onEvent, signal, idleTimeoutMs = 30000 } = {}) {
  const reader = body.getReader();
  const decoder = new TextDecoder();
  let buffer = '';
  let event = '';
  let data = [];
  let timer;
  let onAbort;
  function read() {
    if (signal?.aborted) return Promise.reject(abortReason(signal));
    return Promise.race([
      reader.read(),
      new Promise((_, reject) => {
        timer = setTimeout(() => reject(new AssistantStreamError('ASSISTANT_TIMEOUT',
          'The assistant stopped responding. Please try again.')), idleTimeoutMs);
        onAbort = () => reject(abortReason(signal));
        signal?.addEventListener('abort', onAbort, { once: true });
      }),
    ]).finally(() => {
      clearTimeout(timer);
      signal?.removeEventListener('abort', onAbort);
    });
  }

  try {
    for (;;) {
      const { done, value } = await read();
      buffer += done ? decoder.decode() : decoder.decode(value, { stream: true });
      if (done && buffer.endsWith('\r')) buffer += '\n';
      // Delay a terminal CR by one chunk so CRLF split across reads remains one newline.
      for (;;) {
        const end = buffer.search(/[\r\n]/);
        if (end < 0 || (buffer[end] === '\r' && end === buffer.length - 1)) break;
        const line = buffer.slice(0, end);
        buffer = buffer.slice(end + (buffer.slice(end, end + 2) === '\r\n' ? 2 : 1));
        if (!line) {
          if (!data.length) { event = ''; continue; }
          let parsed;
          try { parsed = JSON.parse(data.join('\n')); }
          catch { throw new AssistantStreamError('ASSISTANT_PROTOCOL', 'The assistant returned an invalid response. Please try again.'); }
          const name = event || 'message';
          event = '';
          data = [];
          if (name === 'error') {
            throw new AssistantStreamError('ASSISTANT_STREAM',
              typeof parsed?.message === 'string' ? parsed.message : 'The assistant is unavailable right now.');
          }
          if (name === 'done') return;
          onEvent?.(name, parsed);
        } else if (!line.startsWith(':')) {
          const colon = line.indexOf(':');
          const field = colon === -1 ? line : line.slice(0, colon);
          const content = colon === -1 ? '' : line.slice(colon + 1).replace(/^ /, '');
          if (field === 'event') event = content;
          else if (field === 'data') data.push(content);
        }
      }
      if (done) throw new AssistantStreamError('ASSISTANT_INTERRUPTED', 'The response was interrupted. Please try again.');
      // A broken/malicious response must not grow an unbounded buffer.
      if (buffer.length + data.reduce((sum, line) => sum + line.length, 0) > 1048576) {
        throw new AssistantStreamError('ASSISTANT_PROTOCOL', 'The assistant returned an oversized response.');
      }
    }
  } finally {
    // Stream can still be open at done/error. Cancel before unlocking, including
    // aborted/mock readers that do not automatically observe the request signal.
    try { void reader.cancel().catch(() => {}); } catch { /* already closed */ }
    reader.releaseLock();
  }
}

// Bound the wait for the server's first response headers (SSE idle timeout
// handles the remainder); keep the external abort signal wired to the body.
export async function withAssistantResponse(fetcher, { signal, timeoutMs = 30000 } = {}, consume) {
  const controller = new AbortController();
  let timedOut = false;
  const abort = () => controller.abort(abortReason(signal));
  if (signal?.aborted) abort();
  else signal?.addEventListener('abort', abort, { once: true });
  const timeout = setTimeout(() => { timedOut = true; controller.abort(); }, timeoutMs);
  try {
    const response = await fetcher(controller.signal);
    clearTimeout(timeout);
    if (timedOut) throw new AssistantStreamError('ASSISTANT_TIMEOUT', 'The assistant took too long to connect. Please try again.');
    return await consume(response, controller.signal);
  } catch (error) {
    if (timedOut) throw new AssistantStreamError('ASSISTANT_TIMEOUT', 'The assistant took too long to connect. Please try again.');
    throw error;
  } finally {
    clearTimeout(timeout);
    signal?.removeEventListener('abort', abort);
    controller.abort(); // no unfinished network body after a turn settles
  }
}
