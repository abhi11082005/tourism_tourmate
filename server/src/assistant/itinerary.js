/**
 * Match explicit itinerary day references, not tour durations or calendar dates.
 * Several days/ranges are intentionally clarified instead of picking one.
 */
export function itineraryDay(question) {
  const text = question.toLowerCase().replace(/[०-९]/g, c => String(c.charCodeAt(0) - 0x966));
  const matches = [...text.matchAll(/\bdays?\s*#?\s*(\d+)(?!\d)|\b(\d+)(?:st|nd|rd|th)\s+day\b|\b(\d+)\s*(?:din)\b|(?:दिन\s*(\d+)|(\d+)\s*(?:वें|वां|वा)?\s*दिन)/giu)];
  if (!matches.length) return null;
  // Common duration phrases ("2 din ka tour") are not day numbers.
  if (matches.every(m => !m[1] && !m[2]) && /(?:\bdin\s+(?:ka|ki|ke)\b|दिन\s*(?:का|की|के))/iu.test(text)) return null;
  const nums = [...new Set(matches.map(m => Number(m.slice(1).find(x => x !== undefined))))];
  const range = /\bday\s*\d+\s*(?:[-–—&,]|to\b|and\b|or\b|aur\b|se\b)\s*(?:day\s*)?\d+/iu.test(text) ||
    /\bdays\s*\d+/iu.test(text) || /\d+\s*(?:-|–|to\b|aur\b)\s*\d+\s*(?:din|days?)\b/iu.test(text);
  return { day: nums.length === 1 && !range ? nums[0] : null };
}

/** Catch an explicit destination in a typical day question before using old focus. */
export function explicitItineraryTarget(question) {
  return /\bday\s*\d+\s+(?:of|for|in)\s+(?!this\b|that\b|the\s+(?:tour|trip|package)\b|my\s+(?:tour|trip)\b|our\s+(?:tour|trip)\b)[a-z]|\b(?:tour|trip|package)\s+(?:me|mein|main|ka|ke|ki)\s+(?:day\s*\d+|\d+\s*din)/iu.test(question);
}
