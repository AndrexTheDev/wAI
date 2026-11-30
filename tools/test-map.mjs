#!/usr/bin/env node
/** Offline map failure paths in isolated browser contexts and synthetic position. */
import assert from 'node:assert/strict';
import { chromium } from 'playwright';

const url = process.argv[2] ?? 'http://127.0.0.1:5174/';
const browser = await chromium.launch({
  ...(process.env.WAI_CHROMIUM ? { executablePath: process.env.WAI_CHROMIUM } : {}),
  args: ['--no-sandbox', '--disable-dev-shm-usage'],
});
const anchor = { id: 'map-fixture', name: 'Karten-Test', category: 'car', lat: 48.1351, lng: 11.582,
  source: 'demo', createdAt: 10000, updatedAt: 10000, accuracy: 6,
  photos: [], voices: [], favorite: false, archived: false, trail: [] };
async function setup(locale = 'de') {
  const context = await browser.newContext({ viewport: { width: 412, height: 900 } });
  await context.addInitScript(({ locale, anchor }) => {
    localStorage.setItem('wai.v1.settings', JSON.stringify({ locale, onboardingDone: true }));
    localStorage.setItem('wai.v1.anchors', JSON.stringify([anchor]));
    const interval = window.setInterval.bind(window);
    // Keep the first known demo fix stable for geometric assertions.
    window.setInterval = (callback, ms, ...args) => ms === 1600 ? interval(() => {}, ms) : interval(callback, ms, ...args);
  }, { locale, anchor });
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', (error) => errors.push(error.message));
  async function open() {
    await page.goto(url);
    await page.getByText(locale === 'de' ? 'Standort aktiv' : 'Location active', { exact: true }).waitFor();
    await page.locator('.tabbar').getByRole('button', { name: locale === 'de' ? 'Finden' : 'Find', exact: true }).click();
    await page.getByRole('tab', { name: locale === 'de' ? 'Karte' : 'Map', exact: true }).click();
  }
  return { context, page, errors, open };
}

