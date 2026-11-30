#!/usr/bin/env node
/** Simulated MediaRecorder lifecycle, never uses a real microphone. */
import assert from 'node:assert/strict';
import { chromium } from 'playwright';
import { installTestIssuer, testPro } from './license-test-fixture.mjs';
const url = process.argv[2] ?? 'http://127.0.0.1:5175/';
const browser = await chromium.launch({ ...(process.env.WAI_CHROMIUM ? { executablePath: process.env.WAI_CHROMIUM } : {}), args: ['--no-sandbox', '--disable-dev-shm-usage'] });
const anchor = { id: 'media', name: 'Medientest', category: 'car', lat: 48.1, lng: 11.5, source: 'demo', createdAt: 10000, updatedAt: 10000, accuracy: 6, photos: [], voices: [], favorite: false, archived: false, trail: [] };
try {
  const ctx = await browser.newContext({ viewport: { width: 412, height: 900 } });
  await installTestIssuer(ctx);
  await ctx.addInitScript(({ anchor, testPro }) => {
    localStorage.setItem('wai.v1.settings', JSON.stringify({ locale: 'de', onboardingDone: true }));
    localStorage.setItem('wai.v1.anchors', JSON.stringify([anchor]));
    localStorage.setItem('wai.v1.license', JSON.stringify(testPro));
    window.testAudio = { tracks: [], recorders: [], defer: false, failConstructor: false, resolvePending: null, deferStop: false, completeStop: null, videoTrack: null };
    const makeStream = () => {
      const track = { stopped: false, stop() { this.stopped = true; } };
      window.testAudio.tracks.push(track);
      return { getTracks: () => [track] };
    };
    Object.defineProperty(navigator, 'mediaDevices', { configurable: true, value: {
      getUserMedia: (constraints) => {
        if (constraints.video) {
          const canvas = document.createElement('canvas');
          const stream = canvas.captureStream(1);
          window.testAudio.videoTrack = stream.getVideoTracks()[0];
          return Promise.resolve(stream);
        }
        return window.testAudio.defer
          ? new Promise((resolve) => { window.testAudio.resolvePending = () => resolve(makeStream()); })
          : Promise.resolve(makeStream());
      },
    } });
    HTMLVideoElement.prototype.play = () => Promise.reject(new Error('simulated video failure'));
    window.MediaRecorder = class {
      static isTypeSupported() { return true; }
      constructor() {
        if (window.testAudio.failConstructor) throw new Error('simulated constructor failure');
        this.mimeType = 'audio/webm'; this.state = 'inactive';
        window.testAudio.recorders.push(this);
      }
      start() { this.state = 'recording'; }
      stop() {
        if (this.state === 'inactive') throw new Error('already stopped');
        this.state = 'inactive';
        const complete = () => {
          this.ondataavailable?.({ data: new Blob(['test'], { type: 'audio/webm' }) });
          this.onstop?.();
        };
        if (window.testAudio.deferStop) window.testAudio.completeStop = complete;
        else setTimeout(complete, 10);
      }
    };
  }, { anchor, testPro });
  const page = await ctx.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto(url);
  const open = async () => { await page.locator('.anchor-card__tap').first().click(); await page.locator('.sheet').waitFor(); };
  const close = async () => { await page.keyboard.press('Escape'); await page.locator('.sheet').waitFor({ state: 'detached' }); };
  await open();
  await page.getByRole('button', { name: 'Aufnehmen', exact: true }).click();
  await page.getByRole('button', { name: 'Stopp', exact: true }).waitFor();
  assert.equal(await page.evaluate(() => window.testAudio.tracks[0].stopped), false);
  await close();
  assert.equal(await page.evaluate(() => window.testAudio.tracks[0].stopped), true, 'closing editor must stop active microphone');
  await open();
  assert.equal(await page.getByRole('button', { name: 'Aufnehmen', exact: true }).count(), 1, 'reopened editor must not retain old recording');
  await page.evaluate(() => { window.testAudio.defer = true; });
  await page.getByRole('button', { name: 'Aufnehmen', exact: true }).click();
  await page.waitForFunction(() => !!window.testAudio.resolvePending);
  await close();
  await page.evaluate(() => { window.testAudio.resolvePending(); window.testAudio.defer = false; });
  await page.waitForFunction(() => window.testAudio.tracks.length === 2 && window.testAudio.tracks[1].stopped);
  await open();
  await page.getByRole('button', { name: 'Aufnehmen', exact: true }).waitFor();
  await page.evaluate(() => { window.testAudio.failConstructor = true; });
  await page.getByRole('button', { name: 'Aufnehmen', exact: true }).click();
  await page.waitForFunction(() => window.testAudio.tracks.length === 3 && window.testAudio.tracks[2].stopped);
  await page.evaluate(() => { window.testAudio.failConstructor = false; });
  await page.getByRole('button', { name: 'Aufnehmen', exact: true }).click();
  await page.getByRole('button', { name: 'Stopp', exact: true }).click();
  await page.locator('.sheet').getByRole('button', { name: /^\d+s$/ }).waitFor();
  assert.equal(JSON.parse(await page.evaluate(() => localStorage.getItem('wai.v1.anchors')))[0].voices.length, 1);
  assert.equal(await page.evaluate(() => window.testAudio.tracks[3].stopped), true);
  // The open editor must reflect a just-saved voice note and allow removal.
  await page.getByRole('button', { name: 'Sprachnotiz vom Anker entfernen' }).click();
  await page.getByRole('button', { name: 'Sprachnotiz vom Anker entfernen' }).waitFor({ state: 'detached' });
  assert.equal(JSON.parse(await page.evaluate(() => localStorage.getItem('wai.v1.anchors')))[0].voices.length, 0);
  // Stop is pending when the editor closes: cancel, then deliver its late event.
  await page.evaluate(() => { window.testAudio.deferStop = true; });
  await page.getByRole('button', { name: 'Aufnehmen', exact: true }).click();
  await page.getByRole('button', { name: 'Stopp', exact: true }).click();
  await close();
  assert.equal(await page.evaluate(() => window.testAudio.tracks[4].stopped), true);
  await page.evaluate(() => window.testAudio.completeStop());
  await open();
  assert.equal(await page.getByRole('button', { name: 'Sprachnotiz vom Anker entfernen' }).count(), 0);
  assert.equal(JSON.parse(await page.evaluate(() => localStorage.getItem('wai.v1.anchors')))[0].voices.length, 0);
  await page.getByRole('button', { name: 'Kamera', exact: true }).click();
  await page.getByText('Kamera nicht verfügbar.', { exact: false }).waitFor();
  assert.equal(await page.evaluate(() => window.testAudio.videoTrack.readyState), 'ended', 'failed browser camera preview releases its track');
  assert.deepEqual(errors, []);
  await ctx.close();
  console.log('✔ editor close, delayed permission, recorder failure, pending stop and successful stop release simulated audio tracks; failed camera releases video');
} finally { await browser.close(); }
