import { z } from 'zod';
import { INTENTS } from './state.js';
import { memoryEntities } from './memory.js';
import { catalogueSection } from './catalogueQuestion.js';
import { istDate, addDays, resolveDateRange, dateProblem, MONTH_SRC } from './dates.js';

/*
 * Intent detection.
 *
 * Two stages, because the whole answer has a ~3s budget:
 *   1. Rules. Free and instant; resolves the obvious questions with high confidence.
 *   2. LLM (JSON mode, 1.5s cap). Only consulted when the rules are unsure AND a
 *      provider is configured. Any failure falls back to the rules' best guess.
 *
 * Entities (seat count, price cap, dates, booking id) are ALWAYS extracted by rules.
 * The model only picks the intent, so it can never smuggle arguments into a tool.
 */

const UUID_RE = /\b[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\b/i;

// "what happened?", "so?", "any update": about the last answer, not a new search.
const RECAP_RE =
  /^\s*(what\s*(has\s*|had\s*)?(happen(ed|s|ing)?|went wrong|is going on|now)|what\s+was\s+that|and\s+now|so+|any\s+update|status|why|huh|what\s*\?)[\s?!.]*$/i;

// Broad tour-information questions must never inherit an earlier checkout.
const INFO_RE = /\b(?:tell me (?:something )?about|(?:tour|trip|package) (?:details|information|overview)|(?:details|information|overview) (?:about|of|on)|overview|(?:ke|ki|ka) (?:baa?re?y?) (?:mein|me|main)|kuch (?:batao|bataye|batana)|jaankari|jankari)\b|(?:के बारे में|के बारे मे|की जानकारी|कुछ बताओ|बताइए|विवरण)/iu;
const QUOTE_RE = /\b(?:book|reserve|booking|checkout|check out|pay|quote|final (?:price|cost|amount|total)|total (?:price|cost|amount)|how much (?:for|will)|price for|price please|cost please|kitna (?:kharcha|cost|price)|book karna)\b|(?:बुक करना|बुकिंग|भुगतान)/iu;
// Context continuation is only appropriate for short consent or standalone slot/count
// inputs, never a new question just because the rules did not recognize it.
const CONTINUATION_RE = /^\s*(?:(?:yes|yeah|yep|sure|haan|han|ha|ji haan|ok(?:ay)? what happens)|(?:for\s+)?\d{1,2}\s*(?:people|persons?|pax|seats?|adults?|travell?ers?|tickets?|log|of us)|(?:for|on)\s+\d{1,2}(?:st|nd|rd|th)?(?:\s+[a-z]+(?:\s+\d{4})?)?|(?:on\s+)?\d{4}-\d{2}-\d{2}|(?:this|next) weekend|today|tomorrow|हाँ|हां)[\s?!.]*$/iu;

const RULES = {
  booking: /\b(book|booking|reserve|quote|checkout|check out|total (cost|price|amount)|final (price|cost|amount|total)|how much (for|will)|price for|pay)\b/i,
  live: /\b(seats?|availab\w*|sold out|full(?!\s+(?:itinerary|overview|details|information|(?:tour|trip|package) details)\b)|offers?|discounts?|coupons?|deals?|sale|dates?|departures?|when (is|are|can))\b|(?:सीट|उपलब्ध|ऑफर|छूट|कूपन)/iu,
  discover: /\b(cheapest|cheap|budget|affordable|under|below|find|show me|recommend|suggest|packages?|tours? (in|to|for)|near ?me|nearby|around me|close to|places?)\b/i,
  rag: /\b(itinerary|includ\w*|exclu\w*|refund|cancel\w*|polic\w*|food|meals?|pick ?up|drop ?off|timings?|what to (carry|wear|bring)|worth|day \d|stops?|guide|difficulty|safe)\b/i,
  // A greeting or thanks and NOTHING else: "hi, any seats left?" must still reach a real intent.
  smalltalk: new RegExp(
    '^\\s*(' +
      '(hi+|hello|hey+|namaste|good (morning|evening|afternoon))(\\s+(there|team|friend|tour ?mate|everyone))?' +
      '|(thanks?|thank you|thx|ok(ay)?|cool|great|bye)(\\s+(a lot|so much|you|again|there))*' +
      ')[\\s!.?,]*$',
    'i'
  ),
};

export { istDate, addDays, resolveDateRange, dateProblem };

const COUPON_STOP = new Set(['CODE', 'CODES', 'ANY', 'THE', 'FOR', 'THIS', 'THAT', 'VALID', 'AVAILABLE', 'WORK', 'WORKS', 'APPLY', 'APPLIED', 'HAVE', 'HAVING', 'YOUR', 'WITH', 'DISCOUNT', 'OFFER', 'OFFERS', 'COUPON', 'COUPONS', 'PROMO', 'VOUCHER', 'ACTIVE', 'TODAY']);

/** "apply coupon SAVE10" / "promo code diwali20" -> SAVE10. A codeword needs a digit or capitals, so "any coupon available" is not a code. */
function couponCodeIn(text) {
  const m = text.match(/\b(?:coupon|promo(?:\s*code)?|voucher|code)\s*(?:code\s*)?(?:is|:|=)?\s*["'`]?([A-Za-z][A-Za-z0-9_-]{3,19})\b/i)
    ?? text.match(/\b(?:apply|use|try|redeem)\s+["'`]?([A-Za-z][A-Za-z0-9_-]{3,19})\b(?=.*\b(?:coupon|code|promo)\b)/i);
  const word = m?.[1];
  if (!word || COUPON_STOP.has(word.toUpperCase())) return null;
  return /\d/.test(word) || word === word.toUpperCase() ? word.toUpperCase() : null;
}

export function extractEntities(question, now = new Date()) {
  const entities = {};

  // Match an explicit signed/decimal/long quantity intact; never interpret
  // "-2", "2.5" or "100 seats" as a valid suffix or silently assume one.
  const numericQuestion = question.replace(/[०-९]/g, c => String(c.charCodeAt(0) - 0x966));
  const seats =
    numericQuestion.match(/(?:^|[^\p{L}\p{N}.+-])([+-]?\d+(?:\.\d+)?)\s*(?:people|persons?|pax|seats?|adults?|travell?ers?|tickets?|of us|log|लोग|सीटें?)(?![\p{L}\p{N}])/iu) ??
    numericQuestion.match(new RegExp(`\\bfor\\s+([+-]?\\d+(?:\\.\\d+)?)(?![\\d.])(?!\\s*(?:days?|nights?|hours?|(?:st|nd|rd|th)\\b|${MONTH_SRC}\\b))(?=\\s|$|[?!,])`, 'i'));
  if (seats) {
    const n = Number(seats[1]);
    if (Number.isInteger(n) && n >= 1 && n <= 20) entities.seatCount = n;
    else { entities.seatProblem = true; entities.seatCount = undefined; }
  }

  const cap = question.match(/\b(?:under|below|within|less than|upto|up to|max(?:imum)?|budget(?:\s+of)?)\s*(?:rs\.?|inr|₹)?\s*(\d[\d,]*(?:\.\d+)?)(?:\s*(k|thousand|lakhs?|lacs?)\b)?(?![\d,.]|\s*(?:days?|nights?|din|hours?)\b)/i);
  if (cap) {
    const scale = /^(?:k|thousand)$/i.test(cap[2] ?? '') ? 1000 : /^(?:lakh|lac)/i.test(cap[2] ?? '') ? 100000 : 1;
    const value = Number(cap[1].replace(/,/g, '')) * scale;
    if (Number.isFinite(value)) entities.maxPrice = value;
  }
  const durationCap = question.match(/\b(?:under|below|within|less than|upto|up to|max(?:imum)?)\s*(\d{1,3})\s*(?:days?|din)\b/i);
  if (durationCap) entities.maxDays = Number(durationCap[1]);

  if (/\b(cheapest|lowest price|most affordable|budget)\b/i.test(question)) entities.cheapest = true;

  // A date that does not exist, or has passed, is reported to the traveller, never silently
  // replaced by another day or sent on to the database.
  const problem = dateProblem(question, now);
  if (problem) entities.dateProblem = problem;
  else {
    const range = resolveDateRange(question, now);
    if (range) entities.dateRange = range;
  }

  const coupon = couponCodeIn(question);
  if (coupon) entities.couponCode = coupon;

  const id = question.match(UUID_RE)?.[0];
  if (id) entities.bookingId = id;
  const ref = question.match(/\bTM-[0-9a-f]{8}\b/i)?.[0];
  if (ref) entities.bookingRef = ref.toUpperCase();

  return entities;
}

/**
 * Seat count and date carry over from the last few things the traveller said, so
 * "book Pink City on 21 November" followed by "for 2 people" is one booking, not two
 * unrelated questions. The newest message wins. Nothing else is sticky.
 */
export function stickyEntities(history = [], now = new Date()) {
  const carried = {};
  for (const m of history.filter((h) => h.role === 'user').slice(-4)) {
    const e = extractEntities(m.content, now);
    if (e.seatCount) carried.seatCount = e.seatCount;
    if (e.dateRange) carried.dateRange = e.dateRange;
  }
  return carried;
}

/**
 * Rule-based guess with a confidence. Tour-page context breaks ties toward `rag`,
 * because a question asked on a tour page is usually about that tour.
 */
export function heuristicClassify(question, { tourId = null } = {}) {
  if (RULES.smalltalk.test(question)) return { intent: 'smalltalk', confidence: 0.95 };
  if (RECAP_RE.test(question)) return { intent: 'followup', confidence: 0.95 };

  const personal = /\b(my|booking|reference|ticket|payment)\b/i.test(question) || /\bTM-[0-9a-f]{8}\b/i.test(question) || UUID_RE.test(question);
  if (/\b(compare|versus|vs\.?|difference between)\b/i.test(question)) return { intent: 'compare', confidence: 0.95 };
  if (/\b(reschedul\w*|change (my |the )?(travel |booking )?date|move (my |the )?booking)\b/i.test(question)) return { intent: 'reschedule', confidence: 0.95 };
  if (personal && /\brefund\b/i.test(question) && !/\bpolicy\b/i.test(question)) return { intent: 'refund_status', confidence: 0.95 };
  if (personal && /\bcancel\w*\b/i.test(question) && !/\bpolicy\b/i.test(question)) return { intent: 'cancellation', confidence: 0.95 };
  if (/\b(?:payment|booking|ticket|checkout)\s+status\b|\bstatus\s+of\s+(?:my\s+)?(?:payment|booking|ticket|checkout)\b|\btrack\s+(?:my\s+)?(?:payment|booking|ticket)\b/i.test(question)) return { intent: 'booking', confidence: 0.95 };
  // Explicit booking identifier + status request; "track TM-..." isn't tour discovery.
  if ((UUID_RE.test(question) || /\bTM-[0-9a-f]{8}\b/i.test(question)) && /\b(status|track|check|where|confirmed|pending)\b/i.test(question)) return { intent: 'booking', confidence: 0.95 };
  // Structured descriptive questions are deterministic. "Full itinerary",
  // "show itinerary" and "refund policy before departure" are not live inventory.
  const section = catalogueSection(question);
  if (section === 'day' || section === 'duration' || section === 'itinerary' || section === 'temples') return { intent: 'rag', confidence: 0.99 };
  if (section === 'policy' && !/\b(?:seats?|availability|sold out|quote|checkout|pay|price|cost)\b/i.test(question)) return { intent: 'rag', confidence: 0.9 };
  const hits = ['booking', 'live', 'discover', 'rag'].filter((k) => RULES[k].test(question));
  if (INFO_RE.test(question) && !QUOTE_RE.test(question) && !RULES.live.test(question)) {
    return RULES.rag.test(question) ? { intent: 'rag', confidence: 0.9 } : { intent: 'tour_info', confidence: 0.95 };
  }
  if (!hits.length && QUOTE_RE.test(question)) return { intent: 'booking', confidence: 0.9 };

  if (hits.length === 1) return { intent: hits[0], confidence: 0.9 };

  if (hits.length > 1) {
    // Priority: money/commitment questions first, then live inventory.
    const intent = ['booking', 'live', 'discover', 'rag'].find((k) => hits.includes(k));
    return { intent, confidence: 0.6 };
  }

  return { intent: tourId ? 'rag' : 'discover', confidence: 0.4 };
}

const llmAnswer = z.object({ intent: z.enum(INTENTS) });

const CLASSIFIER_PROMPT =
  'Classify the traveller message for a tour-booking assistant. Reply with JSON: {"intent": X} ' +
  'where X is one of: discover (find/compare/recommend tours or nearby places), ' +
  'tour_info (general information, overview or details about a tour or destination, including Hindi/Hinglish), ' +
  'rag (what a tour includes, itinerary, policies, food, refunds), ' +
  'live (seat availability, dates, offers, discounts), ' +
  'booking (price quote, booking, checkout status), cancellation (cancel existing booking), refund_status (personal refund status), reschedule (change existing travel date), compare (compare tours), smalltalk (greetings/thanks).';

/**
 * @param {{ question: string, context: { tourId: string|null }, history?: object[], llm?: { configured: boolean, completeJson: Function } }} args
 */
export async function classifyIntent({ question, context, history = [], memory = null, llm, now = new Date() }) {
  // Newest wins: this message > stored conversation state > what recent messages said.
  const entities = { ...stickyEntities(history, now), ...memoryEntities(memory), ...extractEntities(question, now) };
  const guess = heuristicClassify(question, context);
  // "what happened?" needs something to be about.
  if (guess.intent === 'followup' && !history.some((m) => m.role === 'assistant')) {
    return { intent: 'discover', entities, source: 'rules' };
  }

  // "yes", "ok what happens", "for 2 people": nothing in the words says what is meant,
  // so carry on with what the conversation was just about.
  const previous = [...history].reverse().find((m) => m.role === 'assistant' && m.intent)?.intent ?? memory?.lastIntent;
  const current = extractEntities(question, now);
  if ((current.bookingId || current.bookingRef) && ['cancellation','refund_status','reschedule'].includes(previous) && guess.confidence < 0.7 && !INFO_RE.test(question)) {
    return { intent: previous, entities, source: 'context' };
  }
  const onlyQuantity = /^\s*(?:for\s+)?[+-]?[\d०-९]+(?:\.[\d०-९]+)?\s*(?:people|persons?|pax|seats?|adults?|travell?ers?|tickets?|log|of us|लोग|सीटें?)[\s?!.]*$/iu.test(question);
  if (['booking','live'].includes(previous) && (current.seatCount || current.seatProblem) && onlyQuantity) {
    return { intent: previous, entities, source: 'context' };
  }
  // A standalone booking reference after checkout status asks for the same operation.
  if (previous === 'booking' && current.bookingRef && /^\s*TM-[0-9a-f]{8}[\s?!.]*$/i.test(question)) {
    return { intent: 'booking', entities, source: 'context' };
  }
  if (guess.confidence < 0.5 && previous && previous !== 'smalltalk' && CONTINUATION_RE.test(question)) {
    return { intent: previous, entities, source: 'context' };
  }

  if (guess.confidence >= 0.7 || !llm?.configured) {
    return { intent: guess.intent, entities, source: 'rules' };
  }

  try {
    const lastUser = [...history].reverse().find((m) => m.role === 'user')?.content;
    const raw = await llm.completeJson([
      { role: 'system', content: CLASSIFIER_PROMPT },
      {
        role: 'user',
        content: `${lastUser ? `Previous message: ${lastUser}\n` : ''}Message: ${question}`,
      },
    ]);
    const parsed = llmAnswer.safeParse(JSON.parse(raw));
    if (parsed.success) {
      // A model cannot open a quote on vague or purely informational text. Explicit
      // booking language or an already-validated follow-up is required.
      if (parsed.data.intent === 'booking' && !QUOTE_RE.test(question) && !current.bookingId && !current.bookingRef) {
        return { intent: guess.intent === 'booking' ? 'discover' : guess.intent, entities, source: 'rules' };
      }
      return { intent: parsed.data.intent, entities, source: 'llm' };
    }
  } catch {
    // Timeout, 429, bad JSON — the rules' guess is good enough to keep going.
  }
  return { intent: guess.intent, entities, source: 'rules' };
}

