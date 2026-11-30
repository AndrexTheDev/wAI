import type { Anchor, AnchorCategory, GeoFix, ParkingReminderState, PastePoint, PhotoRef, VoiceRef } from './types';

/** Caps apply to imports; existing local data is never deleted to satisfy them. */
export const MAX_BACKUP_BYTES = 25 * 1024 * 1024;
const MAX_ANCHORS = 5000;
const MAX_MEDIA = 500;
const MAX_TRAIL = 50000;
const MAX_MEDIA_CHARS = 12 * 1024 * 1024;
const categories: readonly AnchorCategory[] = ['car', 'tent', 'meeting', 'tool', 'entrance', 'nature', 'other'];
const sources: readonly GeoFix['source'][] = ['gps', 'network', 'device', 'device-coarse', 'dead-reckoning', 'manual', 'demo', 'import'];
const reminderStates: readonly ParkingReminderState[] = ['idle', 'scheduled', 'fired', 'dismissed'];

type RecordValue = Record<string, unknown>;
function object(value: unknown): RecordValue {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) throw new Error('invalid object');
  return value as RecordValue;
}
function text(value: unknown, max: number, optional = false): string | undefined {
  if (optional && (value === undefined || value === null)) return undefined;
  if (typeof value !== 'string' || value.length > max || (!optional && !value.length)) throw new Error('invalid text');
  return value;
}
function number(value: unknown, min: number, max: number, optional = false): number | undefined {
  if (optional && (value === undefined || value === null)) return undefined;
  if (typeof value !== 'number' || !Number.isFinite(value) || value < min || value > max) throw new Error('invalid number');
  return value;
}
function list(value: unknown, max: number): unknown[] {
  if (value === undefined || value === null) return [];
  if (!Array.isArray(value) || value.length > max) throw new Error('invalid list');
  return value;
}
function flag(value: unknown): boolean {
  if (value === undefined || value === null) return false;
  if (typeof value !== 'boolean') throw new Error('invalid flag');
  return value;
}
function oneOf<T extends string>(value: unknown, choices: readonly T[]): T {
  if (typeof value !== 'string' || !choices.includes(value as T)) throw new Error('invalid option');
  return value as T;
}

/**
 * Only inline image/audio data is portable. Native file:// references point at
 * private files on the originating device and are dropped, never dereferenced.
 * Network, content, path traversal and script URLs are rejected.
 */
function mediaFile(value: unknown, kind: 'image' | 'audio'): string | null {
  if (typeof value !== 'string' || value.length > MAX_MEDIA_CHARS) throw new Error('invalid media');
  if (value.startsWith('file://')) return null;
  const pattern = kind === 'image'
    ? /^data:image\/(?:jpeg|png|webp|gif);base64,[a-z0-9+/=]+$/i
    : /^data:audio\/(?:webm|mp4|mpeg|ogg|wav|x-wav)(?:;codecs=[a-z0-9.,_-]+)?;base64,[a-z0-9+/=]+$/i;
  if (!pattern.test(value)) throw new Error('unsafe media');
  return value;
}

function trailPoint(value: unknown): PastePoint {
  const point = object(value);
  return {
    lat: number(point.lat, -90, 90)!,
    lng: number(point.lng, -180, 180)!,
    t: number(point.t, 0, 8.64e15)!,
    accuracy: number(point.accuracy, 0, 1e8)!,
    ...(point.breakBefore == null ? {} : { breakBefore: flag(point.breakBefore) }),
  };
}

export interface ParsedBackup { anchors: Anchor[]; omittedMedia: number }

