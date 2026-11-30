#!/usr/bin/env node
/** Simulated positions and stored trails; does not test physical GPS or navigation. */
import assert from 'node:assert/strict';
import { chromium } from 'playwright';
const url = process.argv[2] ?? 'http://127.0.0.1:5175/';
const browser = await chromium.launch({ ...(process.env.WAI_CHROMIUM ? { executablePath: process.env.WAI_CHROMIUM } : {}), args: ['--no-sandbox', '--disable-dev-shm-usage'] });
async function run(locale, anchorCoords, current, trail) {
  const context = await browser.newContext({ viewport: { width: 375, height: 812 }, reducedMotion: 'reduce' });
  await context.addInitScript(({ locale, anchorCoords, current, trail }) => {
    localStorage.setItem('wai.v1.settings', JSON.stringify({ locale, onboardingDone: true }));
    localStorage.setItem('wai.v1.anchors', JSON.stringify([{ id: 'trail-test', name: 'Test trail', category: 'other', ...anchorCoords, source: 'gps', createdAt: 10000, updatedAt: 10000, accuracy: 2, photos: [], voices: [], favorite: false, archived: false, trail: trail.map((p, i) => ({ ...p, t: 10000 + i, accuracy: 2 })) }]));
    window.CapacitorCustomPlatform = { name: 'android' };
    window.Capacitor = {
      PluginHeaders: [{ name: 'Geolocation', methods: ['checkPermissions', 'getCurrentPosition', 'clearWatch'].map(name => ({ name, rtype: 'promise' })) }],
      nativePromise: async (plugin, method) => {
        if (plugin !== 'Geolocation') throw Error('unsupported');
        if (method === 'checkPermissions') return { location: 'granted' };
        if (method === 'getCurrentPosition') return { timestamp: Date.now(), coords: { latitude: current.lat, longitude: current.lng, accuracy: 2 } };
        if (method === 'clearWatch') return {};
        throw Error('unsupported');
      },
    };
  }, { locale, anchorCoords, current, trail });
  const page = await context.newPage(), errors = [];
  page.on('pageerror', e => errors.push(e.message));
  await page.goto(url);
  await page.getByText(locale === 'de' ? 'Standort aktiv' : 'Location active', { exact: true }).waitFor();
  await page.getByRole('button', { name: locale === 'de' ? 'Finden' : 'Find', exact: true }).click();
  await page.getByRole('tab', { name: locale === 'de' ? 'Spur' : 'Trail', exact: true }).click();
  return { page, context, errors };
}
try {
  for (const locale of ['de', 'en']) {
    {
      const anchor = { lat: 0, lng: 179.9999 };
      const current = { lat: 0, lng: -179.9999 };
      const { page, context, errors } = await run(locale, anchor, current, [anchor, { lat: 0.0001, lng: 180 }, current]);
      await page.getByText(locale === 'de' ? /Schematische Darstellung.*keine Karte/ : /Schematic display.*not a map/).waitFor();
      const svg = page.locator('.trail-map svg');
      const poly = (await svg.locator('polyline').getAttribute('points')).split(' ').map(p => p.split(',').map(Number));
      const circles = svg.locator('circle');
      const targetX = Number(await circles.nth(0).getAttribute('cx'));
      const userX = Number(await circles.nth(2).getAttribute('cx'));
      assert.ok(userX > targetX, 'eastward movement crosses the date line to the right');
      assert.ok(poly[1][0] > targetX && poly[1][0] < userX, 'date-line midpoint must lie between endpoints');
      assert.ok(Math.abs(poly[1][1] - poly[0][1]) > 30, 'a 11m bend must not collapse into a world-sized line');
      assert.deepEqual(errors, []);
      await context.close();
      console.log(`✔ ${locale}: date-line trail keeps its local geometry`);
    }
    {
      const anchor = { lat: 89.999, lng: 0 }, current = { lat: 89.999, lng: 180 };
      const { page, context, errors } = await run(locale, anchor, current, [anchor, { lat: 89.999, lng: 90 }, current]);
      const svg = page.locator('.trail-map svg');
      const poly = (await svg.locator('polyline').getAttribute('points')).split(' ').map(p => p.split(',').map(Number));
      assert.ok(poly[1][0] - poly[0][0] > 20, 'near-pole midpoint lies to the east');
      assert.ok(poly[0][1] - poly[2][1] > 50, 'opposite longitudes near a pole are north/south, not a horizontal line');
      assert.deepEqual(errors, []);
      await context.close();
      console.log(`✔ ${locale}: near-pole trail does not collapse east-west`);
    }
    for (const [anchor, current] of [[{ lat: 90, lng: 0 }, { lat: 89.999, lng: 0 }], [{ lat: 0, lng: 0 }, { lat: 0, lng: 180 }], [{ lat: 0, lng: 0 }, { lat: 0, lng: 0.5 }]]) {
      const { page, context, errors } = await run(locale, anchor, current, [anchor, current]);
      await page.getByText(locale === 'de' ? /Spurzeichnung.*nicht verfügbar/ : /Trail diagram.*unavailable/).waitFor();
      assert.equal(await page.locator('.trail-map svg').count(), 0, 'undefined or distant projection must not draw misleading geometry');
      assert.deepEqual(errors, []);
      await context.close();
    }
    console.log(`✔ ${locale}: ambiguous or nonlocal diagrams are withheld`);
  }
} finally { await browser.close(); }
