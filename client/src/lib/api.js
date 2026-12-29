/*
 * Single place that talks to the Express API.
 *
 * - The JWT lives in memory + localStorage and travels in the Authorization
 *   header, never in a cookie, so there is no CSRF surface to defend.
 * - Errors arrive as { error: { code, message } }; they are rethrown as ApiError
 *   so components can branch on `status` (409 sold out, 410 hold expired) or on
 *   `code` where the server sets one (OSRM_TIMEOUT, LLM_NOT_CONFIGURED, ...).
 * - Every call is abortable: React Query cancels in-flight requests when the
 *   user swipes to another tour, which matters on a phone connection.
 */

import { readAssistantStream, withAssistantResponse } from './assistantStream.js';

const BASE = import.meta.env?.VITE_API_BASE_URL ?? '/api';
const TOKEN_KEY = 'tourmate.token';

export class ApiError extends Error {
  constructor(status, code, message, details) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.code = code;
    this.details = details;
  }
}

let token = null;
let conversationRevision = 0;
try {
  token = localStorage.getItem(TOKEN_KEY);
} catch {
  // Private-mode Safari throws on localStorage. Guest browsing still works.
}

export const auth = {
  get token() {
    return token;
  },
  set(next) {
    const changed = assistantPrincipal(token) !== assistantPrincipal(next);
    token = next;
    if (changed) resetAssistantConversation();
    try {
      next ? localStorage.setItem(TOKEN_KEY, next) : localStorage.removeItem(TOKEN_KEY);
    } catch {
      /* keep the in-memory token; the session just won't survive a reload */
    }
  },
};

async function request(path, { method = 'GET', body, signal, query, keepalive } = {}) {
  const url = new URL(`${BASE}${path}`, window.location.origin);
  for (const [k, v] of Object.entries(query ?? {})) {
    if (v !== undefined && v !== null && v !== '') url.searchParams.set(k, String(v));
  }

  const res = await fetch(url, {
    method,
    signal,
    // keepalive lets a request outlive the page that started it — needed by the
    // pagehide hold-release, ignored everywhere else.
    keepalive,
    headers: {
      ...(body ? { 'content-type': 'application/json' } : {}),
      ...(token ? { authorization: `Bearer ${token}` } : {}),
    },
    body: body ? JSON.stringify(body) : undefined,
  });

  if (res.status === 204) return null;

  const payload = await res.json().catch(() => null);

  if (!res.ok) {
    const err = payload?.error ?? {};
    // A dead or revoked token should drop us back to guest mode, not loop.
    if (res.status === 401) auth.set(null);
    throw new ApiError(res.status, err.code ?? 'UNKNOWN', err.message ?? res.statusText, err.details);
  }
  return payload;
}

/**
 * Binary GET for the ticket and invoice PDFs.
 *
 * A plain <a href> cannot be used: the JWT travels in a header, not a cookie, so
 * the browser's own navigation would arrive unauthenticated. Fetch the bytes,
 * hand them to the browser as a blob, then revoke the URL — holding onto object
 * URLs is a real memory leak on a long session.
 */
async function download(path, fallbackName) {
  const res = await fetch(new URL(`${BASE}${path}`, window.location.origin), {
    headers: token ? { authorization: `Bearer ${token}` } : {},
  });

  if (!res.ok) {
    // Errors are still JSON, even on a route that normally returns a PDF.
    const payload = await res.json().catch(() => null);
    if (res.status === 401) auth.set(null);
    throw new ApiError(
      res.status,
      payload?.error?.code ?? 'DOWNLOAD_FAILED',
      payload?.error?.message ?? 'That document could not be generated',
      payload?.error?.details
    );
  }

  const name =
    res.headers.get('content-disposition')?.match(/filename="?([^";]+)"?/i)?.[1] ?? fallbackName;
  const url = URL.createObjectURL(await res.blob());
  try {
    const a = document.createElement('a');
    a.href = url;
    a.download = name;
    a.rel = 'noopener';
    document.body.append(a);
    a.click();
    a.remove();
  } finally {
    // Safari needs the URL to outlive the click by a tick.
    setTimeout(() => URL.revokeObjectURL(url), 4_000);
  }
  return name;
}

