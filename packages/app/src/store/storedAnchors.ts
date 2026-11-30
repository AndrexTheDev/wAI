/* Local hydration is intentionally different from backup import: preserve native
 * file references, unknown extra fields and existing text/media sizes. Never
 * normalize data here; a rejected value remains available through raw recovery. */
const record = (x: unknown): x is Record<string, unknown> =>
  x !== null && typeof x === 'object' && !Array.isArray(x);
const finite = (x: unknown): x is number => typeof x === 'number' && Number.isFinite(x);
const date = (x: unknown): boolean => finite(x) && Math.abs(x) <= 8.64e15;
const text = (x: unknown): boolean => typeof x === 'string';
const id = (x: unknown): x is string => typeof x === 'string' && x.length > 0;
const optional = (x: unknown, check: (value: unknown) => boolean): boolean => x == null || check(x);
const latitude = (x: unknown): boolean => finite(x) && x >= -90 && x <= 90;
const longitude = (x: unknown): boolean => finite(x) && x >= -180 && x <= 180;
const nonnegative = (x: unknown): boolean => finite(x) && x >= 0;

function uniqueList(value: unknown, valid: (item: Record<string, unknown>) => boolean): boolean {
  if (!Array.isArray(value)) return false;
  const ids = new Set<string>();
  return value.every((item: unknown) => {
    if (!record(item) || !id(item.id) || ids.has(item.id) || !valid(item)) return false;
    ids.add(item.id);
    return true;
  });
}

export function isStoredAnchors(value: unknown): boolean {
  return uniqueList(value, (a) => {
    const photos = uniqueList(a.photos, (p) => text(p.file) && date(p.takenAt)
      && optional(p.heading, finite) && optional(p.width, nonnegative) && optional(p.height, nonnegative));
    const voices = uniqueList(a.voices, (v) => text(v.file) && date(v.recordedAt)
      && nonnegative(v.durationMs) && text(v.mime));
    const trail = optional(a.trail, (v) => Array.isArray(v) && v.every((p: unknown) =>
      record(p) && latitude(p.lat) && longitude(p.lng) && date(p.t) && nonnegative(p.accuracy)
      && optional(p.breakBefore, (value) => typeof value === 'boolean')));
    const parking = optional(a.parking, (p) => record(p) && date(p.startedAt)
      && optional(p.limitMinutes, nonnegative) && optional(p.remindAt, date)
      && typeof p.reminderState === 'string' && ['idle', 'scheduled', 'fired', 'dismissed'].includes(p.reminderState));
    return text(a.name) && text(a.category) && optional(a.source, text)
      && latitude(a.lat) && longitude(a.lng) && date(a.createdAt) && date(a.updatedAt)
      && optional(a.altitude, finite) && optional(a.accuracy, nonnegative)
      && optional(a.note, text) && optional(a.zone, text) && optional(a.floorLabel, text)
      && optional(a.favorite, (x) => typeof x === 'boolean')
      && optional(a.archived, (x) => typeof x === 'boolean')
      && photos && voices && trail && parking;
  });
}
