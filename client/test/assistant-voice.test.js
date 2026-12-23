import test from 'node:test';
import assert from 'node:assert/strict';
import {
  composeVoiceDraft,
  createAssistantVoice,
  getSpeechRecognition,
  getVoiceLanguage,
  MAX_ASSISTANT_DRAFT,
  voiceErrorMessage,
} from '../src/lib/assistantVoice.js';

const result = (transcript, isFinal = false) => Object.assign([{ transcript }], { isFinal });

function setup(t, options = {}) {
  let instance;
  class Recognition {
    constructor() { instance = this; }
    start() { this.started = true; }
    stop() { this.stopped = true; }
    abort() { this.aborted = true; }
  }
  const drafts = [], phases = [], errors = [];
  const voice = createAssistantVoice({
    Recognition: Object.hasOwn(options, 'Recognition') ? options.Recognition : Recognition,
    onDraft: (draft) => drafts.push(draft),
    onPhase: (phase) => phases.push(phase),
    onError: (error) => errors.push(error),
  });
  t.after(() => voice.cancel(true));
  return { voice, drafts, phases, errors, get instance() { return instance; } };
}

test('detects standard and prefixed speech APIs; insecure and unsupported contexts fall back', () => {
  const Recognition = class {};
  assert.equal(getSpeechRecognition({ SpeechRecognition: Recognition }), Recognition);
  assert.equal(getSpeechRecognition({ webkitSpeechRecognition: Recognition }), Recognition);
  assert.equal(getSpeechRecognition({ isSecureContext: false, SpeechRecognition: Recognition }), null);
  assert.equal(getSpeechRecognition({}), null);
});

test('voice locale follows the browser primary language without a selector', () => {
  assert.equal(getVoiceLanguage({ language: 'hi-IN' }), 'hi-IN');
  assert.equal(getVoiceLanguage({ language: 'hi' }), 'hi-IN');
  assert.equal(getVoiceLanguage({ language: 'en-US', languages: ['en-US', 'hi-IN'] }), 'en-IN');
  assert.equal(getVoiceLanguage({ language: 'en-IN' }), 'en-IN');
  assert.equal(getVoiceLanguage({ languages: ['hi-IN'] }), 'hi-IN');
  assert.equal(getVoiceLanguage({ language: 'fr-FR' }), 'en-IN');
  assert.equal(getVoiceLanguage({}), 'en-IN');
});

test('interim words are replaced, not duplicated, and final Hindi and Hinglish text is retained', (t) => {
  const s = setup(t);
  const { voice, drafts, phases } = s;
  voice.start('Please', 'hi-IN');
  const r = s.instance;
  assert.ok(r.started);
  assert.equal(r.lang, 'hi-IN');
  assert.equal(r.interimResults, true);
  assert.equal(r.continuous, true);
  r.onstart();
  r.onresult({ results: [result('केदार')] });
  r.onresult({ results: [result('केदारनाथ', true), result('tour')] });
  r.onresult({ results: [result('केदारनाथ', true), result('tour book karo', true)] });
  assert.deepEqual(drafts, ['Please केदार', 'Please केदारनाथ tour', 'Please केदारनाथ tour book karo']);
  r.onend();
  assert.deepEqual(phases, ['starting', 'listening', 'idle']);
  assert.equal(voice.isActive(), false);
});

test('stop allows final recognition results before returning to editable idle state', (t) => {
  const s = setup(t);
  s.voice.start('', 'en-IN');
  const r = s.instance;
  r.onstart();
  r.onresult({ results: [result('Find a')] });
  s.voice.stop();
  assert.ok(r.stopped);
  assert.equal(s.voice.isActive(), true);
  assert.equal(s.phases.at(-1), 'stopping');
  r.onresult({ results: [result('Find a Kedarnath tour', true)] });
  r.onend();
  assert.equal(s.drafts.at(-1), 'Find a Kedarnath tour');
  assert.equal(s.phases.at(-1), 'idle');
  assert.equal(s.voice.isActive(), false);
});