export const api = {
  // ---------------------------------------------------------------- auth
  register: (body) => request('/auth/register', { method: 'POST', body }),
  login: (body) => request('/auth/login', { method: 'POST', body }),
  me: (signal) => request('/auth/me', { signal }),
  changePassword: (body) => request('/auth/change-password', { method: 'POST', body }),

  // ------------------------------------------------------- account (me)
  profile: (signal) => request('/users/me', { signal }),
  updateProfile: (body) => request('/users/me', { method: 'PATCH', body }),
  setLocation: (body) => request('/users/me/location', { method: 'PUT', body }),
  updatePreferences: (body) => request('/users/me/preferences', { method: 'PATCH', body }),
  summary: (signal) => request('/users/me/summary', { signal }),
  activity: (query, signal) => request('/users/me/activity', { query, signal }),
  payments: (query, signal) => request('/users/me/payments', { query, signal }),

  // ------------------------------------------------------ help & support
  tickets: (signal) => request('/support/tickets', { signal }),
  ticket: (id, signal) => request(`/support/tickets/${id}`, { signal }),
  createTicket: (body) => request('/support/tickets', { method: 'POST', body }),
  replyToTicket: (id, body) =>
    request(`/support/tickets/${id}/messages`, { method: 'POST', body }),
  supportInbox: (query, signal) => request('/support/tickets/inbox', { query, signal }),
  setTicketStatus: (id, body) =>
    request(`/support/tickets/${id}/status`, { method: 'PATCH', body }),

  // --------------------------------------------------------------- tours
  listTours: (query, signal) => request('/tours', { query, signal }),
  suggestTours: (q, signal) => request('/tours/suggest', { query: { q }, signal }),
  getTour: (slug, signal) => request(`/tours/${slug}`, { signal }),

  // -------------------------------------------------------- offers (public)
  // Festival campaigns drive the homepage banner and the strike-through prices
  // on tour cards. Public on purpose: a guest should see live offers before the
  // login wall, exactly like the rest of guest mode.
  activeCampaigns: (signal) => request('/campaigns/active', { signal }),

  // --------------------------------------------------- attractions / map
  // `radius` is in metres — the server validates 100..50_000.
  nearby: ({ lat, lng, radius, category, moods, limit }, signal) =>
    request('/attractions/nearby', {
      query: { lat, lng, radius, category, moods: moods?.join(','), limit },
      signal,
    }),
  byCategory: (category, signal) => request(`/attractions/category/${category}`, { signal }),
  // One curated attraction by UUID: { attraction: { ..., tours: [{id,title,slug}] } }.
  getAttraction: (id, signal) => request(`/attractions/${id}`, { signal }),
  pins: (bounds, signal) => request('/attractions/pins', { query: bounds, signal }),

  // ---------------------------------------------- Google Places discovery
  // Server-side Places API (New). Guests allowed. A 503 with code
  // GOOGLE_NOT_CONFIGURED means the server has no Google key: curated pins still work.
  placesNearby: ({ lat, lng, radius, groups }, signal) =>
    request('/places/nearby', { query: { lat, lng, radius, groups: groups?.join(',') }, signal }),
  placesSearch: ({ q, lat, lng }, signal) => request('/places/search', { query: { q, lat, lng }, signal }),
  placeDetails: (placeId, signal) => request(`/places/${encodeURIComponent(placeId)}`, { signal }),
  // Real-road distance + time from one origin to many destinations (Route Matrix).
  placesDistances: (body, signal) => request('/places/distances', { method: 'POST', body, signal }),
  // Same-origin URL that redirects to a short-lived Google photo; safe for <img src>.
  placePhotoUrl: (name, width = 480) =>
    `${BASE}/places/photo?name=${encodeURIComponent(name)}&w=${width}`,

  // Added spotlight specific endpoints based on recent route creations
  spotlightsByCategory: (category, query, signal) => request(`/spotlights/category/${category}`, { query, signal }),
  getSpotlightDetails: (id, query, signal) => request(`/spotlights/${id}`, { query, signal }),

  // ------------------------------------------------------------ booking
  calendar: (tourId, { from, to }, signal) =>
    request(`/bookings/calendar/${tourId}`, { query: { from, to }, signal }),
  availability: (slotId, signal) => request(`/bookings/availability/${slotId}`, { signal }),
  quote: (body, signal) => request('/bookings/quote', { method: 'POST', body, signal }),
  /*
   * Price a coupon *before* the hold. This is deliberately its own call and not a
   * field on quote: the booking rail shows the discounted total while the guest is
   * still deciding, and only folds `couponCode` into checkout once they commit. The
   * server stays the single source of truth for money — the client never subtracts.
   * Body: { tourId, slotId, seatCount, selectedOptions, code }.
   */
  validateCoupon: (body, signal) =>
    request('/bookings/validate-coupon', { method: 'POST', body, signal }),
  checkout: (body) => request('/bookings/checkout', { method: 'POST', body }),
  bookingState: (id, signal) => request(`/bookings/${id}/state`, { signal }),
  extendHold: (id) => request(`/bookings/${id}/extend`, { method: 'POST' }),
  abandon: (id) => request(`/bookings/${id}/abandon`, { method: 'POST' }),
  /*
   * Release the hold from a pagehide handler.
   *
   * Not navigator.sendBeacon: a beacon cannot carry headers, and our JWT lives in
   * Authorization (never a cookie), so every beacon was silently 401'd and the
   * seats sat held until the Redis TTL lapsed. fetch with keepalive survives the
   * unload *and* sends the header. Errors are swallowed — the page is going away.
   */
  abandonBeacon: (id) =>
    request(`/bookings/${id}/abandon`, { method: 'POST', keepalive: true }).catch(() => {}),
  // Creates (or re-uses) the Razorpay order. Returns the publishable key id and
  // the amount in paise, both decided server-side — the browser never sets a price.
  createOrder: (id) => request(`/bookings/${id}/order`, { method: 'POST' }),
  paymentFailed: (id, body) => request(`/bookings/${id}/payment-failed`, { method: 'POST', body }),
  confirm: (id, body) => request(`/bookings/${id}/confirm`, { method: 'POST', body }),
  cancel: (id) => request(`/bookings/${id}/cancel`, { method: 'POST' }),
  myBookings: (signal) => request('/bookings/mine', { signal }),
  ticketPdf: (id, reference) => download(`/bookings/${id}/ticket.pdf`, `ticket-${reference}.pdf`),
  invoicePdf: (id, reference) => download(`/bookings/${id}/invoice.pdf`, `invoice-${reference}.pdf`),

  // ------------------------------------------------------------- social
  reviews: (tourId, query, signal) => request(`/social/tours/${tourId}/reviews`, { query, signal }),
  createReview: (tourId, body) =>
    request(`/social/tours/${tourId}/reviews`, { method: 'POST', body }),
  comments: (reviewId, signal) => request(`/social/reviews/${reviewId}/comments`, { signal }),
  addComment: (reviewId, body) =>
    request(`/social/reviews/${reviewId}/comments`, { method: 'POST', body }),
  deleteComment: (id) => request(`/social/comments/${id}`, { method: 'DELETE' }),
  likeReview: (id) => request(`/social/reviews/${id}/like`, { method: 'POST' }),
  likeComment: (id) => request(`/social/comments/${id}/like`, { method: 'POST' }),
  wishlist: (signal) => request('/social/wishlist', { signal }),
  setWishlist: (tourId, saved) => request(`/social/wishlist/${tourId}`, { method: saved ? 'PUT' : 'DELETE' }),
  toggleWishlist: (tourId) => request(`/social/wishlist/${tourId}`, { method: 'POST' }), 

  // ------------------------------------------------------------ routing
  route: (body, signal) => request('/routing/route', { method: 'POST', body, signal }),
  guidedRoute: (slotId, signal) => request(`/routing/guided/${slotId}`, { signal }),
  // Real-road route from Google Routes API: { provider, mode, distanceMeters, durationSeconds, geometry }.
  googleRoute: (body, signal) => request('/routing/google-route', { method: 'POST', body, signal }),

// -------------------------------------------------------------- admin
  analytics: (signal) => request('/admin/analytics', { signal }),
  listToursAdmin: (signal) => request('/admin/tours', { method: 'GET', signal }),
  createTourAdmin: (body) => request('/admin/tours', { method: 'POST', body }),
  // The wizard reuses the same shape for create and edit; only the verb differs.
  updateTourAdmin: (tourId, body) => request(`/admin/tours/${tourId}`, { method: 'PATCH', body }),
  deleteTourAdmin: (tourId) => request(`/admin/tours/${tourId}`, { method: 'DELETE' }),
  createSlots: (tourId, body) => request(`/admin/tours/${tourId}/slots`, { method: 'POST', body }),
  updateSlot: (slotId, body) => request(`/admin/slots/${slotId}`, { method: 'PATCH', body }),
  createAttraction: (body) => request('/admin/attractions', { method: 'POST', body }),

  // Guide roster for the assignment dropdown, and the departures that still need
  // one. `updateSlot({ guideId })` (above) is what actually pins a guide to a date.
  guides: (signal) => request('/admin/guides', {method: 'GET', signal}),
  upcomingDepartures: (query, signal) => request('/admin/departures', { query, signal }),

  // Discount engine. Coupons are code-entered at checkout; campaigns auto-apply and
  // drive the homepage banner + strike-through cards. Toggles flip active without
  // a destructive delete, so a festival can be re-run next year.
  listCoupons: (signal) => request('/admin/coupons', { method: 'GET', signal }),
  createCoupon: (body) => request('/admin/coupons', { method: 'POST', body }),
  setCouponActive: (id, isActive) =>
    request(`/admin/coupons/${id}`, { method: 'PATCH', body: { isActive } }),
  deleteCoupon: (id) => request(`/admin/coupons/${id}`, { method: 'DELETE' }),

  listCampaigns: (signal) => request('/admin/campaigns', { signal }),
  createCampaign: (body) => request('/admin/campaigns', { method: 'POST', body }),
  setCampaignActive: (id, isActive) =>
    request(`/admin/campaigns/${id}`, { method: 'PATCH', body: { isActive } }),
  deleteCampaign: (id) => request(`/admin/campaigns/${id}`, { method: 'DELETE' }),
};
 