/** Validate the whole file before exposing any anchors to the state reducer. */
export function parseBackup(raw: string): ParsedBackup {
  if (raw.length > MAX_BACKUP_BYTES) throw new Error('backup too large');
  const root = object(JSON.parse(raw) as unknown);
  // Older accepted files contained just an anchors array; retain that format.
  if (root.app !== undefined && root.app !== 'wAI') throw new Error('wrong app');
  if (root.format !== undefined && root.format !== 1) throw new Error('unsupported format');
  if (!Array.isArray(root.anchors) || root.anchors.length > MAX_ANCHORS) throw new Error('invalid anchors');
  let omittedMedia = 0;
  const ids = new Set<string>();
  const anchors = root.anchors.map((input): Anchor => {
    const a = object(input);
    const id = text(a.id, 256)!;
    if (ids.has(id)) throw new Error('duplicate anchor id');
    ids.add(id);
    const createdAt = number(a.createdAt, 0, 8.64e15)!;
    const photos: PhotoRef[] = [];
    const voices: VoiceRef[] = [];
    // Hydration requires IDs unique per media type and anchor. Validate the
    // retained references before writing them, or the next launch would block
    // the entire anchor store. Omitted native files are not persisted.
    const photoIds = new Set<string>();
    const voiceIds = new Set<string>();
    for (const entry of list(a.photos, MAX_MEDIA)) {
      const p = object(entry);
      const file = mediaFile(p.file, 'image');
      if (file === null) { omittedMedia++; continue; }
      const id = text(p.id, 256)!;
      if (photoIds.has(id)) throw new Error('duplicate photo id');
      photoIds.add(id);
      photos.push({
        id, file,
        heading: number(p.heading, 0, 360, true),
        takenAt: number(p.takenAt, 0, 8.64e15)!,
        width: number(p.width, 1, 100000, true),
        height: number(p.height, 1, 100000, true),
      });
    }
    for (const entry of list(a.voices, MAX_MEDIA)) {
      const v = object(entry);
      const file = mediaFile(v.file, 'audio');
      if (file === null) { omittedMedia++; continue; }
      const id = text(v.id, 256)!;
      if (voiceIds.has(id)) throw new Error('duplicate voice id');
      voiceIds.add(id);
      voices.push({
        id, file,
        durationMs: number(v.durationMs, 0, 86400000)!,
        recordedAt: number(v.recordedAt, 0, 8.64e15)!,
        mime: text(v.mime, 128)!,
      });
    }
    let parking: Anchor['parking'];
    if (a.parking !== undefined && a.parking !== null) {
      const p = object(a.parking);
      parking = {
        startedAt: number(p.startedAt, 0, 8.64e15)!,
        limitMinutes: number(p.limitMinutes, 0, 1e8, true),
        remindAt: number(p.remindAt, 0, 8.64e15, true),
        // A scheduled OS notification is not transferred to the new device.
        reminderState: oneOf(p.reminderState, reminderStates) === 'scheduled' ? 'idle' : oneOf(p.reminderState, reminderStates),
      };
    }
    return {
      id,
      name: text(a.name, 10000, true) ?? '',
      category: oneOf(a.category ?? 'other', categories),
      lat: number(a.lat, -90, 90)!,
      lng: number(a.lng, -180, 180)!,
      altitude: number(a.altitude, -100000, 100000, true),
      accuracy: number(a.accuracy, 0, 1e8, true),
      source: oneOf(a.source ?? 'import', sources),
      createdAt,
      updatedAt: number(a.updatedAt, 0, 8.64e15, true) ?? createdAt,
      note: text(a.note, 100000, true),
      zone: text(a.zone, 10000, true),
      floorLabel: text(a.floorLabel, 10000, true),
      photos, voices,
      favorite: flag(a.favorite), archived: flag(a.archived),
      trail: list(a.trail, MAX_TRAIL).map(trailPoint),
      parking,
    };
  });
  return { anchors, omittedMedia };
}

/**
 * A backup retains stable anchor IDs. Equal locations and timestamps are not
 * proof that two different IDs are the same anchor: each may have unique notes
 * or media. Existing IDs are kept unchanged, never silently overwritten.
 */
export function mergeBackupAnchors(existing: readonly Anchor[], incoming: readonly Anchor[]): Anchor[] {
  const seen = new Set(existing.map((anchor) => anchor.id));
  const additions = incoming.filter((anchor) => {
    if (seen.has(anchor.id)) return false;
    seen.add(anchor.id);
    return true;
  });
  return [...additions, ...existing].sort((a, b) => b.createdAt - a.createdAt);
}

/**
 * Give every incoming ID already present locally a fresh ID, leaving all new
 * IDs and data unchanged. This is opt-in: copies may have identical names,
 * and imports do not schedule the device's native reminders.
 */
