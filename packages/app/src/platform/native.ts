/**
 * Platform abstraction.
 *
 * The same app runs in two environments:
 *   1. Android (Capacitor)  – real GPS, sensors, camera, mic, notifications.
 *   2. Browser demo/preview – simulated sensors, in-memory media, no permissions.
 *
 * Everything that touches hardware goes through this file so the UI never needs
 * `if (isNative)` checks sprinkled around, and so the demo build stays usable in
 * a desktop browser and inside an iframe.
 */
import { Capacitor } from '@capacitor/core';
import { Geolocation, type Position } from '@capacitor/geolocation';
import { Haptics, ImpactStyle, NotificationType } from '@capacitor/haptics';
import { Camera, CameraResultType, CameraSource } from '@capacitor/camera';
import { LocalNotifications } from '@capacitor/local-notifications';
import { Share } from '@capacitor/share';
import { Filesystem, Directory, Encoding } from '@capacitor/filesystem';
import { absoluteOrientationHeading, isHeadingFresh, type GeoFix, type SensorAvailability } from '@wai/shared';
import { createTorchController } from './torchController';
import { parkingNotificationId } from './parkingIds';
import { classifyLocationPermission, type LocationAccess } from './locationPermission';

export const isNative = Capacitor.isNativePlatform();
export const platformName = Capacitor.getPlatform();

const isEmbedded = (() => {
  try {
    return new URLSearchParams(window.location.search).has('embed');
  } catch {
    return false;
  }
})();
export const isDemo = !isNative || isEmbedded;

/* ------------------------------------------------------------------ */
/* Geolocation                                                          */
/* ------------------------------------------------------------------ */

export interface PermissionState {
  location: 'granted' | 'denied' | 'prompt' | 'unavailable';
  camera: 'granted' | 'denied' | 'prompt' | 'unavailable';
  microphone: 'granted' | 'denied' | 'prompt' | 'unavailable';
  notifications: 'granted' | 'denied' | 'prompt' | 'unavailable';
}

const toFix = (position: Position, access: LocationAccess): GeoFix => ({
  lat: position.coords.latitude,
  lng: position.coords.longitude,
  altitude: Number.isFinite(position.coords.altitude ?? NaN) ? position.coords.altitude! : undefined,
  accuracy: Number.isFinite(position.coords.accuracy) && position.coords.accuracy > 0 ? position.coords.accuracy : undefined,
  source: access === 'approximate' ? 'device-coarse' : 'device',
  timestamp: position.timestamp,
});

export interface LocationWatchOptions {
  onUpdate: (fix: GeoFix) => void;
  onError: (error: Error) => void;
  /** Desired accuracy in metres; the OS picks the closest available mode. */
  accuracy?: 'high' | 'balanced' | 'low';
  timeoutMs?: number;
  /** Prevent permission/watch startup after the owning view is suspended. */
  signal?: AbortSignal;
  /** Settles once location permission has been checked/requested, before watch registration. */
  onPermissionSettled?: (access: LocationAccess | null) => void;
}

/**
 * Watch native position, or produce simulated positions in the browser demo.
 * Errors are reported to the caller; a step estimate still needs a recent fix.
 */
