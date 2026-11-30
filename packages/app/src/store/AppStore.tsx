import { allParkingConsent, parkingConsent } from './parkingConsent';
import { isStoredAnchors } from './storedAnchors';
import { reserveMediaId } from './mediaIds';
/**
 * Central app state: anchors, settings, licence, live position/sensors.
 *
 * Deliberately built on useReducer + localStorage instead of a third-party store
 * so the bundle stays small, the offline behaviour is predictable and every
 * mutation is easy to audit for storage side effects.
 */
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useLayoutEffect,
  useMemo,
  useReducer,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import {
  advanceWalker,
  appendTrailPoint,
  backupHasIdConflict,
  canAddAnchor,
  rebaseWalker,
  createAnchor,
  detectLocale,
  licenseFingerprint,
  limitsFor,
  newId,
  mergeImported,
  mergeBackupAnchors,
  MAX_ESTIMATE_BASE_AGE_MS,
  POSITION_STALE_MS,
  TRAIL_RECORDING_LIMIT,
  positionStatus,
  estimatedPosition,
  isNewUsableFix,
  queryAnchors,
  verifyLicense,
  verifyLicenseSync,
  type Anchor,
  type AnchorCategory,
  type AppSettings,
  type GeoFix,
  type LicensePayload,
  type LicenseState,
  type PastePoint,
  type PhotoRef,
  type VoiceRef,
  type WalkerState,
  reminderTransition,
} from '@wai/shared';
import { storage, STORAGE_KEYS, type RecoverySnapshot } from './storage';
import {
  getCurrentFix,
  isDemo,
  requestMotionPermission,
  setDemoPosition,
  subscribeSensors,
  watchLocation,
  type SensorReadings,
} from '../platform/native';

const DEFAULT_SETTINGS: AppSettings = {
  locale: 'auto',
  units: 'metric',
  theme: 'system',
  onboardingDone: false,
  proximityFeedback: true,
  hapticsOnly: true,
  voiceGuidance: false,
};

interface State {
  anchors: Anchor[];
  settings: AppSettings;
  license: LicenseState;
  order: string[];
  resetEpoch: number;
  processedAnchorRequests: Record<number, true>;
  anchorCreationResults: Record<number, boolean>;
}

type Action =
  | { type: 'hydrate'; payload: Partial<State> }
  | { type: 'add-anchor'; anchor: Anchor; plan: 'free' | 'pro'; sequence: number }
  | { type: 'update-anchor'; id: string; patch: Partial<Anchor> }
  | { type: 'delete-anchor'; id: string; allowParking?: string }
  | { type: 'archive-anchor'; id: string; archived: boolean; sequence: number }
  | { type: 'toggle-favorite'; id: string }
  | { type: 'add-photo'; id: string; photo: PhotoRef }
  | { type: 'remove-photo'; id: string; photoId: string }
  | { type: 'add-voice'; id: string; voice: VoiceRef }
  | { type: 'remove-voice'; id: string; voiceId: string }
  | { type: 'append-trail'; id: string; point: PastePoint }
  | { type: 'clear-trail'; id: string }
  | { type: 'set-parking'; id: string; parking: Anchor['parking'] }
  | { type: 'import-anchors'; anchors: Anchor[]; mode: 'backup' | 'share'; requireAllNew?: boolean; sequence: number }
  | { type: 'ack-anchor-creations'; sequences: number[] }
  | { type: 'ack-anchor-requests'; sequences: number[] }
  | { type: 'update-settings'; patch: Partial<AppSettings> }
  | { type: 'set-license'; license: LicenseState }
  | { type: 'clear-all' };

function reducer(state: State, action: Action): State {
  const next = reduceState(state, action);
  // Exact acknowledgements matter: React can commit a newer high-priority
  // request while an older transition remains pending. A high-water mark would
  // incorrectly drop the older projection.
  if (action.type === 'add-anchor' || action.type === 'import-anchors' || action.type === 'archive-anchor') {
    return {
      ...next,
      processedAnchorRequests: { ...next.processedAnchorRequests, [action.sequence]: true },
      ...(action.type === 'add-anchor' ? {
        anchorCreationResults: { ...next.anchorCreationResults, [action.sequence]: next !== state },
      } : {}),
    };
  }
  return next;
}

