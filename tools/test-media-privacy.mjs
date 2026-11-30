#!/usr/bin/env node
/** UI/metadata tests only: file: URIs are synthetic, no native files touched. */
import assert from 'node:assert/strict';
import { chromium } from 'playwright';
import { installTestIssuer, testPro } from './license-test-fixture.mjs';
const url = process.argv[2] ?? 'http://127.0.0.1:5175/';
const browser = await chromium.launch({ ...(process.env.WAI_CHROMIUM ? { executablePath: process.env.WAI_CHROMIUM } : {}), args: ['--no-sandbox', '--disable-dev-shm-usage'] });
const anchor = { id: 'media-test', name: 'Medientest', category: 'car', lat: 48.1, lng: 11.5, source: 'demo', createdAt: 10000, updatedAt: 10000, accuracy: 6, photos: [{ id: 'photo', file: 'file:///synthetic/photos/one.jpg', takenAt: 10000 }], voices: [{ id: 'voice', file: 'file:///synthetic/voice/one.webm', recordedAt: 10000, durationMs: 5000, mime: 'audio/webm' }], favorite: false, archived: false, trail: [] };
try {
  for (const locale of ['de', 'en']) {
    const context = await browser.newContext({ locale: locale === 'de' ? 'de-DE' : 'en-US', viewport: { width: 320, height: 568 } });
    await installTestIssuer(context);
    await context.addInitScript(({ anchor, locale, testPro }) => {
      localStorage.setItem('wai.v1.settings', JSON.stringify({ locale, onboardingDone: true }));
      localStorage.setItem('wai.v1.anchors', JSON.stringify([anchor]));
      localStorage.setItem('wai.v1.license', JSON.stringify(testPro));
    }, { anchor, locale, testPro });
    const page = await context.newPage();
    const errors = [];
    page.on('pageerror', (error) => errors.push(error.message));
    await page.goto(url);
    await page.locator('.anchor-card__tap').first().click();
    const sheet = page.locator('.sheet');
    await sheet.getByText(locale === 'de' ? 'Native Foto- und Audiodateien' : 'Native photo and audio files', { exact: false }).waitFor();
    await sheet.getByRole('button', { name: locale === 'de' ? 'Foto vom Anker entfernen' : 'Remove photo from anchor' }).click();
    await sheet.getByRole('button', { name: locale === 'de' ? 'Foto vom Anker entfernen' : 'Remove photo from anchor' }).waitFor({ state: 'detached' });
    await sheet.getByRole('button', { name: locale === 'de' ? 'Sprachnotiz vom Anker entfernen' : 'Remove voice note from anchor' }).click();
    await sheet.getByRole('button', { name: locale === 'de' ? 'Sprachnotiz vom Anker entfernen' : 'Remove voice note from anchor' }).waitFor({ state: 'detached' });
    const saved = JSON.parse(await page.evaluate(() => localStorage.getItem('wai.v1.anchors')));
    assert.deepEqual(saved[0].photos, []);
    assert.deepEqual(saved[0].voices, []);
    await sheet.getByRole('button', { name: locale === 'de' ? 'Anker löschen' : 'Delete anchor', exact: true }).click();
    const dialog = page.getByRole('alertdialog');
    await dialog.getByText(locale === 'de' ? 'Native Foto- und Audiodateien' : 'Native photo and audio files', { exact: false }).waitFor();
    await dialog.locator('.confirm__actions').getByRole('button', { name: locale === 'de' ? 'Abbrechen' : 'Cancel' }).click();
    await page.keyboard.press('Escape');
    await page.locator('.tabbar').getByRole('button', { name: locale === 'de' ? 'Einstellungen' : 'Settings', exact: true }).click();
    await page.getByText(locale === 'de' ? /Webspeicher ca\..*ohne native Dateien/ : /web storage approx\..*excluding native files/i).first().waitFor();
    const reset = locale === 'de' ? 'App-Daten zurücksetzen' : 'Reset app data';
    await page.getByRole('button', { name: reset, exact: true }).click();
    const resetDialog = page.getByRole('alertdialog');
    await resetDialog.getByText(locale === 'de' ? 'werden nicht gelöscht' : 'are not deleted', { exact: false }).waitFor();
    await resetDialog.locator('.confirm__actions').getByRole('button', { name: locale === 'de' ? 'Abbrechen' : 'Cancel' }).click();
    assert.equal(JSON.parse(await page.evaluate(() => localStorage.getItem('wai.v1.anchors'))).length, 1);
    assert.deepEqual(errors, []);
    await context.close();
    console.log(`✔ ${locale}: media references removed live; delete/reset dialogs disclose native-file and export limits`);
  }
} finally { await browser.close(); }