export async function watchLocation({
  onUpdate,
  onError,
  accuracy = 'high',
  timeoutMs = 20000,
  signal,
  onPermissionSettled,
}: LocationWatchOptions): Promise<() => void> {
  if (signal?.aborted) return () => {};
  let permissionSettled = false;
  const settlePermission = (access: LocationAccess | null) => {
    if (permissionSettled) return;
    permissionSettled = true;
    onPermissionSettled?.(access);
  };
  if (isDemo) {
    settlePermission('precise');
    const timer = startSimulatedFix((fix) => { if (!signal?.aborted) onUpdate(fix); });
    return () => window.clearInterval(timer);
  }

  try {
    const permissions = await Geolocation.checkPermissions();
    if (signal?.aborted) return () => {};
    let access = classifyLocationPermission(permissions);
    if (access === 'prompt') {
      const requested = await Geolocation.requestPermissions();
      if (signal?.aborted) return () => {};
      access = classifyLocationPermission(requested);
    }
    if (access !== 'precise' && access !== 'approximate') {
      settlePermission(null);
      onError(new Error('location-denied'));
      return () => {};
    }

    settlePermission(access);
    const id = await Geolocation.watchPosition(
      {
        enableHighAccuracy: accuracy === 'high' && access === 'precise',
        /**
         * Timeout per measurement, not a guarantee that a cold fix arrives in
         * this time. Poor reception can prevent a usable fix altogether.
         */
        timeout: Math.min(timeoutMs, 8000),
        // Ein Fix, der eine Minute alt ist, ist im Parkhaus wertlos – er zeigt
        // auf die Einfahrt, nicht auf die Säule.
        maximumAge: 1000,
      },
      (position, err) => {
        if (signal?.aborted) return;
        if (err || !position) {
          onError(new Error(err?.message ?? 'location-unavailable'));
          return;
        }
        onUpdate(toFix(position, access));
      },
    );
    return () => {
      void Geolocation.clearWatch({ id }).catch(() => { /* OS cleanup is not guaranteed */ });
    };
  } catch (error) {
    if (!signal?.aborted) {
      settlePermission(null);
      onError(error as Error);
    }
    return () => {};
  }
}

export async function getCurrentFix(access: LocationAccess): Promise<GeoFix | null> {
  if (isDemo) return simulatedFix();
  try {
    const position = await Geolocation.getCurrentPosition({
      enableHighAccuracy: access === 'precise',
      timeout: 12000,
    });
    return toFix(position, access);
  } catch {
    return null;
  }
}

/* Simulated movement for the browser demo – small walk around a fixed anchor. */
let demoOrigin: GeoFix | null = null;

async function simulatedFix(): Promise<GeoFix> {
  if (!demoOrigin) {
    demoOrigin = {
      lat: 48.1351 + 0.0004,
      lng: 11.582 + 0.0006,
      altitude: 411,
      accuracy: 6,
      source: 'demo',
      timestamp: Date.now(),
    };
  }
  return { ...demoOrigin, timestamp: Date.now() };
}

/**
 * Demo: die simulierte Position verschieben.
 *
 * Der Hinweis im Fund-Screen sagt „tippe irgendwo auf die Karte, um deine Position
 * zu verschieben" – ohne diese Funktion war das eine Behauptung ohne Deckung. Sie
 * bewegt nur den Ursprung der Simulation; der nächste Tick läuft von dort weiter.
 * In der echten App gibt es nichts zu verschieben, deshalb tut sie dort nichts.
 */
export function setDemoPosition(point: { lat: number; lng: number } | null): void {
  if (!isDemo) return;
  demoOrigin = point
    ? { ...point, altitude: demoOrigin?.altitude ?? 411, accuracy: 6, source: 'demo', timestamp: Date.now() }
    : null;
}

function startSimulatedFix(onUpdate: (fix: GeoFix) => void): number {
  let angle = 0;
  const tick = async () => {
    const base = await simulatedFix();
    angle += 0.14;
    const drift = 0.00016;
    onUpdate({
      lat: base.lat + Math.sin(angle) * drift,
      lng: base.lng + Math.cos(angle * 0.8) * drift,
      altitude: 411 + Math.sin(angle) * 2,
      accuracy: 6 + Math.sin(angle * 3) * 2,
      source: 'demo',
      timestamp: Date.now(),
    });
  };
  void tick();
  return window.setInterval(tick, 1600);
}

/* ------------------------------------------------------------------ */
/* Sensors (compass, motion, barometer)                                */
/* ------------------------------------------------------------------ */

export interface SensorReadings {
  heading: number | null;
  magneticAccuracy: 'high' | 'medium' | 'low' | 'unreliable' | null;
  /**
   * True when the device motion event exposes `webkitCompassHeading` (iOS) or we
   * derived heading from absolute orientation (Android).
   */
  hasAbsoluteHeading: boolean;
  pressure: number | null;
  steps: number | null;
}

