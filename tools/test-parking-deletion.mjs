#!/usr/bin/env node
/** Browser UI + synthetic Capacitor notification bridge, never real OS reminders. */
import assert from 'node:assert/strict';
import { chromium } from 'playwright';
import { installTestIssuer, testPro } from './license-test-fixture.mjs';
const url = process.argv[2] ?? 'http://127.0.0.1:5175/';
const browser = await chromium.launch({ ...(process.env.WAI_CHROMIUM ? { executablePath: process.env.WAI_CHROMIUM } : {}), args: ['--no-sandbox', '--disable-dev-shm-usage'] });
const anchor = { id: 'fixture-2e4a7933', name: 'Parking fixture', category: 'car', lat: 48.1, lng: 11.5, source: 'gps', createdAt: 10000, updatedAt: 10000, photos: [], voices: [], favorite: false, archived: false, parking: { startedAt: 10000, limitMinutes: 60, remindAt: 1800000000000, reminderState: 'scheduled' } };
async function setup(locale, anchors, failCancel = false, geo = false) {
  const context = await browser.newContext({ viewport: { width: 320, height: 568 }, reducedMotion: 'reduce' });
  await installTestIssuer(context);
  await context.addInitScript(({ locale, anchors, testPro, failCancel, geo }) => {
    if (!sessionStorage.getItem('parking-fixture-initialized')) {
      sessionStorage.setItem('parking-fixture-initialized', 'yes');
      localStorage.setItem('wai.v1.settings', JSON.stringify({ locale, onboardingDone: true }));
      localStorage.setItem('wai.v1.anchors', JSON.stringify(anchors));
      localStorage.setItem('wai.v1.license', JSON.stringify(testPro));
    }
    window.parkingFixture = { calls: [], failCancel };
    window.CapacitorCustomPlatform = { name: 'android' };
    window.Capacitor = {
      PluginHeaders: [{ name: 'LocalNotifications', methods: ['cancel', 'schedule', 'checkPermissions', 'requestPermissions'].map(name => ({ name, rtype: 'promise' })) },
        { name: 'Geolocation', methods: ['checkPermissions', 'getCurrentPosition', 'clearWatch'].map(name => ({ name, rtype: 'promise' })) }],
      nativePromise: async (plugin, method, opts) => {
        if (plugin === 'LocalNotifications' && method === 'cancel') {
          window.parkingFixture.calls.push(opts);
          if (window.parkingFixture.failCancel) throw Error('failed');
          return {};
        }
        if (plugin === 'LocalNotifications' && (method === 'checkPermissions' || method === 'requestPermissions')) return { display: 'granted' };
        if (plugin === 'LocalNotifications' && method === 'schedule') return {};
        if (plugin === 'Geolocation' && method === 'checkPermissions') return { location: geo ? 'granted' : 'denied', coarseLocation: geo ? 'granted' : 'denied' };
        if (plugin === 'Geolocation' && method === 'getCurrentPosition' && geo) return { coords: { latitude: 48.1, longitude: 11.5, accuracy: 5 }, timestamp: Date.now() };
        if (plugin === 'Geolocation' && method === 'clearWatch') return {};
        throw Error('unsupported');
      },
    };
  }, { locale, anchors, testPro, failCancel, geo });
  const page = await context.newPage();
  const errors = []; page.on('pageerror', e => errors.push(e.message));
  await page.goto(url);
  return { context, page, errors };
}
const saved = page => page.evaluate(() => JSON.parse(localStorage.getItem('wai.v1.anchors')));
async function confirmEditor(page, locale) {
  await page.locator('.anchor-card__tap').first().click();
  await page.locator('.sheet').getByRole('button', { name: locale === 'de' ? 'Anker löschen' : 'Delete anchor', exact: true }).click();
  return page.getByRole('alertdialog');
}
try {
  for (const locale of ['de', 'en']) {
    {
      const { context, page, errors } = await setup(locale, [anchor]);
      const dialog = await confirmEditor(page, locale);
      const del = dialog.locator('.confirm__actions').getByRole('button', { name: locale === 'de' ? 'Anker löschen' : 'Delete anchor', exact: true });
      assert.equal(await del.isDisabled(), true, 'known timer requires a stop or explicit override');
      assert.equal(await dialog.getAttribute('aria-modal'), 'true');
      assert.ok(await dialog.getAttribute('aria-labelledby'));
      await dialog.locator('.confirm__head button:focus').waitFor();
      await dialog.getByRole('checkbox').focus();
      await page.keyboard.press('Space');
      assert.equal(await del.isEnabled(), true, 'checkbox can be operated with a keyboard');
      await page.keyboard.press('Space');
      assert.equal(await del.isDisabled(), true);
      await dialog.getByRole('button', { name: locale === 'de' ? 'Timer öffnen' : 'Open timer', exact: true }).click();
      await page.locator('.sheet').getByRole('button', { name: locale === 'de' ? 'Timer stoppen' : 'Stop timer', exact: true }).click();
      await page.locator('.sheet').waitFor({ state: 'detached' });
      assert.equal((await saved(page))[0].parking, undefined);
      const calls = await page.evaluate(() => window.parkingFixture.calls);
      assert.equal(calls.length, 1);
      assert.equal(calls[0].notifications.length, 2);
      const second = await confirmEditor(page, locale);
      await second.locator('.confirm__actions').getByRole('button', { name: locale === 'de' ? 'Anker löschen' : 'Delete anchor', exact: true }).click();
      assert.equal((await saved(page)).length, 0);
      assert.deepEqual(errors, []);
      await context.close();
      console.log(`✔ ${locale}: delete offers cancellation first and deletes only after a successful stop`);
    }
    {
      const collision = { ...anchor, id: 'fixture-30a8cf5', name: 'Collision', parking: undefined };
      const { context, page, errors } = await setup(locale, [anchor, collision]);
      const dialog = await confirmEditor(page, locale);
      await dialog.getByRole('button', { name: locale === 'de' ? 'Timer öffnen' : 'Open timer', exact: true }).click();
      await page.locator('.sheet').getByRole('button', { name: locale === 'de' ? 'Timer stoppen' : 'Stop timer', exact: true }).click();
      await page.getByText(locale === 'de' ? 'Zwei Anker teilen sich eine System-ID' : 'two anchors share a system ID', { exact: false }).last().waitFor();
      assert.ok((await saved(page))[0].parking);
      assert.equal((await page.evaluate(() => window.parkingFixture.calls)).length, 0);
      assert.deepEqual(errors, []);
      await context.close();
      console.log(`✔ ${locale}: collision prevents cancellation and preserves the timer`);
    }
    {
      const { context, page, errors } = await setup(locale, [anchor], true);
      const dialog = await confirmEditor(page, locale);
      await dialog.getByRole('button', { name: locale === 'de' ? 'Timer öffnen' : 'Open timer', exact: true }).click();
      await page.locator('.sheet').getByRole('button', { name: locale === 'de' ? 'Timer stoppen' : 'Stop timer', exact: true }).click();
      await page.getByText(locale === 'de' ? 'Abmeldung nicht bestätigt' : 'Cancellation not confirmed', { exact: false }).last().waitFor();
      assert.ok((await saved(page))[0].parking, 'failed cancellation must retain timer');
      await page.keyboard.press('Escape');
      const next = await confirmEditor(page, locale);
      const del = next.locator('.confirm__actions').getByRole('button', { name: locale === 'de' ? 'Anker löschen' : 'Delete anchor', exact: true });
      assert.equal(await del.isDisabled(), true);
      await next.getByRole('checkbox', { name: locale === 'de' ? 'Trotzdem löschen' : 'Delete anyway' }).check();
      await del.click();
      assert.equal((await saved(page)).length, 0);
      assert.deepEqual(errors, []);
      await context.close();
      console.log(`✔ ${locale}: cancellation failure retains timer unless explicitly overridden`);
    }
    {
      const { context, page, errors } = await setup(locale, [], false, true);
      await page.getByText(locale === 'de' ? 'Standort aktiv' : 'Location active', { exact: true }).waitFor();
      await page.getByRole('button', { name: locale === 'de' ? 'Anker setzen' : 'Drop anchor', exact: true }).click();
      const sheet = page.locator('.sheet');
      await sheet.getByRole('button', { name: locale === 'de' ? 'Park-Timer' : 'Parking timer', exact: false }).first().click();
      await page.locator('.sheet').getByRole('button', { name: locale === 'de' ? 'Timer starten' : 'Start timer', exact: true }).click();
      await page.locator('.sheet').waitFor({ state: 'detached' });
      assert.ok((await saved(page))[0].parking);
      await page.getByRole('button', { name: locale === 'de' ? 'Rückgängig' : 'Undo', exact: true }).click();
      await page.getByText(locale === 'de' ? 'Rückgängig nicht möglich' : 'Cannot undo', { exact: false }).waitFor();
      assert.ok((await saved(page))[0].parking, 'undo must not silently delete a timer added after creation');
      assert.deepEqual(errors, []);
      await context.close();
      console.log(`✔ ${locale}: undo checks the current timer rather than the creation snapshot`);
    }
    {
      const { context, page, errors } = await setup(locale, [anchor]);
      await page.locator('.tabbar').getByRole('button', { name: locale === 'de' ? 'Einstellungen' : 'Settings', exact: true }).click();
      const reset = locale === 'de' ? 'App-Daten zurücksetzen' : 'Reset app data';
      await page.getByRole('button', { name: reset, exact: true }).click();
      let dialog = page.getByRole('alertdialog');
      const confirm = dialog.locator('.confirm__actions').getByRole('button', { name: reset, exact: true });
      assert.equal(await confirm.isDisabled(), true);
      await dialog.getByRole('checkbox').check();
      await dialog.getByRole('button', { name: locale === 'de' ? 'Abbrechen' : 'Cancel', exact: true }).first().click();
      await page.getByRole('button', { name: reset, exact: true }).click();
      dialog = page.getByRole('alertdialog');
      assert.equal(await dialog.getByRole('checkbox').isChecked(), false, 'override must not persist after cancel');
      await dialog.getByRole('checkbox', { name: locale === 'de' ? 'Trotzdem zurücksetzen' : 'Reset anyway' }).check();
      await dialog.locator('.confirm__actions').getByRole('button', { name: reset, exact: true }).click();
      assert.equal((await saved(page)).length, 0);
      assert.equal((await page.evaluate(() => window.parkingFixture.calls)).length, 0, 'force reset does not pretend to cancel notifications');
      await page.reload();
      assert.equal((await saved(page)).length, 0, 'reset remains cleared after reload');
      assert.deepEqual(errors, []);
      await context.close();
      console.log(`✔ ${locale}: reset requires explicit override and discloses no automatic cancellation`);
    }
  }
} finally { await browser.close(); }