test('closing, hiding or canceling a session aborts and ignores late events', (t) => {
  const s = setup(t);
  s.voice.start('', 'en-IN');
  const first = s.instance;
  first.onstart();
  first.onresult({ results: [result('old words', true)] });
  const lateResult = first.onresult;
  const lateEnd = first.onend;
  s.voice.cancel();
  assert.ok(first.aborted);
  s.voice.start('new draft', 'en-IN');
  const second = s.instance;
  lateResult({ results: [result('stale', true)] });
  lateEnd();
  assert.equal(s.voice.isActive(), true);
  assert.deepEqual(s.drafts, ['old words']);
  second.onstart();
  second.onresult({ results: [result('is safe', true)] });
  second.onend();
  assert.equal(s.drafts.at(-1), 'new draft is safe');
});

test('stop during a permission prompt cancels rather than arming the mic later', (t) => {
  const s = setup(t);
  s.voice.start('', 'en-IN');
  const lateStart = s.instance.onstart;
  s.voice.stop();
  lateStart();
  assert.equal(s.instance.aborted, true);
  assert.equal(s.voice.isActive(), false);
  assert.equal(s.phases.at(-1), 'idle');
});

test('permission and microphone failures recover gracefully without discarding typed text', (t) => {
  const s = setup(t);
  s.voice.start('Existing question', 'en-IN');
  s.instance.onerror({ error: 'not-allowed' });
  assert.match(s.errors.at(-1), /permission/i);
  assert.deepEqual(s.drafts, []);
  assert.equal(s.voice.isActive(), false);
  s.voice.start('Existing question', 'en-IN');
  s.instance.onerror({ error: 'audio-capture' });
  assert.match(s.errors.at(-1), /microphone/i);
  assert.equal(s.phases.at(-1), 'idle');
  assert.match(voiceErrorMessage('network'), /connection/);
  assert.match(voiceErrorMessage('language-not-supported'), /language/);
});

test('unsupported recognition and synchronous permission errors leave typing available', (t) => {
  const unavailable = setup(t, { Recognition: null });
  unavailable.voice.start('', 'en-IN');
  assert.match(unavailable.errors.at(-1), /unavailable/i);
  assert.equal(unavailable.voice.isActive(), false);

  class Blocked {
    start() { throw Object.assign(new Error(), { name: 'NotAllowedError' }); }
    abort() {}
  }
  const denied = setup(t, { Recognition: Blocked });
  denied.voice.start('', 'en-IN');
  assert.equal(denied.voice.isActive(), false);
  assert.match(denied.errors.at(-1), /permission/i);
  assert.equal(denied.phases.at(-1), 'idle');
});

test('natural end without speech produces an actionable message', (t) => {
  const s = setup(t);
  s.voice.start('', 'en-IN');
  s.instance.onstart();
  s.instance.onend();
  assert.match(s.errors.at(-1), /no speech/i);
  assert.equal(s.voice.isActive(), false);
});

test('text limit is preserved and recording stops when the draft is full', (t) => {
  const s = setup(t);
  const base = 'x'.repeat(MAX_ASSISTANT_DRAFT - 4);
  assert.equal(composeVoiceDraft(base, [result('words here')]).length, MAX_ASSISTANT_DRAFT);
  s.voice.start(base, 'en-IN');
  s.instance.onstart();
  s.instance.onresult({ results: [result('words here')] });
  assert.equal(s.drafts.at(-1).length, MAX_ASSISTANT_DRAFT);
  assert.equal(s.instance.stopped, true);
  s.instance.onend();
  s.voice.start('x'.repeat(MAX_ASSISTANT_DRAFT), 'en-IN');
  assert.match(s.errors.at(-1), /full/i);
  assert.equal(s.voice.isActive(), false);
});

test('a second start during recording has no effect and cleanup can be silent', (t) => {
  const s = setup(t);
  s.voice.start('', 'en-IN');
  const first = s.instance;
  first.onstart();
  s.voice.start('', 'hi-IN');
  assert.equal(s.instance, first);
  s.voice.cancel(true);
  assert.ok(first.aborted);
  assert.equal(s.voice.isActive(), false);
  assert.equal(s.phases.at(-1), 'listening');
});

test('a stalled permission/start request times out, unlocks input and can retry', (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const s = setup(t);
  s.voice.start('Keep my draft', 'en-IN');
  const first = s.instance;
  const lateStart = first.onstart;
  t.mock.timers.tick(30000);
  assert.equal(s.voice.isActive(), false);
  assert.equal(first.aborted, true);
  assert.equal(s.phases.at(-1), 'idle');
  assert.match(s.errors.at(-1), /timed out/i);
  assert.deepEqual(s.drafts, []);
  s.voice.start('Keep my draft', 'hi-IN');
  lateStart();
  assert.equal(s.phases.at(-1), 'starting');
  s.instance.onstart();
  s.instance.onend();
});

