#!/usr/bin/env node
/** Synthetic local trails and GPS; does not measure real Android performance. */
import assert from 'node:assert/strict';
import { chromium } from 'playwright';
import { installTestIssuer, testPro } from './license-test-fixture.mjs';
const url = process.argv[2] ?? 'http://127.0.0.1:5175/';
const browser = await chromium.launch({ ...(process.env.WAI_CHROMIUM ? { executablePath: process.env.WAI_CHROMIUM } : {}), args: ['--no-sandbox', '--disable-dev-shm-usage'] });
const points = count => Array.from({ length: count }, (_, i) => ({ lat: 48.1 + i * 0.00004, lng: 11.5, t: 10_000 + i, accuracy: 4, ...(i % 5 === 0 ? { breakBefore: true } : {}) }));
async function setup(locale, count, pro) {
  const context = await browser.newContext({ viewport: { width: 375, height: 812 }, reducedMotion: 'reduce' });
  if (pro) await installTestIssuer(context);
  const trail = points(count);
  await context.addInitScript(({ locale, trail, pro, testPro }) => {
    if (!sessionStorage.getItem('capacity-seeded')) {
      localStorage.setItem('wai.v1.settings', JSON.stringify({ locale, onboardingDone: true }));
      localStorage.setItem('wai.v1.anchors', JSON.stringify([{ id: 'capacity', name: 'Capacity', category: 'other', lat: 48.1, lng: 11.5, source: 'gps', createdAt: 1, updatedAt: 1, accuracy: 2, photos: [], voices: [], favorite: false, archived: false, trail }]));
      if (pro) localStorage.setItem('wai.v1.license', JSON.stringify(testPro));
      sessionStorage.setItem('capacity-seeded', 'yes');
    }
    window.capacity = { watches: [] };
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
        window.capacity.watches.push(cb); document.documentElement.dataset.watch = 'ready'; return 'watch';
      },
    };
  }, { locale, trail, pro, testPro });
  const page = await context.newPage(), errors = [];
  page.on('pageerror', e => errors.push(e.message));
  await page.goto(url); await page.locator('html[data-watch=ready]').waitFor({ state: 'attached' });
  const send = async lat => {
    await page.evaluate(lat => window.capacity.watches.at(-1)({ timestamp: Date.now(), coords: { latitude: lat, longitude: 11.5, accuracy: 3 } }, null), lat);
    await page.waitForTimeout(120);
  };
  await send(48.3);
  await page.getByText(locale === 'de' ? 'Standort aktiv' : 'Location active', { exact: true }).waitFor();
  await page.locator('.tabbar').getByRole('button', { name: locale === 'de' ? 'Finden' : 'Find', exact: true }).click();
  const stored = async () => JSON.parse(await page.evaluate(() => localStorage.getItem('wai.v1.anchors')))[0].trail;
  return { context, page, errors, send, stored, trail };
}
try {
  for (const locale of ['de', 'en']) {
    {
      const { context, page, errors, send, stored, trail } = await setup(locale, 498, true);
      await page.getByRole('button', { name: locale === 'de' ? 'Spur aufnehmen' : 'Record trail', exact: true }).click();
      await page.waitForTimeout(100);
      assert.equal((await stored()).length, 499);
      await page.evaluate(() => {
        const now = Date.now();
        [48.3001, 48.3002, 48.3003].forEach((lat, i) => window.capacity.watches.at(-1)({ timestamp: now + i, coords: { latitude: lat, longitude: 11.5, accuracy: 3 } }, null));
      });
      await page.getByText(locale === 'de' ? /weitere Punkte werden nicht aufgezeichnet/ : /no further points will be recorded/).waitFor({ timeout: 3000 });
      const record = page.getByRole('button', { name: locale === 'de' ? 'Spur aufnehmen' : 'Record trail', exact: true });
      assert.equal(await record.isDisabled(), true);
      assert.equal(await page.getByRole('button', { name: locale === 'de' ? 'Spur läuft' : 'Recording', exact: true }).count(), 0);
      const full = await stored();
      assert.equal(full.length, 500); assert.deepEqual(full.slice(0, trail.length), trail);
      assert.equal(full.at(-1).lat, 48.3001, 'batched GPS updates cannot exceed the cap or replace its last point');
      await send(48.3004); assert.deepEqual(await stored(), full, 'GPS updates after capacity do not remove or append points');
      await page.reload();
      assert.deepEqual(await stored(), full, 'all samples survive reload');
      assert.deepEqual(errors, []); await context.close();
      console.log(`✔ ${locale}: full recording stops without deleting samples`);
    }
    {
      const { context, page, errors, send, stored, trail } = await setup(locale, 700, true);
      await page.getByText(locale === 'de' ? /weitere Punkte werden nicht aufgezeichnet/ : /no further points will be recorded/).waitFor({ timeout: 3000 });
      assert.equal(await page.getByRole('button', { name: locale === 'de' ? 'Spur aufnehmen' : 'Record trail', exact: true }).isDisabled(), true);
      await send(48.301); assert.deepEqual(await stored(), trail, 'a larger legacy/imported trail is not truncated');
      assert.deepEqual(errors, []); await context.close();
      console.log(`✔ ${locale}: existing oversized trail is preserved`);
    }
    {
      const { context, page, errors, stored, trail } = await setup(locale, 1201, false);
      await page.getByRole('tab', { name: locale === 'de' ? 'Spur' : 'Trail', exact: true }).click();
      await page.getByText(locale === 'de' ? /zu viele Punkte für die Darstellung/ : /too many points to display/).first().waitFor({ timeout: 3000 });
      assert.equal(await page.locator('.trail-map svg').count(), 0);
      assert.equal(await page.getByText(locale === 'de' ? /Erfasste Abschnitte \(Luftlinie\):/ : /Recorded segments \(straight line\):/).count(), 0, 'unavailable total must not be shown as zero');
      await page.getByRole('tab', { name: locale === 'de' ? 'Karte' : 'Map', exact: true }).click();
      await page.getByText(locale === 'de' ? /zu viele Punkte für die Darstellung/ : /too many points to display/).first().waitFor({ timeout: 3000 });
      assert.equal(await page.locator('.map__trail, .map__trail-point').count(), 0);
      assert.deepEqual(await stored(), trail, 'display limit does not modify data');
      assert.deepEqual(errors, []); await context.close();
      console.log(`✔ ${locale}: oversized trail is not rendered or altered`);
    }
  }
  {
    const { context, page, errors, stored, trail } = await setup('en', 50_000, false);
    await page.getByRole('tab', { name: 'Trail', exact: true }).click();
    await page.getByText(/too many points to display/).waitFor({ timeout: 5000 });
    assert.equal(await page.locator('.trail-map svg').count(), 0);
    await page.getByRole('tab', { name: 'Map', exact: true }).click();
    await page.getByText(/too many points to display/).waitFor({ timeout: 5000 });
    assert.equal(await page.locator('.map__trail, .map__trail-point').count(), 0);
    assert.deepEqual(await stored(), trail, 'import-size-limit trail remains unchanged');
    assert.deepEqual(errors, []); await context.close();
    console.log('✔ 50,000 synthetic samples: withheld without deleting saved data');
  }
} finally { await browser.close(); }
