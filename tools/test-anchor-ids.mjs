#!/usr/bin/env node
/** Synthetic random source and native location; not an Android device test. */
import assert from 'node:assert/strict';
import { chromium } from 'playwright';
const url = process.argv[2] ?? 'http://127.0.0.1:5175/';
const browser = await chromium.launch({ ...(process.env.WAI_CHROMIUM ? { executablePath: process.env.WAI_CHROMIUM } : {}), args: ['--no-sandbox', '--disable-dev-shm-usage'] });
const anchor = { id: 'a_0000000000000000', name: 'Existing', category: 'other', lat: 48, lng: 11, source: 'gps', createdAt: 10000, updatedAt: 10000, photos: [], voices: [], favorite: false, archived: false, trail: [] };
try {
  for (const locale of ['de', 'en']) {
    const ctx = await browser.newContext({ viewport: { width: 412, height: 900 } });
    await ctx.addInitScript(({locale, anchor}) => {
      localStorage.setItem('wai.v1.settings', JSON.stringify({ locale, onboardingDone: true }));
      localStorage.setItem('wai.v1.anchors', JSON.stringify([anchor]));
      window.idFixture = { mode: 'collision', calls: 0 };
      const original = crypto.getRandomValues.bind(crypto);
      Object.defineProperty(crypto, 'getRandomValues', { configurable: true, value: a => {
        window.idFixture.calls++;
        if (window.idFixture.mode === 'collision' || (window.idFixture.mode === 'retry' && window.idFixture.calls === 1)) return a.fill(0);
        return original(a);
      }});
      window.CapacitorCustomPlatform = { name: 'android' };
      window.Capacitor = { PluginHeaders: [{ name: 'Geolocation', methods: ['checkPermissions', 'getCurrentPosition', 'clearWatch'].map(name => ({name, rtype:'promise'})) }], nativePromise: async (plugin, method) => {
        if (plugin === 'Geolocation' && method === 'checkPermissions') return { location: 'granted' };
        if (plugin === 'Geolocation' && method === 'getCurrentPosition') return { timestamp: Date.now(), coords: { latitude: 48, longitude: 11, accuracy: 2 } };
        if (plugin === 'Geolocation' && method === 'clearWatch') return {};
        throw Error('unsupported');
      }};
    }, {locale, anchor});
    const page = await ctx.newPage(), errors = [];
    page.on('pageerror', e => errors.push(e.message));
    await page.goto(url);
    await page.getByText(locale === 'de' ? 'Standort aktiv' : 'Location active', { exact: true }).waitFor();
    const share = 'WAIX1.' + Buffer.from(JSON.stringify({v: 1, a: {n: 'Different name', lat: 48, lng: 11, t: 10000}})).toString('base64url');
    await page.evaluate(code => { window.location.hash = code; }, share);
    await page.getByText(locale === 'de' ? 'Anker konnte nicht sicher übernommen werden' : 'Anchor could not be imported safely', {exact: false}).first().waitFor();
    assert.deepEqual(JSON.parse(await page.evaluate(() => localStorage.getItem('wai.v1.anchors'))), [anchor], 'share ID collision must not append even when location and time match');
    await page.evaluate(() => { window.idFixture.calls = 0; });
    await page.locator('.anchor-btn').click();
    await page.getByText(locale === 'de' ? 'Anker konnte nicht sicher hinzugefügt werden' : 'Anchor could not be added safely', {exact: false}).waitFor({timeout: 3000});
    assert.ok(await page.evaluate(() => window.idFixture.calls) <= 32);
    assert.deepEqual(JSON.parse(await page.evaluate(() => localStorage.getItem('wai.v1.anchors'))), [anchor]);
    await page.evaluate(() => { window.idFixture.mode = 'retry'; window.idFixture.calls = 0; });
    await page.locator('.anchor-btn').click();
    await page.locator('.sheet').waitFor();
    await page.waitForTimeout(250);
    const anchors = JSON.parse(await page.evaluate(() => localStorage.getItem('wai.v1.anchors')));
    assert.equal(anchors.length, 2);
    assert.notEqual(anchors[0].id, anchor.id);
    assert.deepEqual(errors, []);
    await ctx.close();
    console.log(`✔ ${locale}: bounded collision failure and successful retry preserve the existing anchor`);
  }
} finally { await browser.close(); }