type SensorCallback = (readings: SensorReadings) => void;

/**
 * Subscribe to the device orientation stream.
 *
 * On Android the `deviceorientationabsolute` event gives a magnetometer-referenced
 * heading; we low-pass filter it to remove jitter. Jitter can trigger a warning,
 * but neither smoothness nor event.absolute prove a calibrated compass.
 */
export function subscribeSensors(callback: SensorCallback): () => void {
  // Each subscription owns its readings, including after delayed cleanup.
  const readings: SensorReadings = {
    heading: null, magneticAccuracy: null, hasAbsoluteHeading: false, pressure: null, steps: null,
  };
  if (isDemo) {
    let angle = 24;
    const timer = window.setInterval(() => {
      angle = (angle + 2.2) % 360;
      readings.heading = angle;
      readings.magneticAccuracy = 'high';
      readings.hasAbsoluteHeading = true;
      callback({ ...readings });
    }, 120);
    return () => window.clearInterval(timer);
  }

  let smoothed: number | null = null;
  let headingAt = 0;
  const emit = () => callback({ ...readings });
  readings.heading = null;
  readings.hasAbsoluteHeading = false;
  readings.magneticAccuracy = null;
  emit();
  const expireHeading = () => {
    if (readings.heading !== null && !isHeadingFresh(headingAt, Date.now())) {
      smoothed = null;
      headingAt = 0;
      readings.heading = null;
      readings.hasAbsoluteHeading = false;
      readings.magneticAccuracy = null;
      emit();
    }
  };
  const headingTimer = window.setInterval(expireHeading, 1000);
  document.addEventListener('visibilitychange', expireHeading);

  const onOrientation = (event: DeviceOrientationEvent) => {
    // Relative orientation alpha has an arbitrary reference and is not north.
    const heading = absoluteOrientationHeading(
      event.alpha,
      event.absolute === true,
      (event as DeviceOrientationEvent & { webkitCompassHeading?: number }).webkitCompassHeading ?? null,
    );
    if (heading == null) {
      headingAt = 0;
      smoothed = null;
      readings.heading = null;
      readings.hasAbsoluteHeading = false;
      readings.magneticAccuracy = null;
      emit();
      return;
    }
    if (smoothed == null) smoothed = heading;
    // Shortest-path low-pass filter (alpha 0.18 ≈ 250 ms settle time).
    let delta = heading - smoothed;
    if (delta > 180) delta -= 360;
    if (delta < -180) delta += 360;
    smoothed = (smoothed + delta * 0.18 + 360) % 360;
    headingAt = Date.now();
    readings.heading = Math.round(smoothed * 10) / 10;
    readings.hasAbsoluteHeading = true;
    // Jitter can warn of a problem, but smooth readings do not prove accuracy.
    readings.magneticAccuracy = Math.abs(delta) > 40 ? 'low' : null;
    emit();
  };

  const absoluteSupported = 'ondeviceorientationabsolute' in window;
  const eventName = absoluteSupported ? 'deviceorientationabsolute' : 'deviceorientation';
  window.addEventListener(eventName as 'deviceorientation', onOrientation, true);

  const onPressure = (event: Event) => {
    const pressure = (event as Event & { value?: number }).value;
    if (typeof pressure === 'number') {
      readings.pressure = pressure;
      emit();
    }
  };

  // Generic Sensor API where available (Chrome/Android).
  let barometer: (EventTarget & { start: () => void; stop: () => void }) | null = null;
  const BarometerCtor = (
    window as unknown as { Barometer?: new (opts?: { frequency?: number }) => EventTarget & { start: () => void; stop: () => void } }
  ).Barometer;
  if (BarometerCtor) {
    try {
      barometer = new BarometerCtor({ frequency: 1 });
      barometer.addEventListener('reading', onPressure);
      barometer.start();
    } catch {
      barometer?.removeEventListener('reading', onPressure);
      try { barometer?.stop(); } catch { /* sensor cleanup is best effort */ }
      barometer = null;
    }
  }

  /**
   * Step detection from the accelerometer.
   *
   * Android's WebView exposes no step counter; the `deviceorientation` stream
   * carries no motion. A cheap peak detector on `devicemotion` is enough here:
   * we only need "did the user take a step", and a wrong step is corrected by
   * the next GPS fix anyway. Reported as a cumulative count.
   */
  let lastStepAt = 0;
  let rising = false;
  const onMotion = (event: DeviceMotionEvent) => {
    expireHeading();
    const acc = event.accelerationIncludingGravity;
    if (!acc || acc.x == null || acc.y == null || acc.z == null) return;
    const magnitude = Math.hypot(acc.x, acc.y, acc.z);
    // ~10.2 m/s² at rest; a step pushes the magnitude above ~11.2.
    const now = Date.now();
    if (magnitude > 11.2 && !rising) {
      rising = true;
      if (now - lastStepAt > 280) {
        lastStepAt = now;
        readings.steps = (readings.steps ?? 0) + 1;
        emit();
      }
    } else if (magnitude < 10.4) {
      rising = false;
    }
  };
  const motionSupported = 'ondevicemotion' in window;
  if (motionSupported) window.addEventListener('devicemotion', onMotion);

  return () => {
    window.clearInterval(headingTimer);
    document.removeEventListener('visibilitychange', expireHeading);
    window.removeEventListener(eventName as 'deviceorientation', onOrientation, true);
    if (motionSupported) window.removeEventListener('devicemotion', onMotion);
    barometer?.removeEventListener('reading', onPressure);
    try { barometer?.stop(); } catch { /* sensor cleanup is best effort */ }
  };
}

