import { itineraryDay, explicitItineraryTarget } from './itinerary.js';

// Broad, structured requests only. Specific open-ended questions keep the
// evidence-selection RAG path, rather than having a guessed answer manufactured.
export const POLICY_TOPIC = /\b(?:refund|cancel\w*|polic\w*|inclu\w*|exclu\w*|shamil)\b|(?:शामिल|रिफंड|रद्द|नीति|क्या क्या मिलता है)/iu;
const DURATION_TOPIC = /\b(?:duration|how long|how many days|how many nights|kitn[aei]?\s+din|kitni\s+raat(?:en)?)\b|(?:कितने दिन|कितनी रातें|अवधि)/iu;
const ITINERARY_TOPIC = /\bitinerary\b|\bday[- ]by[- ]day\b|(?:यात्रा कार्यक्रम|दिनवार कार्यक्रम)/iu;
const SPECIFIC_ITINERARY = /\b(?:where|which day|whether|helicopter|ski\w*|food|meal\w*|hotel\w*|transport|pickup|dropoff|timings?|refund|cancel\w*|polic\w*|inclu\w*|exclu\w*)\b/iu;
const LIVE_OR_OTHER = /\b(?:compare|versus|vs\.?|seats?|availab\w*|sold out|discount\w*|coupons?|offers?|deals?|checkout|check out|pay\w*|quote|book|reserve|booking|price|cost|amount|how much)\b|(?:सीट|बुकिंग|भुगतान|कीमत)/iu;

export function catalogueSection(question) {
  // Policy queries with cancellation/refund wording should continue to be
  // handled by management intent first if they refer to a personal booking.
  if (itineraryDay(question) && !/\b(?:refund|cancel\w*|polic\w*)\b/i.test(question) && !LIVE_OR_OTHER.test(question)) return 'day';
  if (/\b(?:what|which|list|show)\s+(?:all\s+|the\s+)?temples?\b/i.test(question) &&
      /\b(?:visit|stops?|itinerary|tour|trip)\b/i.test(question) && !LIVE_OR_OTHER.test(question)) return 'temples';
  if (DURATION_TOPIC.test(question) && !LIVE_OR_OTHER.test(question) && !POLICY_TOPIC.test(question)) return 'duration';
  if (ITINERARY_TOPIC.test(question) && !LIVE_OR_OTHER.test(question) && !SPECIFIC_ITINERARY.test(question)) return 'itinerary';
  if (POLICY_TOPIC.test(question) && (!ITINERARY_TOPIC.test(question) || /\b(?:refund|cancel\w*|polic\w*)\b/i.test(question))) return 'policy';
  return null;
}

// Extract a possible destination term from a structured catalogue question.
// This is used only for a unique read-only published-tour lookup, never for a
// checkout or quote. Unresolved/ambiguous searches must ask instead of guessing.
const FILLER = new Set(('tell me show explain give share provide list what whats does do is are was were has have happens happen ' +
  'happening include included includes including inclusion inclusions exclude excluded excludes excluding exclusion exclusions ' +
  'refund cancellation cancel policies policy full complete all entire detailed detail details itinerary day days by duration ' +
  'how long many nights tour tours trip trips package packages for of on in the an a to please can could you this that my our ' +
  'want need know about overview plan schedule information with without and or temple temples visit visits there here we us they before after departure departures changes not current selected ' +
  'batao bataye batana bataiye mujhe hoga hai hain hota kya ka ke ki ko me mein main kitne kitna kitni din raat shamil ' +
  'pura poora puri poori dinwar ye yeh woh aur uska uski iske iski iska nahi nahin ' +
  'बताओ बताएं बताइए मुझे होगा है हैं क्या का के की को में मे कितने कितना कितनी दिन रात शामिल पूरा पूरी यात्रा कार्यक्रम ' +
  'टूर पैकेज रिफंड रद्द नीति नहीं').split(/\s+/u));

export function catalogueTerm(question) {
  const cleaned = question.toLowerCase().replace(/[०-९]/g, c => String(c.charCodeAt(0) - 0x966))
    .replace(/https?:\/\/\S+/gi, ' ')
    .replace(/\b\d+(?:st|nd|rd|th)\b/g, ' ');
  const tokens = cleaned.match(/[\p{L}\p{M}\p{N}]+/gu) ?? [];
  const term = tokens.filter(t => !FILLER.has(t) && !/^\d+$/.test(t)).join(' ').trim();
  return term.length >= 3 && term.length <= 100 ? term : undefined;
}

// For day and policy questions an item ("is dinner included?") is not itself a
// destination. Only an explicit tour reference is allowed to override context.
export function hasNamedCatalogueTarget(question, section) {
  const term = catalogueTerm(question);
  if (!term) return false;
  if (section === 'itinerary' || section === 'duration' || section === 'temples') return true;
  if (section === 'day' && explicitItineraryTarget(question)) return true;
  // A generic reference to the current tour must not turn a requested meal,
  // stop, or activity into an inferred new destination.
  if (/\b(?:this|that|the|my|our|current|selected)\s+(?:tour|trip|package)\b|(?:इस|उस|मेरे)\s*(?:टूर|पैकेज|यात्रा)/iu.test(question)) return false;
  // "Goa tour ...", "policy for Goa", "in Jaipur package" or Hindi equivalents.
  if (/\b(?:tour|trip|package)\b|(?:टूर|पैकेज|यात्रा)/iu.test(question)) return true;
  if (/\b(?:refund|cancel\w*|polic\w*|itinerary|day\s*\d+|includ\w*|exclu\w*)\b.*\b(?:for|of|in)\s+(?!this\b|that\b|the\s+(?:tour|trip|package)\b|my\b|our\b)/iu.test(question)) return true;
  return false;
}

export function policySections(question) {
  const q = question.toLowerCase();
  const refund = /refund|cancel|रिफंड|रद्द/.test(q) || (/polic|नीति/.test(q) && !/inclu|exclu|शामिल|shamil/.test(q));
  const negated = /\b(?:not|isn't|isnt|aren't|arent)\s+includ\w*|\bexclu\w*|(?:नहीं|nahi|nahin)\s+(?:शामिल|shamil)|(?:शामिल|shamil)\s+(?:नहीं|nahi|nahin)/giu;
  const negative = [...q.matchAll(negated)].length > 0;
  const includes = /\binclu\w*\b|\bshamil\b|शामिल|क्या क्या मिलता है/iu.test(q.replace(negated, ' '));
  return { refund, inclusions: includes, exclusions: negative };
}