/**
 * "Ask the Expert" — consumes the SSE stream token by token.
 * Reading the stream by hand (rather than EventSource) is what lets us send a
 * POST body and an Authorization header, and abort mid-answer.
 *
 * @param {{tourId: string, question: string}} payload
 * @param {{onSources?: Function, onToken: Function, signal?: AbortSignal}} handlers
 */
export async function askExpert({ tourId, question }, { onSources, onToken, signal } = {}) {
  const requestToken = token;
  return withAssistantResponse(requestSignal => fetch(`${BASE}/assistant/ask`, {
    method: 'POST', signal: requestSignal,
    headers: { 'content-type': 'application/json', ...(requestToken ? { authorization: `Bearer ${requestToken}` } : {}) },
    body: JSON.stringify({ tourId, question }),
  }), { signal }, async (res, requestSignal) => {
    await assertAssistantResponse(res);
    await readAssistantStream(res.body, { signal: requestSignal, onEvent(event, parsed) {
      if (event === 'sources' && Array.isArray(parsed)) onSources?.(parsed);
      else if (event === 'token' && typeof parsed?.token === 'string') onToken?.(parsed.token);
    } });
  });
}

/* ----------------------------------------------------------------------------
 * Central assistant (LangGraph) — POST /assistant/chat.
 *
 * The server owns the conversation. The browser only remembers its id, and for a
 * guest the one-time key the server issued, so a reload continues the same chat.
 * If the stored conversation no longer belongs to this session (user logged in or
 * out in between) the server answers 404; we drop it and start a fresh one once.
 * -------------------------------------------------------------------------- */

