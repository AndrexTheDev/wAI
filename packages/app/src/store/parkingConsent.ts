import type { Anchor } from '@wai/shared';

/** Bind destructive consent to exactly the timer(s) shown in the dialog. */
export function parkingConsent(anchor: Anchor): string | undefined {
  return anchor.parking ? JSON.stringify([anchor.id, anchor.parking]) : undefined;
}

export function allParkingConsent(anchors: Anchor[]): string | undefined {
  const timers = anchors.map(parkingConsent).filter((value): value is string => value !== undefined).sort();
  return timers.length ? JSON.stringify(timers) : undefined;
}
