#!/usr/bin/env node
/** Export warnings in isolated browser contexts; no real user data. */
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { chromium } from 'playwright';

const url = process.argv[2] ?? 'http://127.0.0.1:5174/';
const browser = await chromium.launch({
  ...(process.env.WAI_CHROMIUM ? { executablePath: process.env.WAI_CHROMIUM } : {}),
  args: ['--no-sandbox', '--disable-dev-shm-usage'],
});
const anchor = {
  id: 'export-fixture', name: 'Test', category: 'car', lat: 48.1, lng: 11.5,
  source: 'demo', createdAt: 10000, updatedAt: 10000, accuracy: 6,
  photos: [], voices: [], favorite: false, archived: false, trail: [],
};
async function open(settings, fixture, huge = false) {
  const context = await browser.newContext({ viewport: { width: 412, height: 900 }, acceptDownloads: true });
  await context.addInitScript(({ settings, fixture, huge }) => {
    localStorage.setItem('wai.v1.settings', JSON.stringify(settings));
    localStorage.setItem('wai.v1.anchors', JSON.stringify([fixture]));
    if (huge) {
      // Simulate a large stored snapshot without relying on browser quota.
      const get = Storage.prototype.getItem;
      const set = Storage.prototype.setItem;
      const largeSettings = JSON.stringify({ ...settings, padding: 'é'.repeat(13_107_200) });
      Storage.prototype.getItem = function (key) { return key === 'wai.v1.settings' ? largeSettings : get.call(this, key); };
      Storage.prototype.setItem = function (key, value) { if (key !== 'wai.v1.settings') return set.call(this, key, value); };
    }
  }, { settings, fixture, huge });
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', (error) => errors.push(error.message));
  await page.goto(url);
  await page.locator('.tabbar').getByRole('button', { name: settings.locale === 'de' ? 'Einstellungen' : 'Settings', exact: true }).click();
  return { context, page, errors };
}

try {
  // Ordinary export remains direct and importable through the UI.
  {
    const { context, page, errors } = await open({ locale: 'de', onboardingDone: true }, anchor);
    const download = page.waitForEvent('download');
    await page.getByRole('button', { name: 'Daten exportieren' }).click();
    const bytes = await readFile(await (await download).path());
    assert.equal(JSON.parse(bytes).anchors[0].id, anchor.id);
    assert.equal(await page.getByRole('alertdialog').count(), 0);
    const chooser = page.waitForEvent('filechooser');
    await page.getByRole('button', { name: 'Daten importieren' }).click();
    await (await chooser).setFiles({ name: 'export.json', mimeType: 'application/json', buffer: bytes });
    await page.getByRole('alertdialog').getByText('Geprüfte Anker in der Datei: 1.', { exact: false }).waitFor();
    await page.keyboard.press('Escape');
    assert.deepEqual(errors, []);
    await context.close();
    console.log('✔ normal export remains direct and reaches import preview');
  }
  // A locally-readable legacy value can fail strict import validation.
  // Cancel never creates a download; explicit save preserves that exact value.
  {
    const invalid = { ...anchor, createdAt: -1 };
    const { context, page, errors } = await open({ locale: 'de', onboardingDone: true }, invalid);
    let downloads = 0;
    page.on('download', () => downloads++);
    await page.getByRole('button', { name: 'Daten exportieren' }).click();
    const warning = page.getByRole('alertdialog');
    await warning.getByText('Die Daten erfüllen die Prüfregeln', { exact: false }).waitFor();
    await warning.locator('.confirm__actions').getByRole('button', { name: 'Abbrechen', exact: true }).click();
    assert.equal(downloads, 0);
    assert.equal(JSON.parse(await page.evaluate(() => localStorage.getItem('wai.v1.anchors')))[0].createdAt, -1);
    await page.getByRole('button', { name: 'Daten exportieren' }).click();
    const download = page.waitForEvent('download');
    await warning.getByRole('button', { name: 'Trotzdem speichern' }).click();
    const bytes = await readFile(await (await download).path());
    assert.equal(JSON.parse(bytes).anchors[0].createdAt, -1);
    const chooser = page.waitForEvent('filechooser');
    await page.getByRole('button', { name: 'Daten importieren' }).click();
    await (await chooser).setFiles({ name: 'invalid.json', mimeType: 'application/json', buffer: bytes });
    await page.getByText('Ungültiges oder nicht unterstütztes Backup.', { exact: false }).waitFor();
    assert.deepEqual(errors, []);
    await context.close();
    console.log('✔ invalid export: warns, cancellation saves nothing, explicit export keeps data');
  }
  // Includes multibyte text to catch the string-length versus byte-size bug.
  {
    const { context, page, errors } = await open({ locale: 'en', onboardingDone: true }, anchor, true);
    await page.getByRole('button', { name: 'Export data' }).click();
    const warning = page.getByRole('alertdialog');
    await warning.getByText('This file exceeds the 25 MiB import limit.', { exact: false }).waitFor();
    const download = page.waitForEvent('download', { timeout: 30000 });
    await warning.getByRole('button', { name: 'Save anyway' }).click();
    const bytes = await readFile(await (await download).path());
    assert.ok(bytes.length > 25 * 1024 * 1024);
    const payload = JSON.parse(bytes);
    assert.equal(payload.settings.padding.length, 13_107_200);
    assert.equal(payload.anchors[0].id, anchor.id);
    const chooser = page.waitForEvent('filechooser');
    await page.getByRole('button', { name: 'Import data' }).click();
    await (await chooser).setFiles({ name: 'large.json', mimeType: 'application/json', buffer: bytes });
    await page.getByText('The file is larger than 25 MiB and was not imported.', { exact: true }).waitFor();
    assert.deepEqual(errors, []);
    await context.close();
    console.log('✔ oversized UTF-8 export: English warning, explicit save, importer rejects unchanged file');
  }
} finally {
  await browser.close();
}
