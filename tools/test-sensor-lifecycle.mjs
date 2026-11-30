#!/usr/bin/env node
/** Simulated visibility and Capacitor lifecycle; not a physical Android test. */
import assert from 'node:assert/strict';
import { chromium } from 'playwright';
const url = process.argv[2] ?? 'http://127.0.0.1:5175/';
const browser = await chromium.launch({ ...(process.env.WAI_CHROMIUM ? { executablePath: process.env.WAI_CHROMIUM } : {}), args: ['--no-sandbox', '--disable-dev-shm-usage'] });
const anchor = { id: 'lifecycle', name: 'Lifecycle', category: 'car', lat: 48.1, lng: 11.5, source: 'gps', createdAt: 10000, updatedAt: 10000, accuracy: 6, photos: [], voices: [], favorite: false, archived: false, trail: [] };
try {
  const ctx = await browser.newContext({ viewport: { width: 412, height: 900 } });
  await ctx.addInitScript(({ anchor }) => {
    localStorage.setItem('wai.v1.settings', JSON.stringify({ locale: 'de', onboardingDone: true }));
    localStorage.setItem('wai.v1.anchors', JSON.stringify([anchor]));
    window.pauseReadings = false;
    const interval = window.setInterval.bind(window);
    window.setInterval = (fn, ms, ...args) => [120, 1600].includes(ms)
      ? interval(() => { if (!window.pauseReadings && typeof fn === 'function') fn(...args); }, ms)
      : interval(fn, ms, ...args);
  }, { anchor });
  const page = await ctx.newPage();
  await page.goto(url);
  await page.getByText('Standort aktiv', { exact: true }).waitFor();
  await page.locator('.tabbar').getByRole('button', { name: 'Finden', exact: true }).click();
  await page.locator('.guide__needle').waitFor();
  await page.evaluate(() => {
    window.pauseReadings = true;
    Object.defineProperty(document, 'hidden', { configurable: true, value: true });
    document.dispatchEvent(new Event('visibilitychange'));
  });
  await page.getByText('Noch keine Position', { exact: true }).waitFor({ timeout: 3000 });
  assert.equal(await page.locator('.guide__needle').count(), 0);
  await page.evaluate(() => {
    Object.defineProperty(document, 'hidden', { configurable: true, value: false });
    document.dispatchEvent(new Event('visibilitychange'));
  });
  await page.getByText('Noch keine Position', { exact: true }).waitFor({ state: 'detached' });
  assert.equal(await page.locator('.guide__needle').count(), 0, 'old heading must not return after foregrounding');
  await page.evaluate(() => { window.pauseReadings = false; });
  await page.locator('.guide__needle').waitFor();
  await ctx.close();
  console.log('✔ hidden state clears demo position and heading');
  {
    const context = await browser.newContext({ viewport: { width: 412, height: 900 }, locale: 'en-US' });
    await context.addInitScript(({ anchor }) => {
      localStorage.setItem('wai.v1.settings', JSON.stringify({ locale: 'en', onboardingDone: true }));
      localStorage.setItem('wai.v1.anchors', JSON.stringify([anchor]));
    }, { anchor });
    const page = await context.newPage();
    await page.goto(url);
    await page.locator('.tabbar').getByRole('button', { name: 'Find', exact: true }).click();
    await page.locator('.guide__needle').waitFor();
    await page.evaluate(() => { Object.defineProperty(document, 'hidden', { configurable: true, value: true }); document.dispatchEvent(new Event('visibilitychange')); });
    await page.getByText('No position yet', { exact: true }).waitFor();
    await page.getByText('A compass alone cannot determine your location', { exact: false }).waitFor();
    assert.equal(await page.locator('.guide__needle').count(), 0);
    await context.close();
    console.log('✔ English: hidden guidance and honest no-position hint');
  }
  {
    // JS bridge simulation only: callback registration and cleanup are not real Android.
    const context = await browser.newContext({ viewport: { width: 412, height: 900 } });
    await context.addInitScript(({ anchor }) => {
      localStorage.setItem('wai.v1.settings', JSON.stringify({ locale: 'de', onboardingDone: true }));
      localStorage.setItem('wai.v1.anchors', JSON.stringify([anchor]));
      window.fixtureBarometers = [];
      window.Barometer = class extends EventTarget {
        constructor() { super(); this.stopped = false; window.fixtureBarometers.push(this); }
        start() {}
        stop() { this.stopped = true; }
      };
      window.geoFixture = { timestamp: Date.now() - 1000, denied: false, checks: 0, requests: 0, watches: [], cleared: [], delayedCheck: false, resolveCheck: null, delayedWatch: false, resolveWatch: null, prompt: false, failClear: false, delayedCurrent: false, resolveCurrent: null };
      const methods = [
        ...['getCurrentPosition', 'checkPermissions', 'requestPermissions', 'clearWatch'].map(name => ({ name, rtype: 'promise' })),
        { name: 'watchPosition', rtype: 'callback' },
      ];
      window.CapacitorCustomPlatform = { name: 'android' };
      window.Capacitor = {
        PluginHeaders: [{ name: 'Geolocation', methods }],
        nativePromise: async (plugin, method, opts) => {
          const f = window.geoFixture;
          if (plugin !== 'Geolocation') throw Error('unsupported plugin');
          if (method === 'getCurrentPosition') {
            if (f.delayedCurrent) await new Promise(resolve => { f.resolveCurrent = resolve; });
            return { timestamp: f.timestamp, coords: { latitude: 48.135, longitude: 11.58, accuracy: 6, altitude: null } };
          }
          if (method === 'checkPermissions') {
            f.checks++;
            if (f.delayedCheck) await new Promise(resolve => { f.resolveCheck = resolve; });
            return { location: f.denied ? 'denied' : f.prompt ? 'prompt' : 'granted' };
          }
          if (method === 'requestPermissions') { f.requests++; return { location: 'granted' }; }
          if (method === 'clearWatch') { f.cleared.push(opts.id); if (f.failClear) throw Error('simulated clear failure'); return {}; }
          throw Error('unexpected method ' + method);
        },
        nativeCallback: async (plugin, method, opts, callback) => {
          if (plugin !== 'Geolocation' || method !== 'watchPosition') throw Error('unexpected callback');
          const f = window.geoFixture;
          const item = { id: 'watch-' + f.watches.length, callback };
          f.watches.push(item);
          if (f.delayedWatch) await new Promise(resolve => { f.resolveWatch = resolve; });
          return item.id;
        },
      };
    }, { anchor });
    const page = await context.newPage();
    const errors = [];
    page.on('pageerror', e => errors.push(e.message));
    await page.goto(url);
    await page.getByText('Standort aktiv', { exact: true }).waitFor();
    await page.waitForFunction(() => window.geoFixture.watches.length === 1);
    await page.locator('.tabbar').getByRole('button', { name: 'Finden', exact: true }).click();
    const orient = () => page.evaluate(() => {
      const name = 'ondeviceorientationabsolute' in window ? 'deviceorientationabsolute' : 'deviceorientation';
      window.dispatchEvent(new DeviceOrientationEvent(name, { alpha: 90, absolute: true }));
    });
    await orient();
    await page.locator('.guide__needle').waitFor();
    const hidden = async value => page.evaluate(value => {
      Object.defineProperty(document, 'hidden', { configurable: true, value });
      document.dispatchEvent(new Event('visibilitychange'));
    }, value);
    await hidden(true);
    await page.getByText('Noch keine Position', { exact: true }).waitFor();
    await page.waitForFunction(() => window.geoFixture.cleared.includes('watch-0'));
    assert.equal(await page.evaluate(() => window.fixtureBarometers[0].stopped), true);
    await orient(); // ignored after the old sensor subscription was stopped
    await page.evaluate(() => {
      const f = window.geoFixture;
      f.watches[0].callback({ timestamp: Date.now(), coords: { latitude: 1, longitude: 2, accuracy: 6 } }, null);
      f.denied = true;
    });
    await hidden(false);
    await page.waitForFunction(() => window.geoFixture.checks >= 2);
    await page.getByText('Noch keine Position', { exact: true }).waitFor();
    assert.equal(await page.locator('.guide__needle').count(), 0);
    assert.equal(await page.evaluate(() => window.geoFixture.watches.length), 1, 'denied permission must not start a watch');
    await page.locator('.tabbar').getByRole('button').first().click();
    await page.getByRole('button', { name: 'Anker setzen', exact: true }).click();
    assert.equal(JSON.parse(await page.evaluate(() => localStorage.getItem('wai.v1.anchors'))).length, 1);
    // Retry after granting permission must restore the continuous watch, not
    // merely request a one-shot position. Old callbacks remain invalid.
    await page.evaluate(() => { window.geoFixture.denied = false; });
    await page.getByRole('button', { name: 'Erneut versuchen', exact: true }).click();
    await page.waitForFunction(() => window.geoFixture.watches.length === 2);
    await page.evaluate(() => {
      const f = window.geoFixture;
      f.watches[0].callback({ timestamp: Date.now(), coords: { latitude: 1, longitude: 2, accuracy: 6 } }, null);
    });
    await page.getByText('Noch keine Position', { exact: true }).waitFor();
    await page.evaluate(() => {
      const f = window.geoFixture;
      f.watches[1].callback({ timestamp: Date.now(), coords: { latitude: 48.14, longitude: 11.58, accuracy: 6 } }, null);
    });
    await page.getByText('Noch keine Position', { exact: true }).waitFor({ state: 'detached' });
    assert.equal(await page.locator('.guide__needle').count(), 0, 'new GPS must not revive a pre-background heading');
    await orient();
    await page.locator('.guide__needle').waitFor();
    // A delayed permission check must not start a new watch after suspension.
    await hidden(true);
    await page.evaluate(() => { window.geoFixture.delayedCheck = true; window.geoFixture.resolveCheck = null; window.geoFixture.prompt = true; });
    await hidden(false);
    await page.waitForFunction(() => !!window.geoFixture.resolveCheck);
    await hidden(true);
    await page.evaluate(() => { window.geoFixture.resolveCheck(); window.geoFixture.delayedCheck = false; });
    await page.waitForTimeout(100);
    assert.equal(await page.evaluate(() => window.geoFixture.watches.length), 2);
    assert.equal(await page.evaluate(() => window.geoFixture.requests), 0, 'do not request permission after hiding');
    await page.evaluate(() => { window.geoFixture.prompt = false; });
    // A watch that resolves after suspension is cleared once its ID arrives.
    await page.evaluate(() => { window.geoFixture.delayedWatch = true; window.geoFixture.resolveWatch = null; });
    await hidden(false);
    await page.waitForFunction(() => !!window.geoFixture.resolveWatch);
    await hidden(true);
    await page.evaluate(() => { window.geoFixture.resolveWatch(); window.geoFixture.delayedWatch = false; });
    await page.waitForFunction(() => window.geoFixture.cleared.includes('watch-2'));
    // A pending one-shot no longer prevents watch startup. After hiding, both
    // its late result and old watch callbacks must remain invalid.
    await page.evaluate(() => { window.geoFixture.delayedCurrent = true; window.geoFixture.resolveCurrent = null; });
    await hidden(false);
    await page.waitForFunction(() => !!window.geoFixture.resolveCurrent);
    await page.waitForFunction(() => window.geoFixture.watches.length === 4);
    await hidden(true);
    await page.waitForFunction(() => window.geoFixture.cleared.includes('watch-3'));
    await page.evaluate(() => { window.geoFixture.timestamp = Date.now(); window.geoFixture.delayedCurrent = false; window.geoFixture.resolveCurrent(); });
    await page.waitForTimeout(100);
    assert.equal(await page.evaluate(() => window.geoFixture.watches.length), 4);
    await page.getByText('Noch keine Position', { exact: true }).waitFor();
    // Even a rejected OS cleanup must not reinstate callbacks or crash JS.
    await page.evaluate(() => { window.geoFixture.timestamp = Date.now(); });
    await hidden(false);
    await page.waitForFunction(() => window.geoFixture.watches.length === 5);
    await page.evaluate(() => { window.geoFixture.failClear = true; });
    await hidden(true);
    await page.waitForFunction(() => window.geoFixture.cleared.includes('watch-4'));
    await page.evaluate(() => window.geoFixture.watches[4].callback({ timestamp: Date.now(), coords: { latitude: 1, longitude: 2, accuracy: 6 } }, null));
    await page.getByText('Noch keine Position', { exact: true }).waitFor();
    assert.deepEqual(errors, []);
    await context.close();
    console.log('✔ simulated native: foreground reset, stale callbacks, permission denial/recovery and delayed setup cleanup');
  }
} finally { await browser.close(); }