/** Ask for motion permission (required on iOS Safari based browsers). */
export async function requestMotionPermission(): Promise<boolean> {
  const anyWindow = window as unknown as {
    DeviceOrientationEvent?: { requestPermission?: () => Promise<string> };
  };
  try {
    const request = anyWindow.DeviceOrientationEvent?.requestPermission;
    if (request) return (await request()) === 'granted';
    return true;
  } catch {
    return false;
  }
}

export function sensorAvailability(): SensorAvailability[] {
  const hasOrientation = typeof window !== 'undefined' && 'DeviceOrientationEvent' in window;
  return [
    { kind: 'gps', available: !isNative || 'geolocation' in navigator },
    { kind: 'magnetometer', available: hasOrientation },
    { kind: 'accelerometer', available: typeof DeviceMotionEvent !== 'undefined' },
    { kind: 'gyroscope', available: hasOrientation },
    {
      kind: 'barometer',
      available: Boolean((window as unknown as { Barometer?: unknown }).Barometer),
    },
  ];
}

/* ------------------------------------------------------------------ */
/* Haptics, audio, torch                                               */
/* ------------------------------------------------------------------ */

export async function vibrate(pattern: 'tap' | 'soft' | 'medium' | 'strong' | 'arrived'): Promise<void> {
  const map: Record<typeof pattern, number | number[]> = {
    tap: 12,
    soft: 20,
    medium: 40,
    strong: 90,
    arrived: [40, 60, 40, 60, 120],
  };
  try {
    if (isNative) {
      if (pattern === 'tap' || pattern === 'soft') {
        await Haptics.impact({ style: ImpactStyle.Light });
      } else if (pattern === 'medium') {
        await Haptics.impact({ style: ImpactStyle.Medium });
      } else if (pattern === 'strong' || pattern === 'arrived') {
        await Haptics.notification({ type: NotificationType.Success });
      }
      return;
    }
    navigator.vibrate?.(map[pattern]);
  } catch {
    /* haptics are a nicety – never break the flow */
  }
}

let audioContext: AudioContext | null = null;

