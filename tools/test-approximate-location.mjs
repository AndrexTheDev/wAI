#!/usr/bin/env node
/** Synthetic Android permission and location results, not a device test. */
import assert from 'node:assert/strict';
import { chromium } from 'playwright';
import { installTestIssuer, testPro } from './license-test-fixture.mjs';
const url = process.argv[2] ?? 'http://127.0.0.1:5175/';
const anchor = { id: 'existing', name: 'Parked', category: 'car', lat: 48.1, lng: 11.5, source: 'gps', createdAt: 10000, updatedAt: 10000, accuracy: 4, photos: [], voices: [], favorite: false, archived: false };
const browser = await chromium.launch({ ...(process.env.WAI_CHROMIUM ? { executablePath: process.env.WAI_CHROMIUM } : {}), args: ['--no-sandbox', '--disable-dev-shm-usage'] });
try {
  for (const mode of ['existing', 'requested']) for (const locale of ['de', 'en']) {
    const context = await browser.newContext({ viewport: { width: 412, height: 900 } });
    await installTestIssuer(context);
    await context.addInitScript(({ anchor, locale, mode, testPro }) => {
      localStorage.setItem('wai.v1.settings', JSON.stringify({ locale, onboardingDone: true }));
      localStorage.setItem('wai.v1.anchors', JSON.stringify([anchor]));
      localStorage.setItem('wai.v1.license', JSON.stringify(testPro));
      const realNow = Date.now; window.geoOffset = 0; Date.now = () => realNow() + window.geoOffset;
      Object.defineProperty(window, 'ondevicemotion', { configurable: true, value: null });
      window.geoTest = { mode, requests: 0, current: [], watches: [], cleared: [], granted: mode === 'existing', precise: false };
      window.CapacitorCustomPlatform = { name: 'android' };
      window.Capacitor = {
        PluginHeaders: [{ name: 'Geolocation', methods: [
          ...['getCurrentPosition', 'checkPermissions', 'requestPermissions', 'clearWatch'].map(name => ({ name, rtype: 'promise' })),
          { name: 'watchPosition', rtype: 'callback' },
        ] }],
        nativePromise: async (plugin, method, opts) => {
          if (plugin !== 'Geolocation') throw Error('unsupported');
          const f = window.geoTest;
          if (method === 'checkPermissions') return f.granted ? { location: f.precise ? 'granted' : 'denied', coarseLocation: 'granted' } : { location: 'prompt', coarseLocation: 'prompt' };
          if (method === 'requestPermissions') { f.requests++; f.granted = true; return { location: 'denied', coarseLocation: 'granted' }; }
          if (method === 'getCurrentPosition') { f.current.push(opts); return new Promise(() => {}); }
          if (method === 'clearWatch') { f.cleared.push(opts.id); return {}; }
          throw Error('unexpected method');
        },
        nativeCallback: async (plugin, method, opts, cb) => {
          const f = window.geoTest;
          if (plugin !== 'Geolocation' || method !== 'watchPosition') throw Error('unsupported');
          f.watches.push({ opts, cb });
          document.documentElement.dataset.geoWatch = String(f.watches.length);
          return `watch-${f.watches.length}`;
        },
      };
    }, { anchor, locale, mode, testPro });
    const page = await context.newPage();
    const errors = [];
    page.on('pageerror', e => errors.push(e.message));
    await page.goto(url);
    await page.locator('html[data-geo-watch="1"]').waitFor({ state: 'attached', timeout: 3000 });
    const calls = await page.evaluate(() => ({ requests: window.geoTest.requests, current: window.geoTest.current, watches: window.geoTest.watches.map(w => w.opts) }));
    assert.equal(calls.requests, mode === 'requested' ? 1 : 0);
    assert.equal(calls.current[0].enableHighAccuracy, false);
    assert.equal(calls.watches[0].enableHighAccuracy, false);
    await page.evaluate(() => window.geoTest.watches[0].cb({ timestamp: Date.now(), coords: { latitude: 48.1, longitude: 11.5, accuracy: 4, altitude: null } }, null));
    await page.getByText(locale === 'de' ? 'Ungefährer Standort erlaubt' : 'Approximate location allowed', { exact: false }).first().waitFor();
    await page.locator('.tabbar').getByRole('button', { name: locale === 'de' ? 'Finden' : 'Find', exact: true }).click();
    await page.getByText(locale === 'de' ? 'Ungefährer Standort erlaubt' : 'Approximate location allowed', { exact: false }).first().waitFor();
    assert.equal(await page.locator('.arrived-card').count(), 0, 'approximate permission must never trigger proximity arrival');
    const trail = page.getByRole('button', { name: locale === 'de' ? 'Spur aufnehmen' : 'Record trail' });
    assert.equal(await trail.isDisabled(), true);
    await page.locator('.tabbar').getByRole('button').first().click();
    await page.getByRole('button', { name: locale === 'de' ? 'Anker setzen' : 'Drop anchor', exact: true }).click();
    const list = JSON.parse(await page.evaluate(() => localStorage.getItem('wai.v1.anchors')));
    assert.equal(list[0].source, 'device-coarse');
    assert.equal(list[0].accuracy, 4, 'retain the OS estimate without implying it is guaranteed');
    await page.locator('.sheet').getByText(locale === 'de' ? 'Dieser Anker wurde mit ungefährer' : 'This anchor was saved with approximate', { exact: false }).waitFor();
    await page.locator('.sheet input').first().fill('Coarse anchor');
    await page.keyboard.press('Escape');
    // An approximate fix cannot seed the step estimate, even if the OS
    // reports a small accuracy and synthetic motion/heading events arrive.
    const emitStep = () => page.evaluate(() => {
      const name = 'ondeviceorientationabsolute' in window ? 'deviceorientationabsolute' : 'deviceorientation';
      window.dispatchEvent(new DeviceOrientationEvent(name, { alpha: 90, absolute: true }));
      for (const z of [9, 12]) {
        const e = new Event('devicemotion');
        Object.defineProperty(e, 'accelerationIncludingGravity', { value: { x: 0, y: 0, z } });
        window.dispatchEvent(e);
      }
    });
    await emitStep();
    await page.waitForTimeout(100);
    await page.evaluate(() => { window.geoOffset = 9000; });
    await emitStep();
    await page.getByText(locale === 'de' ? 'Kein aktueller Standort' : 'No current location', { exact: true }).first().waitFor({ timeout: 3000 });
    // Permission becomes precise later: a formerly coarse anchor must still
    // remain marked and cannot trigger proximity feedback.
    await page.evaluate(() => {
      Object.defineProperty(document, 'hidden', { configurable: true, value: true });
      document.dispatchEvent(new Event('visibilitychange'));
      window.geoTest.precise = true;
      Object.defineProperty(document, 'hidden', { configurable: true, value: false });
      document.dispatchEvent(new Event('visibilitychange'));
    });
    await page.locator('html[data-geo-watch="2"]').waitFor({ state: 'attached' });
    assert.equal(await page.evaluate(() => window.geoTest.watches[1].opts.enableHighAccuracy), true);
    await page.evaluate(() => window.geoTest.watches[1].cb({ timestamp: Date.now(), coords: { latitude: 48.1, longitude: 11.5, accuracy: 4, altitude: null } }, null));
    await page.getByText(locale === 'de' ? 'Standort aktiv' : 'Location active', { exact: true }).waitFor();
    const card = page.locator('.anchor-card').filter({ hasText: 'Coarse anchor' });
    await card.locator('.anchor-card__distance').click();
    await page.getByText(locale === 'de' ? 'Dieser Anker wurde mit ungefährer' : 'This anchor was saved with approximate', { exact: false }).waitFor();
    assert.equal(await page.locator('.arrived-card').count(), 0);
    assert.equal(await page.locator('.guide__compass--tier0').count(), 1);
    assert.deepEqual(errors, []);
    await context.close();
    console.log(`✔ ${mode} ${locale}: approximate permission and conservative guidance`);
  }
  for (const locale of ['de', 'en']) {
    const context = await browser.newContext({ viewport: { width: 412, height: 900 }, locale: locale === 'de' ? 'de-DE' : 'en-US' });
    await installTestIssuer(context);
    await context.addInitScript(({ locale }) => {
      localStorage.setItem('wai.v1.settings', JSON.stringify({ locale, onboardingDone: false }));
      window.geoTest = { current: [], watches: [] };
      window.CapacitorCustomPlatform = { name: 'android' };
      window.Capacitor = {
        PluginHeaders: [{ name: 'Geolocation', methods: [
          ...['getCurrentPosition', 'checkPermissions', 'requestPermissions', 'clearWatch'].map(name => ({ name, rtype: 'promise' })),
          { name: 'watchPosition', rtype: 'callback' },
        ] }],
        nativePromise: async (plugin, method, opts) => {
          if (plugin !== 'Geolocation') throw Error('unsupported');
          if (method === 'checkPermissions') return { location: 'denied', coarseLocation: 'granted' };
          if (method === 'getCurrentPosition') {
            window.geoTest.current.push(opts);
            return { timestamp: Date.now(), coords: { latitude: 48.2, longitude: 11.6, accuracy: 800, altitude: null } };
          }
          if (method === 'clearWatch') return {};
          throw Error('unexpected method');
        },
        nativeCallback: async (plugin, method, opts) => {
          if (plugin !== 'Geolocation' || method !== 'watchPosition') throw Error('unsupported');
          window.geoTest.watches.push(opts);
          return `watch-${window.geoTest.watches.length}`;
        },
      };
    }, { locale });
    const page = await context.newPage();
    const errors = [];
    page.on('pageerror', e => errors.push(e.message));
    await page.goto(url);
    for (let i = 0; i < 3; i++) await page.getByRole('button', { name: locale === 'de' ? 'Weiter' : 'Next', exact: true }).click();
    await page.getByRole('button', { name: locale === 'de' ? 'Standort erneut prüfen' : 'Check location again', exact: true }).click();
    await page.getByText(locale === 'de' ? 'Ungefährer Standort erlaubt' : 'Approximate location allowed', { exact: true }).waitFor();
    await page.getByRole('button', { name: locale === 'de' ? 'Weiter zur App' : 'Continue to app', exact: true }).click();
    await page.locator('.tabbar').waitFor({ timeout: 3000 });
    await page.getByText(locale === 'de' ? 'Ungefährer Standort erlaubt' : 'Approximate location allowed', { exact: false }).first().waitFor();
    await page.getByRole('button', { name: locale === 'de' ? 'Anker setzen' : 'Drop anchor', exact: true }).click();
    const list = JSON.parse(await page.evaluate(() => localStorage.getItem('wai.v1.anchors')));
    assert.equal(list[0].source, 'device-coarse');
    assert.equal(list[0].accuracy, 800);
    const calls = await page.evaluate(() => window.geoTest);
    assert.ok(calls.current.length > 0);
    assert.ok(calls.current.every(opts => opts.enableHighAccuracy === false));
    assert.ok(calls.watches.every(opts => opts.enableHighAccuracy === false));
    assert.deepEqual(errors, []);
    await context.close();
    console.log(`✔ ${locale}: approximate permission succeeds in onboarding; one-shot retains provenance`);
  }
} finally { await browser.close(); }
