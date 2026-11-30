import { decodeSharePayload, extractShareCode, sanitizeImportedAnchor, type Anchor } from '@wai/shared';

/**
 * Turns a share code — bare or embedded in a supported link —
 * into an anchor without an ID. The store allocates the ID at import time. Shared by the import field in the share
 * sheet and by the deep-link intake, so both paths sanitise identically.
 *
 * Returns null for anything that is not a valid code; the coordinates of the
 * payload are validated by sanitizeImportedAnchor (range checks, finite numbers).
 */
export function anchorFromShareCode(input: string): Omit<Anchor, 'id'> | null {
  const code = extractShareCode(input);
  if (!code) return null;

  const payload = decodeSharePayload(code);
  if (!payload) return null;

  const data = sanitizeImportedAnchor(payload.a);
  if (!data) return null;

  const now = Date.now();
  return {
    name: data.n ?? '',
    category: data.cat ?? 'other',
    lat: data.lat,
    lng: data.lng,
    altitude: data.alt,
    source: 'import',
    createdAt: data.t ?? now,
    updatedAt: now,
    note: data.note,
    zone: data.zone,
    photos: [],
    voices: [],
    favorite: false,
    archived: false,
    trail: [],
  };
}