function reduceState(state: State, action: Action): State {
  switch (action.type) {
    case 'hydrate':
      return { ...state, ...action.payload };
    case 'add-anchor':
      if (!canAddAnchor(state.anchors, action.plan).allowed || state.anchors.some((anchor) => anchor.id === action.anchor.id)) return state;
      return { ...state, anchors: [action.anchor, ...state.anchors] };
    case 'update-anchor':
      return {
        ...state,
        anchors: state.anchors.map((anchor) =>
          anchor.id === action.id ? { ...anchor, ...action.patch, updatedAt: Date.now() } : anchor,
        ),
      };
    case 'delete-anchor':
      // Protect against a queued timer update arriving before the delete action.
      if (state.anchors.some((anchor) => anchor.id === action.id && parkingConsent(anchor) !== undefined && parkingConsent(anchor) !== action.allowParking)) return state;
      return { ...state, anchors: state.anchors.filter((anchor) => anchor.id !== action.id) };
    case 'archive-anchor':
      return {
        ...state,
        anchors: state.anchors.map((anchor) =>
          anchor.id === action.id
            ? { ...anchor, archived: action.archived, updatedAt: Date.now() }
            : anchor,
        ),
      };
    case 'toggle-favorite':
      return {
        ...state,
        anchors: state.anchors.map((anchor) =>
          anchor.id === action.id
            ? { ...anchor, favorite: !anchor.favorite, updatedAt: Date.now() }
            : anchor,
        ),
      };
    case 'add-photo':
      if (!state.anchors.some((anchor) => anchor.id === action.id && !anchor.photos.some((photo) => photo.id === action.photo.id))) return state;
      return {
        ...state,
        anchors: state.anchors.map((anchor) =>
          anchor.id === action.id
            ? { ...anchor, photos: [...anchor.photos, action.photo], updatedAt: Date.now() }
            : anchor,
        ),
      };
    case 'remove-photo':
      return {
        ...state,
        anchors: state.anchors.map((anchor) =>
          anchor.id === action.id
            ? {
                ...anchor,
                photos: anchor.photos.filter((photo) => photo.id !== action.photoId),
                updatedAt: Date.now(),
              }
            : anchor,
        ),
      };
    case 'add-voice':
      if (!state.anchors.some((anchor) => anchor.id === action.id && !anchor.voices.some((voice) => voice.id === action.voice.id))) return state;
      return {
        ...state,
        anchors: state.anchors.map((anchor) =>
          anchor.id === action.id
            ? { ...anchor, voices: [...anchor.voices, action.voice], updatedAt: Date.now() }
            : anchor,
        ),
      };
    case 'remove-voice':
      return {
        ...state,
        anchors: state.anchors.map((anchor) =>
          anchor.id === action.id
            ? {
                ...anchor,
                voices: anchor.voices.filter((voice) => voice.id !== action.voiceId),
                updatedAt: Date.now(),
              }
            : anchor,
        ),
      };
    case 'append-trail': {
      const anchor = state.anchors.find((item) => item.id === action.id);
      if (!anchor || (anchor.trail?.length ?? 0) >= TRAIL_RECORDING_LIMIT) return state;
      const trail = appendTrailPoint(anchor.trail, action.point);
      if (trail.length === (anchor.trail?.length ?? 0)) return state;
      return { ...state, anchors: state.anchors.map((item) => item.id === action.id ? { ...item, trail } : item) };
    }
    case 'clear-trail':
      return {
        ...state,
        anchors: state.anchors.map((anchor) =>
          anchor.id === action.id ? { ...anchor, trail: [], updatedAt: Date.now() } : anchor,
        ),
      };
    case 'set-parking':
      return {
        ...state,
        anchors: state.anchors.map((anchor) =>
          anchor.id === action.id
            ? { ...anchor, parking: action.parking, updatedAt: Date.now() }
            : anchor,
        ),
      };
    case 'import-anchors':
      return new Set(action.anchors.map((anchor) => anchor.id)).size !== action.anchors.length ||
          backupHasIdConflict(action.anchors, state.anchors) ||
          (action.mode === 'share' && action.anchors.some((incoming) => state.anchors.some((existing) => existing.id === incoming.id))) ||
          (action.requireAllNew && action.anchors.some((incoming) => state.anchors.some((existing) => existing.id === incoming.id)))
        ? state
        : {
            ...state,
            anchors: action.mode === 'backup'
              ? mergeBackupAnchors(state.anchors, action.anchors)
              : mergeImported(state.anchors, action.anchors),
          };
    case 'ack-anchor-creations': {
      const results = { ...state.anchorCreationResults };
      for (const sequence of action.sequences) delete results[sequence];
      return { ...state, anchorCreationResults: results };
    }
    case 'ack-anchor-requests': {
      const processed = { ...state.processedAnchorRequests };
      for (const sequence of action.sequences) delete processed[sequence];
      return { ...state, processedAnchorRequests: processed };
    }
    case 'update-settings':
      return { ...state, settings: { ...state.settings, ...action.patch } };
    case 'set-license':
      return { ...state, license: action.license };
    case 'clear-all':
      return { ...state, anchors: [], settings: { ...DEFAULT_SETTINGS }, license: { plan: 'free' }, order: [], resetEpoch: state.resetEpoch + 1 };
    default:
      return state;
  }
}

export interface CreateAnchorArgs {
  fix: GeoFix;
  name?: string;
  category?: AnchorCategory;
  note?: string;
  zone?: string;
  floorLabel?: string;
}

