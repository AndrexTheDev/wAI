/**
 * Compact, offline-safe share codes for anchors.
 *
 * Format:  WAIX1.<base64url(deflate-free JSON)>
 *
 * We deliberately avoid compression: bytes are decoded in the Android WebView,
 * short anchors (~200 bytes) fit comfortably in messenger messages, and no
 * dependency is needed. For photo-carrying "media packs" the app writes a JSON
 * file instead of a URL, so size is not an issue.
 */
import type { Anchor, SharePayload } from './types';
import { base64urlDecode, base64urlEncode } from './license';

export const SHARE_PREFIX = 'WAIX1';
/** Generous caps protect the UI and decoder from unbounded external input. */
export const MAX_SHARE_CODE_CHARS = 1024 * 1024;
export const MAX_SHARE_INPUT_CHARS = MAX_SHARE_CODE_CHARS * 3 + 8192;

const utf8 = (text: string) => new TextEncoder().encode(text);
const fromUtf8 = (bytes: Uint8Array) => new TextDecoder('utf-8', { fatal: true }).decode(bytes);

export function encodeSharePayload(payload: SharePayload): string {
  return `${SHARE_PREFIX}.${base64urlEncode(utf8(JSON.stringify(payload)))}`;
}

export function decodeSharePayload(code: string): SharePayload | null {
  if (code.length > MAX_SHARE_CODE_CHARS) return null;
  const trimmed = code.trim();
  if (!trimmed.startsWith(`${SHARE_PREFIX}.`)) return null;
  const encoded = trimmed.slice(SHARE_PREFIX.length + 1);
  if (!encoded || !/^[A-Za-z0-9_-]+$/.test(encoded) || encoded.length % 4 === 1) return null;
  try {
    const bytes = base64urlDecode(encoded);
    // Reject alternate encodings with nonzero trailing bits.
    if (base64urlEncode(bytes) !== encoded) return null;
    const parsed: unknown = JSON.parse(fromUtf8(bytes));
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return null;
    const record = parsed as Record<string, unknown>;
    if (record.v !== 1) return null;
    const anchor = sanitizeImportedAnchor(record.a);
    return anchor ? { v: 1, a: anchor } : null;
  } catch {
    return null;
  }
}

export interface SharedAnchorData {
  n?: string;
  cat?: string;
  lat: number;
  lng: number;
  alt?: number;
  t?: number;
  note?: string;
  zone?: string;
}

/**
 * Minimal shareable representation. Codes do not contain photos or voice notes.
 * The separate Pro file export includes only already-embedded media.
 */
export function anchorToShare(anchor: Anchor, includeNote = true): SharePayload {
  return {
    v: 1,
    a: {
      n: anchor.name || undefined,
      cat: anchor.category,
      lat: Number(anchor.lat.toFixed(7)),
      lng: Number(anchor.lng.toFixed(7)),
      alt: typeof anchor.altitude === 'number' ? Math.round(anchor.altitude * 10) / 10 : undefined,
      t: anchor.createdAt,
      note: includeNote && anchor.note ? anchor.note : undefined,
      zone: includeNote && anchor.zone ? anchor.zone : undefined,
    },
  };
}

/** Validate and normalise an imported payload before it reaches the store. */
export function sanitizeImportedAnchor(input: unknown): SharedAnchorData | null {
  if (!input || typeof input !== 'object' || Array.isArray(input)) return null;
  const data = input as Record<string, unknown>;
  if (typeof data.lat !== 'number' || typeof data.lng !== 'number' ||
      !Number.isFinite(data.lat) || !Number.isFinite(data.lng)) return null;
  if (Math.abs(data.lat) > 90 || Math.abs(data.lng) > 180) return null;
  if (data.alt != null && (typeof data.alt !== 'number' || !Number.isFinite(data.alt) || Math.abs(data.alt) > 100000)) return null;
  if (data.t != null && (typeof data.t !== 'number' || !Number.isFinite(data.t) || data.t < 0 || data.t > 8.64e15)) return null;
  for (const [value, limit] of [[data.n, 120], [data.note, 2000], [data.zone, 200]] as const) {
    if (value != null && (typeof value !== 'string' || value.length > limit)) return null;
  }
  // Keep future/legacy categories intact; never coerce malformed values.
  // Match the backup import limit while retaining missing legacy categories.
  if (data.cat != null && (typeof data.cat !== 'string' || data.cat.length > 10000)) return null;
  const category = typeof data.cat === 'string' ? data.cat : 'other';
  return {
    n: typeof data.n === 'string' ? data.n : undefined,
    cat: category,
    lat: data.lat,
    lng: data.lng,
    alt: typeof data.alt === 'number' ? data.alt : undefined,
    t: typeof data.t === 'number' ? data.t : undefined,
    note: typeof data.note === 'string' ? data.note : undefined,
    zone: typeof data.zone === 'string' ? data.zone : undefined,
  };
}
