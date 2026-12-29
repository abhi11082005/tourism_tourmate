import { ThinkingDots } from './Spinner.jsx';
import { useCallback, useEffect, useId, useRef, useState, useSyncExternalStore } from 'react';
import { Mic, Square } from 'lucide-react';
import { Link } from 'react-router-dom';
import { assistantSources } from '../lib/assistantSources.js';
import {
  createAssistantVoice,
  getSpeechRecognition,
  getVoiceLanguage,
  MAX_ASSISTANT_DRAFT,
} from '../lib/assistantVoice.js';
import { assistantSession, chatAssistant, loadAssistantHistory } from '../lib/api.js';
import { useGeolocation } from '../hooks/useGeolocation.js';
import AssistantBlocks from './assistant/AssistantBlocks.jsx';
import AssistantMessage from './assistant/AssistantMessage.js';

/*
 * TourMate assistant chat panel.
 *
 * Two modes, one component:
 *   - on a tour page (`tourId` set): "Ask the expert" about that tour;
 *   - anywhere else (no `tourId`): the central chatbot — discover tours, offers,
 *     places near you.
 *
 * The server emits grounded text after selecting evidence; structured cards
 * may arrive earlier while the answer is being prepared.
 *
 * Tokens are buffered and flushed once per animation frame. Calling setState on
 * every token (there can be 200) is what makes a streaming chat stutter.
 *
 * Location is shared only when the traveller taps "Use my location" — the
 * browser permission prompt never appears on its own.
 */

const TOUR_SUGGESTIONS = [
  'Is the AC coach worth it?',
  'What is included in the price?',
  'How many seats are left this weekend?',
  'What happens if I cancel three days before?',
];

const CENTRAL_SUGGESTIONS = [
  'Cheapest tours under ₹3000',
  'Any offers running right now?',
  'What is near me?',
  'Find a heritage tour',
];

export default function AssistantPanel(props) {
  const session = useSyncExternalStore(assistantSession.subscribe, assistantSession.snapshot);
  // Each account gets its own mounted UI, including private status cards,
  // drafts and location. Keep the external prompt guard across account changes.
  const consumedPrompt = useRef(null);
  return <AssistantConversation key={session} {...props} consumedPrompt={consumedPrompt} />;
}

