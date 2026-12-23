// Never let a generated URL become an actionable link. Only known internal
// TourMate routes from structured server source records are navigable.
const sourcePath = /^(?:\/|\/explore|\/dashboard\/(?:trips|payments)|\/tours\/[a-z0-9]+(?:-[a-z0-9]+)*)$/i;
export function assistantSources(value) {
  if (!Array.isArray(value)) return [];
  const sources = value.filter(s => s && typeof s.label === 'string' && s.label.trim())
    .map(s => ({ label: s.label.trim().slice(0, 180), href: typeof s.href === 'string' && sourcePath.test(s.href) ? s.href : null }));
  return [...new Map(sources.map(s => [s.label + '|' + s.href, s])).values()].slice(0, 12);
}
