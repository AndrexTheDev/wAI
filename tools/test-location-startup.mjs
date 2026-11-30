#!/usr/bin/env node
/** Simulated Capacitor bridge: one-shot hangs, ordering, retry and permission. */
import assert from 'node:assert/strict';
import { chromium } from 'playwright';
const url = process.argv[2] ?? 'http://127.0.0.1:5175/';
const anchor = { id: 'fixture', name: 'Fixture', category: 'other', lat: 48, lng: 11, source: 'gps', createdAt: 10000, updatedAt: 10000, photos: [], voices: [], favorite: false, archived: false };
const browser = await chromium.launch({ ...(process.env.WAI_CHROMIUM ? { executablePath: process.env.WAI_CHROMIUM } : {}), args: ['--no-sandbox', '--disable-dev-shm-usage'] });
try {
  for (const locale of ['de', 'en']) {
    const context = await browser.newContext({ viewport: { width: 412, height: 900 } });
    await context.addInitScript(({ anchor, locale }) => {
      localStorage.setItem('wai.v1.settings', JSON.stringify({ locale, onboardingDone: true }));
      localStorage.setItem('wai.v1.anchors', JSON.stringify([anchor]));
      window.geoFixture = { watches: [], cleared: [], current: [], permissionAllowed: false, holdPermission: true, resolvePermission: [] };
      window.CapacitorCustomPlatform = { name: 'android' };
      window.Capacitor = {
        PluginHeaders: [{ name: 'Geolocation', methods: [
          ...['getCurrentPosition', 'checkPermissions', 'requestPermissions', 'clearWatch'].map(name => ({ name, rtype: 'promise' })),
          { name: 'watchPosition', rtype: 'callback' },
        ] }],
        nativePromise: async (plugin, method, opts) => {
          if (plugin !== 'Geolocation') throw Error('unexpected plugin');
          const f = window.geoFixture;
          if (method === 'getCurrentPosition') {
            if (!f.permissionAllowed) throw Error('one-shot ran before permission');
            return new Promise(resolve => { f.current.push(resolve); document.documentElement.dataset.fixtureCurrentCount = String(f.current.length); });
          }
          if (method === 'checkPermissions') {
            if (f.holdPermission) { document.documentElement.dataset.fixturePermissionPending = 'yes'; await new Promise(resolve => { f.resolvePermission.push(resolve); }); }
            return { location: f.permissionAllowed ? 'granted' : 'denied' };
          }
          if (method === 'requestPermissions') return { location: 'granted' };
          if (method === 'clearWatch') { f.cleared.push(opts.id); return {}; }
          throw Error('unexpected method');
        },
        nativeCallback: async (plugin, method, opts, cb) => {
          const f = window.geoFixture;
          const id = `watch-${f.watches.length}`;
          f.watches.push({ id, cb });
          document.documentElement.dataset.fixtureWatchCount = String(f.watches.length);
          return id;
        },
      };
    }, { anchor, locale });
    const page = await context.newPage();
    const errors = [];
    page.on('pageerror', e => errors.push(e.message));
    await page.goto(url);
    await page.locator('html[data-fixture-permission-pending=yes]').waitFor({ state: 'attached' });
    assert.deepEqual(await page.evaluate(() => [window.geoFixture.current.length, window.geoFixture.watches.length]), [0, 0]);
    await page.evaluate(() => {
      window.geoFixture.permissionAllowed = true;
      window.geoFixture.holdPermission = false;
      for (const resolve of window.geoFixture.resolvePermission.splice(0)) resolve();
      delete document.documentElement.dataset.fixturePermissionPending;
    });
    await page.locator('html[data-fixture-watch-count="1"]').waitFor({ state: 'attached', timeout: 3000 });
    await page.locator('html[data-fixture-current-count="1"]').waitFor({ state: 'attached' });
    // Retry must not wait for the first or its own one-shot to complete.
    await page.locator('.tabbar').getByRole('button', { name: locale === 'de' ? 'Finden' : 'Find', exact: true }).click();
    await page.getByRole('button', { name: locale === 'de' ? 'Erneut versuchen' : 'Try again', exact: true }).click();
    await page.locator('html[data-fixture-watch-count="2"]').waitFor({ state: 'attached' });
    assert.deepEqual(await page.evaluate(() => window.geoFixture.cleared), ['watch-0']);
    // Old subscription and older one-shot must not overwrite the new watch fix.
    await page.evaluate(() => {
      const f = window.geoFixture;
      const fix = (lat, timestamp) => ({ timestamp, coords: { latitude: lat, longitude: 11.5, accuracy: 6, altitude: null } });
      f.watches[1].cb(fix(48.1, Date.now()), null);
      f.watches[0].cb(fix(1, Date.now() + 1), null);
      f.current[0](fix(2, Date.now() + 2));
      f.current[1](fix(3, Date.now() - 1000));
    });
    await page.locator('.tabbar').getByRole('button').first().click();
    await page.getByText(locale === 'de' ? 'Standort aktiv' : 'Location active', { exact: true }).waitFor();
    await page.getByRole('button', { name: locale === 'de' ? 'Anker setzen' : 'Drop anchor', exact: true }).click();
    const stored = JSON.parse(await page.evaluate(() => localStorage.getItem('wai.v1.anchors')));
    assert.equal(stored.length, 2);
    assert.equal(stored[0].lat, 48.1, 'late one-shot and cancelled watch must not replace fresh fix');
    // A stalled permission check must not launch a one-shot or watch; hiding
    // cancels it even if the old check later returns granted.
    await page.evaluate(() => {
      Object.defineProperty(document, 'hidden', { configurable: true, value: true });
      document.dispatchEvent(new Event('visibilitychange'));
      const f = window.geoFixture; f.holdPermission = true; f.permissionAllowed = false;
      Object.defineProperty(document, 'hidden', { configurable: true, value: false });
      document.dispatchEvent(new Event('visibilitychange'));
    });
    await page.locator('html[data-fixture-permission-pending=yes]').waitFor({ state: 'attached' });
    assert.deepEqual(await page.evaluate(() => [window.geoFixture.current.length, window.geoFixture.watches.length]), [2, 2]);
    await page.evaluate(() => {
      Object.defineProperty(document, 'hidden', { configurable: true, value: true });
      document.dispatchEvent(new Event('visibilitychange'));
      window.geoFixture.permissionAllowed = true;
      for (const resolve of window.geoFixture.resolvePermission.splice(0)) resolve();
    });
    await page.waitForTimeout(100);
    assert.deepEqual(await page.evaluate(() => [window.geoFixture.current.length, window.geoFixture.watches.length]), [2, 2]);
    assert.deepEqual(errors, []);
    await context.close();
    console.log(`✔ ${locale}: hung one-shot, retry, ordering and cancelled permission check`);
  }
  for (const granted of [true, false]) {
    const context = await browser.newContext({ viewport: { width: 412, height: 900 }, locale: 'de-DE' });
    await context.addInitScript(({ granted }) => {
      localStorage.setItem('wai.v1.settings', JSON.stringify({ locale: 'de', onboardingDone: false }));
      window.geoFixture = { currentCalls: 0 };
      window.CapacitorCustomPlatform = { name: 'android' };
      window.Capacitor = {
        PluginHeaders: [{ name: 'Geolocation', methods: [
          ...['getCurrentPosition', 'checkPermissions', 'requestPermissions', 'clearWatch'].map(name => ({ name, rtype: 'promise' })),
          { name: 'watchPosition', rtype: 'callback' },
        ] }],
        nativePromise: async (plugin, method) => {
          if (plugin !== 'Geolocation') throw Error('unsupported');
          if (method === 'checkPermissions' || method === 'requestPermissions') return { location: granted ? 'granted' : 'denied' };
          if (method === 'getCurrentPosition') { window.geoFixture.currentCalls++; return new Promise(() => {}); }
          if (method === 'clearWatch') return {};
          throw Error('unexpected method');
        },
        nativeCallback: async (plugin, method) => {
          if (plugin === 'Geolocation' && method === 'watchPosition') return 'watch';
          throw Error('unsupported');
        },
      };
    }, { granted });
    const page = await context.newPage();
    const errors = [];
    page.on('pageerror', e => errors.push(e.message));
    await page.goto(url);
    for (let i = 0; i < 3; i++) await page.getByRole('button', { name: 'Weiter', exact: true }).click();
    await page.getByRole('button', { name: 'Standort erneut prüfen', exact: true }).click();
    if (granted) {
      await page.getByText('Genauer Standort erlaubt', { exact: true }).waitFor({ timeout: 3000 });
      await page.getByRole('button', { name: 'Weiter zur App', exact: true }).click();
      await page.locator('.tabbar').waitFor({ timeout: 3000 });
      assert.ok(await page.evaluate(() => window.geoFixture.currentCalls) > 0);
    } else {
      await page.getByText('Standort abgelehnt', { exact: true }).waitFor({ timeout: 3000 });
      assert.equal(await page.locator('.tabbar').count(), 0);
      assert.equal(await page.evaluate(() => window.geoFixture.currentCalls), 0);
    }
    assert.deepEqual(errors, []);
    await context.close();
    console.log(`✔ onboarding: ${granted ? 'granted with hung fix can continue' : 'denial remains visible without a one-shot'}`);
  }
} finally { await browser.close(); }
