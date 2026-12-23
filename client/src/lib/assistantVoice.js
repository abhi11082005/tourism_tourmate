// Web Speech API adapter. The browser owns audio capture and recognition;
// TourMate only receives transcript text, and never submits it automatically.
export const MAX_ASSISTANT_DRAFT = 500;

export function getSpeechRecognition(scope = typeof window === 'undefined' ? undefined : window) {
  if (!scope || scope.isSecureContext === false) return null;
  return [scope.SpeechRecognition, scope.webkitSpeechRecognition].find((api) => typeof api === 'function') || null;
}

// Use the browser's primary preferred language without adding UI controls.
// The browser speech API still needs one recognition language per session.
export function getVoiceLanguage(browser = typeof navigator === 'undefined' ? undefined : navigator) {
  const preferred = browser?.language || browser?.languages?.[0] || '';
  return /^hi(?:[-_]|$)/i.test(preferred) ? 'hi-IN' : 'en-IN';
}

export function voiceErrorMessage(code) {
  switch (code) {
    case 'not-allowed':
    case 'service-not-allowed':
    case 'NotAllowedError':
    case 'SecurityError':
      return 'Microphone permission was blocked. Allow microphone access in your browser and try again.';
    case 'audio-capture':
      return 'No microphone is available. Check your microphone connection or settings.';
    case 'no-speech':
      return 'No speech detected. Try speaking again.';
    case 'network':
      return 'Voice recognition needs a working connection. Try again or type your question.';
    case 'language-not-supported':
      return 'Voice input is unavailable for your browser language. Type your question instead.';
    case 'start-timeout':
      return 'Microphone start timed out. Check microphone permission and try again.';
    case 'stop-timeout':
      return 'Voice transcription timed out. Review the text before sending or try again.';
    case 'aborted':
      return '';
    default:
      return 'Voice recognition could not start or finish. Try again or type your question.';
  }
}

export function composeVoiceDraft(base, results) {
  // Each result event includes the complete list for the current session.
  // Rebuild it rather than appending the same interim/final words again.
  const speech = Array.from(results || [])
    .map((result) => (result[0]?.transcript ?? '').trim())
    .filter(Boolean)
    .join(' ');
  return (speech ? [base.trimEnd(), speech].filter(Boolean).join(' ') : base)
    .slice(0, MAX_ASSISTANT_DRAFT);
}

export function createAssistantVoice({ Recognition, onDraft, onPhase, onError }) {
  let session = null;

  function release(current, abort = false, silent = false) {
    if (session !== current) return;
    session = null;
    clearTimeout(current.timer);
    const recognition = current.recognition;
    // Invalidate the old recognizer before aborting: some engines emit events late.
    recognition.onstart = null;
    recognition.onresult = null;
    recognition.onerror = null;
    recognition.onend = null;
    recognition.onnomatch = null;
    if (abort) {
      try { recognition.abort(); } catch { /* already closed */ }
    }
    if (!silent) onPhase('idle');
  }

  function cancel(silent = false) {
    if (session) release(session, true, silent);
  }

  function stop() {
    const current = session;
    if (!current || current.phase === 'stopping') return;
    if (current.phase === 'starting') {
      // A permission prompt may still be open, so don't leave the mic armed.
      cancel();
      return;
    }
    current.phase = 'stopping';
    clearTimeout(current.timer);
    onPhase('stopping');
    try {
      // stop() attempts to return a final transcript from the recorded audio.
      current.timer = setTimeout(() => {
        if (session !== current || current.phase !== 'stopping') return;
        release(current, true);
        onError(voiceErrorMessage('stop-timeout'));
      }, 5000);
      current.recognition.stop();
    } catch (err) {
      release(current, true);
      onError(voiceErrorMessage(err.name));
    }
  }

  function start(base, lang) {
    if (session) return;
    onError('');
    if (!Recognition) {
      onError('Voice search is unavailable in this browser. You can still type your question.');
      return;
    }
    if (base.length >= MAX_ASSISTANT_DRAFT) {
      onError('Your question is full. Edit it before adding more speech.');
      return;
    }
    let current;
    try {
      const recognition = new Recognition();
      recognition.lang = lang;
      recognition.interimResults = true;
      recognition.continuous = true;
      recognition.maxAlternatives = 1;
      current = { recognition, phase: 'starting', timer: null, heard: false };
      session = current;
      const isCurrent = () => session === current;

      recognition.onstart = () => {
        if (!isCurrent() || current.phase !== 'starting') return;
        clearTimeout(current.timer);
        current.phase = 'listening';
        // Bound a single recording session, even in continuous mode. A stale
        // deadline must never stop the next session.
        current.timer = setTimeout(() => {
          if (isCurrent() && current.phase === 'listening') stop();
        }, 60000);
        onPhase('listening');
      };
      recognition.onresult = (event) => {
        if (!isCurrent()) return;
        const next = composeVoiceDraft(base, event.results);
        current.heard = next !== base;
        if (current.heard) onError('');
        onDraft(next);
        if (next.length >= MAX_ASSISTANT_DRAFT) stop();
      };
      recognition.onerror = (event) => {
        if (!isCurrent()) return;
        const message = voiceErrorMessage(event.error);
        release(current, true);
        if (message) onError(message);
      };
      recognition.onnomatch = () => {
        if (isCurrent()) onError('No clear speech detected. Try again or edit your question.');
      };
      recognition.onend = () => {
        if (!isCurrent()) return;
        release(current);
        if (!current.heard) onError(voiceErrorMessage('no-speech'));
      };
      // Some browsers never dispatch start or error after the permission prompt.
      // End the stalled session without losing any typed or dictated text.
      current.timer = setTimeout(() => {
        if (!isCurrent() || current.phase !== 'starting') return;
        release(current, true);
        onError(voiceErrorMessage('start-timeout'));
      }, 30000);
      onPhase('starting');
      recognition.start();
    } catch (err) {
      if (current) release(current, true);
      onError(voiceErrorMessage(err.name));
    }
  }

  return { start, stop, cancel, isActive: () => session !== null };
}
