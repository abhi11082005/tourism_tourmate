import { useEffect, useRef, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { api, ApiError } from '../../lib/api.js';
import { useAuth } from '../../context/AuthContext.jsx';
import { inr, shortDate } from '../../lib/format.js';
import Spinner from '../Spinner.jsx';
import { useActiveCampaign } from '../../hooks/useActiveCampaign.js';
import { computeDeal } from '../../lib/campaign.js';
import { visibleQuoteDates } from '../../lib/assistantLayout.js';
import { cleanQuoteSelection, quoteSignature, validateAssistantQuote, canHoldAssistantQuote, assistantQuoteOfferStatus, conflictAvailability } from '../../lib/assistantQuote.js';

/*
 * Price choices inside the chat: date, seats and the tour's options.
 *
 * Read-only. Every change re-prices through the existing PUBLIC quote endpoint
 * (POST /bookings/quote), the same one the booking panel uses, so the number a
 * traveller sees here is computed by the server and matches the booking rail.
 * Nothing is held or reserved; "Continue" hands off to the tour page.
 *
 * The first quote arrives with the message, so no request is made until the
 * traveller actually changes something.
 *
 * A live festival campaign is applied the way the tour page applies it: the original total is
 * shown struck through, the campaign discount as its own line, and the same campaign id is sent
 * with the hold, where the server re-checks that it is still running and does the real maths.
 *
 * "Hold seats" is the one action here, and it is the traveller's click — never the
 * model's. It calls the same POST /bookings/checkout the tour page uses (signed-in
 * only, rate-limited, seats held 10 minutes) and then goes to the existing
 * /checkout page where payment happens. Coupon codes are entered on the tour page, so
 * that link stays right beside it.
 */

const MAX_SEATS = 20;

export default function QuoteCard({ block }) {
  const { tourId, slug, tourTitle, options = {}, dates = [] } = block;
  const { isGuest, status } = useAuth();
  const qc = useQueryClient();
  const { primary: activeCampaign, isPending: campaignsPending, isError: campaignsError } = useActiveCampaign();
  const navigate = useNavigate();
  const location = useLocation();

  const [expandedDates, setExpandedDates] = useState(false);
  const [seatCount, setSeatCount] = useState(block.seatCount);
  const [slotId, setSlotId] = useState(block.slotId ?? null);
  const [selected, setSelected] = useState({});
  const [quote, setQuote] = useState(() => {
    try { return validateAssistantQuote(block.totalAmount, block.lines, quoteSignature({ slotId: block.slotId, seatCount: block.seatCount, selected: {} })); }
    catch { return null; }
  });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  const [quoteRevision, setQuoteRevision] = useState(0);
  const epochRef = useRef(0);
  const pendingRef = useRef(false);
  const touched = useRef(false);
  const [holding, setHolding] = useState(false);
  const [holdError, setHoldError] = useState(null);
  const [soldOut, setSoldOut] = useState(() => new Set()); // confirmed-zero capacity only
  const [updatedSeats, setUpdatedSeats] = useState(() => new Map());
  const holdingRef = useRef(false); // synchronous guard: two fast taps must send one request
  const [offerRefresh, setOfferRefresh] = useState('initial');
  const [rejectedCampaignId, setRejectedCampaignId] = useState(null);
  const offerRefreshRef = useRef(false);
  const mounted = useRef(false);
  useEffect(() => { mounted.current = true; return () => { mounted.current = false; }; }, []);
  // If the server advertised an offer (or the page has a cached offer),
  // verify it before enabling Hold. No known offer means independent lookup
  // failure does not disable the base quote.
  const { needsRefresh: needsOfferRefresh, unverified: offerUnverified, campaign } = assistantQuoteOfferStatus({
    advertised: block.campaign ?? null, hasMetadata: block.campaign !== undefined, activeCampaign,
    isPending: campaignsPending, isError: campaignsError, refreshState: offerRefresh, rejectedCampaignId,
  });
  const refreshOffer = () => {
    if (offerRefreshRef.current) return;
    offerRefreshRef.current = true;
    setOfferRefresh('checking');
    // Refetch is read-only, no hold or payment. Don't clear the gate until
    // verification was attempted and the hook reports usable data.
    qc.invalidateQueries({ queryKey: ['campaigns', 'active'] }).catch(() => {}).finally(() => {
      offerRefreshRef.current = false;
      if (mounted.current) setOfferRefresh('checked');
    });
  };
  useEffect(() => { if (needsOfferRefresh) refreshOffer(); }, [needsOfferRefresh]);

  // Same rule the server uses (floor of the percentage), so this is what will be charged.
  const signature = quoteSignature({ slotId, seatCount, selected });
  const priceVerified = !!quote && quote.signature === signature && !busy && !error;
  const verified = priceVerified && !offerUnverified;
  const deal = verified && campaign ? computeDeal(quote.total, campaign.discountPercent) : null;
  const payable = deal ? deal.discounted : quote?.total;

  const effectiveDates = dates.map(d => updatedSeats.has(d.slotId) ? { ...d, seatsLeft: updatedSeats.get(d.slotId) } : d);
  const chosenDate = effectiveDates.find((d) => d.slotId === slotId);
  const seatCap = Math.min(MAX_SEATS, chosenDate?.seatsLeft ?? MAX_SEATS);
  const eligibleToHold = canHoldAssistantQuote({ slotId, chosenDate, seatCount, soldOut, quote, signature, pending: busy || offerUnverified, error, holding });

  useEffect(() => {
    if (!touched.current) return undefined;
    const controller = new AbortController();
    const epoch = epochRef.current;
    let requestTimeout;
    const timer = setTimeout(async () => {
      requestTimeout = setTimeout(() => {
        if (epoch !== epochRef.current) return;
        controller.abort();
        pendingRef.current = false;
        setBusy(false);
        setError('Price request timed out. Please retry the quote.');
      }, 15000);
      try {
        const selectedOptions = cleanQuoteSelection(selected);
        const res = await api.quote(
          { tourId, ...(slotId ? { slotId } : {}), seatCount, selectedOptions },
          controller.signal
        );
        const next = validateAssistantQuote(res.totalAmount, res.breakdown?.lines, signature);
        if (!controller.signal.aborted && epoch === epochRef.current) setQuote(next);
      } catch (err) {
        if (!controller.signal.aborted && epoch === epochRef.current) setError(err.message ?? 'Could not update the price');
      } finally {
        clearTimeout(requestTimeout);
        if (!controller.signal.aborted && epoch === epochRef.current) { pendingRef.current = false; setBusy(false); }
      }
    }, 250);
    return () => {
      clearTimeout(timer);
      clearTimeout(requestTimeout);
      controller.abort();
    };
  }, [tourId, slotId, seatCount, selected, quoteRevision, signature]);

  const change = (fn = () => {}) => {
    if (holdingRef.current) return;
    // The quote becomes invalid during the debounce too (not only after
    // the network request starts). A synchronous ref blocks immediate clicks.
    touched.current = true;
    pendingRef.current = true;
    epochRef.current++;
    setBusy(true);
    setError(null);
    setQuoteRevision(n => n + 1);
    fn();
  };

  const pickDate = (d) =>
    change(() => {
      setSlotId(d ? d.slotId : null);
      setHoldError(null);
    });

  async function holdSeats() {
    if (holdingRef.current || pendingRef.current || offerRefreshRef.current || !eligibleToHold) return;
    holdingRef.current = true;
    setHolding(true);
    setHoldError(null);
    try {
      // Exactly what the quote above was priced with, so the held total is the
      // total the traveller saw. No coupon, no campaign (see the note up top).
      const res = await api.checkout({
        slotId,
        seatCount,
        selectedOptions: cleanQuoteSelection(selected),
        ...(deal && campaign?.id ? { campaignId: campaign.id } : {}),
      });
      navigate(`/checkout/${res.bookingId}`);
    } catch (err) {
      if (err instanceof ApiError && err.status === 409) {
        const remaining = conflictAvailability(err);
        if (remaining !== null) {
          setUpdatedSeats(prev => new Map(prev).set(slotId, remaining));
          if (remaining === 0) {
            setSoldOut(prev => new Set(prev).add(slotId));
            holdingRef.current = false;
            change(() => setSlotId(null));
          }
          // A remaining count >0 is not sold out; retain the traveller's
          // choice and let them explicitly reduce their group.
        } else {
          holdingRef.current = false;
          change(); // unknown conflict: revalidate quote, don't claim sold out
        }
      }
      if (/campaign/i.test(err.message ?? '')) {
        // The offer ended while the chat was open: refresh it so the price shown is honest again.
        if (campaign?.id) setRejectedCampaignId(campaign.id);
        refreshOffer();
        setHoldError('That offer has just ended, so the price has changed. Please check the total and try again.');
      } else {
        setHoldError(err.message ?? 'Could not hold those seats');
      }
      holdingRef.current = false;
      setHolding(false);
    }
  }

  const chipOn = 'border-ink-800 bg-ink-800 text-sand-50 dark:border-sand-300 dark:bg-sand-300 dark:text-ink-900';
  const row = 'flex min-h-11 min-w-0 items-center justify-between gap-2';
  const shownDates = visibleQuoteDates(effectiveDates, slotId, expandedDates);

  return (
    <section
      className={`card w-full min-w-0 divide-y divide-sand-100 overflow-hidden text-sm text-ink-900 transition-opacity dark:divide-ink-700 dark:text-sand-50 ${holding ? 'pointer-events-none opacity-70' : ''}`}
      data-assistant-quote
      aria-label="Price estimate"
      aria-busy={holding}
    >
      <header className="space-y-1 bg-sand-50 p-3 dark:bg-ink-800">
        <p className="faint text-[11px] font-semibold uppercase tracking-wide">Trip quote · no seats held yet</p>
        {tourTitle && <p className="break-words text-base font-bold leading-snug">{tourTitle}</p>}
      </header>

      <div className="space-y-2 p-3">
        <p className="text-xs font-semibold">1. Choose departure</p>
        <div className="grid min-w-0 gap-2 [grid-template-columns:repeat(auto-fit,minmax(min(100%,7rem),1fr))]">
          <button
            type="button"
            aria-pressed={slotId === null}
            disabled={holding}
            onClick={() => pickDate(null)}
            className={`min-h-11 rounded-xl border border-sand-300 px-2 py-1.5 text-xs font-medium dark:border-ink-600 ${slotId === null ? chipOn : ''}`}
          >
            Any date
          </button>
          {shownDates.map((d) => {
            const full = d.seatsLeft < 1 || soldOut.has(d.slotId);
            const active = slotId === d.slotId;
            const tooFew = d.seatsLeft < seatCount;
            return (
              <button
                key={d.slotId}
                type="button"
                aria-pressed={active}
                disabled={holding || full || tooFew}
                onClick={() => pickDate(d)}
                className={`min-h-11 min-w-0 rounded-xl border border-sand-300 px-2 py-1.5 text-left text-xs disabled:opacity-50 dark:border-ink-600 ${active ? chipOn : ''}`}
              >
                <span className="block font-semibold">{shortDate(d.date)}</span>
                <span className="block text-[11px] opacity-80">{full ? 'Sold out' : tooFew ? `Only ${d.seatsLeft} left — reduce travellers` : `${d.seatsLeft} seats left`}</span>
              </button>
            );
          })}
        </div>
        {dates.length > 4 && (
          <button type="button" aria-expanded={expandedDates} onClick={() => setExpandedDates(v => !v)}
            className="btn-ghost !min-h-11 w-full !text-xs">
            {expandedDates ? 'Show fewer dates' : `Show all ${dates.length} dates`}
          </button>
        )}
      </div>

      <div className="space-y-2 p-3">
        <p className="text-xs font-semibold">2. Travellers &amp; options</p>
        <div className={row}>
          <span className="faint text-xs">Seats</span>
          <div className="flex items-center gap-2">
            <button
              type="button"
              className="btn-ghost !min-h-11 !w-11 !px-0 text-lg"
              aria-label="Fewer seats"
              disabled={holding || seatCount <= 1}
              onClick={() => change(() => setSeatCount((n) => Math.max(1, n - 1)))}
            >
              −
            </button>
            <output className="min-w-7 text-center font-semibold tabular-nums" aria-live="polite">
              {seatCount}
            </output>
            <button
              type="button"
              className="btn-ghost !min-h-11 !w-11 !px-0 text-lg"
              aria-label="More seats"
              disabled={holding || seatCount >= seatCap}
              onClick={() => change(() => setSeatCount((n) => Math.min(seatCap, n + 1)))}
            >
              +
            </button>
          </div>
        </div>

        {Object.entries(options).map(([key, spec]) => {
          if (spec.type === 'boolean') {
            return (
              <label key={key} className={`${row} cursor-pointer`}>
                <span className="min-w-0 break-words">
                  <span className="block">{spec.label ?? key}</span>
                  {spec.pricePerSeat ? (
                    <span className="faint block text-xs">+{inr(spec.pricePerSeat)} per seat</span>
                  ) : null}
                </span>
                <input
                  type="checkbox"
                  disabled={holding}
                  className="h-6 w-6 shrink-0 accent-ink-800 dark:accent-sand-300"
                  checked={selected[key] === true}
                  onChange={(e) => change(() => setSelected((s) => ({ ...s, [key]: e.target.checked })))}
                />
              </label>
            );
          }
          if (spec.type === 'enum') {
            return (
              <label key={key} className="grid min-w-0 gap-1.5">
                <span className="muted text-xs font-medium">{spec.label ?? key}</span>
                <select
                  disabled={holding}
                  className="field min-h-11 min-w-0 w-full !py-2 text-base sm:text-sm"
                  value={selected[key] ?? spec.default ?? ''}
                  onChange={(e) => change(() => setSelected((s) => ({ ...s, [key]: e.target.value })))}
                >
                  {(spec.choices ?? []).map((c) => (
                    <option key={c.value} value={c.value}>
                      {c.label ?? c.value}
                      {c.pricePerSeat ? ` (+${inr(c.pricePerSeat)} per seat)` : ''}
                    </option>
                  ))}
                </select>
              </label>
            );
          }
          return null;
        })}
      </div>

      <div className="space-y-2 p-3">
        <p className="text-xs font-semibold">3. Price summary</p>
        {verified && <ul className="space-y-1.5 text-xs">
          {quote.lines.map((l) => (
            <li key={l.key} className="flex min-w-0 items-start justify-between gap-2">
              <span className="muted min-w-0 break-words">{l.label}</span>
              <span className="shrink-0 text-right tabular-nums">{inr(l.amount)}</span>
            </li>
          ))}
          {deal && (
            <li className="flex justify-between gap-3 font-medium text-emerald-700 dark:text-emerald-300">
              <span className="min-w-0">
                {campaign.name ?? 'Festival offer'} · {deal.percent}% off
              </span>
              <span className="shrink-0">−{inr(deal.saved)}</span>
            </li>
          )}
        </ul>}
        <div
          className="flex flex-wrap items-center justify-between gap-1.5 rounded-xl bg-sand-100 px-3 py-3 dark:bg-ink-800"
          aria-live="polite"
          aria-busy={busy}
        >
          <span className="font-semibold">Estimated total</span>
          {verified ? <span className="ml-auto flex min-w-0 flex-wrap items-baseline justify-end gap-x-2 gap-y-0.5">
            {deal && <span className="faint text-xs tabular-nums line-through">{inr(quote.total)}</span>}
            <span className={`text-xl font-bold tabular-nums ${deal ? 'text-emerald-700 dark:text-emerald-300' : ''}`}>
              {inr(payable)}
            </span>
          </span> : <span role="status" className="faint text-xs">{busy ? 'Updating price…' : offerUnverified ? 'Checking offer…' : 'Price unverified'}</span>}
        </div>
      </div>

      <div className="space-y-2 p-3">
        {error && <p className="notice-error" role="alert">{error}</p>}
        {!busy && !priceVerified && <button type="button" className="btn-ghost w-full" onClick={() => change()}>Retry price</button>}
        {offerUnverified && !campaignsPending && offerRefresh !== 'checking' && !needsOfferRefresh && (
          <button type="button" className="btn-ghost w-full" onClick={refreshOffer}>Retry offer verification</button>
        )}
        {slotId && (!chosenDate || chosenDate.seatsLeft < seatCount || soldOut.has(slotId)) && (
          <p className="faint text-xs" role="status">Choose an available departure with enough seats for all travellers.</p>
        )}

        {holding && (
          <p className="faint text-center text-xs" role="status">
            Your seats are being held. Taking you to secure payment…
          </p>
        )}

        {holdError && <p className="notice-error" role="alert">{holdError}</p>}

        {isGuest && status !== 'restoring' ? (
          <Link to="/login" state={{ from: location }} className="btn-primary min-h-12 w-full text-center leading-tight">
            Sign in to hold seats
          </Link>
        ) : (
          <button
            type="button"
            className="btn-primary min-h-12 w-full text-center leading-tight"
            onClick={holdSeats}
            disabled={!eligibleToHold || status === 'restoring'}
            aria-busy={holding}
          >
            {holding ? (
              <span className="inline-flex items-center justify-center gap-2">
                <Spinner /> Securing your seats…
              </span>
            ) : slotId ? (
              'Hold seats for 10 minutes'
            ) : (
              'Pick a date to hold seats'
            )}
          </button>
        )}

        <Link to={slug ? `/tours/${slug}` : '/explore'} className="btn-ghost min-h-11 w-full text-center leading-tight">
          Continue on the tour page
        </Link>
        <p className="faint text-center text-[11px]">
          Holding is free and you pay on the next screen. Have a coupon code? Enter it on the tour page.
        </p>
      </div>
    </section>
  );
}
