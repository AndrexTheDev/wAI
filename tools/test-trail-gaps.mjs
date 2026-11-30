#!/usr/bin/env node
/** Synthetic fixes and local storage; no real Android sensors or navigation. */
import assert from 'node:assert/strict';
import { chromium } from 'playwright';
import { installTestIssuer, testPro } from './license-test-fixture.mjs';
const url = process.argv[2] ?? 'http://127.0.0.1:5175/';
const browser = await chromium.launch({ ...(process.env.WAI_CHROMIUM ? { executablePath: process.env.WAI_CHROMIUM } : {}), args: ['--no-sandbox', '--disable-dev-shm-usage'] });
const item = trail => ({ id: 'trail-gaps', name: 'Trail test', category: 'other', lat: 48.1, lng: 11.5, source: 'gps', createdAt: 10000, updatedAt: 10000, accuracy: 2, photos: [], voices: [], favorite: false, archived: false, trail });
async function setup(locale, trail, pro = false) {
  const context = await browser.newContext({ viewport: { width: 375, height: 812 }, reducedMotion: 'reduce' });
  if (pro) await installTestIssuer(context);
  await context.addInitScript(({ locale, anchor, pro, testPro }) => {
    if (!sessionStorage.getItem('trail-fixture-seeded')) {
      localStorage.setItem('wai.v1.settings', JSON.stringify({ locale, onboardingDone: true }));
      localStorage.setItem('wai.v1.anchors', JSON.stringify([anchor]));
      if (pro) localStorage.setItem('wai.v1.license', JSON.stringify(testPro));
      sessionStorage.setItem('trail-fixture-seeded', 'yes');
    }
    const now = Date.now; window.trailClock = 0; Date.now = () => now() + window.trailClock;
    window.trailFixture = { watches: [] };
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
        window.trailFixture.watches.push(cb); document.documentElement.dataset.trailWatch = 'ready'; return 'watch';
      },
    };
  }, { locale, anchor: item(trail), pro, testPro });
  const page = await context.newPage(), errors = [];
  page.on('pageerror', e => errors.push(e.message));
  await page.goto(url); await page.locator('html[data-trail-watch=ready]').waitFor({ state: 'attached' });
  const send = async (lat, accuracy = 2, ms = 500) => {
    await page.evaluate(({ lat, accuracy, ms }) => {
      window.trailClock += ms;
      window.trailFixture.watches.at(-1)({ timestamp: Date.now(), coords: { latitude: lat, longitude: 11.5, accuracy } }, null);
    }, { lat, accuracy, ms });
    await page.waitForTimeout(80);
  };
  await send(48.1);
  await page.getByText(locale === 'de' ? 'Standort aktiv' : 'Location active', { exact: true }).waitFor();
  await page.locator('.tabbar').getByRole('button', { name: locale === 'de' ? 'Finden' : 'Find', exact: true }).click();
  return { context, page, errors, send };
}
try {
  for (const locale of ['de', 'en']) {
    {
      const pts = [48.1, 48.1001, 48.11, 48.1101].map((lat, i) => ({ lat, lng: 11.5, t: i + 1, accuracy: 2, ...(i === 2 ? { breakBefore: true } : {}) }));
      const { context, page, errors } = await setup(locale, pts);
      await page.getByRole('tab', { name: locale === 'de' ? 'Spur' : 'Trail', exact: true }).click();
      assert.equal(await page.locator('.trail-map polyline').count(), 2, 'diagram must not draw a segment over the gap');
      await page.getByText(locale === 'de' ? /Erfasste Abschnitte.*22 m/ : /Recorded segments.*22 m/).waitFor();
      await page.getByRole('tab', { name: locale === 'de' ? 'Karte' : 'Map', exact: true }).click();
      assert.equal(await page.locator('.map__trail').count(), 2, 'map must not draw a segment over the gap');
      assert.deepEqual(errors, []); await context.close();
      console.log(`✔ ${locale}: diagrams and distances respect saved breaks`);
    }
    {
      const { context, page, errors, send } = await setup(locale, [], true);
      const record = page.getByRole('button', { name: locale === 'de' ? 'Spur aufnehmen' : 'Record trail', exact: true });
      const stop = page.getByRole('button', { name: locale === 'de' ? 'Spur läuft' : 'Recording', exact: true });
      const stored = async () => JSON.parse(await page.evaluate(() => localStorage.getItem('wai.v1.anchors')))[0].trail;
      const waitCount = count => page.waitForFunction(count => JSON.parse(localStorage.getItem('wai.v1.anchors'))[0].trail.length === count, count);
      await record.click(); await waitCount(1);
      await send(48.1001); await waitCount(2);
      await stop.click(); await record.waitFor();
      await send(48.11); assert.equal((await stored()).length, 2, 'paused recording must not append');
      await record.click(); await waitCount(3);
      await send(48.1101); await waitCount(4);
      await send(48.12, 2, 10_000); await waitCount(5);
      await send(48.1201); await waitCount(6);
      await send(48.13, 0); assert.equal((await stored()).length, 6, 'fix without accuracy is not recorded');
      await send(48.14); await waitCount(7);
      await send(48.1401); await waitCount(8);
      await page.evaluate(() => {
        for (const [lat, accuracy] of [[48.15, 0], [48.16, 2]]) {
          window.trailClock += 500;
          window.trailFixture.watches.at(-1)({ timestamp: Date.now(), coords: { latitude: lat, longitude: 11.5, accuracy } }, null);
        }
      });
      await page.waitForTimeout(100);
      await waitCount(9);
      await send(48.1601); await waitCount(10);
      await page.evaluate(() => {
        const watch = window.trailFixture.watches.at(-1);
        watch(null, { message: 'simulated location failure' });
        window.trailClock += 500;
        watch({ timestamp: Date.now(), coords: { latitude: 48.17, longitude: 11.5, accuracy: 2 } }, null);
      });
      await page.waitForTimeout(100); await waitCount(11);
      await send(48.1701); await waitCount(12);
      const trail = await stored();
      assert.deepEqual(trail.map(p => !!p.breakBefore), [true, false, true, false, true, false, true, false, true, false, true, false], 'restart, long gap, errors and unusable fixes (even when batched) create boundaries, ordinary fixes do not');
      await page.reload();
      await page.locator('html[data-trail-watch=ready]').waitFor({ state: 'attached' });
      await send(48.16);
      await page.locator('.tabbar').getByRole('button', { name: locale === 'de' ? 'Finden' : 'Find', exact: true }).click();
      await record.waitFor();
      assert.deepEqual(await stored(), trail, 'boundaries survive reload');
      await record.click(); await waitCount(13);
      assert.equal((await stored())[12].breakBefore, true, 'a new session starts a new segment');
      await send(48.1601); await waitCount(14);
      await page.evaluate(() => {
        Object.defineProperty(document, 'hidden', { configurable: true, value: true });
        document.dispatchEvent(new Event('visibilitychange'));
        Object.defineProperty(document, 'hidden', { configurable: true, value: false });
        document.dispatchEvent(new Event('visibilitychange'));
      });
      await page.waitForTimeout(150);
      assert.equal(await page.evaluate(() => window.trailFixture.watches.length), 2);
      await send(48.18); await waitCount(15);
      assert.equal((await stored())[14].breakBefore, true, 'background and foreground create a new segment');
      assert.deepEqual(errors, []); await context.close();
      console.log(`✔ ${locale}: start, stop, stale gap, bad accuracy and ordinary recording`);
    }
  }
} finally { await browser.close(); }