/** Short synthesised beep – avoids shipping audio assets and works offline. */
export function beep(frequency = 880, durationMs = 70, volume = 0.06): void {
  if (isDemo && !('AudioContext' in window)) return;
  try {
    audioContext ??= new AudioContext();
    if (audioContext.state === 'suspended') void audioContext.resume();
    const oscillator = audioContext.createOscillator();
    const gain = audioContext.createGain();
    oscillator.type = 'sine';
    oscillator.frequency.value = frequency;
    gain.gain.value = volume;
    gain.gain.exponentialRampToValueAtTime(0.0001, audioContext.currentTime + durationMs / 1000);
    oscillator.connect(gain).connect(audioContext.destination);
    oscillator.start();
    oscillator.stop(audioContext.currentTime + durationMs / 1000);
  } catch {
    /* audio not available */
  }
}

/**
 * Serialise access to the shared flashlight. Browser camera streams acquired
 * after cancellation, or whose torch constraint fails, must always be stopped.
 * A native plugin call cannot be cancelled; a later off request runs after it.
 */
let torchStream: MediaStream | null = null;
let pendingTorchStream: MediaStream | null = null;
function releaseTorchStream(): void {
  const stream = torchStream;
  const pending = pendingTorchStream;
  torchStream = null;
  pendingTorchStream = null;
  stream?.getTracks().forEach((track) => track.stop());
  pending?.getTracks().forEach((track) => track.stop());
}

export const setTorch = createTorchController(async (on, current) => {
  const bridge = (window as unknown as {
    Capacitor?: { Plugins?: { Torch?: { setTorch?: (opts: { on: boolean }) => Promise<void> } } };
  }).Capacitor?.Plugins?.Torch;
  if (bridge?.setTorch) {
    try {
      await bridge.setTorch({ on });
      return true;
    } catch {
      // A rejected enable does not prove the hardware is off. Try to turn it
      // off, but still report failure rather than claiming a known state.
      if (on) {
        try { await bridge.setTorch({ on: false }); } catch { /* state unknown */ }
      }
      return false;
    }
  }
  if (!on) {
    releaseTorchStream();
    return true;
  }
  if (torchStream) return true;
  if (!navigator.mediaDevices?.getUserMedia) return false;
  let next: MediaStream | null = null;
  try {
    next = await navigator.mediaDevices.getUserMedia({
      video: { facingMode: { ideal: 'environment' } } as MediaTrackConstraints,
    });
    if (!current()) return false;
    pendingTorchStream = next;
    const track = next.getVideoTracks()[0];
    const capabilities = track?.getCapabilities?.() as { torch?: boolean } | undefined;
    if (!track || !capabilities?.torch) return false;
    await track.applyConstraints({ advanced: [{ torch: true } as MediaTrackConstraintSet] });
    if (!current()) return false;
    torchStream = next;
    pendingTorchStream = null;
    next = null;
    return true;
  } finally {
    if (pendingTorchStream === next) pendingTorchStream = null;
    next?.getTracks().forEach((track) => track.stop());
  }
}, releaseTorchStream);

/* ------------------------------------------------------------------ */
/* Camera & microphone                                                 */
/* ------------------------------------------------------------------ */

export interface CapturedPhoto {
  /** `data:` URL for the browser, `file://` URI on Android. */
  dataUrl: string;
  /** Persisted path inside app storage (native) or a data URL (web). */
  stored: string;
}

export async function capturePhoto(source: 'camera' | 'gallery', signal?: AbortSignal): Promise<CapturedPhoto | null | undefined> {
  try {
    if (signal?.aborted) return null;
    if (isNative) {
      const photo = await Camera.getPhoto({
        quality: 82,
        allowEditing: false,
        resultType: CameraResultType.DataUrl,
        source: source === 'camera' ? CameraSource.Camera : CameraSource.Photos,
        width: 1600,
        correctOrientation: true,
        saveToGallery: false,
      });
      if (!photo.dataUrl || signal?.aborted) return null;
      const stored = await persistPhoto(photo.dataUrl, photo.format);
      // A native write already in flight cannot be reliably undone here.
      return signal?.aborted ? null : { dataUrl: photo.dataUrl, stored };
    }

    // Web fallback: file picker for gallery, getUserMedia snapshot for camera.
    if (source === 'gallery') {
      const dataUrl = await pickFile('image/*', signal);
      if (dataUrl === undefined || signal?.aborted) return undefined;
      return dataUrl ? { dataUrl, stored: dataUrl } : null;
    }
    const dataUrl = await snapshotFromCamera(signal);
    return dataUrl && !signal?.aborted ? { dataUrl, stored: dataUrl } : null;
  } catch {
    return null;
  }
}

