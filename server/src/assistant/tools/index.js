import { discoveryTools } from './discovery.js';
import { ragTools } from './rag.js';
import { itineraryDay } from '../itinerary.js';
import { catalogueSection } from '../catalogueQuestion.js';
import { liveTools } from './live.js';
import { managementTools } from './manage.js';
import { bookingTools } from './booking.js';

/*
 * Tool registry. `deps` is injected so the graph can be tested with fakes and no
 * database; `defaultDeps()` (deps.js) wires the real TourMate services.
 */
export function buildTools(deps) {
  const all = [
    ...discoveryTools(deps),
    ...ragTools(deps),
    ...liveTools(deps),
    ...bookingTools(deps),
    ...managementTools(deps),
  ];
  return new Map(all.map((t) => [t.name, t]));
}

/**
 * Decide which tools run for this turn. Pure and deterministic: the model picks the
 * intent, this function picks the tools and their arguments from rule-extracted
 * entities, so user text can never choose a tool or inject its parameters.
 *
 * @returns {{ name: string, args: object }[]}
 */
export function selectTools({ intent, entities, question, context }) {
  const e = entities ?? {};

  switch (intent) {
    case 'compare': {
      const cleaned = question.replace(/^.*?\b(?:compare|difference between)\s+(?!karo\b|karna\b)/i, '')
        .replace(/\b(?:compare|comparison|karo|karna)\b/gi, '')
        .replace(/\s+(?:please|for me)[?.!]*$/i, '');
      const terms = [...new Map(cleaned.split(/\s+(?:vs\.?|versus|and|with|aur|और)\s+|\s*,\s*/iu)
        .map(x => x.trim().replace(/[?.!]+$/, '').replace(/\s+(?:tours?|trips?|packages?)$/i, '').replace(/[^\p{L}\p{M}\p{N}\s-]/gu, ' ').replace(/\s+/g, ' ').trim())
        .filter(x => x.length >= 3 && !/^(?:compare|tours?|trips?|packages?)$/i.test(x))
        .map(x => [x.toLowerCase(),x])).values()];
      return [{ name: 'compare_tours', args: { terms: terms.length >= 2 ? terms : [] } }];
    }
    case 'cancellation':
    case 'refund_status':
    case 'reschedule': {
      const name = { cancellation: 'cancellation_preview', refund_status: 'refund_status', reschedule: 'reschedule_options' }[intent];
      return [{ name, args: { bookingId: e.bookingId, bookingRef: e.bookingRef, dateRange: e.dateRange, dateProblem: e.dateProblem } }];
    }

    case 'discover': {
      if (/\b(near ?me|nearby|around me|close to|near my)\b/i.test(question)) {
        // "what is near me" -> places;  "which tour is near my location" -> tours.
        return [{ name: /\btours?\b|packages?/i.test(question) ? 'tours_near_me' : 'nearby_attractions', args: {} }];
      }
      if (e.cheapest || e.maxPrice != null) {
        return [{ name: 'cheapest_tours', args: { term: searchTerm(question), maxPrice: e.maxPrice, maxDays: e.maxDays } }];
      }
      return [{ name: 'search_tours', args: { term: searchTerm(question), maxPrice: e.maxPrice, maxDays: e.maxDays,
        allowSuggestions: /\b(?:tours?|trips?|packages?)\b/i.test(question) } }];
    }

    case 'tour_info':
      return [{ name: 'tour_overview', args: { term: overviewTerm(question) } }];

    case 'rag': {
      const section = catalogueSection(question);
      if (section === 'day') return [{ name: 'tour_itinerary_day', args: { ...itineraryDay(question) } }];
      if (section === 'itinerary' || section === 'duration' || section === 'temples') return [{ name: 'tour_catalogue_section', args: { section } }];
      // Structured policy information is always read from the catalogue, not
      // from old embeddings. Other descriptive questions use RAG.
      if (section === 'policy') return [{ name: 'tour_policies', args: {} }];
      return [{ name: 'tour_knowledge', args: { question } }];
    }

    case 'live': {
      const picks = [];
      if (/\b(offers?|discounts?|coupons?|deals?|sale)\b/i.test(question)) {
        picks.push({ name: 'active_offers', args: {} });
      }
      if (e.couponCode) picks.push({ name: 'check_coupon', args: { couponCode: e.couponCode, seatCount: e.seatCount, seatProblem: e.seatProblem } });
      if (context.tourId && (picks.length === 0 || /\b(seats?|availab\w*|dates?)\b/i.test(question))) {
        picks.push({
          name: 'seat_availability',
          args: { dateRange: e.dateRange, seatCount: e.seatCount, dateProblem: e.dateProblem, seatProblem: e.seatProblem },
        });
      }
      // Seats were asked about but no tour is known: show tours to choose from.
      return picks.length ? picks : [{ name: 'search_tours', args: { forBooking: true } }];
    }

    case 'booking': {
      if (e.bookingId || e.bookingRef) return [{ name: 'checkout_state', args: { bookingId: e.bookingId, bookingRef: e.bookingRef } }];
      if (/\b(my booking|my ticket|my payment|checkout|(?:payment|booking|ticket) status|status of (?:my )?(?:payment|booking|ticket)|track (?:my )?(?:payment|booking|ticket))\b/i.test(question)) {
        return [{ name: 'checkout_state', args: {} }];
      }
      // Wants to book but has not said which tour: put the tours in front of them.
      if (!context.tourId) return [{ name: 'search_tours', args: { term: searchTerm(question), forBooking: true } }];
      return [{ name: 'price_quote', args: { seatCount: e.seatCount, dateRange: e.dateRange, dateProblem: e.dateProblem, seatProblem: e.seatProblem } }];
    }

    // "what happened?": explained from the stored state and the last answer; no new lookups.
    default:
      return [];
  }
}

