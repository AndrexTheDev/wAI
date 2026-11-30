#!/usr/bin/env node
/** Synthetic clock, motion and location bridge; not a device or sensor test. */
import assert from 'node:assert/strict';
import { chromium } from 'playwright';
const url = process.argv[2] ?? 'http://127.0.0.1:5175/';
const browser = await chromium.launch({ ...(process.env.WAI_CHROMIUM ? { executablePath: process.env.WAI_CHROMIUM } : {}), args: ['--no-sandbox', '--disable-dev-shm-usage'] });
try {
  for (const locale of ['de', 'en']) for (const scenario of ['dateline', 'polar']) {
    const context = await browser.newContext({ viewport: { width: 375, height: 812 } });
    await context.addInitScript(({ locale, scenario }) => {
      const origin = scenario === 'dateline' ? { lat: 0, lng: 179.999999 } : { lat: 89.99981, lng: 0 };
      const target = scenario === 'dateline' ? { lat: 0, lng: -179.99992 } : { lat: 89.99, lng: 0 };
      localStorage.setItem('wai.v1.settings', JSON.stringify({ locale, onboardingDone: true }));
      localStorage.setItem('wai.v1.anchors', JSON.stringify([{ id: 'steps', name: 'Steps', category: 'other', ...target, source: 'gps', createdAt: 10000, updatedAt: 10000, accuracy: 2, photos: [], voices: [], favorite: false, archived: false }]));
      const now = Date.now; window.testClock = 0; Date.now = () => now() + window.testClock;
      Object.defineProperty(window, 'ondevicemotion', { configurable: true, value: null });
      window.stepFixture = { origin, watches: [] };
      window.CapacitorCustomPlatform = { name: 'android' };
      window.Capacitor = {
        PluginHeaders: [{ name: 'Geolocation', methods: [
          ...['getCurrentPosition', 'checkPermissions', 'clearWatch'].map(name => ({ name, rtype: 'promise' })),
          { name: 'watchPosition', rtype: 'callback' },
        ] }],
        nativePromise: async (plugin, method) => {
          if (plugin !== 'Geolocation') throw Error('unsupported');
          if (method === 'checkPermissions') return { location: 'granted' };
          if (method === 'getCurrentPosition') return new Promise(() => {});
          if (method === 'clearWatch') return {};
          throw Error('unsupported');
        },
        nativeCallback: async (plugin, method, opts, callback) => {
          if (plugin !== 'Geolocation' || method !== 'watchPosition') throw Error('unsupported');
          window.stepFixture.watches.push(callback);
          document.documentElement.dataset.stepWatch = 'ready';
          return 'step-watch';
        },
      };
    }, { locale, scenario });
    const page = await context.newPage(), errors = [];
    page.on('pageerror', e => errors.push(e.message));
    await page.goto(url);
    await page.locator('html[data-step-watch=ready]').waitFor({ state: 'attached' });
    await page.evaluate(() => {
      const { origin, watches } = window.stepFixture;
      watches[0]({ timestamp: Date.now(), coords: { latitude: origin.lat, longitude: origin.lng, accuracy: 2 } }, null);
    });
    await page.getByText(locale === 'de' ? 'Standort aktiv' : 'Location active', { exact: true }).waitFor();
    await page.locator('.tabbar').getByRole('button', { name: locale === 'de' ? 'Finden' : 'Find', exact: true }).click();
    const emitStep = () => page.evaluate(scenario => {
      const name = 'ondeviceorientationabsolute' in window ? 'deviceorientationabsolute' : 'deviceorientation';
      window.dispatchEvent(new DeviceOrientationEvent(name, { alpha: scenario === 'dateline' ? 270 : 0, absolute: true }));
      for (const z of [9, 12]) {
        const e = new Event('devicemotion');
        Object.defineProperty(e, 'accelerationIncludingGravity', { value: { x: 0, y: 0, z } });
        window.dispatchEvent(e);
      }
    }, scenario);
    await page.evaluate(() => { window.testClock = 9000; });
    await emitStep();
    await page.getByText(locale === 'de' ? 'Position aus Schritten geschätzt' : 'Position estimated from steps', { exact: true }).waitFor({ timeout: 4000 });
    if (scenario === 'dateline') {
      const distance = await page.locator('.guide__distance-value').innerText();
      assert.match(distance, /^8[,.]3 m$/, 'eastward step should cross date line towards target');
      await page.getByText(locale === 'de' ? 'Position aus Schritten geschätzt' : 'Position estimated from steps', { exact: true }).waitFor();
    } else {
      await page.evaluate(() => { window.testClock += 500; });
      await emitStep();
      await page.getByText(locale === 'de' ? 'Noch keine Position' : 'No position yet', { exact: true }).waitFor({ timeout: 4000 });
      assert.equal(await page.locator('.guide__distance-value').count(), 0, 'a refused step cannot renew the old estimated position');
      await page.evaluate(() => window.stepFixture.watches[0]({ timestamp: Date.now(), coords: { latitude: 89.99, longitude: 0, accuracy: 2 } }, null));
      await page.locator('.guide__distance-value').waitFor({ timeout: 4000 });
      assert.equal(await page.getByText(locale === 'de' ? 'Position aus Schritten geschätzt' : 'Position estimated from steps', { exact: true }).count(), 0, 'a new real fix restores guidance');
    }
    assert.deepEqual(errors, []);
    await context.close();
    console.log(`✔ ${locale}: ${scenario} estimated position and recovery`);
  }
} finally { await browser.close(); }
