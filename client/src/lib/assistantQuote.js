// A quote is valid for the exact inputs it was computed for, never merely
// because there is a number on screen.
export const cleanQuoteSelection = selected =>
  Object.fromEntries(Object.entries(selected).filter(([, value]) => value !== false && value !== ''));

export function quoteSignature({ slotId, seatCount, selected }) {
  return JSON.stringify([slotId ?? null, seatCount,
    Object.entries(cleanQuoteSelection(selected)).sort(([a], [b]) => a.localeCompare(b))]);
}

export function validateAssistantQuote(total, lines, signature) {
  if (total == null || String(total).trim() === '' || !Number.isFinite(Number(total)) || Number(total) < 0
    || !Array.isArray(lines) || !lines.length || lines.some(line =>
      !line || typeof line.label !== 'string' || line.amount == null || String(line.amount).trim() === '' || !Number.isFinite(Number(line.amount)))) {
    throw new Error('The price could not be verified. Please update the quote.');
  }
  const paise = Math.round(Number(total) * 100);
  if (!Number.isSafeInteger(paise) || lines.reduce((sum, line) => sum + Math.round(Number(line.amount) * 100), 0) !== paise) {
    throw new Error('The price breakdown could not be verified. Please update the quote.');
  }
  return { total, lines, signature };
}

export function canHoldAssistantQuote({ slotId, chosenDate, seatCount, soldOut, quote, signature, pending, error, holding }) {
  return Boolean(slotId && chosenDate?.slotId === slotId && Number.isInteger(seatCount) && seatCount >= 1
    && seatCount <= 20 && Number(chosenDate.seatsLeft) >= seatCount && !soldOut.has(slotId)
    && quote?.signature === signature && !pending && !error && !holding);
}

export function assistantQuoteOfferStatus({ advertised, hasMetadata, activeCampaign, isPending, isError,
  refreshState, rejectedCampaignId }) {
  const mismatch = hasMetadata &&
    ((activeCampaign?.id ?? null) !== (advertised?.id ?? null)
      || Number(activeCampaign?.discountPercent ?? 0) !== Number(advertised?.discountPercent ?? 0));
  const needsRefresh = Boolean(!isPending && mismatch && refreshState === 'initial');
  const unverified = Boolean(needsRefresh || refreshState === 'checking'
    || (advertised && isPending) || ((advertised || activeCampaign) && isError)
    || (rejectedCampaignId && activeCampaign?.id === rejectedCampaignId));
  return { needsRefresh, unverified, campaign: isPending || isError || unverified ? null : activeCampaign };
}

// A party-size conflict is not necessarily a sold-out departure.
export function conflictAvailability(error) {
  const seats = error?.details?.availableSeats;
  return error?.status === 409 && Number.isInteger(seats) && seats >= 0 ? seats : null;
}
