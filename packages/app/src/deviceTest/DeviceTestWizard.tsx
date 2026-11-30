import { useEffect, useState } from 'react';
import { bearingDegOrNull, createAnchor, decodeSharePayload, distanceMeters, encodeSharePayload, parseAnchorFile, positionStatus, proximityForFix, verifyLicenseSync, PRODUCT, type GeoFix } from '@wai/shared';
import { useApp } from '../store/AppStore';
import { useT } from '../i18n/useT';
import { getLocationPermission, isNative, platformName, saveExportFile, sensorAvailability, shareText } from '../platform/native';
import { exportFilename } from '../platform/exportFilename';
import { Sheet } from '../ui/Sheet';
import { logTestEvent, readTestState, setTestResult, setTestStep, subscribeTestLog, testLogFailed, type TestResult } from './log';

/** Guided, explicitly self-reported device test. It does not claim hardware passed. */
export function DeviceTestWizard({ open, onClose }: { open: boolean; onClose: () => void }) {
  const { dict, t } = useT();
  const w = dict.app.deviceTest;
  const { plan, testPlan, setTestPlan, fix, sensors, storageProblem, demo } = useApp();
  const [, refresh] = useState(0);
  const [note, setNote] = useState('');
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState(false);
  useEffect(() => subscribeTestLog(() => refresh((n) => n + 1)), []);
  const state = readTestState();
  const steps = Object.entries(w.stepsList);
  const index = Math.max(0, Math.min(steps.length - 1, state.current));
  const [id, step] = steps[index];
  const lastAutomatic = [...state.events].reverse().find((event) => event.type === 'automatic-check')?.data;
  const checks = [
    ['math', w.autoMath], ['codec', w.autoCodec], ['storage', w.autoStorage], ['backupRoundTrip', w.autoBackup],
    ['staleFixRejected', w.autoStale], ['legacyProximityBlocked', w.autoLegacy], ['malformedLicenseRejected', w.autoLicense],
  ] as const;
  const snapshot = () => ({
    format: 'wAI-device-test', schema: 1,
    exportedAt: new Date().toISOString(),
    appVersion: PRODUCT.version,
    commit: import.meta.env.VITE_WAI_TEST_COMMIT || 'unknown',
    build: 'test-debug-only', package: 'dev.andrexthedev.wai.test', platform: platformName, native: isNative, demo,
    logLimit: 500,

    // Browser-provided model/version string; reviewed explicitly before sharing.
    device: navigator.userAgent.slice(0, 500),
    plan, diagnosticsStorageFailed: testLogFailed(), appStorageProblem: storageProblem,
    results: state.results, events: state.events,
  });
  const report = () => JSON.stringify(snapshot(), null, 2);
  const automatic = async () => {
    if (busy) return;
    setBusy(true);
    try {
      const a = { lat: 0, lng: 0 }, b = { lat: 0, lng: 0.001 };
      const dist = distanceMeters(a, b), bearing = bearingDegOrNull(a, b);
      const math = dist > 110 && dist < 113 && bearing !== null && Math.abs(bearing - 90) < 0.01;
      const code = encodeSharePayload({ v: 1, a: { lat: 0, lng: 0, cat: 'other' } });
      const roundTrip = decodeSharePayload(code);
      const codec = roundTrip?.a.lat === 0 && roundTrip.a.lng === 0 && roundTrip.a.cat === 'other';
      const syntheticFix: GeoFix = { lat: 0, lng: 0, accuracy: 4, source: 'device', timestamp: 100000 };
      const syntheticAnchor = createAnchor({ fix: syntheticFix, name: 'fixture' }, 'test-only');
      const backup = parseAnchorFile(JSON.stringify({ app: 'wAI', format: 1, anchors: [syntheticAnchor] }));
      const backupRoundTrip = backup.anchors.length === 1 && backup.anchors[0].source === 'device';
      const staleFixRejected = positionStatus(syntheticFix, 120000) === 'stale';
      const legacyProximityBlocked = proximityForFix(2, syntheticFix, { ...syntheticAnchor, source: 'gps' }) === 0;
      const malformedLicenseRejected = !verifyLicenseSync('invalid-test-token').ok;
      let storage = false;
      const key = `wai.device-test.probe.${Date.now()}.${Math.random().toString(36).slice(2)}`;
      try { localStorage.setItem(key, 'test'); storage = localStorage.getItem(key) === 'test'; localStorage.removeItem(key); } catch { storage = false; }
      const permission = await Promise.race([getLocationPermission(), new Promise<'timeout'>((resolve) => setTimeout(() => resolve('timeout'), 4000))]);
      logTestEvent('automatic-check', { data: {
        math, codec, storage, backupRoundTrip, staleFixRejected, legacyProximityBlocked, malformedLicenseRejected, locationPermission: permission,
        liveFix: Boolean(fix), source: fix?.source ?? null, accuracyReported: typeof fix?.accuracy === 'number',
        headingAvailable: sensors.heading !== null, pressureAvailable: sensors.pressure !== null,
        stepsAvailable: sensors.steps !== null, native: isNative, demo,
        // API availability only; this does not prove hardware or measurements work.
        ...Object.fromEntries(sensorAvailability().map((s) => [`api_${s.kind}`, s.available])),
      } });
      setMessage(w.autoResult);
    } catch {
      logTestEvent('automatic-check-error');
      setMessage(w.saveFailed);
    } finally { setBusy(false); }
  };
  const updateResult = (result: TestResult) => { setTestResult(id, result); setMessage(''); };
  const changePlan = (next: 'free' | 'pro') => { setTestPlan(next); logTestEvent('test-plan', { data: { plan: next } }); };
  return <Sheet open={open} onClose={onClose} title={w.title} closeLabel={w.close}>
    <p>{w.intro}</p><p className="muted">{w.privacy}</p>
    {testLogFailed() && <p role="alert">{w.storageFailed}</p>}
    <div className="card">
      <strong>{w.mode}: {testPlan === 'pro' ? 'Pro' : 'Free'}</strong><p className="muted">{w.modeHint}</p>
      <div className="row" style={{ flexWrap: 'wrap', gap: 8 }}>
        <button className="btn btn--sm" type="button" aria-pressed={testPlan === 'pro'} onClick={() => changePlan('pro')}>{w.pro}</button>
        <button className="btn btn--sm" type="button" aria-pressed={testPlan === 'free'} onClick={() => changePlan('free')}>{w.free}</button>
      </div>
    </div>
    <div className="card">
      <p>{w.autoDescription}</p><button type="button" className="btn" disabled={busy} onClick={() => void automatic()}>{w.automatic}</button>
      <ul>{checks.map(([key, label]) => <li key={key}>{label}: {lastAutomatic?.[key] === true ? w.pass : lastAutomatic?.[key] === false ? w.fail : w.pending}</li>)}</ul>
    </div>
    <div className="card">
      <strong>{w.steps} ({index + 1}/{steps.length})</strong><p className="muted">{w.stepHint}</p>
      <label className="field">{w.steps}
        <select className="field__input" value={index} onChange={(e) => { setTestStep(Number(e.target.value)); setNote(''); }}>
          {steps.map(([key, entry], i) => <option value={i} key={key}>{i + 1}. {entry.title} · {w[state.results[key] ?? 'pending']}</option>)}
        </select>
      </label>
      <h3>{step.title}</h3><p>{step.body}</p>
      <p><strong>{w[state.results[id] ?? 'pending']}</strong></p>
      <div className="row" style={{ flexWrap: 'wrap', gap: 8 }}>
        {(['pass', 'fail', 'skip'] as const).map((value) => <button key={value} type="button" className="btn btn--sm" aria-pressed={state.results[id] === value} onClick={() => updateResult(value)}>{w[value]}</button>)}
      </div>
      <label className="field">{w.notes}<textarea className="field__textarea" maxLength={500} value={note} onChange={(e) => setNote(e.target.value)} /></label>
      <button type="button" className="btn btn--sm" disabled={!note.trim()} onClick={() => { logTestEvent('manual-note', { step: id, note: note.trim().slice(0, 500) }); setNote(''); }}>{w.saveNote}</button>
      <div className="row" style={{ flexWrap: 'wrap', gap: 8, marginTop: 10 }}>
        <button type="button" className="btn btn--sm" disabled={index === 0} onClick={() => { setTestStep(index - 1); setNote(''); }}>{w.previous}</button>
        <button type="button" className="btn btn--sm" disabled={index === steps.length - 1} onClick={() => { setTestStep(index + 1); setNote(''); }}>{w.next}</button>
        <button type="button" className="btn btn--sm btn--primary" onClick={onClose}>{w.close}</button>
      </div>
    </div>
    <div className="card">
      <details><summary>{w.preview}</summary><textarea className="field__textarea mono" aria-label={w.preview} readOnly rows={12} value={report()} /></details>
      <div className="row" style={{ flexWrap: 'wrap', gap: 8, marginTop: 10 }}>
        <button type="button" className="btn btn--sm" onClick={async () => { const path = await saveExportFile(exportFilename('wai-device-test'), report()); setMessage(path ? t('app.deviceTest.saved', { path }) : w.saveFailed); }}>{w.export}</button>
        <button type="button" className="btn btn--sm" onClick={async () => { const outcome = await shareText(report(), w.title); setMessage(outcome === 'failed' ? w.shareFailed : w.shared); }}>{w.share}</button>
      </div>
      {message && <p role="status">{message}</p>}
    </div>
  </Sheet>;
}
