/**
 * Framework-agnostic anchor engine.
 *
 * The React UI in the Android app and the browser demo both drive their state
 * through these pure helpers, so business rules (free limits, validation,
 * proximity thresholds, trail accumulation) are implemented exactly once and
 * are unit-testable without a DOM.
 */
import { FREE_LIMITS, PRO_FEATURES } from './product';
import {
  bearingDegOrNull,
  distanceMeters,
  destinationPoint,
  EARTH_RADIUS_M,
  elevationHint,
  guidanceText,
  normalizeDeg,
  relativeBearing,
  type ElevationHint,
  type LatLng,
} from './geo';
import type { Anchor, AnchorCategory, GeoFix, ParkingReminderState, PastePoint } from './types';

export interface PlanLimits {
  activeAnchors: number;
  notesPerAnchor: number;
  photosPerAnchor: number;
  voicePerAnchor: number;
  multiView: boolean;
  breadcrumbTrail: boolean;
  proximityFeedback: boolean;
  parkTimer: boolean;
  mediaShare: boolean;
  archive: boolean;
  favorites: boolean;
}

export function limitsFor(plan: 'free' | 'pro'): PlanLimits {
  if (plan === 'pro') return { ...PRO_FEATURES };
  return { ...FREE_LIMITS };
}

export const countActive = (anchors: readonly Anchor[]): number =>
  anchors.filter((a) => !a.archived).length;

export interface CreateAnchorInput {
  fix: GeoFix;
  name?: string;
  category?: AnchorCategory;
  note?: string;
  zone?: string;
  floorLabel?: string;
  altitude?: number;
}

export const newId = (): string => {
  const bytes = new Uint8Array(8);
  if (typeof crypto !== 'undefined' && crypto.getRandomValues) crypto.getRandomValues(bytes);
  else for (let i = 0; i < bytes.length; i++) bytes[i] = Math.floor(Math.random() * 256);
  return `a_${Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('')}`;
};

export function createAnchor({ fix, ...rest }: CreateAnchorInput, id = newId()): Anchor {
  const now = Date.now();
  return {
    id,
    name: rest.name?.trim() || '',
    category: rest.category ?? 'other',
    lat: fix.lat,
    lng: fix.lng,
    altitude: Number.isFinite(fix.altitude ?? NaN) ? fix.altitude : rest.altitude,
    accuracy: fix.accuracy,
    source: fix.source,
    createdAt: now,
    updatedAt: now,
    note: rest.note,
    zone: rest.zone,
    floorLabel: rest.floorLabel,
    photos: [],
    voices: [],
    favorite: false,
    archived: false,
    trail: [],
  };
}

export interface LimitCheck {
  allowed: boolean;
  reason?:
    | 'active-anchor-limit'
    | 'note-limit'
    | 'photo-limit'
    | 'voice-limit'
    | 'pro-only';
  /** Feature name for the upgrade prompt. */
  feature?: keyof PlanLimits;
}

export function canAddAnchor(anchors: readonly Anchor[], plan: 'free' | 'pro'): LimitCheck {
  const limits = limitsFor(plan);
  if (countActive(anchors) >= limits.activeAnchors) {
    return { allowed: false, reason: 'active-anchor-limit', feature: 'activeAnchors' };
  }
  return { allowed: true };
}

export function canAddPhoto(anchor: Anchor, plan: 'free' | 'pro'): LimitCheck {
  const limits = limitsFor(plan);
  if (anchor.photos.length >= limits.photosPerAnchor) {
    return { allowed: false, reason: 'photo-limit', feature: 'photosPerAnchor' };
  }
  return { allowed: true };
}

export function canAddVoice(anchor: Anchor, plan: 'free' | 'pro'): LimitCheck {
  const limits = limitsFor(plan);
  if (limits.voicePerAnchor <= 0) return { allowed: false, reason: 'pro-only', feature: 'voicePerAnchor' };
  if (anchor.voices.length >= limits.voicePerAnchor) {
    return { allowed: false, reason: 'voice-limit', feature: 'voicePerAnchor' };
  }
  return { allowed: true };
}

/**
 * Free plan: one note *in total* per anchor – either a photo or a text note.
 * Pro: unlimited. This mirrors the marketing promise exactly.
 */