const CONVERSATION_KEY = 'tourmate.assistant.conversation';
let volatileConversation = null;
let storageUnavailable = false;
const uuidPattern = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
function validConversation(saved) {
  return saved && typeof saved.conversationId === 'string' && uuidPattern.test(saved.conversationId)
    && (saved.guestKey == null || (typeof saved.guestKey === 'string' && /^[A-Za-z0-9_-]{16,64}$/.test(saved.guestKey)));
}
function assistantPrincipal(value) {
  if (!value) return 'guest';
  // Only a local cache key, never an authentication decision. Server still
  // verifies JWT ownership. Retain the chat on token rotation for the same user.
  try {
    const payload = JSON.parse(atob(value.split('.')[1].replace(/-/g, '+').replace(/_/g, '/')));
    if (typeof payload.sub === 'string') return 'user:' + payload.sub;
  } catch { /* opaque/unreadable tokens: clear on token change */ }
  return value;
}
function readConversation() {
  if (storageUnavailable) return volatileConversation;
  try {
    const saved = JSON.parse(localStorage.getItem(CONVERSATION_KEY));
    return validConversation(saved) ? saved : null;
  } catch {
    return volatileConversation;
  }
}
function writeConversation(value) {
  volatileConversation = value;
  try {
    if (value) localStorage.setItem(CONVERSATION_KEY, JSON.stringify(value));
    else localStorage.removeItem(CONVERSATION_KEY);
    storageUnavailable = false;
  } catch {
    storageUnavailable = true;
  }
}
const assistantSessionListeners = new Set();
export const assistantSession = {
  subscribe(fn) { assistantSessionListeners.add(fn); return () => assistantSessionListeners.delete(fn); },
  snapshot() { return conversationRevision; },
};
export const resetAssistantConversation = () => {
  conversationRevision++;
  writeConversation(null);
  assistantSessionListeners.forEach(fn => fn());
};