export function makeBackupCopies(
  incoming: readonly Anchor[],
  existing: readonly Anchor[],
  createId: () => string,
): { anchors: Anchor[]; copied: number } {
  const incomingIds = new Set(incoming.map((anchor) => anchor.id));
  if (incomingIds.size !== incoming.length) throw new Error('duplicate incoming ID');
  const existingIds = new Set(existing.map((anchor) => anchor.id));
  // Reserve incoming new IDs as well, regardless of their order in the file.
  const reserved = new Set([...existingIds, ...incomingIds]);
  let copied = 0;
  const anchors = incoming.map((anchor) => {
    if (!existingIds.has(anchor.id)) return anchor;
    let fresh: string | undefined;
    for (let attempt = 0; attempt < 32; attempt++) {
      const candidate = createId();
      if (typeof candidate === 'string' && candidate.length > 0 && candidate.length <= 256 && !reserved.has(candidate)) {
        fresh = candidate;
        break;
      }
    }
    if (!fresh) throw new Error('could not allocate a unique ID');
    reserved.add(fresh);
    copied++;
    return { ...anchor, id: fresh };
  });
  return { anchors, copied };
}

/** Do not allow imported IDs to alias a different, already existing anchor. */
export function backupHasIdConflict(incoming: readonly Anchor[], existing: readonly Anchor[]): boolean {
  const byId = new Map(existing.map((anchor) => [anchor.id, anchor]));
  return incoming.some((anchor) => {
    const old = byId.get(anchor.id);
    return old !== undefined && (old.lat.toFixed(5) !== anchor.lat.toFixed(5) || old.lng.toFixed(5) !== anchor.lng.toFixed(5) || old.createdAt !== anchor.createdAt);
  });
}


export interface ParsedAnchorFile extends ParsedBackup {
  kind: 'backup' | 'recovery';
  /** Blocked values that could not be included in the raw snapshot. */
  unavailable: number;
  /** Raw keys other than anchors are deliberately not restored. */
  ignoredEntries: number;
}

/**
 * A recovery snapshot is not a full backup. Extract only its anchor entry, then
 * apply exactly the same strict validation as a normal import. Nothing here
 * modifies local storage or unlocks blocked keys.
 */
export function parseAnchorFile(raw: string): ParsedAnchorFile {
  if (raw.length > MAX_BACKUP_BYTES) throw new Error('backup too large');
  const root = object(JSON.parse(raw) as unknown);
  if (root.format !== 'wAI-raw-recovery') {
    return { ...parseBackup(raw), kind: 'backup', unavailable: 0, ignoredEntries: 0 };
  }
  if (root.version !== 1 || !Array.isArray(root.entries) || root.entries.length > 64 ||
      typeof root.unavailable !== 'number' || !Number.isSafeInteger(root.unavailable) || root.unavailable < 0) {
    throw new Error('invalid recovery snapshot');
  }
  const keys = new Set<string>();
  let anchorRaw: string | undefined;
  for (const input of root.entries) {
    const entry = object(input);
    const key = text(entry.key, 256)!;
    if (keys.has(key) || typeof entry.raw !== 'string' || entry.raw.length > MAX_BACKUP_BYTES) {
      throw new Error('invalid recovery entry');
    }
    keys.add(key);
    if (key === 'anchors') anchorRaw = entry.raw;
  }
  if (anchorRaw === undefined) throw new Error('no recoverable anchors');
  const anchorValue: unknown = JSON.parse(anchorRaw);
  const validated = parseBackup(JSON.stringify({ anchors: anchorValue }));
  return { ...validated, kind: 'recovery', unavailable: root.unavailable, ignoredEntries: root.entries.length - 1 };
}

/**
 * Mirror the file-picker byte limit and import validator before exporting.
 * This checks import eligibility only, not persistence, completeness or media
 * portability; the exact original JSON remains available to save either way.
 */
export function assessBackupExport(raw: string): 'too-large' | 'invalid' | 'eligible' {
  // Blob.size counts UTF-8 bytes, as File.size does; string.length does not.
  if (new Blob([raw]).size > MAX_BACKUP_BYTES) return 'too-large';
  try {
    parseBackup(raw);
    return 'eligible';
  } catch {
    return 'invalid';
  }
}