export function canAddNote(anchor: Anchor, plan: 'free' | 'pro', kind: 'photo' | 'text'): LimitCheck {
  if (plan === 'pro') return { allowed: true };
  const hasAny = anchor.photos.length > 0 || Boolean(anchor.note?.trim());
  if (hasAny) {
    return { allowed: false, reason: 'note-limit', feature: 'notesPerAnchor' };
  }
  if (kind === 'photo' && anchor.photos.length >= FREE_LIMITS.photosPerAnchor) {
    return { allowed: false, reason: 'photo-limit', feature: 'photosPerAnchor' };
  }
  return { allowed: true };
}

export type SortMode = 'newest' | 'oldest' | 'nearest' | 'name';
export type FilterMode = 'all' | 'favorites';

export interface QueryOptions {
  query?: string;
  filter?: FilterMode;
  sort?: SortMode;
  includeArchived?: boolean;
  origin?: LatLng;
  category?: AnchorCategory | 'all';
}

const collator = new Intl.Collator(undefined, { sensitivity: 'base', numeric: true });

export function queryAnchors(
  anchors: readonly Anchor[],
  { query = '', filter = 'all', sort = 'newest', includeArchived = false, origin, category = 'all' }: QueryOptions = {},
): Anchor[] {
  const needle = query.trim().toLowerCase();
  const filtered = anchors.filter((a) => {
    if (!includeArchived && a.archived) return false;
    if (includeArchived && !a.archived) return false;
    if (filter === 'favorites' && !a.favorite) return false;
    if (category !== 'all' && a.category !== category) return false;
    if (!needle) return true;
    return (
      a.name.toLowerCase().includes(needle) ||
      (a.note ?? '').toLowerCase().includes(needle) ||
      (a.zone ?? '').toLowerCase().includes(needle)
    );
  });

  const withDistance = filtered.map((a) => ({
    a,
    distance: origin ? distanceMeters(origin, a) : Number.POSITIVE_INFINITY,
  }));

  switch (sort) {
    case 'oldest':
      withDistance.sort((x, y) => x.a.createdAt - y.a.createdAt);
      break;
    case 'name':
      withDistance.sort((x, y) => collator.compare(x.a.name || '~', y.a.name || '~'));
      break;
    case 'nearest':
      withDistance.sort((x, y) => x.distance - y.distance);
      break;
    default:
      withDistance.sort((x, y) => y.a.createdAt - x.a.createdAt);
  }
  return withDistance.map((x) => x.a);
}

export interface Guidance {
  distance: number;
  bearing: number | null;
  relative: number | null;
  elevation: ElevationHint;
  text: string | null;
  /** 0 = far away, 1 = at the target. Used for proximity feedback intensity. */
  closeness: number;
  arrived: boolean;
}

/**
 * Geometric guidance only: callers must apply their own position uncertainty
 * policy before displaying a direction or using distance for feedback.
 * The raw `arrived` value is not evidence of real-world proximity.
 */
export function guidanceFor(
  origin: LatLng,
  anchor: Anchor,
  heading: number | null,
  locale: 'de' | 'en',
  currentAltitude?: number,
  arrivedRadius = 8,
): Guidance {
  const distance = distanceMeters(origin, anchor);
  const bearing = bearingDegOrNull(origin, anchor);
  const relative = bearing !== null && heading != null && Number.isFinite(heading) ? relativeBearing(heading, bearing) : null;
  const elevation = elevationHint(anchor.altitude, currentAltitude);
  const text = relative == null ? null : guidanceText(distance, relative, elevation, locale);
  const ramp = 120;
  const closeness = Math.max(0, Math.min(1, 1 - distance / ramp));
  return {
    distance,
    bearing,
    relative,
    elevation,
    text,
    closeness,
    arrived: distance <= arrivedRadius,
  };
}

/**
 * Feedback tier for the "getting closer" signal. Haptic pattern length and beep
 * frequency are derived from this in the device layer.
 */
export type ProximityTier = 0 | 1 | 2 | 3 | 4;

export function proximityTier(distance: number, arrivedRadius = 8): ProximityTier {
  if (distance <= arrivedRadius) return 4;
  if (distance <= 15) return 3;
  if (distance <= 40) return 2;
  if (distance <= 100) return 1;
  return 0;
}

/** Interval in ms between haptic/beep pulses for a tier (lower = more urgent). */
export function proximityInterval(tier: ProximityTier): number {
  return [1400, 900, 550, 300, 140][tier] ?? 1400;
}

/** Preserve explicit recording gaps when measuring, rendering or simplifying. */
export function splitTrail<T extends { breakBefore?: boolean }>(trail: readonly T[]): T[][] {
  const segments: T[][] = [];
  for (const point of trail) {
    if (!segments.length || point.breakBefore) segments.push([]);
    segments[segments.length - 1].push(point);
  }
  return segments;
}

