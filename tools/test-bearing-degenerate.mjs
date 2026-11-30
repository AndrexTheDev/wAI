#!/usr/bin/env node
/** Synthetic coordinate and orientation events, not a hardware accuracy test. */
import assert from 'node:assert/strict';
import { chromium } from 'playwright';
const url = process.argv[2] ?? 'http://127.0.0.1:5175/';
const browser = await chromium.launch({ ...(process.env.WAI_CHROMIUM ? { executablePath: process.env.WAI_CHROMIUM } : {}), args: ['--no-sandbox', '--disable-dev-shm-usage'] });
try {
  for (const locale of ['de', 'en']) {
    for (const heading of [true, false]) {
      const context = await browser.newContext({ viewport: { width: 375, height: 812 } });
      await context.addInitScript(({ locale }) => {
        const anchor = { id: 'same-spot', name: 'Same spot', category: 'other', lat: 48.1, lng: 11.5, source: 'gps', createdAt: 10000, updatedAt: 10000, accuracy: 4, photos: [], voices: [], favorite: false, archived: false };
        localStorage.setItem('wai.v1.settings', JSON.stringify({ locale, onboardingDone: true }));
        localStorage.setItem('wai.v1.anchors', JSON.stringify([anchor]));
        window.fixtureBearing = { watches: [], timestamp: Date.now() - 1000 };
        const methods = [...['getCurrentPosition', 'checkPermissions', 'clearWatch'].map(name => ({ name, rtype: 'promise' })), { name: 'watchPosition', rtype: 'callback' }];
        window.CapacitorCustomPlatform = { name: 'android' };
        window.Capacitor = {
          PluginHeaders: [{ name: 'Geolocation', methods }],
          nativePromise: async (plugin, method) => {
            if (plugin !== 'Geolocation') throw Error('unexpected plugin');
            if (method === 'checkPermissions') return { location: 'granted', coarseLocation: 'granted' };
            if (method === 'getCurrentPosition') return { timestamp: window.fixtureBearing.timestamp, coords: { latitude: 48.1, longitude: 11.5, accuracy: 4 } };
            if (method === 'clearWatch') return {};
            throw Error('unsupported');
          },
          nativeCallback: async (plugin, method, opts, callback) => {
            if (plugin !== 'Geolocation' || method !== 'watchPosition') throw Error('unexpected listener');
            window.fixtureBearing.watches.push(callback);
            document.documentElement.dataset.bearingWatch = 'ready';
            return String(window.fixtureBearing.watches.length);
          },
        };
      }, { locale });
      const page = await context.newPage(); const errors = [];
      page.on('pageerror', e => errors.push(e.message));
      await page.goto(url);
      await page.locator('html[data-bearing-watch=ready]').waitFor();
      await page.getByText(locale === 'de' ? 'Standort aktiv' : 'Location active', { exact: true }).waitFor();
      await page.locator('.tabbar').getByRole('button', { name: locale === 'de' ? 'Finden' : 'Find', exact: true }).click();
      await page.getByText(locale === 'de' ? 'Keine eindeutige Zielpeilung' : 'No unambiguous target bearing', { exact: false }).waitFor({ timeout: 5000 });
      assert.equal(await page.locator('.guide__needle').count(), 0);
      assert.doesNotMatch(await page.locator('.topbar__sub').first().innerText(), /\d+°/, 'must not show invented 0°');
      if (heading) await page.evaluate(() => {
        const eventName = 'ondeviceorientationabsolute' in window ? 'deviceorientationabsolute' : 'deviceorientation';
        const e = new Event(eventName); Object.defineProperties(e, { alpha: { value: 90 }, absolute: { value: true } }); window.dispatchEvent(e);
      });
      await page.evaluate(() => {
        const f = window.fixtureBearing; f.timestamp += 500;
        for (const callback of f.watches) callback({ timestamp: f.timestamp, coords: { latitude: 48.101, longitude: 11.5, accuracy: 4 } });
      });
      if (heading) {
        await page.locator('.guide__needle').waitFor();
        assert.match(await page.locator('.topbar__sub').first().innerText(), /\d+°/);
      } else {
        await page.getByText(locale === 'de' ? 'Keine verlässliche Kompassrichtung' : 'No reliable compass heading', { exact: false }).waitFor();
        assert.equal(await page.locator('.guide__needle').count(), 0);
        assert.match(await page.locator('.topbar__sub').first().innerText(), /\d+°/);
      }
      await page.evaluate(() => {
        const f = window.fixtureBearing; f.timestamp += 250;
        for (const callback of f.watches) callback({ timestamp: f.timestamp, coords: { latitude: -48.1, longitude: -168.5, accuracy: 4 } });
      });
      await page.getByText(locale === 'de' ? 'Keine eindeutige Zielpeilung' : 'No unambiguous target bearing', { exact: false }).waitFor();
      assert.equal(await page.locator('.guide__needle').count(), 0, 'antipodes have no unique bearing');
      await page.getByText(locale === 'de' ? 'keine Route' : 'not a route', { exact: false }).waitFor();
      assert.equal(await page.getByText(locale === 'de' ? 'vermutlich falscher Standort' : 'most likely a wrong location', { exact: false }).count(), 0);
      await page.evaluate(() => {
        const f = window.fixtureBearing; f.timestamp += 250;
        for (const callback of f.watches) callback({ timestamp: f.timestamp, coords: { latitude: 48.1, longitude: 11.5, accuracy: 4 } });
      });
      await page.locator('.guide__distance-value').getByText('0 m', { exact: true }).waitFor();
      assert.equal(await page.locator('.guide__needle').count(), 0);
      assert.deepEqual(errors, []);
      await context.close();
      console.log(`✔ ${locale}: ambiguous coordinates suppress invented bearing; ${heading ? 'heading restores needle' : 'missing heading remains distinct'}`);
    }
  }
} finally { await browser.close(); }
