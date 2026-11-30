#!/usr/bin/env node
/** Synthetic browser storage; does not delete native files or OS notifications. */
import assert from 'node:assert/strict';
import { chromium } from 'playwright';
import { installTestIssuer, testPro } from './license-test-fixture.mjs';
const url = process.argv[2] ?? 'http://127.0.0.1:5175/';
const browser = await chromium.launch({ ...(process.env.WAI_CHROMIUM ? { executablePath: process.env.WAI_CHROMIUM } : {}), args: ['--no-sandbox', '--disable-dev-shm-usage'] });
const anchor = { id: 'reset-target', name: 'Reset target', category: 'other', lat: 48.1, lng: 11.5, source: 'gps', createdAt: 10000, updatedAt: 10000, photos: [], voices: [], favorite: false, archived: false };
async function fixture(locale, fail = false) {
  const context = await browser.newContext({ locale: locale === 'de' ? 'de-DE' : 'en-US', viewport: { width: 375, height: 812 } });
  await installTestIssuer(context);
  await context.addInitScript(({ locale, fail, anchor, testPro }) => {
    if (!sessionStorage.getItem('reset-fixture')) {
      sessionStorage.setItem('reset-fixture', 'yes');
      localStorage.setItem('wai.v1.settings', JSON.stringify({ locale, units: 'imperial', theme: 'night', onboardingDone: true, proximityFeedback: false, hapticsOnly: false, voiceGuidance: true }));
      localStorage.setItem('wai.v1.anchors', JSON.stringify([anchor]));
      localStorage.setItem('wai.v1.license', JSON.stringify(testPro));
      localStorage.setItem('wai.v1.purchaseConsentAt', '12345');
      localStorage.setItem('unrelated-key', 'preserve');
    }
    window.resetFixture = { fail };
    const remove = Storage.prototype.removeItem;
    Storage.prototype.removeItem = function(key) {
      if (this === localStorage && key === 'wai.v1.license' && window.resetFixture.fail) throw new DOMException('failed', 'SecurityError');
      return remove.call(this, key);
    };
  }, { locale, fail, anchor, testPro });
  const page = await context.newPage();
  const errors = []; page.on('pageerror', e => errors.push(e.message));
  await page.goto(url);
  return { context, page, errors };
}
async function openReset(page, locale) {
  await page.locator('.tabbar').getByRole('button', { name: locale === 'de' ? 'Einstellungen' : 'Settings', exact: true }).click();
  const reset = locale === 'de' ? 'App-Daten zurücksetzen' : 'Reset app data';
  await page.getByRole('button', { name: reset, exact: true }).click();
  const dialog = page.getByRole('alertdialog');
  await dialog.getByText(locale === 'de' ? 'Systemberechtigungen bleiben unverändert' : 'System permissions remain unchanged', { exact: false }).waitFor();
  await dialog.locator('.confirm__actions').getByRole('button', { name: reset, exact: true }).click();
}
try {
  for (const locale of ['de', 'en']) {
    {
      const { context, page, errors } = await fixture(locale);
      assert.equal(await page.locator('html').getAttribute('data-theme'), 'night');
      await openReset(page, locale);
      await page.getByText(locale === 'de' ? 'Willkommen bei wAI' : 'Welcome to wAI', { exact: true }).waitFor({ timeout: 5000 });
      assert.equal(await page.locator('html').getAttribute('data-theme'), 'system');
      const stored = await page.evaluate(() => ({ settings: JSON.parse(localStorage.getItem('wai.v1.settings')), anchors: JSON.parse(localStorage.getItem('wai.v1.anchors')), license: JSON.parse(localStorage.getItem('wai.v1.license')), consent: localStorage.getItem('wai.v1.purchaseConsentAt'), unrelated: localStorage.getItem('unrelated-key') }));
      assert.equal(stored.settings.locale, 'auto');
      assert.equal(stored.settings.onboardingDone, false);
      assert.equal(stored.settings.units, 'metric');
      assert.equal(stored.settings.voiceGuidance, false);
      assert.deepEqual(stored.anchors, []);
      assert.deepEqual(stored.license, { plan: 'free' });
      assert.equal(stored.consent, null);
      assert.equal(stored.unrelated, 'preserve');
      await page.reload();
      await page.getByText(locale === 'de' ? 'Willkommen bei wAI' : 'Welcome to wAI', { exact: true }).waitFor();
      await page.getByRole('button', { name: locale === 'de' ? 'Überspringen' : 'Skip', exact: true }).click();
      await page.locator('.anchor-card__tap').waitFor({ state: 'detached' });
      assert.deepEqual(errors, []);
      await context.close();
      console.log(`✔ ${locale}: successful reset updates live defaults and survives reload`);
    }
    {
      const { context, page, errors } = await fixture(locale);
      await page.locator('button.anchor-card__distance').first().click();
      await page.getByText('Reset target', { exact: true }).first().waitFor();
      await openReset(page, locale);
      await page.getByRole('button', { name: locale === 'de' ? 'Überspringen' : 'Skip', exact: true }).click();
      await page.locator('.tabbar').getByRole('button', { name: locale === 'de' ? 'Finden' : 'Find', exact: true }).click();
      await page.getByText(locale === 'de' ? 'Wähle einen Anker' : 'Choose an anchor', { exact: true }).first().waitFor();
      assert.equal(await page.getByText('Reset target', { exact: true }).count(), 0, 'deleted destination must not remain in UI state');
      assert.deepEqual(errors, []);
      await context.close();
      console.log(`✔ ${locale}: reset discards an in-memory selected destination`);
    }
    {
      const { context, page, errors } = await fixture(locale, true);
      await openReset(page, locale);
      await page.getByRole('alert').getByText(locale === 'de' ? 'Zurücksetzen unvollständig' : 'Reset incomplete', { exact: false }).waitFor({ timeout: 5000 });
      assert.equal(await page.locator('html').getAttribute('data-theme'), 'night', 'failed reset keeps live state for recovery');
      assert.equal(await page.evaluate(() => localStorage.getItem('wai.v1.anchors')), null, 'fixture demonstrates a partial deletion');
      assert.ok(await page.evaluate(() => localStorage.getItem('wai.v1.license')), 'failed entry remains');
      await page.locator('.tabbar').getByRole('button').first().click();
      await page.getByText('Reset target', { exact: true }).first().waitFor();
      await page.evaluate(() => { window.resetFixture.fail = false; });
      await page.getByRole('button', { name: locale === 'de' ? 'Speichern erneut versuchen' : 'Retry saving' }).click();
      assert.equal(JSON.parse(await page.evaluate(() => localStorage.getItem('wai.v1.anchors')))[0].name, 'Reset target');
      await page.getByRole('alert').getByText(locale === 'de' ? 'Zurücksetzen unvollständig' : 'Reset incomplete', { exact: false }).waitFor();
      await openReset(page, locale);
      await page.getByText(locale === 'de' ? 'Willkommen bei wAI' : 'Welcome to wAI', { exact: true }).waitFor();
      assert.equal(await page.getByText(locale === 'de' ? 'Zurücksetzen unvollständig' : 'Reset incomplete', { exact: false }).count(), 0);
      assert.deepEqual(errors, []);
      await context.close();
      console.log(`✔ ${locale}: partial storage failure is disclosed and session data stays available`);
    }
  }
} finally { await browser.close(); }