/** Per-anchor recording cap; existing/imported data is never reduced to it. */
export const TRAIL_RECORDING_LIMIT = 500;

/** Append a GPS sample without silently changing or deleting existing points. */
export function appendTrailPoint(
  trail: readonly PastePoint[] | undefined,
  point: PastePoint,
  minDistance = 3,
  maxPoints = TRAIL_RECORDING_LIMIT,
): PastePoint[] {
  const list = trail ? [...trail] : [];
  const last = list[list.length - 1];
  if (last && !point.breakBefore && distanceMeters(last, point) < minDistance) return list;
  if (list.length >= maxPoints) return list;
  list.push(point);
  return list;
}

/** Sum of straight-line distances within recorded segments, not actual path length. */
export function trailDistance(trail: readonly PastePoint[] | undefined): number {
  if (!trail || trail.length < 2) return 0;
  let total = 0;
  for (let i = 1; i < trail.length; i++) {
    if (!trail[i].breakBefore) total += distanceMeters(trail[i - 1], trail[i]);
  }
  return total;
}

/**
 * Dead-reckoning fallback used when GPS is unavailable (underground, indoors).
 * Integrates step length and the compass heading since the last fix. Accuracy
 * grows with distance travelled – surfaced honestly in the UI.
 */
export class DeadReckoner {
  private lat: number;
  private lng: number;
  private heading = 0;
  private traveled = 0;
  private steps = 0;
  private readonly stepLength: number;

  constructor(origin: LatLng, stepLength = 0.72) {
    this.lat = origin.lat;
    this.lng = origin.lng;
    this.stepLength = stepLength;
  }

  setHeading(headingDeg: number): void {
    this.heading = normalizeDeg(headingDeg);
  }

  /** Feed a detected step. Returns the new estimated position. */
  step(count = 1): LatLng {
    const distance = this.stepLength * count;
    const next = stepDestination(this.position(), this.heading, distance);
    if (!next) return this.position();
    this.lat = next.lat;
    this.lng = next.lng;
    this.traveled += distance;
    this.steps += count;
    return this.position();
  }

  position(): LatLng {
    return { lat: this.lat, lng: this.lng };
  }

  /** Reset to a real fix (called whenever the OS delivers a GPS position). */
  reset(origin: LatLng): void {
    this.lat = origin.lat;
    this.lng = origin.lng;
    this.traveled = 0;
  }

  /** Growing uncertainty: ~15 % of travelled distance, min 8 m. */
  get accuracy(): number {
    return Math.max(8, this.traveled * 0.15);
  }

  get stepsTaken(): number {
    return this.steps;
  }
}

/** Park timer state derived from the anchor. */
export function parkingStatus(anchor: Anchor, now = Date.now()) {
  const startedAt = anchor.parking?.startedAt ?? anchor.createdAt;
  const elapsed = Math.max(0, now - startedAt);
  const deadline = anchor.parking?.remindAt;
  const limit = anchor.parking?.limitMinutes;
  // New timers use an absolute deadline. Older records without one retain the
  // legacy start+limit calculation; never display a non-finite remainder.
  const calculated = typeof deadline === 'number' && Number.isFinite(deadline)
    ? deadline - now
    : typeof limit === 'number' && Number.isFinite(limit) && limit > 0
      ? startedAt + limit * 60000 - now
      : undefined;
  const remaining = calculated !== undefined && Number.isFinite(calculated) ? calculated : undefined;
  return {
    elapsed,
    remaining,
    overdue: remaining !== undefined && remaining < 0,
    startedAt,
  };
}

/** After a deadline we no longer treat a historic request as pending. This
 * time-based transition does not prove that the OS ever delivered it. */
export function reminderTransition(
  anchor: Anchor,
  now = Date.now(),
): { state: ParkingReminderState; notify: boolean } | null {
  const parking = anchor.parking;
  if (!parking || parking.reminderState !== 'scheduled' || !parking.remindAt) return null;
  if (!Number.isFinite(parking.remindAt) || !Number.isFinite(now) || now < parking.remindAt + 10 * 60000) return null;
  return { state: 'idle', notify: false };
}

/** Clamp a coordinate pair to valid ranges, returning null if unusable. */
export function validLatLng(lat: unknown, lng: unknown): LatLng | null {
  if (typeof lat !== 'number' || typeof lng !== 'number') return null;
  if (!Number.isFinite(lat) || !Number.isFinite(lng)) return null;
  if (Math.abs(lat) > 90 || Math.abs(lng) > 180) return null;
  return { lat, lng };
}

