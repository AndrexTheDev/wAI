/** Domain model shared by the Android app (Capacitor/React) and the tooling. */

export type AnchorCategory =
  | 'car'
  | 'tent'
  | 'meeting'
  | 'tool'
  | 'entrance'
  | 'nature'
  | 'other';

export interface GeoFix {
  lat: number;
  lng: number;
  altitude?: number;
  accuracy?: number;
  /** Which source produced the fix – matters for trust messaging in the UI. */
  source: 'gps' | 'network' | 'device' | 'device-coarse' | 'dead-reckoning' | 'manual' | 'demo' | 'import';
  timestamp: number;
}

export interface PhotoRef {
  id: string;
  /** Inline data or a native file URI; native files are not portable in JSON. */
  file: string;
  /** Legacy value with unknown provenance, not a verified camera direction. */
  heading?: number;
  /** Legacy field: may be the attachment time rather than the exposure time. */
  takenAt: number;
  width?: number;
  height?: number;
}

export interface VoiceRef {
  id: string;
  file: string;
  durationMs: number;
  recordedAt: number;
  mime: string;
}

export type ParkingReminderState = 'idle' | 'scheduled' | 'fired' | 'dismissed';

export interface PastePoint {
  lat: number;
  lng: number;
  t: number;
  /** Sensor-only uncertainty estimate in metres, grows with distance walked. */
  accuracy: number;
  /** This sample starts a new recorded segment; do not connect it to the previous point. */
  breakBefore?: boolean;
}

export interface Anchor {
  id: string;
  name: string;
  /** Stored values can originate in another version; UI choices use AnchorCategory. */
  category: string;
  lat: number;
  lng: number;
  altitude?: number;
  accuracy?: number;
  /** Source of the original fix. */
  source: GeoFix['source'];
  createdAt: number;
  updatedAt: number;
  note?: string;
  zone?: string;
  photos: PhotoRef[];
  voices: VoiceRef[];
  favorite: boolean;
  archived: boolean;
  /** Optional user-defined floor label (car park level), shown as a user-entered note. */
  floorLabel?: string;
  /** Breadcrumb trail recorded from the anchor away (Pro). */
  trail?: PastePoint[];
  parking?: {
    startedAt: number;
    limitMinutes?: number;
    remindAt?: number;
    reminderState: ParkingReminderState;
  };
}

export interface SharePayload {
  v: 1;
  a: {
    n?: string;
    cat?: string;
    lat: number;
    lng: number;
    alt?: number;
    t?: number;
    note?: string;
    zone?: string;
  };
}

export interface LicenseState {
  plan: 'free' | 'pro';
  token?: string;
  fingerprint?: string;
  activatedAt?: number;
  via?: string;
}

export type ThemeMode = 'system' | 'light' | 'dark' | 'night';

export interface AppSettings {
  locale: 'de' | 'en' | 'auto';
  units: 'metric' | 'imperial';
  theme: ThemeMode;
  onboardingDone: boolean;
  proximityFeedback: boolean;
  hapticsOnly: boolean;
  voiceGuidance: boolean;
}

export type SensorKind = 'gps' | 'magnetometer' | 'accelerometer' | 'gyroscope' | 'barometer';

export interface SensorAvailability {
  kind: SensorKind;
  available: boolean;
}
