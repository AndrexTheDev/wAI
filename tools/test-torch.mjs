#!/usr/bin/env node
/** Simulated flashlight/camera behaviour in isolated browser profiles. */
import assert from 'node:assert/strict';
import { chromium } from 'playwright';
const url = process.argv[2] ?? 'http://127.0.0.1:5175/';
const browser = await chromium.launch({ ...(process.env.WAI_CHROMIUM ? { executablePath: process.env.WAI_CHROMIUM } : {}), args: ['--no-sandbox', '--disable-dev-shm-usage'] });
const anchor = { id: 'torch-anchor', name: 'Taschenlampen-Test', category: 'car', lat: 48.1, lng: 11.5, source: 'demo', createdAt: 10000, updatedAt: 10000, accuracy: 6, photos: [], voices: [], favorite: false, archived: false, trail: [] };
try {
  const ctx = await browser.newContext({ viewport: { width: 412, height: 900 } });
  await ctx.addInitScript(({ anchor }) => {
    localStorage.setItem('wai.v1.settings', JSON.stringify({ locale: 'de', onboardingDone: true }));
    localStorage.setItem('wai.v1.anchors', JSON.stringify([anchor]));
    window.testTorch = { tracks: [], fail: false, unsupported: false, delay: false, resolve: null, applyDelay: false, finishApply: null };
    const stream = () => {
      const track = {
        stopped: false,
        stop() { this.stopped = true; },
        getCapabilities() { return { torch: !window.testTorch.unsupported }; },
        async applyConstraints() {
          if (window.testTorch.fail) throw Error('simulated torch failure');
          if (window.testTorch.applyDelay) await new Promise(resolve => { window.testTorch.finishApply = resolve; });
        },
      };
      window.testTorch.tracks.push(track);
      return { getTracks: () => [track], getVideoTracks: () => [track] };
    };
    Object.defineProperty(navigator, 'mediaDevices', { configurable: true, value: {
      getUserMedia: () => window.testTorch.delay
        ? new Promise((resolve) => { window.testTorch.resolve = () => resolve(stream()); })
        : Promise.resolve(stream()),
    } });
  }, { anchor });
  const page = await ctx.newPage();
  const errors = [];
  page.on('pageerror', (error) => errors.push(error.message));
  await page.goto(url);
  const settings = () => page.locator('.tabbar').getByRole('button', { name: 'Einstellungen', exact: true }).click();
  const torch = () => page.getByRole('button', { name: 'Taschenlampe', exact: true });
  await settings();
  await page.evaluate(() => { window.testTorch.fail = true; });
  await torch().click();
  await page.getByText('Taschenlampe nicht verfügbar.', { exact: false }).waitFor();
  assert.equal(await page.evaluate(() => window.testTorch.tracks[0].stopped), true, 'a failed torch constraint must release the camera');
  await page.evaluate(() => { window.testTorch.fail = false; });
  await torch().click();
  await torch().waitFor({ state: 'visible' });
  await page.waitForFunction(() => document.querySelector('button[aria-label="Taschenlampe"]')?.getAttribute('aria-pressed') === 'true');
  assert.equal(await page.evaluate(() => window.testTorch.tracks[1].stopped), false);
  await page.locator('.tabbar').getByRole('button', { name: /Anker/ }).click();
  await page.waitForFunction(() => window.testTorch.tracks[1].stopped);
  await settings();
  await page.evaluate(() => { window.testTorch.delay = true; window.testTorch.resolve = null; });
  await torch().click();
  await page.waitForFunction(() => !!window.testTorch.resolve);
  assert.equal(await torch().isDisabled(), true, 'prevent duplicate permission requests');
  await page.locator('.tabbar').getByRole('button', { name: /Anker/ }).click();
  await page.evaluate(() => { window.testTorch.resolve(); window.testTorch.delay = false; });
  await page.waitForFunction(() => window.testTorch.tracks.length === 3 && window.testTorch.tracks[2].stopped);
  await settings();
  assert.equal(await torch().getAttribute('aria-pressed'), 'false');

  // A stream already obtained but waiting on a camera constraint must be
  // released immediately on navigation, not only after that promise resolves.
  await page.evaluate(() => { window.testTorch.applyDelay = true; });
  await torch().click();
  await page.waitForFunction(() => !!window.testTorch.finishApply);
  await page.locator('.tabbar').getByRole('button', { name: /Anker/ }).click();
  assert.equal(await page.evaluate(() => window.testTorch.tracks[3].stopped), true);
  await page.evaluate(() => { window.testTorch.finishApply(); window.testTorch.applyDelay = false; });
  await settings();
  await page.evaluate(() => { window.testTorch.unsupported = true; });
  await torch().click();
  await page.waitForFunction(() => window.testTorch.tracks.length === 5 && window.testTorch.tracks[4].stopped);
  assert.equal(await torch().getAttribute('aria-pressed'), 'false');
  await page.evaluate(() => { window.testTorch.unsupported = false; });
  await torch().click();
  await page.waitForFunction(() => document.querySelector('button[aria-label="Taschenlampe"]')?.getAttribute('aria-pressed') === 'true');
  // Simulated hidden event; not a substitute for Android background testing.
  await page.evaluate(() => { Object.defineProperty(document, 'hidden', { configurable: true, value: true }); document.dispatchEvent(new Event('visibilitychange')); });
  await page.waitForFunction(() => window.testTorch.tracks[5].stopped);
  await page.waitForFunction(() => document.querySelector('button[aria-label="Taschenlampe"]')?.getAttribute('aria-pressed') === 'false');
  await page.evaluate(() => { delete document.hidden; document.dispatchEvent(new Event('visibilitychange')); });
  await page.getByText('Standort aktiv', { exact: true }).waitFor();

  // The other control in Find must relinquish its torch when leaving too.
  await page.locator('.tabbar').getByRole('button', { name: 'Finden', exact: true }).click();
  await torch().click();
  await page.waitForFunction(() => document.querySelector('button[aria-label="Taschenlampe"]')?.getAttribute('aria-pressed') === 'true');
  await page.locator('.tabbar').getByRole('button', { name: 'Einstellungen', exact: true }).click();
  await page.waitForFunction(() => window.testTorch.tracks[6].stopped);

  // Simulate plugin timing and failure: do not claim it is off on rejection.
  await page.evaluate(() => {
    window.testNativeTorch = { calls: [], failOff: false, failOn: false, deferOn: false, finishOn: null };
    window.Capacitor.Plugins.Torch = { setTorch: async ({ on }) => {
      window.testNativeTorch.calls.push(on);
      if (on && window.testNativeTorch.deferOn) await new Promise(resolve => { window.testNativeTorch.finishOn = resolve; });
      if (on && window.testNativeTorch.failOn) throw Error('on failed');
      if (!on && window.testNativeTorch.failOff) throw Error('off failed');
    } };
  });
  await torch().click();
  await page.waitForFunction(() => document.querySelector('button[aria-label="Taschenlampe"]')?.getAttribute('aria-pressed') === 'true');
  await page.evaluate(() => { window.testNativeTorch.failOff = true; });
  await torch().click();
  await page.getByText('Ausschalten der Taschenlampe nicht bestätigt.', { exact: false }).waitFor();
  assert.equal(await torch().getAttribute('aria-pressed'), 'true');
  await page.evaluate(() => { window.testNativeTorch.failOff = false; });
  await torch().click();
  await page.waitForFunction(() => document.querySelector('button[aria-label="Taschenlampe"]')?.getAttribute('aria-pressed') === 'false');
  await page.evaluate(() => { window.testNativeTorch.deferOn = true; });
  await torch().click();
  await page.waitForFunction(() => !!window.testNativeTorch.finishOn);
  await page.locator('.tabbar').getByRole('button', { name: /Anker/ }).click();
  await page.evaluate(() => window.testNativeTorch.finishOn());
  await page.waitForFunction(() => window.testNativeTorch.calls.slice(-2).join(',') === 'true,false');
  await settings();
  await page.evaluate(() => { window.testNativeTorch.deferOn = false; window.testNativeTorch.failOn = true; window.testNativeTorch.failOff = true; });
  await torch().click();
  await page.getByText('Der Gerätezustand ist nicht sicher bekannt', { exact: false }).last().waitFor();
  assert.deepEqual((await page.evaluate(() => window.testNativeTorch.calls)).slice(-2), [true, false]);
  await page.evaluate(() => { window.testNativeTorch.failOn = false; window.testNativeTorch.failOff = false; });
  await page.getByRole('button', { name: 'English', exact: true }).click();
  const englishTorch = page.getByRole('button', { name: 'Flashlight', exact: true });
  await englishTorch.click();
  await page.waitForFunction(() => document.querySelector('button[aria-label="Flashlight"]')?.getAttribute('aria-pressed') === 'true');
  await page.evaluate(() => { window.testNativeTorch.failOff = true; });
  await englishTorch.click();
  await page.getByText('Could not confirm the flashlight is off.', { exact: false }).waitFor();
  assert.equal(await englishTorch.getAttribute('aria-pressed'), 'true');
  await page.evaluate(() => { window.testNativeTorch.failOff = false; });
  await englishTorch.click();
  await page.waitForFunction(() => document.querySelector('button[aria-label="Flashlight"]')?.getAttribute('aria-pressed') === 'false');
  assert.deepEqual(errors, []);
  await ctx.close();
  console.log('✔ failures, hidden state, navigation, delayed browser/native operations and off errors handled');
} finally { await browser.close(); }