async function assertAssistantResponse(res) {
  if (!res.ok || !res.body) {
    const payload = await res.json().catch(() => null);
    throw new ApiError(res.status, payload?.error?.code ?? 'ASSISTANT_UNAVAILABLE',
      payload?.error?.message ?? (res.status === 429 ? 'Too many questions. Please wait a moment and try again.' : 'The assistant is unavailable right now'));
  }
  if (!/^text\/event-stream(?:;|$)/i.test(res.headers.get('content-type') ?? '')) {
    throw new ApiError(502, 'ASSISTANT_PROTOCOL', 'The assistant returned an invalid response. Please try again.');
  }
}

/**
 * @param {{ message: string, tourId?: string, location?: {lat: number, lng: number} }} payload
 * @param {{ onIntent?: Function, onTool?: Function, onSources?: Function, onUi?: Function, onToken: Function, signal?: AbortSignal }} handlers
 */
export async function chatAssistant({ message, tourId, location }, handlers = {}) {
  const { onIntent, onTool, onSources, onUi, onToken, signal } = handlers;

  const requestToken = token;
  const revision = conversationRevision;
  async function attempt(conversation) {
    return withAssistantResponse(requestSignal => fetch(`${BASE}/assistant/chat`, {
      method: 'POST', signal: requestSignal,
      headers: { 'content-type': 'application/json', ...(requestToken ? { authorization: `Bearer ${requestToken}` } : {}) },
      body: JSON.stringify({
        message, ...(tourId ? { tourId } : {}), ...(location ? { location } : {}),
        ...(conversation ? { conversationId: conversation.conversationId, guestKey: conversation.guestKey } : {}),
      }),
    }), { signal }, async (res, requestSignal) => {
      await assertAssistantResponse(res);
      await readAssistantStream(res.body, { signal: requestSignal, onEvent(event, parsed) {
        // A response from a prior account must not repopulate this account's chat.
        if (revision !== conversationRevision) return;
        if (event === 'meta') {
          const next = { conversationId: parsed?.conversationId,
            ...(parsed?.guestKey ?? conversation?.guestKey ? { guestKey: parsed?.guestKey ?? conversation?.guestKey } : {}) };
          if (!validConversation(next)) throw new ApiError(502, 'ASSISTANT_PROTOCOL', 'Invalid conversation response. Please try again.');
          writeConversation(next);
        } else if (event === 'intent') onIntent?.(parsed);
        else if (event === 'tool') onTool?.(parsed);
        else if (event === 'sources' && Array.isArray(parsed)) onSources?.(parsed);
        else if (event === 'ui' && Array.isArray(parsed) && parsed.every(b => b && typeof b === 'object' && typeof b.type === 'string')) onUi?.(parsed);
        else if (event === 'token' && typeof parsed?.token === 'string') onToken?.(parsed.token);
      } });
    });
  }

  const stored = readConversation();
  try {
    await attempt(stored);
  } catch (err) {
    // Only retry a pre-stream ownership failure. Never automatically repeat
    // a turn that might already have been committed by the server.
    if (stored && revision === conversationRevision && !signal?.aborted
      && err instanceof ApiError && err.status === 404 && err.message === 'Conversation not found') {
      if (readConversation()?.conversationId === stored.conversationId) writeConversation(null);
      await attempt(null);
      return;
    }
    throw err;
  }
}

/**
 * Past messages of the stored conversation, so the chat keeps its text when the
 * traveller moves between a central page and a tour page. Cards are not stored,
 * only the words. A conversation this session can no longer read is forgotten.
 */
export async function loadAssistantHistory({ signal } = {}) {
  const stored = readConversation();
  if (!stored) return [];
  const revision = conversationRevision;
  const requestToken = token;
  try {
    const res = await fetch(`${BASE}/assistant/conversations/${stored.conversationId}/history`, {
      method: 'POST',
      signal,
      headers: { 'content-type': 'application/json', ...(requestToken ? { authorization: `Bearer ${requestToken}` } : {}) },
      body: JSON.stringify({ guestKey: stored.guestKey }),
    });
    if (revision !== conversationRevision || signal?.aborted || readConversation()?.conversationId !== stored.conversationId) return [];
    if (res.status === 404 || res.status === 422) {
      writeConversation(null);
      return [];
    }
    if (!res.ok) return [];
    const body = await res.json();
    if (revision !== conversationRevision || signal?.aborted || readConversation()?.conversationId !== stored.conversationId) return [];
    return Array.isArray(body.messages) ? body.messages.filter(m =>
      (m?.role === 'user' || m?.role === 'assistant') && typeof m.text === 'string') : [];
  } catch {
    return [];
  }
}