async function persistPhoto(dataUrl: string, format = 'jpeg'): Promise<string> {
  const base64 = dataUrl.split(',')[1] ?? '';
  const filename = `photos/${Date.now()}-${Math.random().toString(36).slice(2, 8)}.${format}`;
  try {
    await Filesystem.writeFile({
      path: filename,
      data: base64,
      directory: Directory.Data,
      recursive: true,
    });
    const { uri } = await Filesystem.getUri({ path: filename, directory: Directory.Data });
    return uri;
  } catch {
    return dataUrl;
  }
}

function pickFile(accept: string, signal?: AbortSignal): Promise<string | null | undefined> {
  return new Promise((resolve) => {
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = accept;
    let done = false;
    const finish = (value: string | null | undefined) => {
      if (done) return;
      done = true;
      signal?.removeEventListener('abort', cancel);
      input.onchange = null;
      input.oncancel = null;
      resolve(value);
    };
    const cancel = () => finish(undefined);
    input.oncancel = cancel;
    signal?.addEventListener('abort', cancel, { once: true });
    if (signal?.aborted) { finish(undefined); return; }
    input.onchange = () => {
      const file = input.files?.[0];
      if (!file) { finish(undefined); return; }
      const reader = new FileReader();
      reader.onload = () => finish(String(reader.result ?? ''));
      reader.onerror = () => finish(null);
      reader.readAsDataURL(file);
    };
    input.click();
  });
}

async function snapshotFromCamera(signal?: AbortSignal): Promise<string | null> {
  let stream: MediaStream | null = null;
  const stop = () => stream?.getTracks().forEach((track) => track.stop());
  try {
    stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'environment' } });
    if (signal?.aborted) return null;
    signal?.addEventListener('abort', stop, { once: true });
    const video = document.createElement('video');
    video.srcObject = stream;
    await video.play();
    await new Promise((resolve) => setTimeout(resolve, 500));
    if (signal?.aborted || !video.videoWidth || !video.videoHeight) return null;
    const canvas = document.createElement('canvas');
    canvas.width = video.videoWidth;
    canvas.height = video.videoHeight;
    const context = canvas.getContext('2d');
    if (!context) return null;
    context.drawImage(video, 0, 0, canvas.width, canvas.height);
    return canvas.toDataURL('image/jpeg', 0.85);
  } catch {
    return null;
  } finally {
    signal?.removeEventListener('abort', stop);
    stop();
  }
}

export interface Recording {
  stop: () => Promise<{ dataUrl: string; stored: string; durationMs: number; mime: string } | null>;
  cancel: () => void;
}

