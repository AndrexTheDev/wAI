/** Device-test-only log. No raw exceptions, coordinates, media, tokens or anchors. */
export type TestResult = 'pass' | 'fail' | 'skip';
export type TestEvent = { at: string; type: string; step?: string; result?: TestResult; note?: string; data?: Record<string, string | boolean | number | null> };
export interface DeviceTestState { version: 1; events: TestEvent[]; results: Record<string, TestResult>; current: number }
const KEY = 'wai.device-test.log.v1';
const MAX_EVENTS = 500;
const empty = (): DeviceTestState => ({ version: 1, events: [], results: {}, current: 0 });
let state: DeviceTestState = empty();
let loaded = false;
let failed = false;
let installed = false;
const listeners = new Set<() => void>();
function load() {
  if (loaded || typeof window === 'undefined') return;
  loaded = true;
  try {
    const raw = localStorage.getItem(KEY);
    if (!raw) return;
    const parsed: unknown = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object') throw new Error('invalid log');
    const v = parsed as DeviceTestState;
    if (v.version !== 1 || !Array.isArray(v.events) || !v.results || typeof v.results !== 'object' || !Number.isInteger(v.current)) throw new Error('invalid log');
    state = { version: 1, events: v.events.slice(-MAX_EVENTS), results: v.results, current: v.current };
  } catch { failed = true; }
}
function save() {
  try { localStorage.setItem(KEY, JSON.stringify(state)); } catch { failed = true; }
  listeners.forEach((f) => f());
}
export function readTestState(): DeviceTestState { load(); return state; }
export function testLogFailed() { load(); return failed; }
export function subscribeTestLog(f: () => void) { listeners.add(f); return () => { listeners.delete(f); }; }
export function logTestEvent(type: string, options: Omit<TestEvent, 'at' | 'type'> = {}) {
  load();
  state = { ...state, events: [...state.events, { at: new Date().toISOString(), type, ...options }].slice(-MAX_EVENTS) };
  save();
}
export function setTestResult(step: string, result: TestResult) {
  load();
  state = { ...state, results: { ...state.results, [step]: result } };
  logTestEvent('manual-result', { step, result });
}
export function setTestStep(current: number) {
  load();
  state = { ...state, current };
  save();
}
const errorClass = (value: unknown): string => {
  const names = ['Error', 'TypeError', 'ReferenceError', 'RangeError', 'SyntaxError', 'URIError'];
  return value instanceof Error && names.includes(value.name) ? value.name : 'other';
};
/** Captures a short error class only, never message, URL, stack or rejection value. */
export function startDeviceTestLog() {
  if (import.meta.env.VITE_WAI_TEST_BUILD !== '1' || installed || typeof window === 'undefined') return;
  installed = true;
  logTestEvent('app-start');
  window.addEventListener('error', (event) => logTestEvent('javascript-error', { data: { errorClass: errorClass(event.error) } }));
  window.addEventListener('unhandledrejection', (event) => logTestEvent('unhandled-rejection', { data: { errorClass: errorClass(event.reason) } }));
  document.addEventListener('visibilitychange', () => logTestEvent(document.hidden ? 'app-background' : 'app-foreground'));
}
