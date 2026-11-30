import type { Anchor, GeoFix } from './types';
import { proximityTier, type ProximityTier } from './engine';

/** Application policy, not a guarantee of GPS or sensor accuracy. */
export const POSITION_STALE_MS = 8_000;
export const MAX_ESTIMATE_BASE_AGE_MS = 60_000;
const FUTURE_TOLERANCE_MS = 2_000;
export const HEADING_STALE_MS = 3_000;

export type PositionStatus = 'missing' | 'invalid' | 'stale' | 'fresh' | 'estimated';

/** A cached or invalid measurement must not be presented as a live position. */
export function positionStatus(fix: GeoFix | null, now: number, estimateBase?: number): PositionStatus {
  if (!fix) return 'missing';
  if (!Number.isFinite(now) || !Number.isFinite(fix.lat) || fix.lat < -90 || fix.lat > 90 ||
      !Number.isFinite(fix.lng) || fix.lng < -180 || fix.lng > 180 ||
      !Number.isFinite(fix.timestamp) || fix.timestamp <= 0 || fix.timestamp > now + FUTURE_TOLERANCE_MS ||
      (fix.accuracy !== undefined && (!Number.isFinite(fix.accuracy) || fix.accuracy < 0))) return 'invalid';
  if (now - fix.timestamp > POSITION_STALE_MS) return 'stale';
  if (fix.source === 'dead-reckoning') {
    if (estimateBase === undefined || !Number.isFinite(estimateBase) || estimateBase <= 0 ||
        estimateBase > now + FUTURE_TOLERANCE_MS) return 'invalid';
    if (now - estimateBase > MAX_ESTIMATE_BASE_AGE_MS) return 'stale';
    return 'estimated';
  }
  return 'fresh';
}

/** Build a horizontal step estimate without carrying old vertical data or a
 * heuristic accuracy through as a fresh measurement. */
export function estimatedPosition(point: { lat: number; lng: number }, timestamp: number): GeoFix {
  return { lat: point.lat, lng: point.lng, source: 'dead-reckoning', timestamp };
}

/** Time out an unrefreshed heading; freshness is not a calibration guarantee. */
export function isHeadingFresh(timestamp: number, now: number): boolean {
  return Number.isFinite(timestamp) && timestamp > 0 && Number.isFinite(now) &&
    timestamp <= now + FUTURE_TOLERANCE_MS && now - timestamp <= HEADING_STALE_MS;
}

/** Reject out-of-order, stale and invalid updates without rebasing estimates. */
export function isNewUsableFix(fix: GeoFix, now: number, lastTimestamp: number, allowSame = false): boolean {
  return fix.source !== 'dead-reckoning' && positionStatus(fix, now) === 'fresh' &&
    (fix.timestamp > lastTimestamp || (allowSame && fix.timestamp === lastTimestamp));
}

/** A reported accuracy is an estimate, not a guaranteed error bound. */
const usableAccuracy = (value: number | undefined): value is number =>
  typeof value === 'number' && Number.isFinite(value) && value > 0;

/** Stored anchors can predate this version or carry untrusted source strings.
 * A numeric accuracy alone does not establish that it was measured. Demo data
 * is comparable only to another demo point, never to a live device fix. */
function comparableSources(fixSource: unknown, anchorSource: unknown, allowCoarse: boolean): boolean {
  const measured = (source: unknown) => source === 'gps' || source === 'network' || source === 'device' ||
    (allowCoarse && source === 'device-coarse');
  return (measured(fixSource) && measured(anchorSource)) || (fixSource === 'demo' && anchorSource === 'demo');
}

/**
 * Overlap means the reported position circles admit coincident positions, so a
 * direction between the two estimated centres can be misleading. Treat missing
 * accuracy and step estimates as unknown, never as zero. Even non-overlap is
 * not a guarantee: the reported accuracy may itself be wrong.
 */
export function directionAccuracy(distance: number, fix: GeoFix, anchor: Anchor): 'overlap' | 'separated' | 'unknown' {
  if (!Number.isFinite(distance) || distance < 0 || !comparableSources(fix.source, anchor.source, true) ||
      !usableAccuracy(fix.accuracy) || !usableAccuracy(anchor.accuracy)) return 'unknown';
  return distance <= fix.accuracy + anchor.accuracy ? 'overlap' : 'separated';
}

/** Conservative product policy, not proof that either location is accurate. */
export function proximityEligible(fix: GeoFix, anchor: Anchor): boolean {
  return comparableSources(fix.source, anchor.source, false) &&
    usableAccuracy(fix.accuracy) && fix.accuracy <= 8 &&
    usableAccuracy(anchor.accuracy) && anchor.accuracy <= 8;
}

/** Disable every signal tier when position estimates are unsuitable. */
export function proximityForFix(distance: number, fix: GeoFix, anchor: Anchor): ProximityTier {
  if (!Number.isFinite(distance) || distance < 0 || !proximityEligible(fix, anchor)) return 0;
  return proximityTier(distance, 8);
}