const FILLER =
  'find|show|me|a|an|the|some|any|best|good|tours?|packages?|trips?|in|to|for|please|recommend|suggest|' +
  'i|want|wants|would|like|looking|let|lets|let\'s|book|booking|reserve|buy|get|is|there|are|which|what|' +
  'where|can|could|you|my|on|at|of|and|or|this|that|with|available|availability|seats?|date|dates|' +
  'price|cost|final|pay|total|how|much|many|yes|no|ok|okay|near|nearby|location|around|here|' +
  'today|tomorrow|weekend|people|persons?|pax|adults?|travell?ers?|tickets?|link|http|https|localhost|www|com|' +
  'cheapest|cheap|budget|affordable|under|below|within|less|than|upto|up|max(?:imum)?|lowest|rs|inr|days?|din|full|complete|detailed';
const MONTHS_RE = 'jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|june?|july?|aug(?:ust)?|sep(?:t(?:ember)?)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?';

/** Strip filler, dates and counts so "i want to book on 21 november" leaves nothing to search for. */
export function searchTerm(question) {
  const cleaned = question
    .replace(/https?:\/\/\S+/gi, ' ')
    .replace(new RegExp(`\\b\\d{1,2}(?:st|nd|rd|th)?\\s*(?:of\\s+)?(?:${MONTHS_RE})\\b(?:\\s*\\d{4})?`, 'gi'), ' ')
    .replace(new RegExp(`\\b(?:${MONTHS_RE})\\s+\\d{1,2}(?:st|nd|rd|th)?\\b`, 'gi'), ' ')
    .replace(new RegExp(`\\b(?:${FILLER})\\b`, 'gi'), ' ')
    .replace(/\b\d[\d,]*(?:\.\d+)?\s*(?:k|thousand|lakhs?|lacs?)\b/gi, ' ')
    .replace(/\b\d+\b/g, ' ')
    .replace(/[^\p{L}\p{M}\p{N}\s]/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  return cleaned.length >= 3 ? cleaned : undefined;
}


// Remove request language rather than sending an entire Hindi/English sentence
// to the SQL substring search. Preserve the tour's actual name.
export function overviewTerm(question) {
  const cleaned = question
    .replace(/\b(?:tell me (?:something )?about|(?:details|information|overview) (?:about|of|on)|(?:ke|ki|ka) (?:baa?re?y?) (?:mein|me|main)|kuch (?:batao|bataye|batana)|jaankari|jankari|details|information|overview|about|batao|bataye|batana|mujhe|thora|thoda|kuch|ke|ki|ka|mein|main|it)\b/giu, ' ')
    .replace(/(?:के बारे में|के बारे मे|की जानकारी|कुछ बताओ|बताइए|मुझे|जानकारी|विवरण|यात्रा|टूर|पैकेज)/gu, ' ');
  return searchTerm(cleaned);
}