interface AppContextValue {
  ready: boolean;
  resetEpoch: number;
  anchors: Anchor[];
  settings: AppSettings;
  license: LicenseState;
  plan: 'free' | 'pro';
  testPlan: 'free' | 'pro';
  setTestPlan: (plan: 'free' | 'pro') => void;
  licenseStatus: 'free' | 'active' | 'missing' | 'invalid' | 'expired';
  limits: ReturnType<typeof limitsFor>;
  locale: 'de' | 'en';
  setLocale: (locale: 'de' | 'en') => void;
  /** The position the UI should use: real fix, or the step estimate when GPS is silent. */
  fix: GeoFix | null;
  /** True when `fix` is derived from steps, not from the OS. */
  estimated: boolean;
  /** Steps walked since the last real fix (0 when GPS is live). */
  estimatedSteps: number;
  sensors: SensorReadings;
  locationError: string | null;
  demo: boolean;
  // anchors
  /** Successful requests must be acknowledged after consuming their reducer outcome. */
  setAnchor: (args: CreateAnchorArgs) => { ok: boolean; anchor?: Anchor; reason?: string; requestId?: number };
  anchorCreationResults: Readonly<Record<number, boolean>>;
  acknowledgeAnchorCreations: (sequences: number[]) => void;
  /** Nur in der Demo: die simulierte Position auf einen Kartenpunkt legen. */
  moveDemoPosition: (point: { lat: number; lng: number }) => void;
  /** Returns the merged anchor (optimistic) so callers can chain actions. */
  updateAnchor: (id: string, patch: Partial<Anchor>) => Anchor | null;
  deleteAnchor: (id: string, allowParking?: string) => 'deleted' | 'parking' | 'missing';
  archiveAnchor: (id: string, archived: boolean) => void;
  /**
   * Favorit setzen. Pro-Funktion (`FREE_LIMITS.favorites`): im Free-Tarif gibt
   * `ok: false` zurück, statt still zu speichern – der Aufrufer öffnet dann Pro.
   */
  toggleFavorite: (id: string) => { ok: boolean };
  /** Returns whether the action was requested, not whether it was persisted. */
  addPhoto: (id: string, photo: Omit<PhotoRef, 'id'>) => boolean;
  removePhoto: (id: string, photoId: string) => void;
  addVoice: (id: string, voice: Omit<VoiceRef, 'id'>) => boolean;
  removeVoice: (id: string, voiceId: string) => void;
  appendTrail: (id: string, point: PastePoint) => void;
  clearTrail: (id: string) => void;
  setParking: (id: string, parking: Anchor['parking']) => void;
  importAnchors: (anchors: Anchor[], mode?: 'backup' | 'share', requireAllNew?: boolean) => boolean;
  /** Allocation and dispatch requested; not a guarantee of persistence or deduplication. */
  importSharedAnchor: (anchor: Omit<Anchor, 'id'>) => boolean;
  activeAnchors: Anchor[];
  archivedAnchors: Anchor[];
  search: (options: Parameters<typeof queryAnchors>[1]) => Anchor[];
  // settings & licence
  updateSettings: (patch: Partial<AppSettings>) => void;
  activateLicense: (token: string) => Promise<{ ok: boolean; reason?: string; payload?: LicensePayload }>;
  deactivateLicense: () => void;
  exportData: () => string;
  clearAllData: (allowParking?: string) => 'cleared' | 'parking' | 'storage';
  storageProblem: boolean;
  resetIncomplete: boolean;
  storageConflict: boolean;
  retryStorage: () => void;
  recoverySnapshot: () => RecoverySnapshot;
  storageBytes: number;
  requestPermissions: (signal?: AbortSignal) => Promise<void>;
}

const AppContext = createContext<AppContextValue | null>(null);

/**
 * Hydrate synchronously so the first paint already shows the user's anchors.
 * (An effect-based hydration would flash the loading state on every cold start,
 * which feels broken on a phone.)
 */