try {
  {
    const { context, page, errors, open } = await setup();
    await open();
    await page.locator('.map__building').first().waitFor();
    assert.match(await page.locator('.map__attribution').innerText(), /OpenStreetMap/);
    await page.locator('.map__message').waitFor({ state: 'detached' });
    // The first demo GPS update has a known accuracy and latitude. The SVG
    // radius must represent that full radius, not half or a fixed size.
    const actualRadius = Number(await page.locator('.map__accuracy').getAttribute('r'));
    const radiusFor = (lat, accuracy) => accuracy / ((40075016.686 * Math.cos(lat * Math.PI / 180) / (256 * 2 ** 18)) * 2.4);
    // The first watch tick can share the timestamp of the initial fix and be
    // rejected as a duplicate; both outcomes are valid.
    const expected = [radiusFor(48.1355, 6), radiusFor(48.1355 + Math.sin(0.14) * 0.00016, 6 + Math.sin(0.42) * 2)];
    assert.ok(expected.some((value) => Math.abs(actualRadius - value) < 1e-6), `radius ${actualRadius} vs ${expected}`);
    const matching = Math.abs(actualRadius - expected[0]) < 1e-6 ? 0 : 1;
    const usedLat = matching === 0 ? 48.1355 : 48.1355 + Math.sin(0.14) * 0.00016;
    const metresPerPixel = (40075016.686 * Math.cos(usedLat * Math.PI / 180) / (256 * 2 ** 18)) * 2.4;
    const barWidth = await page.locator('.map__scale-bar').evaluate((el) => parseFloat(el.style.width));
    const scaleLabel = await page.locator('.map__scale-text').innerText();
    const [, amount, unit] = scaleLabel.match(/([0-9,.]+) (m|km)/);
    const metres = Number(amount.replace(',', '.')) * (unit === 'km' ? 1000 : 1);
    assert.ok(Math.abs(barWidth * metresPerPixel - metres) < 0.001, 'scale label must match its drawn width');
    assert.deepEqual(errors, []);
    await context.close();
    console.log('✔ real bundled map loads and accuracy circle represents the full reported radius');
  }
  {
    const { context, page, errors, open } = await setup();
    let fail = true;
    await page.route('**/map/packs.json', async (route) => fail ? route.fulfill({ status: 503, body: 'unavailable' }) : route.continue());
    await open();
    await page.getByText('Offline-Karte nicht verfügbar', { exact: true }).waitFor();
    assert.equal(await page.locator('.map__attribution').count(), 0, 'do not guess attribution for an unconfirmed pack');
    fail = false;
    await page.getByRole('button', { name: 'Erneut laden' }).click();
    await page.locator('.map__building').first().waitFor();
    await page.locator('.map__message').waitFor({ state: 'detached' });
    assert.deepEqual(errors, []);
    await context.close();
    console.log('✔ registry failure shows an actionable error and retry recovers');
  }
  for (const registry of [{ version: 2, packs: [] }, { version: 1, packs: [] }, { version: 1, packs: [{ slug: '../bad' }] }]) {
    const { context, page, errors, open } = await setup('en');
    await page.route('**/map/packs.json', (route) => route.fulfill({ json: registry }));
    await open();
    await page.getByText('Offline map unavailable', { exact: true }).waitFor();
    assert.equal(await page.locator('.map__building').count(), 0);
    assert.deepEqual(errors, []);
    await context.close();
  }
  console.log('✔ unsupported, empty and malformed registry show English errors');
  {
    const { context, page, errors, open } = await setup();
    await page.route('**/map/muenchen-mitte/index.json', (route) => route.fulfill({ json: { version: 99 } }));
    await open();
    await page.getByText('Offline-Karte nicht verfügbar', { exact: true }).waitFor();
    assert.equal(await page.locator('.map__building').count(), 0);
    assert.deepEqual(errors, []);
    await context.close();
    console.log('✔ malformed or unsupported index is rejected instead of rendering a blank map');
  }
  {
    const { context, page, errors, open } = await setup();
    let broken = true;
    let failedRequests = 0;
    await page.route('**/map/muenchen-mitte/18/**/*.json', (route) => {
      if (!broken) return route.continue();
      failedRequests++;
      return route.fulfill({ json: { z: 18, roads: null } });
    });
    await open();
    await page.getByText('Karte möglicherweise unvollständig', { exact: true }).waitFor();
    await page.waitForTimeout(700);
    const before = failedRequests;
    await page.waitForTimeout(2000); // sensor updates must not trigger repeated failed fetches
    assert.equal(failedRequests, before);
    broken = false;
    await page.getByRole('button', { name: 'Erneut laden' }).click();
    await page.locator('.map__building').first().waitFor();
    await page.getByText('Karte möglicherweise unvollständig', { exact: true }).waitFor({ state: 'detached' });
    assert.deepEqual(errors, []);
    await context.close();
    console.log('✔ corrupt tiles are flagged once; explicit retry recovers');
  }
  {
    // Simulate a locally installed package covering a different area.
    const { context, page, errors, open } = await setup('en');
    const bounds = { south: 52.4, north: 52.6, west: 13.3, east: 13.5 };
    await page.route('**/map/packs.json', (route) => route.fulfill({ json: { version: 1, packs: [{ slug: 'muenchen-mitte', name: 'Example', bounds }] } }));
    await page.route('**/map/muenchen-mitte/index.json', async (route) => {
      const response = await route.fetch();
      const index = await response.json();
      await route.fulfill({ json: { ...index, bounds } });
    });
    await open();
    await page.getByText('No pack for this place', { exact: true }).waitFor();
    assert.equal(await page.locator('.map__building').count(), 0);
    assert.deepEqual(errors, []);
    await context.close();
    console.log('✔ position outside bundled coverage is explicitly indicated');
  }
  {
    // Slow tiles from the first pack must not appear in the second pack after
    // the simulated position changes. Both packs use the same tile keys.
    const { context, page, errors, open } = await setup();
    const near = { south: 48.1353, north: 48.1357, west: 11.5824, east: 11.5829 };
    const wide = { south: 48.12, north: 48.15, west: 11.55, east: 11.60 };
    const packs = [{ slug: 'first', name: 'First', bounds: near }, { slug: 'second', name: 'Second', bounds: wide }];
    await page.route('**/map/packs.json', (route) => route.fulfill({ json: { version: 1, packs } }));
    await page.route('**/map/{first,second}/index.json', async (route) => {
      const slug = route.request().url().includes('/first/') ? 'first' : 'second';
      const data = await page.request.get(new URL('map/muenchen-mitte/index.json', url).href);
      const original = await data.json();
      await route.fulfill({ json: { ...original, slug, name: slug, bounds: slug === 'first' ? near : wide, synthetic: true } });
    });
    let firstRequestedResolve;
    const firstRequested = new Promise((resolve) => { firstRequestedResolve = resolve; });
    await page.route('**/map/{first,second}/18/**/*.json', async (route) => {
      const requestUrl = route.request().url();
      const first = requestUrl.includes('/first/');
      if (first) { firstRequestedResolve(); await new Promise((resolve) => setTimeout(resolve, 1800)); }
      const match = requestUrl.match(/\/18\/(\d+)\/(\d+)\.json/);
      const [, x, y] = match;
      await route.fulfill({ json: { z: 18, x: Number(x), y: Number(y), roads: [], buildings: [], areas: [],
        labels: [{ x: 128, y: 128, kind: 'street', text: first ? 'OLD PACK TILE' : 'NEW PACK TILE' }] } });
    });
    await open();
    await firstRequested;
    await page.locator('.map__ground').click({ position: { x: 20, y: 20 }, force: true });
    await page.getByText('NEW PACK TILE').first().waitFor();
    await page.waitForTimeout(2200);
    assert.equal(await page.getByText('OLD PACK TILE').count(), 0, 'stale tile must not leak across packs');
    assert.ok(await page.getByText('NEW PACK TILE').count() > 0);
    assert.deepEqual(errors, []);
    await context.close();
    console.log('✔ delayed tiles from a previous pack cannot replace the active pack');
  }

} finally { await browser.close(); }