/** Share deduplication must not discard distinct notes at the same location. */
export function mergeImported(existing: readonly Anchor[], incoming: readonly Anchor[]): Anchor[] {
  const shareKey = (a: Anchor) => JSON.stringify([
    a.lat, a.lng, a.createdAt, a.name, a.category, a.altitude ?? null, a.note ?? '', a.zone ?? '',
  ]);
  const seen = new Set(existing.map(shareKey));
  const additions = incoming.filter((a) => {
    const key = shareKey(a);
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
  return [...additions, ...existing].sort((a, b) => b.createdAt - a.createdAt);
}

/**
 * Step-based dead reckoning for the case this app exists for: you walk into a
 * car park, GPS dies, and you still want a direction.
 *
 * It accumulates detected steps (assumed 0.72 m each) since the last real fix,
 * but is only presented as a position once that fix is older than `staleAfterMs`.
 * Steps can be missed or misdetected, and the heading may be wrong. The internal
 * accuracy heuristic is not a measured error bound and must not be presented as one.
 */
export interface WalkerState {
  /** Estimated position while GPS is silent. */
  lat: number;
  lng: number;
  /** Metres walked since the last real fix. */
  traveled: number;
  steps: number;
  /** Internal distance-based heuristic, not a measured uncertainty radius. */
  accuracy: number;
  /** True while the estimate is in charge (fix stale). */
  estimating: boolean;
  /** Timestamp of the last real fix used. */
  basedOn: number;
}

// A compass bearing at a pole is not a stable direction. Do not extrapolate
// within 20 m of either pole, or when this displacement could enter that zone.
// This conservative geometric cutoff is not a sensor-accuracy guarantee.
const POLAR_EXCLUSION_M = 20;
function stepDestination(origin: LatLng, heading: number, meters: number): LatLng | null {
  if (!Number.isFinite(origin.lat) || Math.abs(origin.lat) > 90 ||
      !Number.isFinite(origin.lng) || Math.abs(origin.lng) > 180 ||
      !Number.isFinite(heading) || !Number.isFinite(meters) || meters <= 0) return null;
  const poleDistance = (90 - Math.abs(origin.lat)) * Math.PI / 180 * EARTH_RADIUS_M;
  if (poleDistance <= POLAR_EXCLUSION_M + meters) return null;
  return destinationPoint(origin, meters, heading);
}

const STEP_LENGTH_M = 0.72;

export function createWalker(fix: LatLng & { timestamp: number }): WalkerState {
  return {
    lat: fix.lat,
    lng: fix.lng,
    traveled: 0,
    steps: 0,
    accuracy: 8,
    estimating: false,
    basedOn: fix.timestamp,
  };
}

/** An estimate can only start from an actual known position. */
export function createWalkerFromFix(fix: (LatLng & { timestamp: number }) | null): WalkerState | null {
  return fix == null ? null : createWalker(fix);
}

/**
 * Accumulate detected steps since the fix, even while the real fix is still
 * fresh. `estimating` indicates when the accumulated position may be shown.
 * Callers must discard the walker after untracked steps or a counter reset.
 */
export function advanceWalker(
  state: WalkerState,
  heading: number | null,
  stepDelta: number,
  now: number,
  staleAfterMs = 8000,
): WalkerState {
  const estimating = state.estimating || now - state.basedOn > staleAfterMs;
  if (!Number.isFinite(now) || !Number.isSafeInteger(stepDelta) || stepDelta <= 0 || stepDelta > 20 ||
      heading == null || !Number.isFinite(heading)) {
    // No new position: callers must not refresh an old estimate's timestamp.
    return state;
  }
  const meters = stepDelta * STEP_LENGTH_M;
  const next = stepDestination(state, heading, meters);
  if (!next) return state;
  const { lat, lng } = next;
  const traveled = state.traveled + meters;
  return {
    lat,
    lng,
    traveled,
    steps: state.steps + stepDelta,
    // Heuristic only; it is not a validated confidence radius.
    accuracy: Math.round(Math.max(8, traveled * 0.15 + 5)),
    estimating,
    basedOn: state.basedOn,
  };
}

/** Re-anchor the estimate whenever the OS delivers a real position again. */
export function rebaseWalker(fix: LatLng & { timestamp: number }): WalkerState {
  return createWalker(fix);
}