/** Start a voice recording (MediaRecorder – works in the WebView and browsers). */
export async function startVoiceRecording(): Promise<Recording | null> {
  let stream: MediaStream | null = null;
  try {
    stream = await navigator.mediaDevices.getUserMedia({ audio: true });
    const capturedStream = stream;
    const cleanup = () => capturedStream.getTracks().forEach((track) => track.stop());
    const mime = MediaRecorder.isTypeSupported('audio/webm;codecs=opus')
      ? 'audio/webm;codecs=opus'
      : MediaRecorder.isTypeSupported('audio/mp4')
        ? 'audio/mp4'
        : '';
    const recorder = new MediaRecorder(stream, mime ? { mimeType: mime } : undefined);
    const chunks: BlobPart[] = [];
    const startedAt = Date.now();
    let cancelled = false;
    let stopping = false;
    let stopPromise: Promise<{ dataUrl: string; stored: string; durationMs: number; mime: string } | null> | null = null;
    let finish: ((value: { dataUrl: string; stored: string; durationMs: number; mime: string } | null) => void) | null = null;
    recorder.ondataavailable = (event) => {
      if (!cancelled && event.data.size > 0) chunks.push(event.data);
    };
    recorder.onerror = () => {
      cancelled = true;
      cleanup();
      finish?.(null);
    };
    recorder.onstop = () => {
      cleanup();
      if (cancelled || !finish) return;
      const complete = finish;
      void (async () => {
        try {
          const blob = new Blob(chunks, { type: recorder.mimeType || 'audio/webm' });
          const dataUrl = await blobToDataUrl(blob);
          if (cancelled) return complete(null);
          const stored = await persistAudio(dataUrl, recorder.mimeType || 'audio/webm');
          if (cancelled) return complete(null);
          complete({ dataUrl, stored, durationMs: Date.now() - startedAt, mime: recorder.mimeType || 'audio/webm' });
        } catch {
          complete(null);
        }
      })();
    };
    recorder.start(250);
    return {
      stop: () => {
        if (stopPromise) return stopPromise;
        if (cancelled) return Promise.resolve(null);
        stopPromise = new Promise((resolve) => { finish = resolve; });
        stopping = true;
        try { recorder.stop(); } catch { cleanup(); finish?.(null); }
        return stopPromise;
      },
      cancel: () => {
        if (cancelled) return;
        cancelled = true;
        if (!stopping) {
          stopping = true;
          try { recorder.stop(); } catch { /* already stopped */ }
        }
        cleanup();
        finish?.(null);
      },
    };
  } catch {
    // Includes constructor/start failures after permission was granted.
    stream?.getTracks().forEach((track) => track.stop());
    return null;
  }
}

async function persistAudio(dataUrl: string, mime: string): Promise<string> {
  const extension = mime.includes('mp4') ? 'm4a' : 'webm';
  const base64 = dataUrl.split(',')[1] ?? '';
  const filename = `voice/${Date.now()}-${Math.random().toString(36).slice(2, 8)}.${extension}`;
  if (!isNative) return dataUrl;
  try {
    await Filesystem.writeFile({ path: filename, data: base64, directory: Directory.Data, recursive: true });
    const { uri } = await Filesystem.getUri({ path: filename, directory: Directory.Data });
    return uri;
  } catch {
    return dataUrl;
  }
}

function blobToDataUrl(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result ?? ''));
    reader.onerror = () => reject(reader.error ?? new Error('audio read failed'));
    reader.onabort = () => reject(new Error('audio read aborted'));
    reader.readAsDataURL(blob);
  });
}

/* ------------------------------------------------------------------ */
/* Notifications & sharing                                             */
/* ------------------------------------------------------------------ */

export async function scheduleParkingReminder(
  anchorId: string,
  title: string,
  body: string,
  at: Date,
  /**
   * Offset used to keep several reminders for the same anchor apart. The 10-minute
   * heads-up and the expiry reminder must not cancel each other.
   */
  slot = 0,
): Promise<boolean> {
  const id = parkingNotificationId(anchorId, slot);
  try {
    if (isNative) {
      const permission = await LocalNotifications.checkPermissions();
      if (permission.display !== 'granted') {
        const requested = await LocalNotifications.requestPermissions();
        if (requested.display !== 'granted') return false;
      }
      // A notification targeting a missing Android channel cannot appear.
      // Recreating an existing channel does not guarantee it is enabled or audible.
      if (platformName === 'android') {
        await LocalNotifications.createChannel({
          id: 'wai-parking',
          name: 'Park-Timer / Parking timer',
          description: 'Erinnerungen an Parkzeit und Rückkehr / Parking and return reminders',
          importance: 3,
        });
      }
      await LocalNotifications.schedule({
        notifications: [
          {
            id,
            title,
            body,
            schedule: { at, allowWhileIdle: true },
            smallIcon: 'ic_stat_anchor',
            iconColor: '#6ee7b7',
            channelId: 'wai-parking',
            // Lets a tap open the right anchor instead of just the app.
            extra: { anchorId },
          },
        ],
      });
      return true;
    }
    return false;
  } catch {
    return false;
  }
}