function AssistantConversation({ tourId, requestedPrompt, active = true, consumedPrompt }) {
  const [messages, setMessages] = useState([]);
  const [draft, setDraft] = useState('');
  const [streaming, setStreaming] = useState(false);
  const [historyReady, setHistoryReady] = useState(false);
  const [compact, setCompact] = useState(false);
  const [shared, setShared] = useState(null); // { lat, lng } once the traveller opts in
  const [voicePhase, setVoicePhase] = useState('idle');
  const [voiceError, setVoiceError] = useState('');
  const [VoiceRecognition] = useState(() => getSpeechRecognition());
  const voiceRef = useRef(null);
  const inputId = useId();
  const voiceBusy = voicePhase !== 'idle';

  const abortRef = useRef(null);
  const bufferRef = useRef('');
  const frameRef = useRef(0);
  const scrollRef = useRef(null);
  const panelRef = useRef(null);
  const followLatest = useRef(true);

  // `request` only fires from the button below; `auto` stays false on purpose.
  const geo = useGeolocation();
  const askedForLocation = useRef(false);

  const suggestions = tourId ? TOUR_SUGGESTIONS : CENTRAL_SUGGESTIONS;

  useEffect(() => () => {
    const pending = abortRef.current;
    abortRef.current = null;
    pending?.abort();
    cancelAnimationFrame(frameRef.current);
    frameRef.current = 0;
    bufferRef.current = '';
  }, []);
  useEffect(() => {
    if (!panelRef.current || typeof ResizeObserver === 'undefined') return undefined;
    const observer = new ResizeObserver(entries => setCompact(entries[0].contentRect.height < 245));
    observer.observe(panelRef.current);
    return () => observer.disconnect();
  }, []);

  useEffect(() => {
    const voice = createAssistantVoice({
      Recognition: VoiceRecognition,
      onDraft: setDraft,
      onPhase: setVoicePhase,
      onError: setVoiceError,
    });
    voiceRef.current = voice;
    const stopWhenHidden = () => {
      if (document.hidden) voice.cancel();
    };
    document.addEventListener('visibilitychange', stopWhenHidden);
    return () => {
      voice.cancel(true);
      voiceRef.current = null;
      document.removeEventListener('visibilitychange', stopWhenHidden);
    };
  }, [VoiceRecognition]);

  // The launchers keep their panel mounted while closed. Never keep recording
  // in a hidden panel, including after Escape or tapping the backdrop.
  useEffect(() => {
    if (!active) voiceRef.current?.cancel();
  }, [active]);

  const toggleVoice = () => {
    const voice = voiceRef.current;
    if (!voice || !active || streaming) return;
    if (voice.isActive()) voice.stop();
    else voice.start(draft, getVoiceLanguage());
  };

  // Only load history when the panel is opened. Allow typing during restore,
  // but don't race a new turn against history or hide earlier messages.
  useEffect(() => {
    if (!active || historyReady) return undefined;
    const controller = new AbortController();
    const timer = setTimeout(() => { controller.abort(); setHistoryReady(true); }, 8000);
    loadAssistantHistory({ signal: controller.signal }).then((past) => {
      if (controller.signal.aborted) return;
      clearTimeout(timer);
      setMessages((prev) => prev.length ? prev : past.map((m) => ({ role: m.role, text: m.text, sources: assistantSources(m.sources) })));
      setHistoryReady(true);
    });
    return () => { clearTimeout(timer); controller.abort(); };
  }, [active, historyReady]);

  useEffect(() => {
    if (followLatest.current) scrollRef.current?.scrollTo({ top: scrollRef.current.scrollHeight });
  }, [messages, active]);

  // A tall booking card otherwise lands at its pay button on small screens.
  // Once streaming finishes, show the date/seat choices first, without moving the page.
  useEffect(() => {
    if (!followLatest.current || streaming || !messages.at(-1)?.blocks?.some((b) => b.type === 'quote')) return;
    const panel = scrollRef.current;
    const cards = panel?.querySelectorAll('[data-assistant-quote]');
    const card = cards?.[cards.length - 1];
    if (panel && card) {
      panel.scrollTo({ top: panel.scrollTop + card.getBoundingClientRect().top - panel.getBoundingClientRect().top });
    }
  }, [streaming, messages]);

  useEffect(() => {
    if (askedForLocation.current && geo.state === 'granted' && geo.isPrecise) {
      setShared({ lat: geo.coords.lat, lng: geo.coords.lng });
    }
  }, [geo.state, geo.isPrecise, geo.coords.lat, geo.coords.lng]);

  const flush = useCallback(() => {
    frameRef.current = 0;
    const chunk = bufferRef.current;
    if (!chunk) return;
    bufferRef.current = '';
    setMessages((prev) => {
      const next = [...prev];
      const last = next[next.length - 1];
      if (last?.role === 'assistant') next[next.length - 1] = { ...last, text: last.text + chunk };
      return next;
    });
  }, []);

  const patchLast = useCallback(
    (patch) =>
      setMessages((prev) => {
        const next = [...prev];
        const last = next[next.length - 1];
        if (last?.role === 'assistant') next[next.length - 1] = { ...last, ...patch(last) };
        return next;
      }),
    []
  );

  const ask = useCallback(
    async (question) => {
      const trimmed = question.trim();
      if (trimmed.length < 2 || !active || !historyReady || abortRef.current) return;

      // External prompts may arrive while a recording is active.
      // Cancel the old recognition so late events cannot overwrite the new draft.
      voiceRef.current?.cancel();
      setVoiceError('');
      const controller = new AbortController();
      abortRef.current = controller;

      followLatest.current = true;
      setDraft('');
      setStreaming(true);
      setMessages((prev) => [
        ...prev,
        { role: 'user', text: trimmed },
        { role: 'assistant', text: '', sources: [], blocks: [] },
      ]);

      let received = false;
      let problem = null;
      const current = () => abortRef.current === controller && !controller.signal.aborted;
      try {
        await chatAssistant(
          { tourId, message: trimmed, ...(shared ? { location: shared } : {}) },
          {
            signal: controller.signal,
            onSources: (sources) => { if (current()) patchLast(() => ({ sources: assistantSources(sources) })); },
            onUi: (blocks) => {
              if (!current()) return;
              received ||= blocks.length > 0;
              patchLast((m) => ({ blocks: [...(m.blocks ?? []), ...blocks] }));
            },
            onToken: (token) => {
              if (!current()) return;
              received ||= token.trim().length > 0;
              bufferRef.current += token;
              if (!frameRef.current) frameRef.current = requestAnimationFrame(flush);
            },
          }
        );
        if (!received) problem = 'No response was received. Please try again.';
      } catch (err) {
        problem = controller.signal.aborted || err.name === 'AbortError'
          ? 'Response stopped.' : (err.name === 'TypeError' ? 'Network connection failed. Check your connection and try again.' : err.message || 'The assistant is unavailable. Please try again.');
      } finally {
        if (abortRef.current === controller) {
          cancelAnimationFrame(frameRef.current);
          frameRef.current = 0;
          flush();
          if (problem || controller.signal.aborted) {
            // Never leave an actionable quote from an incomplete turn. Preserve
            // partial text as interrupted and let the traveller edit/retry.
            patchLast(() => ({ status: problem ?? 'Response stopped.', blocks: [], sources: [] }));
            setDraft((currentDraft) => currentDraft || trimmed);
          }
          abortRef.current = null;
          setStreaming(false);
        }
      }
    },
    [active, historyReady, flush, patchLast, shared, tourId]
  );

  useEffect(() => {
    if (!active || !historyReady || !requestedPrompt || consumedPrompt.current === requestedPrompt || streaming) return;
    consumedPrompt.current = requestedPrompt;
    ask(requestedPrompt.text);
  }, [requestedPrompt, active, historyReady, streaming, ask, consumedPrompt]);

  const shareLocation = () => {
    askedForLocation.current = true;
    geo.request();
  };

  const locating = geo.state === 'locating';

  return (
    <section
      ref={panelRef}
      className="card flex h-full min-h-0 min-w-0 flex-col p-3 sm:p-4 text-ink-900 shadow-xl dark:text-sand-50"
      aria-label={tourId ? 'Ask the expert' : 'TourMate assistant'}
    >
      <header className="mb-2 shrink-0 sm:mb-3">
        <h3 className="pr-8 text-sm font-semibold">{tourId ? 'Ask the expert' : 'TourMate assistant'}</h3>
      </header>

      <div
        ref={scrollRef}
        className="min-h-0 min-w-0 flex-1 space-y-3 overflow-y-auto overflow-x-hidden overscroll-contain pr-1"
        role="log"
        aria-label="Chat messages"
        aria-live="polite"
        aria-busy={streaming || !historyReady}
        onScroll={(e) => { const el = e.currentTarget; followLatest.current = el.scrollHeight - el.scrollTop - el.clientHeight < 64; }}
      >
        {!historyReady ? <p role="status" className="faint text-xs">Loading conversation…</p> : messages.length === 0 && (
          <div className="flex flex-wrap gap-2">
            {suggestions.map((s) => (
              <button key={s} type="button" className="chip min-h-11 text-left" disabled={voiceBusy || !historyReady || streaming} onClick={() => { if (!voiceRef.current?.isActive()) ask(s); }}>
                {s}
              </button>
            ))}
          </div>
        )}

        {messages.map((m, i) => {
          const sources = assistantSources(m.sources);
          const isUser = m.role === 'user';
          const waiting = !m.text && streaming && i === messages.length - 1;
          return (
            <div key={i} className="min-w-0 space-y-2">
              {(m.text || waiting || m.status) && (
                <article
                  className={`max-w-[90%] break-words rounded-2xl px-3 py-2 text-sm ${
                    isUser
                      ? 'ml-auto bg-ink-800 text-sand-50 dark:bg-sand-300 dark:text-ink-900'
                      : 'bg-sand-100 text-ink-900 dark:bg-ink-800 dark:text-sand-50'
                  }`}
                >
                  {m.text
                    ? isUser
                      ? <span className="whitespace-pre-wrap">{m.text}</span>
                      : <AssistantMessage text={m.text} streaming={streaming && i === messages.length - 1} />
                    : waiting ? <ThinkingDots /> : null}
                  {m.status && <p className="mt-1 text-xs text-red-700 dark:text-red-300" role="status">{m.status}</p>}
                  {!isUser && m.text && sources.length > 0 && !(streaming && i === messages.length - 1) && (
                    <div className="mt-2 border-t border-sand-300/70 pt-2 text-xs dark:border-ink-600" aria-label="Sources">
                      <details>
                        <summary className="cursor-pointer font-medium">Sources ({sources.length})</summary>
                        <ul className="mt-1.5 space-y-1">
                          {sources.map((source) => (
                            <li key={source.label + '|' + source.href} className="break-words">
                              {source.href ? <Link className="underline underline-offset-2" to={source.href}>{source.label}</Link> : <span>{source.label}</span>}
                            </li>
                          ))}
                        </ul>
                      </details>
                    </div>
                  )}
                </article>
              )}
              {/* Cards (prices, dates, tours) sit under the text at full width, on the panel itself. */}
              {m.blocks?.length > 0 && !(streaming && i === messages.length - 1) && <AssistantBlocks blocks={m.blocks} />}
            </div>
          );
        })}
      </div>

      {!compact && <div className="mt-2 flex shrink-0 flex-wrap items-center justify-between gap-2 text-xs">
        {shared ? (
          <span className="faint">Using your location</span>
        ) : (
          <button
            type="button"
            className="chip min-h-9"
            onClick={shareLocation}
            disabled={locating}
            aria-busy={locating}
          >
            {locating ? 'Locating…' : 'Use my location'}
          </button>
        )}
        {geo.state === 'denied' && !shared && (
          <span className="faint">Location blocked — name a city instead.</span>
        )}
      </div>}

      <form
        className="mt-2 flex min-w-0 shrink-0 gap-2"
        onSubmit={(e) => {
          e.preventDefault();
          if (!voiceRef.current?.isActive()) ask(draft);
        }}
      >
        <label className="sr-only" htmlFor={inputId}>
          Your question
        </label>
        <input
          id={inputId}
          className="field min-w-0 flex-1 text-base sm:text-sm"
          placeholder="Ask TourMate…"
          value={draft}
          maxLength={MAX_ASSISTANT_DRAFT}
          readOnly={voiceBusy}
          onChange={(e) => { setDraft(e.target.value); setVoiceError(''); }}
        />
        {VoiceRecognition && (
          <button
            type="button"
            className={`relative grid h-11 w-11 shrink-0 place-items-center rounded-xl border transition
              focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sand-500 disabled:cursor-not-allowed disabled:opacity-50 ${
              voiceBusy
                ? 'border-red-400 bg-red-50 text-red-700 dark:bg-red-950 dark:text-red-300'
                : 'border-sand-300 text-ink-700 hover:bg-sand-100 dark:border-ink-600 dark:text-sand-200 dark:hover:bg-ink-800'
            }`}
            aria-label={voiceBusy ? 'Stop voice recording' : 'Start voice recording'}
            aria-pressed={voiceBusy}
            title={voiceBusy ? 'Stop recording' : 'Voice input (browser speech service)'}
            onClick={toggleVoice}
            disabled={streaming || !historyReady || !active || voicePhase === 'stopping'}
          >
            {voicePhase === 'listening' && (
              <span className="pointer-events-none absolute inset-1 rounded-lg border border-red-400 motion-safe:animate-pulse" aria-hidden />
            )}
            {voiceBusy ? <Square className="h-5 w-5" aria-hidden /> : <Mic className="h-5 w-5" aria-hidden />}
          </button>
        )}
        {streaming ? (
          <button type="button" className="btn-ghost shrink-0 !px-3" onClick={() => abortRef.current?.abort()}>
            Stop
          </button>
        ) : (
          <button type="submit" className="btn-primary shrink-0 !px-3" disabled={!historyReady || voiceBusy || draft.trim().length < 2}>
            Ask
          </button>
        )}
      </form>
      {voiceBusy && (
        <p role="status" className="mt-1 shrink-0 text-xs text-red-700 dark:text-red-300">
          {voicePhase === 'starting' ? 'Waiting for microphone…' : voicePhase === 'stopping' ? 'Finishing transcription…' : 'Listening… tap stop when finished.'}
        </p>
      )}
      {voiceError && <p role="alert" className="notice-error mt-1 shrink-0 !p-2 !text-xs">{voiceError}</p>}
    </section>
  );
}

