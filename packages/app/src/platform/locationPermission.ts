import type { PermissionStatus } from '@capacitor/geolocation';

/** What the plugin reports as granted, not a guarantee of measurement quality. */
export type LocationAccess = 'precise' | 'approximate';
type Status = Pick<PermissionStatus, 'location'> & Partial<Pick<PermissionStatus, 'coarseLocation'>>;
export type LocationPermission = LocationAccess | 'denied' | 'prompt';

/** Android may grant coarse while the combined fine/coarse alias is denied. */
export function classifyLocationPermission(status: Status): LocationPermission {
  if (status.location === 'granted') return 'precise';
  if (status.coarseLocation === 'granted') return 'approximate';
  if (status.location === 'denied' && (status.coarseLocation === 'denied' || status.coarseLocation === undefined)) return 'denied';
  return 'prompt';
}