export async function cancelParkingReminder(anchorId: string, slots = [0]): Promise<boolean> {
  // The browser demo never schedules system notifications.
  if (!isNative) return true;
  try {
    await LocalNotifications.cancel({
      notifications: slots.map((slot) => ({ id: parkingNotificationId(anchorId, slot) })),
    });
    return true;
  } catch {
    return false;
  }
}

/**
 * Subscribe to taps on a parking reminder.
 *
 * A notification that only *shows* the reminder is a dead end: the user opens
 * the app and still has to find the anchor. The callback receives the anchor id
 * (encoded in the notification's extra data) so the app can jump straight to it.
 */
export async function onParkingNotificationTap(
  handler: (anchorId: string) => void,
): Promise<() => void> {
  if (!isNative) return () => {};
  try {
    const listener = await LocalNotifications.addListener('localNotificationActionPerformed', (action) => {
      const anchorId = action?.notification?.extra?.anchorId;
      if (typeof anchorId === 'string' && anchorId) handler(anchorId);
    });
    return () => { void listener.remove().catch(() => {}); };
  } catch {
    return () => {};
  }
}

export async function shareText(text: string, title: string): Promise<'native' | 'copied' | 'failed'> {
  try {
    if (isNative) {
      await Share.share({ title, text, dialogTitle: title });
      return 'native';
    }
    if (navigator.share) {
      await navigator.share({ title, text });
      return 'native';
    }
    await navigator.clipboard.writeText(text);
    return 'copied';
  } catch {
    return 'failed';
  }
}

/** Write to Documents/exports on Android, or start a browser download. */
export async function saveExportFile(filename: string, content: string): Promise<string | null> {
  try {
    if (isNative) {
      const result = await Filesystem.writeFile({
        path: `exports/${filename}`,
        data: content,
        directory: Directory.Documents,
        encoding: Encoding.UTF8,
        recursive: true,
      });
      return result.uri;
    }
    const blob = new Blob([content], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = filename;
    link.click();
    URL.revokeObjectURL(url);
    return filename;
  } catch {
    return null;
  }
}

/** Only location is needed by onboarding; do not wait for unrelated plugins. */
export async function getLocationPermission(): Promise<'demo' | 'precise' | 'approximate' | 'denied' | 'prompt' | 'unavailable'> {
  if (isDemo) return 'demo';
  try {
    return classifyLocationPermission(await Geolocation.checkPermissions());
  } catch {
    return 'unavailable';
  }
}

export async function getPermissions(): Promise<PermissionState> {
  if (isDemo) {
    return { location: 'granted', camera: 'granted', microphone: 'granted', notifications: 'granted' };
  }
  const result: PermissionState = {
    location: 'prompt',
    camera: 'prompt',
    microphone: 'prompt',
    notifications: 'prompt',
  };
  try {
    const geo = await Geolocation.checkPermissions();
    const access = classifyLocationPermission(geo);
    result.location = access === 'precise' || access === 'approximate' ? 'granted' : access;
  } catch {
    result.location = 'unavailable';
  }
  try {
    const camera = await Camera.checkPermissions();
    result.camera = camera.camera === 'granted' ? 'granted' : camera.camera === 'denied' ? 'denied' : 'prompt';
  } catch {
    result.camera = 'prompt';
  }
  try {
    const notifications = await LocalNotifications.checkPermissions();
    result.notifications =
      notifications.display === 'granted' ? 'granted' : notifications.display === 'denied' ? 'denied' : 'prompt';
  } catch {
    result.notifications = 'unavailable';
  }
  result.microphone = 'prompt';
  return result;
}
