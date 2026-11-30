#!/usr/bin/env node
/** Synthetic sensor events and GPS bridge; not a physical step/compass test. */
import assert from 'node:assert/strict';
import { chromium } from 'playwright';
const url = process.argv[2] ?? 'http://127.0.0.1:5175/';
const browser = await chromium.launch({ ...(process.env.WAI_CHROMIUM ? { executablePath: process.env.WAI_CHROMIUM } : {}), args: ['--no-sandbox', '--disable-dev-shm-usage'] });
async function fixture(locale) {
  const context = await browser.newContext({ viewport: { width: 375, height: 812 } });
  await context.addInitScript(({ locale }) => {
    localStorage.setItem('wai.v1.settings', JSON.stringify({ locale, onboardingDone: true }));
    localStorage.setItem('wai.v1.anchors', JSON.stringify([{ id: 'target', name: 'Target', category: 'other', lat: 0, lng: 0.00005, source: 'gps', createdAt: 10000, updatedAt: 10000, accuracy: 1, photos: [], voices: [], favorite: false, archived: false }]));
    const realNow = Date.now; window.sensorOffset = 0; Date.now = () => realNow() + window.sensorOffset;
    Object.defineProperty(window, 'ondevicemotion', { configurable: true, value: null });
    window.stepTest = { watch: null };
    window.testHeading = (valid = true) => {
      const name = 'ondeviceorientationabsolute' in window ? 'deviceorientationabsolute' : 'deviceorientation';
      window.dispatchEvent(new DeviceOrientationEvent(name, { alpha: 270, absolute: valid }));
    };
    window.testStep = () => {
      for (const z of [9, 12]) {
        const e = new Event('devicemotion');
        Object.defineProperty(e, 'accelerationIncludingGravity', { value: { x: 0, y: 0, z } });
        window.dispatchEvent(e);
      }
    };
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
      nativeCallback: async (plugin, method, opts, cb) => {
        if (plugin !== 'Geolocation' || method !== 'watchPosition') throw Error('unsupported');
        window.stepTest.watch = cb; document.documentElement.dataset.stepWatch = 'ready'; return 'watch';
      },
    };
  }, { locale });
  const page = await context.newPage(), errors = [];
  page.on('pageerror', e => errors.push(e.message));
  await page.goto(url);
  await page.locator('html[data-step-watch=ready]').waitFor({ state: 'attached' });
  await page.evaluate(() => { window.testHeading(); window.testStep(); }); // Establish the sensor counter before the fix.
  await page.waitForTimeout(80);
  await page.evaluate(() => { window.sensorOffset += 400; window.stepTest.watch({ timestamp: Date.now(), coords: { latitude: 0, longitude: 0, accuracy: 1 } }, null); });
  await page.getByText(locale === 'de' ? 'Standort aktiv' : 'Location active', { exact: true }).waitFor();
  await page.locator('.tabbar').getByRole('button', { name: locale === 'de' ? 'Finden' : 'Find', exact: true }).click();
  return { page, context, errors };
}
async function step(page, advance = 400, valid = true) {
  await page.evaluate(({ advance, valid }) => { window.sensorOffset += advance; window.testHeading(valid); window.testStep(); }, { advance, valid });
  await page.waitForTimeout(60);
}
try {
  for (const locale of ['de', 'en']) {
    {
      const { page, context, errors } = await fixture(locale);
      await step(page); await step(page);
      assert.equal(await page.locator('.guide__distance-value').innerText(), locale === 'de' ? '5,6 m' : '5.6 m', 'keep the real fix while it is fresh');
      await step(page, 9000);
      await page.getByText(locale === 'de' ? 'Position aus Schritten geschätzt' : 'Position estimated from steps', { exact: true }).waitFor();
      assert.equal(await page.locator('.guide__distance-value').innerText(), locale === 'de' ? '3,4 m' : '3.4 m', 'estimate includes steps since the last fix, not only after it expired');
      assert.deepEqual(errors, []); await context.close();
      console.log(`✔ ${locale}: fresh-fix steps are retained in the later estimate`);
    }
    {
      const { page, context, errors } = await fixture(locale);
      await page.evaluate(() => { window.delayedFixTime = Date.now() + 1; });
      await step(page, 400);
      await page.evaluate(() => window.stepTest.watch({ timestamp: window.delayedFixTime, coords: { latitude: 0, longitude: 0.00001, accuracy: 1 } }, null));
      await page.getByText(locale === 'de' ? '4,4 m' : '4.4 m', { exact: true }).first().waitFor();
      await step(page, 9000);
      await page.getByText(locale === 'de' ? 'Noch keine Position' : 'No position yet', { exact: true }).waitFor({ timeout: 4000 });
      assert.equal(await page.locator('.guide__distance-value').count(), 0, 'fix older than a detected step cannot seed a new estimate');
      await page.evaluate(() => { window.sensorOffset += 400; window.stepTest.watch({ timestamp: Date.now(), coords: { latitude: 0, longitude: 0, accuracy: 1 } }, null); });
      await page.locator('.guide__distance-value').waitFor();
      await step(page, 9000);
      await page.getByText(locale === 'de' ? 'Position aus Schritten geschätzt' : 'Position estimated from steps', { exact: true }).waitFor();
      assert.deepEqual(errors, []); await context.close();
      console.log(`✔ ${locale}: delayed fix cannot discard already detected steps`);
    }
    for (const gap of ['fresh', 'estimated', 'batched']) {
      const { page, context, errors } = await fixture(locale);
      if (gap === 'estimated') {
        await step(page, 9000);
        await page.getByText(locale === 'de' ? 'Position aus Schritten geschätzt' : 'Position estimated from steps', { exact: true }).waitFor();
        await step(page, 400, false);
      } else if (gap === 'fresh') {
        await step(page, 400, false);
      } else {
        await page.evaluate(() => {
          window.sensorOffset += 9000; window.testHeading(false); window.testStep();
          window.sensorOffset += 400; window.testHeading(true); window.testStep();
        });
      }
      if (gap !== 'batched') await step(page, 9000, true);
      await page.getByText(locale === 'de' ? 'Noch keine Position' : 'No position yet', { exact: true }).waitFor({ timeout: 4000 });
      await page.getByText(locale === 'de' ? 'Nach erkannten Schritten ohne aktuellen Kompasskurs' : 'After detected steps without a current compass heading', { exact: false }).waitFor();
      assert.equal(await page.locator('.guide__distance-value').count(), 0, 'heading recovery must not hide a missed step');
      await page.evaluate(() => { window.sensorOffset += 400; window.stepTest.watch({ timestamp: Date.now(), coords: { latitude: 0, longitude: 0, accuracy: 1 } }, null); });
      await page.locator('.guide__distance-value').waitFor();
      await step(page, 9000);
      await page.getByText(locale === 'de' ? 'Position aus Schritten geschätzt' : 'Position estimated from steps', { exact: true }).waitFor();
      assert.deepEqual(errors, []); await context.close();
      console.log(`✔ ${locale}: ${gap} heading gap invalidates the estimate until a new fix`);
    }
  }
} finally { await browser.close(); }
