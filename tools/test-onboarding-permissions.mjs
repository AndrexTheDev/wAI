#!/usr/bin/env node
/** Synthetic Capacitor permissions; not a substitute for Android dialogs. */
import assert from 'node:assert/strict';
import { chromium } from 'playwright';
const url = process.argv[2] ?? 'http://127.0.0.1:5175/';
const browser = await chromium.launch({ ...(process.env.WAI_CHROMIUM ? { executablePath: process.env.WAI_CHROMIUM } : {}), args: ['--no-sandbox', '--disable-dev-shm-usage'] });
async function fixture(locale, geo, viewport = { width: 375, height: 812 }) {
  const context = await browser.newContext({ viewport });
  await context.addInitScript(({ locale, geo }) => {
    localStorage.setItem('wai.v1.settings', JSON.stringify({ locale, onboardingDone: false }));
    window.permFixture = { geo, calls: [], holdCheck: false, resolves: [] };
    window.CapacitorCustomPlatform = { name: 'android' };
    window.Capacitor = {
      PluginHeaders: [
        { name: 'Geolocation', methods: ['checkPermissions', 'requestPermissions', 'getCurrentPosition', 'clearWatch'].map(name => ({ name, rtype: 'promise' })).concat([{ name: 'watchPosition', rtype: 'callback' }]) },
        { name: 'Camera', methods: [{ name: 'checkPermissions', rtype: 'promise' }] },
        { name: 'LocalNotifications', methods: [{ name: 'checkPermissions', rtype: 'promise' }] },
      ],
      nativePromise: async (plugin, method) => {
        const f = window.permFixture;
        f.calls.push(`${plugin}.${method}`);
        if (plugin === 'Geolocation' && method === 'checkPermissions') {
          if (f.holdCheck) await new Promise(resolve => { f.resolves.push(resolve); document.documentElement.dataset.pendingGeo = 'yes'; });
          if (f.geo === 'unavailable') throw Error('unavailable');
          if (f.geo === 'approximate') return { location: 'denied', coarseLocation: 'granted' };
          return { location: f.geo, coarseLocation: f.geo };
        }
        if (plugin === 'Geolocation' && method === 'requestPermissions') return { location: 'prompt', coarseLocation: 'prompt' };
        if (plugin === 'Geolocation' && method === 'getCurrentPosition') throw Error('no fix');
        if (plugin === 'Geolocation' && method === 'clearWatch') return {};
        if (plugin === 'Camera') return { camera: 'granted' };
        if (plugin === 'LocalNotifications') return { display: 'granted' };
        throw Error('unexpected plugin');
      },
      nativeCallback: async (plugin, method) => {
        if (plugin === 'Geolocation' && method === 'watchPosition') return 'watch';
        throw Error('unexpected callback');
      },
    };
  }, { locale, geo });
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  await page.goto(url);
  for (let i = 0; i < 3; i++) await page.getByRole('button', { name: locale === 'de' ? 'Weiter' : 'Next', exact: true }).click();
  return { context, page, errors };
}
try {
  for (const locale of ['de', 'en']) {
    for (const [geo, expected] of [
      ['denied', locale === 'de' ? 'Standort abgelehnt' : 'Location denied'],
      ['prompt', locale === 'de' ? 'Standortentscheidung noch offen' : 'Location decision pending'],
      ['approximate', locale === 'de' ? 'Ungefährer Standort erlaubt' : 'Approximate location allowed'],
      ['granted', locale === 'de' ? 'Genauer Standort erlaubt' : 'Precise location allowed'],
      ['unavailable', locale === 'de' ? 'Standortstatus nicht verfügbar' : 'Location status unavailable'],
    ]) {
      const { context, page, errors } = await fixture(locale, geo);
      await page.getByText(locale === 'de' ? 'Hier noch nicht geprüft' : 'Not checked here yet', { exact: true }).waitFor();
      assert.equal(await page.locator('.card svg').count(), 0, 'unverified sensors must not show check marks');
      await page.getByRole('button', { name: locale === 'de' ? 'Standort erneut prüfen' : 'Check location again' }).click();
      await page.getByText(expected, { exact: true }).waitFor();
      assert.equal(await page.getByRole('heading', { name: locale === 'de' ? 'Berechtigungen' : 'Permissions' }).count(), 1, 'other permissions must not silently finish onboarding');
      const calls = await page.evaluate(() => window.permFixture.calls);
      assert.equal(calls.some(call => call.startsWith('Camera.') || call.startsWith('LocalNotifications.')), false, 'unrelated permission checks must not block onboarding');
      assert.deepEqual(errors, []);
      await context.close();
      console.log(`✔ ${locale}: ${geo} status`);
    }
    {
      const { context, page, errors } = await fixture(locale, 'denied', { width: 320, height: 568 });
      const status = page.getByText(locale === 'de' ? 'Hier noch nicht geprüft' : 'Not checked here yet', { exact: true });
      await status.scrollIntoViewIfNeeded();
      const statusBox = await status.boundingBox();
      const button = page.getByRole('button', { name: locale === 'de' ? 'Standort erneut prüfen' : 'Check location again' });
      const buttonBox = await button.boundingBox();
      assert.ok(statusBox && buttonBox && statusBox.y + statusBox.height <= buttonBox.y, 'content and controls must not overlap on a small screen');
      await button.click();
      await page.getByText(locale === 'de' ? 'Standort abgelehnt' : 'Location denied', { exact: true }).waitFor();
      await page.getByRole('button', { name: locale === 'de' ? 'Weiter zur App' : 'Continue to app', exact: true }).click();
      await page.locator('.tabbar').waitFor();
      assert.deepEqual(errors, []);
      await context.close();
      console.log(`✔ ${locale}: small viewport, denied status and explicit continuation`);
    }
    {
      const context = await browser.newContext({ viewport: { width: 320, height: 568 } });
      await context.addInitScript(locale => localStorage.setItem('wai.v1.settings', JSON.stringify({ locale, onboardingDone: false })), locale);
      const page = await context.newPage();
      await page.goto(url);
      for (let i = 0; i < 3; i++) await page.getByRole('button', { name: locale === 'de' ? 'Weiter' : 'Next', exact: true }).click();
      await page.getByRole('button', { name: locale === 'de' ? 'Standort erneut prüfen' : 'Check location again' }).click();
      await page.getByText(locale === 'de' ? 'Browser-Demo: Standort simuliert' : 'Browser demo: simulated location', { exact: true }).waitFor();
      await context.close();
      console.log(`✔ ${locale}: browser demo is not reported as a real permission`);
    }
    const { context, page, errors } = await fixture(locale, 'denied');
    await page.evaluate(() => { window.permFixture.holdCheck = true; });
    await page.getByRole('button', { name: locale === 'de' ? 'Standort erneut prüfen' : 'Check location again' }).click();
    await page.locator('html[data-pending-geo=yes]').waitFor({ state: 'attached' });
    await page.getByText(locale === 'de' ? /Prüfung läuft/ : /Checking\./).waitFor();
    await page.getByRole('button', { name: locale === 'de' ? 'Später' : 'Later', exact: true }).click();
    await page.locator('.tabbar').waitFor();
    await page.evaluate(() => { for (const resolve of window.permFixture.resolves.splice(0)) resolve(); });
    await page.waitForTimeout(100);
    assert.equal(await page.locator('.tabbar').count(), 1, 'late completion does not reopen or finish the onboarding again');
    assert.deepEqual(errors, []);
    await context.close();
    console.log(`✔ ${locale}: can leave a pending permission check`);
    {
      const { context, page, errors } = await fixture(locale, 'denied');
      await page.evaluate(() => {
        window.permFixture.motionResolve = null;
        window.DeviceOrientationEvent.requestPermission = () => new Promise(resolve => { window.permFixture.motionResolve = resolve; document.documentElement.dataset.pendingMotion = 'yes'; });
      });
      await page.getByRole('button', { name: locale === 'de' ? 'Standort erneut prüfen' : 'Check location again' }).click();
      await page.locator('html[data-pending-motion=yes]').waitFor({ state: 'attached' });
      const before = (await page.evaluate(() => window.permFixture.calls)).length;
      await page.getByRole('button', { name: locale === 'de' ? 'Später' : 'Later', exact: true }).click();
      await page.locator('.tabbar').waitFor();
      await page.evaluate(() => window.permFixture.motionResolve('granted'));
      await page.waitForTimeout(150);
      assert.equal((await page.evaluate(() => window.permFixture.calls)).length, before, 'leaving a pending motion request must not restart location afterward');
      assert.deepEqual(errors, []);
      await context.close();
      console.log(`✔ ${locale}: late motion permission does not start a new location request`);
    }

  }
} finally { await browser.close(); }