function isRecord(value: unknown): boolean {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isStoredSettings(value: unknown): boolean {
  if (!isRecord(value)) return false;
  const s = value as Record<string, unknown>;
  const option = (key: string, choices: string[]) => s[key] === undefined || (typeof s[key] === 'string' && choices.includes(s[key] as string));
  const boolean = (key: string) => s[key] === undefined || typeof s[key] === 'boolean';
  return option('locale', ['de', 'en', 'auto']) && option('units', ['metric', 'imperial'])
    && option('theme', ['system', 'light', 'dark', 'night'])
    && ['onboardingDone', 'proximityFeedback', 'hapticsOnly', 'voiceGuidance'].every(boolean);
}

function isStoredLicense(value: unknown): boolean {
  if (!isRecord(value)) return false;
  const license = value as Record<string, unknown>;
  return (license.plan === 'free' || license.plan === 'pro')
    && ['token', 'fingerprint', 'via'].every((key) => license[key] === undefined || typeof license[key] === 'string')
    && (license.activatedAt === undefined || (typeof license.activatedAt === 'number' && Number.isFinite(license.activatedAt)));
}

function loadInitialState(): State {
  return {
    anchors: storage.get<Anchor[]>(STORAGE_KEYS.anchors, [], isStoredAnchors),
    settings: { ...DEFAULT_SETTINGS, ...storage.get<AppSettings>(STORAGE_KEYS.settings, DEFAULT_SETTINGS, isStoredSettings) },
    license: storage.get<LicenseState>(STORAGE_KEYS.license, { plan: 'free' }, isStoredLicense),
    order: [],
    resetEpoch: 0,
    processedAnchorRequests: {},
    anchorCreationResults: {},
  };
}

const initialState: State = { anchors: [], settings: DEFAULT_SETTINGS, license: { plan: 'free' }, order: [], resetEpoch: 0, processedAnchorRequests: {}, anchorCreationResults: {} };

export function AppProvider({ children }: { children: ReactNode }) {
  const [state, dispatch] = useReducer(reducer, undefined, loadInitialState);
  const [ready, setReady] = useState(true);
  // This override exists solely in the separately packaged, non-publishing device test build.
  const [testPlan, setTestPlanState] = useState<'free' | 'pro'>(() => {
    if (import.meta.env.VITE_WAI_TEST_BUILD !== '1') return 'free';
    try { return localStorage.getItem('wai.device-test.plan') === 'free' ? 'free' : 'pro'; } catch { return 'pro'; }
  });
  const setTestPlan = useCallback((next: 'free' | 'pro') => {
    if (import.meta.env.VITE_WAI_TEST_BUILD !== '1') return;
    setTestPlanState(next);
    try { localStorage.setItem('wai.device-test.plan', next); } catch { /* wizard reports storage failures */ }
  }, []);
  const [lastPosition, setPosition] = useState<GeoFix | null>(null);
  const [positionClock, setPositionClock] = useState(() => Date.now());
  const [locationError, setLocationError] = useState<string | null>(null);
  /**
   * Dead reckoning. A real fix always wins; when the OS stops delivering one
   * (underground), the estimate takes over and the UI labels it as an estimate.
   */
  const walker = useRef<WalkerState | null>(null);
  const lastRealTimestamp = useRef(0);
  const lastSteps = useRef<number | null>(null);
  // Needed when a GPS fix arrives after steps it predates: it cannot anchor
  // those steps retroactively without their recorded directions.
  const lastDetectedStepAt = useRef(0);
  // Invalidate in-flight one-shot requests and pre-background fixes on resume.
  const visibilityEpoch = useRef(0);
  const resumedAt = useRef(0);
  const restartSubscriptions = useRef<(() => Promise<void>) | null>(null);
  const [estimatedSteps, setEstimatedSteps] = useState(0);
  const [sensors, setSensors] = useState<SensorReadings>({
    heading: null,
    magneticAccuracy: null,
    hasAbsoluteHeading: false,
    pressure: null,
    steps: null,
  });
  const [storageBytes, setStorageBytes] = useState(0);
  const storageBytesRef = useRef(0);
  const updateStorageBytes = () => {
    const next = storage.size();
    if (next === storageBytesRef.current) return;
    storageBytesRef.current = next;
    setStorageBytes(next);
  };
  const [storageProblem, setStorageProblem] = useState(() => storage.hasProblem());
  const [resetIncomplete, setResetIncomplete] = useState(false);
  const [storageConflict, setStorageConflict] = useState(() => storage.hasConflict());
  const trailTarget = useRef<string | null>(null);
  const trailBreakPending = useRef(true);
  const trailLastFixTime = useRef<number | null>(null);
  const trailFixCallback = useRef<((id: string, fix: GeoFix) => void) | null>(null);
  /** Latest anchors for timer callbacks that outlive a render. */
  const stateRef = useRef(state);
  // Keep IDs reserved for the session, including actions React has not reduced
  // yet. Released IDs are not reused, so a delayed action cannot alias them.
  const reservedMediaIds = useRef(new Set<string>());
  // Includes queued creations and imports, even before React reduces them.
  const reservedAnchorIds = useRef(new Set<string>());
  const anchorSequence = useRef(0);
  type PendingAnchorRequest =
    | { sequence: number; mode: 'create' | 'backup' | 'share'; anchors: Anchor[] }
    | { sequence: number; mode: 'archive'; id: string; archived: boolean };
  const pendingAnchorRequests = useRef<PendingAnchorRequest[]>([]);

  // Only committed state may decide which requests have finished. Mutating this
  // ref during render would expose suspended/abandoned work to callbacks.
  useLayoutEffect(() => { stateRef.current = state; }, [state]);

  const pruneAnchorRequests = () => {
    const processed = stateRef.current.processedAnchorRequests;
    const done = pendingAnchorRequests.current.filter((request) => processed[request.sequence]);
    if (!done.length) return;
    pendingAnchorRequests.current = pendingAnchorRequests.current.filter((request) => !processed[request.sequence]);
    dispatch({ type: 'ack-anchor-requests', sequences: done.map((request) => request.sequence) });
  };
  // Import is not capped by the free plan, but a later creation must count it
  // and pending reactivations. Pending archives cannot free capacity until
  // committed: a higher-priority add could otherwise be rejected and then
  // accepted unexpectedly when React replays the lower-priority archive.
  const projectedAnchors = () => {
    pruneAnchorRequests();
    return pendingAnchorRequests.current.reduce((anchors, request) => {
      if (request.mode === 'archive') return request.archived ? anchors : anchors.map((anchor) => anchor.id === request.id ? { ...anchor, archived: false } : anchor);
      if (request.mode === 'create') return [...request.anchors, ...anchors];
      return request.mode === 'backup' ? mergeBackupAnchors(anchors, request.anchors) : mergeImported(anchors, request.anchors);
    }, stateRef.current.anchors);
  };
  const queueAnchorRequest = (request: Omit<Extract<PendingAnchorRequest, { mode: 'archive' }>, 'sequence'> | { mode: 'create' | 'backup' | 'share'; anchors: Anchor[] }) => {
    pruneAnchorRequests();
    const sequence = ++anchorSequence.current;
    pendingAnchorRequests.current.push({ ...request, sequence });
    return sequence;
  };

  // Check age even while idle. On foregrounding, refresh immediately rather than
  // relying on timers that Android/WebView may have throttled in background.
  useEffect(() => {
    const update = () => setPositionClock(Date.now());
    const timer = window.setInterval(update, 1000);
    document.addEventListener('visibilitychange', update);
    return () => { window.clearInterval(timer); document.removeEventListener('visibilitychange', update); };
  }, []);

  const acceptFix = useCallback((next: GeoFix, allowSame = false) => {
    const now = Date.now();
    if (document.hidden || next.timestamp < resumedAt.current ||
        !isNewUsableFix(next, now, lastRealTimestamp.current, allowSame)) return;
    lastRealTimestamp.current = next.timestamp;
    // Observe every accepted fix, including short gaps that React may batch away.
    if (trailTarget.current) trailFixCallback.current?.(trailTarget.current, next);
    // Approximate permission is unsuitable. A delayed fix that predates a
    // detected step also cannot reconstruct the path since its own timestamp.
    walker.current = next.source === 'device-coarse' || next.timestamp <= lastDetectedStepAt.current ? null : rebaseWalker(next);
    setEstimatedSteps(0);
    setPositionClock(now);
    setPosition(next);
    setLocationError(null);
  }, []);

  const fix = useMemo(() => {
    const status = positionStatus(lastPosition, positionClock, lastRealTimestamp.current);
    return status === 'fresh' || status === 'estimated' ? lastPosition : null;
  }, [lastPosition, positionClock]);
  const estimated = fix?.source === 'dead-reckoning';
  const fixRef = useRef(fix);
  fixRef.current = fix;

  const recordTrailFix = useCallback((id: string, candidate: GeoFix | null) => {
    if (trailTarget.current !== id) return;
    if (!candidate || document.hidden || candidate.timestamp < resumedAt.current ||
        positionStatus(candidate, Date.now(), lastRealTimestamp.current) !== 'fresh' ||
        candidate.source === 'device-coarse' || candidate.source === 'dead-reckoning' ||
        candidate.accuracy === undefined || candidate.accuracy <= 0) {
      trailBreakPending.current = true;
      trailLastFixTime.current = null;
      return;
    }
    const previous = trailLastFixTime.current;
    if (previous !== null && candidate.timestamp <= previous) return;
    const breakBefore = trailBreakPending.current || previous === null || candidate.timestamp - previous > POSITION_STALE_MS;
    trailLastFixTime.current = candidate.timestamp;
    trailBreakPending.current = false;
    dispatch({ type: 'append-trail', id, point: {
      lat: candidate.lat, lng: candidate.lng, t: candidate.timestamp,
      accuracy: candidate.accuracy, ...(breakBefore ? { breakBefore: true } : {}),
    } });
  }, []);
  trailFixCallback.current = recordTrailFix;

  // Process each sensor callback, not a batched React state snapshot. Otherwise
  // an intermediate step without heading can disappear before the next render.
  const handleSensorReadings = useCallback((reading: SensorReadings) => {
    const steps = reading.steps;
    if (steps == null) return;
    const previousSteps = lastSteps.current;
    lastSteps.current = steps;
    if (previousSteps == null || steps === previousSteps) return;
    const delta = steps - previousSteps;
    const now = Date.now();
    lastDetectedStepAt.current = now;
    const previous = walker.current;
    if (!previous) return;
    const invalidate = () => {
      walker.current = null;
      if (previous.estimating) {
        setPosition(null);
        setEstimatedSteps(0);
      }
    };
    if (!Number.isSafeInteger(steps) || steps < 0 || !Number.isSafeInteger(delta) || delta <= 0 || delta > 20 ||
        reading.heading == null || !Number.isFinite(reading.heading) ||
        now <= previous.basedOn || now - previous.basedOn > MAX_ESTIMATE_BASE_AGE_MS) {
      invalidate();
      return;
    }
    const next = advanceWalker(previous, reading.heading, delta, now);
    if (next === previous) { invalidate(); return; }
    walker.current = next;
    if (!next.estimating) return;
    setEstimatedSteps(next.steps);
    setPositionClock(now);
    setPosition(estimatedPosition(next, now));
  }, []);

  /* Subscribe before the persistence effects, including failures on first write. */
  useEffect(() => {
    const update = () => { setStorageProblem(storage.hasProblem()); setStorageConflict(storage.hasConflict()); };
    const unsubscribe = storage.subscribe(update);
    update();
    return unsubscribe;
  }, []);

  /* ---------------- initial storage size ---------------- */
  useEffect(() => {
    updateStorageBytes();
  }, []);

  /* ---------------- persistence ---------------- */
  useEffect(() => {
    if (!ready) return;
    storage.set(STORAGE_KEYS.anchors, state.anchors);
    updateStorageBytes();
  }, [state.anchors, ready]);

  useEffect(() => {
    if (!ready) return;
    storage.set(STORAGE_KEYS.settings, state.settings);
  }, [state.settings, ready]);

  useEffect(() => {
    if (!ready) return;
    storage.set(STORAGE_KEYS.license, state.license);
  }, [state.license, ready]);

  /* ---------------- sensors & position ---------------- */
  useEffect(() => {
    let disposed = false;
    let stopActive: (() => void) | null = null;

    const start = () => {
      if (disposed || document.hidden || stopActive) return Promise.resolve();
      let settleReady: () => void = () => {};
      const ready = new Promise<void>((resolve) => { settleReady = resolve; });
      let active = true;
      let stopSensors = () => {};
      let stopLocation = () => {};
      const controller = new AbortController();
      stopActive = () => {
        active = false;
        settleReady();
        controller.abort();
        stopSensors();
        stopLocation();
      };
      void (async () => {
        await requestMotionPermission();
        if (!active) return;
        // The native counter starts at zero for each new subscription.
        lastSteps.current = 0;
        stopSensors = subscribeSensors((next) => {
          if (active) { handleSensorReadings(next); setSensors(next); }
        });
      })();
      void (async () => {
        const stop = await watchLocation({
          signal: controller.signal,
          onPermissionSettled: (access) => {
            if (!active) return;
            // Do not race a separate permission prompt. Once permission is known,
            // the one-shot and continuous watch can progress independently.
            if (access) void getCurrentFix(access).then((initial) => {
              if (active && initial) acceptFix(initial);
            });
            settleReady();
          },
          onUpdate: (next) => { if (active) acceptFix(next); },
          onError: (error) => {
            if (!active) return;
            trailBreakPending.current = true;
            trailLastFixTime.current = null;
            setLocationError(error.message);
          },
        });
        if (!active) stop(); else stopLocation = stop;
      })();
      return ready;
    };
    const visibility = () => {
      visibilityEpoch.current += 1;
      if (document.hidden) {
        trailBreakPending.current = true;
        trailLastFixTime.current = null;
        stopActive?.();
        stopActive = null;
        walker.current = null;
        lastSteps.current = null;
        setPosition(null);
        setEstimatedSteps(0);
        setSensors({ heading: null, magneticAccuracy: null, hasAbsoluteHeading: false, pressure: null, steps: null });
      } else {
        // A cached fix from before foregrounding is not evidence of current location.
        resumedAt.current = Date.now();
        setPositionClock(resumedAt.current);
        void start();
      }
    };
    const restart = () => {
      if (disposed || document.hidden) return Promise.resolve();
      stopActive?.();
      stopActive = null;
      // A retry can follow a permission change; never reuse the old fix.
      trailBreakPending.current = true;
      trailLastFixTime.current = null;
      walker.current = null;
      lastSteps.current = null;
      setPosition(null);
      setEstimatedSteps(0);
      setSensors({ heading: null, magneticAccuracy: null, hasAbsoluteHeading: false, pressure: null, steps: null });
      return start();
    };
    restartSubscriptions.current = restart;
    document.addEventListener('visibilitychange', visibility);
    void start();
    return () => {
      disposed = true;
      if (restartSubscriptions.current === restart) restartSubscriptions.current = null;
      visibilityEpoch.current += 1;
      document.removeEventListener('visibilitychange', visibility);
      stopActive?.();
    };
  }, [acceptFix, handleSensorReadings]);

  /* ---------------- trail recording ---------------- */
  useEffect(() => {
    if (trailTarget.current) recordTrailFix(trailTarget.current, fix);
  }, [fix, recordTrailFix]);

  /* ---------------- locale resolution ---------------- */
  const locale: 'de' | 'en' = useMemo(() => {
    if (state.settings.locale === 'auto') return detectLocale();
    return state.settings.locale;
  }, [state.settings.locale]);

  useEffect(() => {
    document.documentElement.lang = locale;
    document.documentElement.dataset.theme = state.settings.theme;
    document.documentElement.dataset.locale = locale;
  }, [locale, state.settings.theme]);

  // The stored plan is only a hint; validate the token before granting features.
  // Verify the signature once per token and evaluate its signed expiry against
  // the live local clock each tick and on resume. Never rewrite an invalid key.
  const savedLicenseCheck = useMemo(() => {
    if (state.license.plan !== 'pro' || !state.license.token) return null;
    return verifyLicenseSync(state.license.token, undefined, 0);
  }, [state.license.plan, state.license.token]);
  const licenseStatus: AppContextValue['licenseStatus'] = state.license.plan !== 'pro' ? 'free'
    : !state.license.token ? 'missing'
    : !savedLicenseCheck?.ok ? 'invalid'
    : savedLicenseCheck.payload?.exp !== undefined && savedLicenseCheck.payload.exp < Math.floor(positionClock / 1000) ? 'expired'
    : 'active';
  const plan: 'free' | 'pro' = import.meta.env.VITE_WAI_TEST_BUILD === '1' ? testPlan : licenseStatus === 'active' ? 'pro' : 'free';
  const limits = useMemo(() => limitsFor(plan), [plan]);

  const activeAnchors = useMemo(() => state.anchors.filter((a) => !a.archived), [state.anchors]);
  const archivedAnchors = useMemo(() => state.anchors.filter((a) => a.archived), [state.anchors]);

  const setAnchor = useCallback(
    (args: CreateAnchorArgs) => {
      const status = positionStatus(args.fix, Date.now(), lastRealTimestamp.current);
      if (document.hidden || args.fix.timestamp < resumedAt.current || (status !== 'fresh' && status !== 'estimated')) return { ok: false, reason: 'no-fix' };
      const check = canAddAnchor(projectedAnchors(), plan);
      if (!check.allowed) return { ok: false, reason: check.reason };
      const id = reserveMediaId(stateRef.current.anchors.map((item) => item.id), reservedAnchorIds.current, newId);
      if (!id) return { ok: false, reason: 'id-unavailable' };
      const anchor = createAnchor(args, id);
      const sequence = queueAnchorRequest({ mode: 'create', anchors: [anchor] });
      dispatch({ type: 'add-anchor', anchor, plan, sequence });
      return { ok: true, anchor, requestId: sequence };
    },
    [state.anchors, plan],
  );

  /**
   * Demo-Position verschieben. `setDemoPosition` ändert nur den Ursprung der
   * Simulation; damit die Oberfläche sofort reagiert, wird der Fix hier direkt
   * gesetzt. In der echten App ist das ein No-op – dort kommt die Position vom OS.
   */
  const moveDemoPosition = useCallback((point: { lat: number; lng: number }) => {
    if (!isDemo) return;
    setDemoPosition(point);
    const now = Date.now();
    acceptFix({ lat: point.lat, lng: point.lng, altitude: 411, accuracy: 6, source: 'demo', timestamp: now }, true);
  }, [acceptFix]);

  const activateLicense = useCallback(async (token: string) => {
    const result = await verifyLicense(token);
    if (!result.ok || !result.payload) {
      return { ok: false, reason: result.reason ?? 'malformed' };
    }
    dispatch({
      type: 'set-license',
      license: {
        plan: 'pro',
        token: token.trim(),
        fingerprint: licenseFingerprint(token),
        activatedAt: Date.now(),
        via: result.payload.via,
      },
    });
    return { ok: true, payload: result.payload };
  }, []);

  const exportData = useCallback(() => {
    return JSON.stringify(
      {
        app: 'wAI',
        format: 1,
        exportedAt: new Date().toISOString(),
        anchors: state.anchors,
        settings: state.settings,
        license: state.license.token
          ? { plan: state.license.plan, token: state.license.token, fingerprint: state.license.fingerprint }
          : undefined,
      },
      null,
      2,
    );
  }, [state.anchors, state.settings, state.license]);

  const value = useMemo<AppContextValue>(
    () => ({
      ready,
      resetEpoch: state.resetEpoch,
      anchors: state.anchors,
      settings: state.settings,
      license: state.license,
      licenseStatus,
      testPlan,
      setTestPlan,
      plan,
      limits,
      locale,
      setLocale: (next) => dispatch({ type: 'update-settings', patch: { locale: next } }),
      fix,
      estimated,
      estimatedSteps,
      sensors,
      locationError,
      demo: isDemo,
      setAnchor,
      anchorCreationResults: state.anchorCreationResults,
      acknowledgeAnchorCreations: (sequences) => dispatch({ type: 'ack-anchor-creations', sequences }),
      moveDemoPosition,
      updateAnchor: (id, patch) => {
        dispatch({ type: 'update-anchor', id, patch });
        const current = state.anchors.find((item) => item.id === id);
        return current ? { ...current, ...patch } : null;
      },
      deleteAnchor: (id, allowParking) => {
        const anchor = stateRef.current.anchors.find((item) => item.id === id);
        if (!anchor) return 'missing';
        if (parkingConsent(anchor) !== undefined && parkingConsent(anchor) !== allowParking) return 'parking';
        dispatch({ type: 'delete-anchor', id, allowParking });
        return 'deleted';
      },
      archiveAnchor: (id, archived) => {
        const sequence = queueAnchorRequest({ mode: 'archive', id, archived });
        dispatch({ type: 'archive-anchor', id, archived, sequence });
      },
      toggleFavorite: (id) => {
        /**
         * Vorher war der Stern im Free-Tarif frei klickbar, obwohl
         * `FREE_LIMITS.favorites` false ist: ein Pro-Gate ohne Wirkung. Entweder
         * das Gate oder das Gate im Store-Text – hier: das Gate.
         */
        if (!limits.favorites) return { ok: false };
        dispatch({ type: 'toggle-favorite', id });
        return { ok: true };
      },
      addPhoto: (id, photo) => {
        const anchor = stateRef.current.anchors.find((item) => item.id === id);
        if (!anchor) return false;
        const mediaId = reserveMediaId(anchor.photos.map((item) => item.id), reservedMediaIds.current, newId);
        if (!mediaId) return false;
        dispatch({ type: 'add-photo', id, photo: { ...photo, id: mediaId } });
        return true;
      },
      removePhoto: (id, photoId) => dispatch({ type: 'remove-photo', id, photoId }),
      addVoice: (id, voice) => {
        const anchor = stateRef.current.anchors.find((item) => item.id === id);
        if (!anchor) return false;
        const mediaId = reserveMediaId(anchor.voices.map((item) => item.id), reservedMediaIds.current, newId);
        if (!mediaId) return false;
        dispatch({ type: 'add-voice', id, voice: { ...voice, id: mediaId } });
        return true;
      },
      removeVoice: (id, voiceId) => dispatch({ type: 'remove-voice', id, voiceId }),
      appendTrail: (id, point) => dispatch({ type: 'append-trail', id, point }),
      clearTrail: (id) => dispatch({ type: 'clear-trail', id }),
      setParking: (id, parking) => dispatch({ type: 'set-parking', id, parking }),
      importSharedAnchor: (anchor) => {
        const id = reserveMediaId(stateRef.current.anchors.map((item) => item.id), reservedAnchorIds.current, newId);
        if (!id) return false;
        const anchors = [{ ...anchor, id }];
        const sequence = queueAnchorRequest({ mode: 'share', anchors });
        dispatch({ type: 'import-anchors', anchors, mode: 'share', sequence });
        return true;
      },
      importAnchors: (anchors, mode = 'share', requireAllNew = false) => {
        const current = stateRef.current.anchors;
        const currentIds = new Set(current.map((anchor) => anchor.id));
        if (new Set(anchors.map((anchor) => anchor.id)).size !== anchors.length ||
            anchors.some((anchor) => reservedAnchorIds.current.has(anchor.id) && !currentIds.has(anchor.id)) ||
            backupHasIdConflict(anchors, current) ||
            (mode === 'share' && anchors.some((incoming) => currentIds.has(incoming.id))) ||
            (requireAllNew && anchors.some((incoming) => current.some((existing) => existing.id === incoming.id)))) return false;
        for (const anchor of anchors) reservedAnchorIds.current.add(anchor.id);
        const sequence = queueAnchorRequest({ mode, anchors });
        dispatch({ type: 'import-anchors', anchors, mode, requireAllNew, sequence });
        return true;
      },
      activeAnchors,
      archivedAnchors,
      search: (options) => queryAnchors(state.anchors, options),
      updateSettings: (patch) => dispatch({ type: 'update-settings', patch }),
      activateLicense,
      deactivateLicense: () => dispatch({ type: 'set-license', license: { plan: 'free' } }),
      exportData,
      clearAllData: (allowParking) => {
        const currentTimers = allParkingConsent(stateRef.current.anchors);
        if (currentTimers !== undefined && currentTimers !== allowParking) return 'parking';
        if (!storage.clearAll()) { setResetIncomplete(true); updateStorageBytes(); return 'storage'; }
        setResetIncomplete(false);
        trailTarget.current = null;
        dispatch({ type: 'clear-all' });
        return 'cleared';
      },
      storageBytes,
      storageProblem,
      resetIncomplete,
      storageConflict,
      recoverySnapshot: () => storage.recoverySnapshot(),
      retryStorage: () => {
        storage.set(STORAGE_KEYS.anchors, stateRef.current.anchors);
        storage.set(STORAGE_KEYS.settings, stateRef.current.settings);
        storage.set(STORAGE_KEYS.license, stateRef.current.license);
        updateStorageBytes();
      },
      requestPermissions: async (signal) => {
        if (signal?.aborted) return;
        const epoch = visibilityEpoch.current;
        await requestMotionPermission();
        if (signal?.aborted || document.hidden || visibilityEpoch.current !== epoch) return;
        // Wait for permission, not for a GPS measurement or watch registration.
        // The restarted watch and its one-shot fallback then run independently.
        await restartSubscriptions.current?.();
      },
    }),
    [
      ready,
      state,
      plan,
      licenseStatus,
      testPlan,
      setTestPlan,
      limits,
      locale,
      fix,
      estimated,
      estimatedSteps,
      sensors,
      locationError,
      setAnchor,
      moveDemoPosition,
      activeAnchors,
      archivedAnchors,
      activateLicense,
      exportData,
      storageBytes,
      storageProblem,
      resetIncomplete,
      storageConflict,
      acceptFix,
    ],
  );

  /** An elapsed request is no longer considered pending; delivery is unknown. */
  useEffect(() => {
    const reconcile = () => {
      const now = Date.now();
      for (const anchor of stateRef.current?.anchors ?? []) {
        const transition = reminderTransition(anchor, now);
        if (transition) {
          dispatch({
            type: 'set-parking',
            id: anchor.id,
            parking: { ...anchor.parking!, reminderState: transition.state },
          });
        }
      }
    };
    reconcile();
    const timer = window.setInterval(reconcile, 60_000);
    return () => window.clearInterval(timer);
  }, []);

  // Expose the trail recorder to other components without prop drilling.
  useEffect(() => {
    const host = window as unknown as { __waiSetTrailTarget?: (id: string | null) => void };
    const setTarget = (id: string | null) => {
      if (trailTarget.current === id) return;
      trailTarget.current = id;
      trailBreakPending.current = true;
      trailLastFixTime.current = null;
      if (id) recordTrailFix(id, fixRef.current);
    };
    host.__waiSetTrailTarget = setTarget;
    return () => { if (host.__waiSetTrailTarget === setTarget) delete host.__waiSetTrailTarget; };
  }, [recordTrailFix]);

  return <AppContext.Provider value={value}>{children}</AppContext.Provider>;
}

export function useApp(): AppContextValue {
  const ctx = useContext(AppContext);
  if (!ctx) throw new Error('useApp must be used inside <AppProvider>');
  return ctx;
}

export const startTrailRecording = (anchorId: string) => {
  (window as unknown as { __waiSetTrailTarget?: (id: string | null) => void }).__waiSetTrailTarget?.(
    anchorId,
  );
};

export const stopTrailRecording = () => {
  (window as unknown as { __waiSetTrailTarget?: (id: string | null) => void }).__waiSetTrailTarget?.(null);
};

/** Create a photo/voice reference with sane defaults. */
export const makePhotoRef = (file: string): Omit<PhotoRef, 'id'> => ({
  file,
  // The OS picker does not provide a synchronized, validated camera heading.
  takenAt: Date.now(),
});

export const makeVoiceRef = (file: string, durationMs: number, mime: string): Omit<VoiceRef, 'id'> => ({
  file,
  durationMs,
  recordedAt: Date.now(),
  mime,
});
