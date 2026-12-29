/*
 * An answer built straight from the tool data, with no model involved.
 *
 * Used for all structured facts, so the traveller never sees model-invented prices, dates or status. It is plain, but every figure in it comes
 * from the database, and the cards under the message carry the detail anyway.
 */

const inr = (n) => `₹${Number(n).toLocaleString('en-IN', { maximumFractionDigits: 2 })}`;
const list = (names) => names.join(', ');

export function fallbackAnswer(state) {
  if (state.intent === 'followup') {
    const m = state.memory;
    if (m?.pendingAction) {
      const need = { choose_tour: 'which tour you want', provide_date: 'a travel date', share_location: 'your location', provide_booking_id: 'the booking reference', provide_coupon: 'the coupon code', provide_seats: 'a valid number of seats (1–20)', sign_in: 'you to sign in' }[m.pendingAction] ?? 'one more detail';
      return `I am waiting for ${need}${m.selectedTourName ? ` to continue with ${m.selectedTourName}` : ''}.`;
    }
    if (m?.lastStatus === 'failed' || m?.lastStatus === 'unavailable') return 'The last lookup could not be verified. You can ask me to check again.';
    const tourName = state.tour?.title ?? m?.selectedTourName;
    if (tourName) return `We were discussing ${tourName}${m?.travelDate ? ` for ${m.travelDate.from}` : ''}. Ask me for current seats, pricing or offers whenever you are ready.`;
    return 'Nothing is pending yet. Ask me about tours, seats, prices or offers.';
  }
  const down = state.toolResults.find((t) => t.status === 'unavailable');
  if (down) return 'Our booking data is not reachable right now, so I cannot check that. Please try again in a minute.';
  if (state.toolResults.some(t => !t.ok)) return 'I could not verify that information right now. Please try again.';
  for (const r of state.toolResults.filter((t) => t.ok)) {
    const d = r.data ?? {};

    if (d.seatProblem) return "Please enter a whole number of seats from 1 to 20 before I calculate the price or availability.";
    if (d.dateProblem) return `${d.dateProblem.message} Please give me a valid upcoming date.`;
    if (d.needsDay) return `A weekend is two days. Which one: ${d.needsDay.join(' or ')}?`;
    if (d.couponProblem) return `That coupon cannot be used: ${d.couponProblem}`;
    if (d.needsCoupon) return 'Which coupon code would you like me to check?';
    if (d.discountAmount != null && d.finalAmount != null) return `${d.couponCode} is valid: ${inr(d.discountAmount)} off ${inr(d.orderTotal)}, so ${inr(d.finalAmount)} at the standard price for ${d.seatCount} seat(s). Apply it at checkout.`;
    if (d.allSoldOut) return (d.tour ? d.tour + ': ' : '') + 'Every open date in that window is sold out. Try another window or another tour.';

    if (d.needsLocation) return 'Tap “Use my location” below and I will look for places near you.';
    if (d.requiresAuth) return 'Please sign in so I can look up your booking.';
    if (d.needsBookingId) return 'Which booking? Send me the booking reference or id.';
    if (d.managementNotFound) return 'I could not find that booking in your account. Check the reference in My Trips.';
    if (d.management === 'cancellation_preview') return `Booking ${d.reference}: ${d.bookingStatus}. ${d.estimatedRefund == null ? 'No refund estimate available.' : 'Estimated refund under the policy: ' + inr(d.estimatedRefund) + '.'} Nothing has been cancelled. Review My Trips.`;
    if (d.management === 'refund_status') return `Booking ${d.reference}: ${d.recordedRefundAmount == null ? 'No refund is recorded yet.' : 'Recorded refund: ' + inr(d.recordedRefundAmount) + '.'} Check Payments & refunds for details.`;
    if (d.management === 'reschedule_options') return d.dates?.length ? 'These dates currently have enough seats. Changes are not automatic; contact support to request a new date.' : 'No alternative dates with enough seats were found in that window. Contact support for assistance.';
    if (d.tooManyComparisonTerms) return 'Please choose up to three different published tours to compare at one time.';
    if (d.needsComparisonTerms || d.sameTour) return 'Name at least two different published tours to compare.';
    if (d.ambiguousTerms?.length) return 'Multiple tours matched ' + list(d.ambiguousTerms) + '. Please give the specific package names to compare.';
    if (d.comparison) return (d.missingTerms?.length ? 'No match for ' + list(d.missingTerms) + '. ' : '') + (d.tours?.length ? list(d.tours.map(t => t.title + ' (' + inr(t.basePrice) + ' base per seat)')) : 'No published tours matched.') + ' Base prices exclude optional extras.';
    if (d.noDeparture) return `There is no open departure on ${d.noDeparture}. Pick another date on the tour page.`;
    if (d.needsTour) return 'Which tour do you mean? Name it, or open its page and ask there.';

    if (d.overviewRequest && d.tours?.length) {
      const details = (d.overviews ?? []).filter(t => t.text.trim()).map(t => {
        const text = t.text.trim();
        // Preserve the published wording; indicate when a long overview is shortened.
        const excerpt = text.length > 650 ? text.slice(0, 650).replace(/\s+\S*$/, '') + '…' : text;
        return t.title + ': ' + excerpt;
      });
      return (details.length ? details.join('\n\n') + '\n\n' : '') +
        (d.tours.length === 1 ? 'See the tour details below.' : 'Explore the matching tours below.') +
        ' Would you like to know the itinerary, inclusions or seat availability?';
    }

    if (d.chooseTour && !d.tours?.length && !d.noMatchForTerm) return 'Which published tour would you like? Please name it.';
    if (d.chooseTour && d.tours?.length) {
      return `Which tour would you like? Pick one below: ${list(d.tours.slice(0, 3).map((t) => t.title))}.`;
    }
    if (d.noMatchForTerm && !d.tours?.length) return 'No published tour matched “' + d.noMatchForTerm + '”. Check the name or ask for other tours.';
    if (d.noMatchForTerm && d.tours?.length) {
      return `I could not find tours for “${d.noMatchForTerm}”. These are popular right now: ${list(d.tours.slice(0, 3).map((t) => t.title))}.`;
    }
    // A checkout state can also contain totalAmount; never treat it as a new quote.
    if (d.status && d.reference) {
      return `Booking ${d.reference}: ${String(d.status).toLowerCase()}${d.holdActive ? ', seats are currently held' : ''}.`;
    }
    if (d.totalAmount != null && d.seatCount != null) {
      const seats = `${d.seatCount} seat${d.seatCount === 1 ? '' : 's'}`;
      const price = d.dateAssumed ? 'standard price (no travel date selected)' : 'estimated price';
      const campaign = d.campaign;
      return (
        `${d.tour ? `${d.tour}: ` : ''}${seats}${d.date ? ` on ${d.date}` : ''}, ${price}: ${inr(d.totalAmount)}. ` +
        (campaign ? `Current offer: ${campaign.name} (${campaign.percent}% off), estimated payable ${inr(campaign.payable)}. ` : '') +
        (d.seatCountAssumed ? 'One seat assumed. ' : '') +
        (d.seatsLeft != null && d.seatsLeft < d.seatCount ? 'Not enough seats are currently available on that date. ' : '') +
        'Confirm the date, seats and final price on the card before holding seats.'
      );
    }
    if (d.dates) {
      if (d.seatCountAsked && d.partyFitsAny === false && d.dates.length) return `${d.tour ? d.tour + ': ' : ''}No open date in that window currently has ${d.seatCountAsked} seats together. Open dates: ${list(d.dates.slice(0, 5).map(x => `${x.date} (${x.seatsLeft} left)`))}. Availability may change; try a different date or smaller group.`;
      return d.dates.length
        ? `${d.tour ? d.tour + ': ' : ''}Open dates: ${list(d.dates.slice(0, 5).map((x) => `${x.date} (${x.seatsLeft} left)`))}. Availability may change before seats are held.`
        : 'There are no open dates in that window.';
    }
    if (d.offers) {
      const offers = d.offers.length
        ? `Running now: ${list(d.offers.map((o) => `${o.name} (${o.discountPercent}% off)`))}.`
        : 'There are no offers running right now.';
      return offers + (d.couponsListed === false ? ' Coupon codes are not listed publicly; enter a code to check it.' : '');
    }
    if (d.nearCity !== undefined && !d.tours?.length) {
      return d.nearCity
        ? `I could not find tours in ${d.nearCity} right now.`
        : 'I could not tell which city you are in, so I cannot list tours near you.';
    }
    if (d.tours?.length) {
      return `Here ${d.tours.length === 1 ? 'is a tour' : 'are some tours'}: ${list(d.tours.slice(0, 3).map((t) => `${t.title} (${inr(t.basePrice)}/seat)`))}.`;
    }
    if (Array.isArray(d.tours) && !d.tours.length) return 'No matching published tours found.';
    if (Array.isArray(d.attractions) && !d.attractions.length) return 'No matching attractions found within the search radius.';
    if (d.attractions?.length) {
      return `Nearby: ${list(d.attractions.slice(0, 3).map((a) => `${a.name} (${a.distanceMeters < 1000 ? `${a.distanceMeters} m` : `${(a.distanceMeters / 1000).toFixed(1)} km`})`))}.`;
    }
    if (d.refundPolicy || d.inclusions) return 'Please open the tour page for its published policies.';
  }
  return 'Sorry, I could not put an answer together just now. Please try asking in a different way.';
}