test('recordings have a 60s limit and missing end events have a 5s recovery timeout', (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const s = setup(t);
  s.voice.start('', 'en-IN');
  const r = s.instance;
  r.onstart();
  r.onresult({ results: [result('Find a tour', true)] });
  t.mock.timers.tick(60000);
  assert.equal(r.stopped, true);
  assert.equal(s.phases.at(-1), 'stopping');
  t.mock.timers.tick(5000);
  assert.equal(r.aborted, true);
  assert.equal(s.voice.isActive(), false);
  assert.equal(s.phases.at(-1), 'idle');
  assert.match(s.errors.at(-1), /timed out/i);
  assert.equal(s.drafts.at(-1), 'Find a tour');
});

test('a duplicate start event must not reset the 60-second recording deadline', (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const s = setup(t);
  s.voice.start('', 'en-IN');
  const r = s.instance;
  r.onstart();
  t.mock.timers.tick(10000);
  r.onstart();
  assert.deepEqual(s.phases, ['starting', 'listening']);
  t.mock.timers.tick(50000);
  assert.equal(r.stopped, true);
  r.onend();
});

test('a successful result after no-match clears the stale recognition warning', (t) => {
  const s = setup(t);
  s.voice.start('Please', 'hi-IN');
  const r = s.instance;
  r.onstart();
  r.onnomatch();
  assert.match(s.errors.at(-1), /no clear speech/i);
  r.onresult({ results: [result('केदारनाथ tour', true)] });
  r.onend();
  assert.equal(s.errors.at(-1), '');
  assert.equal(s.drafts.at(-1), 'Please केदारनाथ tour');
});

test('retracted interim words restore the typed draft and do not count as speech', (t) => {
  const s = setup(t);
  s.voice.start('Please', 'en-IN');
  const r = s.instance;
  r.onstart();
  r.onresult({ results: [result('temporary')] });
  r.onresult({ results: [] });
  r.onend();
  assert.equal(s.drafts.at(-1), 'Please');
  assert.match(s.errors.at(-1), /no speech/i);
});

test('an invalid standard API does not mask a working prefixed implementation', () => {
  const Recognition = class {};
  assert.equal(getSpeechRecognition({ SpeechRecognition: {}, webkitSpeechRecognition: Recognition }), Recognition);
  assert.equal(getSpeechRecognition({ SpeechRecognition: {} }), null);
});

test('network and unavailable-language failures preserve the transcript and allow another session', (t) => {
  const s = setup(t);
  for (const [code, message] of [['network', /connection/i], ['language-not-supported', /language/i]]) {
    s.voice.start('Typed', 'hi-IN');
    const r = s.instance;
    r.onstart();
    r.onresult({ results: [result('book a tour', true)] });
    r.onerror({ error: code });
    assert.match(s.errors.at(-1), message);
    assert.equal(s.voice.isActive(), false);
    assert.equal(s.drafts.at(-1), 'Typed book a tour');
    assert.equal(r.aborted, true);
  }
  s.voice.start('Typed book a tour', 'en-IN');
  s.instance.onstart();
  s.instance.onend();
  assert.equal(s.voice.isActive(), false);
});

test('a synchronous stop error unlocks the editor without discarding a transcript', (t) => {
  class BrokenStop {
    start() { this.onstart(); }
    stop() { throw new Error('recognizer failed'); }
    abort() {}
  }
  const s = setup(t, { Recognition: BrokenStop });
  s.voice.start('Existing draft', 'en-IN');
  s.voice.stop();
  assert.equal(s.voice.isActive(), false);
  assert.equal(s.phases.at(-1), 'idle');
  assert.match(s.errors.at(-1), /could not start or finish/i);
  assert.deepEqual(s.drafts, []);
});

test('complete interim transcript is never submitted by the recognition adapter itself', (t) => {
  const s = setup(t);
  s.voice.start('', 'en-IN');
  s.instance.onstart();
  s.instance.onresult({ results: [result('I want to book Kedarnath tour', true)] });
  s.instance.onend();
  assert.deepEqual(s.drafts, ['I want to book Kedarnath tour']);
  assert.equal(s.voice.isActive(), false);
});
