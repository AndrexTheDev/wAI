#!/usr/bin/env node
/** Optional browser integration checks; run against a running app dev server.
 * WAI_CHROMIUM=/path/to/chromium node tools/test-browser-safety.mjs [url]
 * Uses isolated browser contexts and synthetic data, never a user's profile.
 */
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { chromium } from 'playwright';

const url = process.argv[2] ?? 'http://127.0.0.1:5174/';
const browser = await chromium.launch({
  ...(process.env.WAI_CHROMIUM ? { executablePath: process.env.WAI_CHROMIUM } : {}),
  args: ['--no-sandbox', '--disable-dev-shm-usage'],
});
const settings = { locale: 'de', onboardingDone: true };
const anchor = {
  id: 'test-old', name: 'Testanker', category: 'car', lat: 48.1, lng: 11.5,
  source: 'demo', createdAt: 10000, updatedAt: 10000, accuracy: 6,
  photos: [], voices: [], favorite: false, archived: false, trail: [],
};

async function context() {
  return browser.newContext({ viewport: { width: 412, height: 732 }, acceptDownloads: true });
}

try {
  // A corrupted persisted value remains untouched and can be exported as raw,
  // non-importable recovery data. No real user data is used or printed.
  {
    const ctx = await context();
    await ctx.addInitScript(({ settings }) => {
      localStorage.setItem('wai.v1.settings', JSON.stringify(settings));
      localStorage.setItem('wai.v1.anchors', '[null]');
    }, { settings });
    const page = await ctx.newPage();
    await page.goto(url);
    await page.getByRole('alert').filter({ hasText: 'Speicherproblem' }).waitFor();
    // The transient warning must expire under React StrictMode; the banner remains.
    await page.waitForSelector('.toast-item', { state: 'detached', timeout: 8000 });
    assert.equal(await page.getByRole('alert').filter({ hasText: 'Speicherproblem' }).count(), 1);
    await page.getByText('Rohdaten bei Lesefehler sichern').click();
    const downloadPromise = page.waitForEvent('download');
    await page.getByRole('button', { name: 'Lesbare Rohdaten sichern' }).click();
    const download = await downloadPromise;
    const exported = JSON.parse(await readFile(await download.path(), 'utf8'));
    assert.equal(exported.format, 'wAI-raw-recovery');
    assert.equal(exported.entries.find((e) => e.key === 'anchors')?.raw, '[null]');
    assert.equal(await page.evaluate(() => localStorage.getItem('wai.v1.anchors')), '[null]');
    await page.getByRole('button', { name: 'Speichern erneut versuchen' }).click();
    await page.getByRole('alert').filter({ hasText: 'Speicherproblem' }).waitFor();
    assert.equal(await page.evaluate(() => localStorage.getItem('wai.v1.anchors')), '[null]');
    await ctx.close();
    console.log('✔ corrupt storage: visible warning, raw download, no overwrite/unlock');
  }

  // A full store remains readable; after the simulated quota is lifted retry
  // saves the current state and removes the warning.
  {
    const ctx = await context();
    await ctx.addInitScript(({ settings, anchor }) => {
      localStorage.setItem('wai.v1.settings', JSON.stringify(settings));
      localStorage.setItem('wai.v1.anchors', JSON.stringify([anchor]));
      window.__waiQuota = true;
      const original = Storage.prototype.setItem;
      Storage.prototype.setItem = function (key, value) {
        if (window.__waiQuota && key.startsWith('wai.v1.')) throw new DOMException('quota', 'QuotaExceededError');
        return original.call(this, key, value);
      };
    }, { settings, anchor });
    const page = await ctx.newPage();
    await page.goto(url);
    await page.getByRole('alert').filter({ hasText: 'Speicherproblem' }).waitFor();
    await page.getByText('Testanker', { exact: true }).first().waitFor();
    assert.equal(JSON.parse(await page.evaluate(() => localStorage.getItem('wai.v1.anchors')))[0].id, anchor.id);
    await page.evaluate(() => { window.__waiQuota = false; });
    await page.getByRole('button', { name: 'Speichern erneut versuchen' }).click();
    await page.getByRole('alert').filter({ hasText: 'Speicherproblem' }).waitFor({ state: 'detached' });
    assert.equal(JSON.parse(await page.evaluate(() => localStorage.getItem('wai.v1.anchors')))[0].id, anchor.id);
    await ctx.close();
    console.log('✔ quota: old data readable, warning shown, retry succeeds');
  }

  // The file picker rejects a malformed backup without changing anchors, then
  // accepts a valid anchor-only backup and persists it.
  {
    const ctx = await context();
    await ctx.addInitScript(({ settings, anchor }) => {
      localStorage.setItem('wai.v1.settings', JSON.stringify(settings));
      localStorage.setItem('wai.v1.anchors', JSON.stringify([anchor]));
    }, { settings, anchor });
    const page = await ctx.newPage();
    await page.goto(url);
    await page.getByRole('button', { name: 'Einstellungen', exact: true }).click();
    const importFile = async (body) => {
      const chooserPromise = page.waitForEvent('filechooser');
      await page.getByRole('button', { name: 'Daten importieren' }).click();
      const chooser = await chooserPromise;
      await chooser.setFiles({ name: 'backup.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(body)) });
    };
    await importFile({ anchors: [{ ...anchor, id: 'bad', lat: 'invalid' }] });
    await page.getByText('Ungültiges oder nicht unterstütztes Backup.', { exact: false }).waitFor();
    assert.equal(JSON.parse(await page.evaluate(() => localStorage.getItem('wai.v1.anchors'))).length, 1);
    const valid = { anchors: [{ ...anchor, id: 'test-new', lat: 49, createdAt: 20000, updatedAt: 20000 }] };
    await importFile(valid);
    let dialog = page.getByRole('alertdialog');
    await dialog.getByText('Geprüfte Anker in der Datei: 1.', { exact: false }).waitFor();
    await dialog.locator('.confirm__actions').getByRole('button', { name: 'Abbrechen' }).click();
    assert.equal(JSON.parse(await page.evaluate(() => localStorage.getItem('wai.v1.anchors'))).length, 1);
    await importFile(valid);
    const keyboardDialog = page.getByRole('alertdialog');
    await keyboardDialog.waitFor();
    const confirmButton = keyboardDialog.getByRole('button', { name: 'Anker übernehmen' });
    await page.waitForTimeout(100); // allow the dialog's initial cancel-first focus
    await confirmButton.focus();
    await page.waitForTimeout(750); // demo sensors cause multiple parent re-renders
    assert.equal(await confirmButton.evaluate((el) => document.activeElement === el), true, 'focus must not reset during sensor updates');
    await page.keyboard.press('Tab');
    assert.equal(await keyboardDialog.locator('.confirm__head button').evaluate((el) => document.activeElement === el), true);
    await page.keyboard.press('Shift+Tab');
    assert.equal(await confirmButton.evaluate((el) => document.activeElement === el), true);
    await page.keyboard.press('Escape');
    await keyboardDialog.waitFor({ state: 'detached' });
    assert.equal(JSON.parse(await page.evaluate(() => localStorage.getItem('wai.v1.anchors'))).length, 1);
    await importFile(valid);
    dialog = page.getByRole('alertdialog');
    await dialog.getByRole('button', { name: 'Anker übernehmen' }).click();
    await page.getByText('Für diese Sitzung – neue Anker: 1, bereits vorhanden: 0.', { exact: false }).waitFor();
    await page.waitForFunction(() => JSON.parse(localStorage.getItem('wai.v1.anchors') ?? '[]').length === 2);
    await ctx.close();
    console.log('✔ backup picker: invalid file rejected, valid file persisted');
  }

  // Recover validated anchors from a raw snapshot after a simulated transient
  // read failure. The blocked original remains untouched; a separate regular
  // backup can be downloaded for the current session.
  {
    const ctx = await context();
    const original = [{ ...anchor, id: 'recover-one', photos: [{ id: 'photo', file: 'file:///private/photo.jpg', takenAt: 10000 }] }];
    await ctx.addInitScript(({ settings, original }) => {
      localStorage.setItem('wai.v1.settings', JSON.stringify(settings));
      localStorage.setItem('wai.v1.anchors', JSON.stringify(original));
      window.__waiFailRead = true;
      const get = Storage.prototype.getItem;
      Storage.prototype.getItem = function (key) {
        if (window.__waiFailRead && key === 'wai.v1.anchors') throw new DOMException('unavailable');
        return get.call(this, key);
      };
    }, { settings, original });
    const page = await ctx.newPage();
    await page.setViewportSize({ width: 320, height: 568 });
    await page.goto(url);
    await page.getByRole('alert').filter({ hasText: 'Speicherproblem' }).waitFor();
    await page.waitForSelector('.toast-item', { state: 'detached', timeout: 8000 });
    await page.evaluate(() => { window.__waiFailRead = false; });
    await page.getByText('Rohdaten bei Lesefehler sichern').click();
    const rawDownloadPromise = page.waitForEvent('download');
    await page.getByRole('button', { name: 'Lesbare Rohdaten sichern' }).click();
    const rawDownload = await rawDownloadPromise;
    const rawBytes = await readFile(await rawDownload.path());
    await page.locator('.tabbar').getByRole('button', { name: 'Einstellungen', exact: true }).click();
    const chooserPromise = page.waitForEvent('filechooser');
    await page.getByRole('button', { name: 'Daten importieren' }).click();
    await (await chooserPromise).setFiles({ name: 'recovery.json', mimeType: 'application/json', buffer: rawBytes });
    const dialog = page.getByRole('alertdialog');
    await dialog.getByText('Rohdatensicherung:', { exact: false }).waitFor();
    await dialog.getByText('Der Speicher meldet ein Problem.', { exact: false }).waitFor();
    await dialog.getByText('Nicht übernommene native Foto- oder Audio-Dateiverweise: 1.', { exact: false }).waitFor({ state: 'attached' });
    const geometry = await dialog.evaluate((el) => {
      const body = el.querySelector('.confirm__body');
      const action = el.querySelector('.confirm__actions').getBoundingClientRect();
      return { scrollable: body.scrollHeight > body.clientHeight, top: action.top, bottom: action.bottom, viewport: window.innerHeight };
    });
    assert.equal(geometry.scrollable, true);
    assert.ok(geometry.top >= 0 && geometry.bottom <= geometry.viewport, 'import actions must remain in the viewport');
    await dialog.getByRole('button', { name: 'Anker übernehmen' }).click();
    assert.deepEqual(JSON.parse(await page.evaluate(() => localStorage.getItem('wai.v1.anchors'))), original);
    await page.getByRole('alert').filter({ hasText: 'Speicherproblem' }).waitFor();
    const backupPromise = page.waitForEvent('download');
    await page.getByRole('button', { name: 'Daten exportieren' }).click();
    const backup = JSON.parse(await readFile(await (await backupPromise).path(), 'utf8'));
    assert.equal(backup.anchors[0].id, 'recover-one');
    assert.equal(backup.anchors[0].photos.length, 0);
    assert.deepEqual(JSON.parse(await page.evaluate(() => localStorage.getItem('wai.v1.anchors'))), original);
    await ctx.close();

    // Import the same snapshot in a clean context and reload to demonstrate
    // persistence when the target store is healthy (synthetic browser data).
    const clean = await context();
    await clean.addInitScript(({ settings }) => {
      if (localStorage.getItem('wai.v1.settings') === null) localStorage.setItem('wai.v1.settings', JSON.stringify(settings));
      if (localStorage.getItem('wai.v1.anchors') === null) localStorage.setItem('wai.v1.anchors', '[]');
    }, { settings });
    const fresh = await clean.newPage();
    await fresh.goto(url);
    await fresh.locator('.tabbar').getByRole('button', { name: 'Einstellungen', exact: true }).click();
    const freshChooser = fresh.waitForEvent('filechooser');
    await fresh.getByRole('button', { name: 'Daten importieren' }).click();
    await (await freshChooser).setFiles({ name: 'recovery.json', mimeType: 'application/json', buffer: rawBytes });
    const freshDialog = fresh.getByRole('alertdialog');
    await freshDialog.getByText('Rohdatensicherung:', { exact: false }).waitFor();
    assert.equal(await freshDialog.getByText('Der Speicher meldet ein Problem.', { exact: false }).count(), 0);
    await freshDialog.getByRole('button', { name: 'Anker übernehmen' }).click();
    await fresh.waitForFunction(() => JSON.parse(localStorage.getItem('wai.v1.anchors') ?? '[]').length === 1);
    await fresh.reload();
    await fresh.getByText('Testanker', { exact: true }).first().waitFor();
    assert.equal(JSON.parse(await fresh.evaluate(() => localStorage.getItem('wai.v1.anchors')))[0].id, 'recover-one');
    await clean.close();
    console.log('✔ recovery: session import preserves blocked original; clean-store import persists across reload');
  }

  // No compass is not replaced by an invented forward-pointing needle.
  {
    const ctx = await context();
    await ctx.addInitScript(({ settings, anchor }) => {
      localStorage.setItem('wai.v1.settings', JSON.stringify(settings));
      localStorage.setItem('wai.v1.anchors', JSON.stringify([anchor]));
      window.__waiPauseHeading = true;
      const interval = window.setInterval.bind(window);
      window.setInterval = (callback, ms, ...args) => ms === 120
        ? interval(() => { if (!window.__waiPauseHeading && typeof callback === 'function') callback(...args); }, ms)
        : interval(callback, ms, ...args);
    }, { settings, anchor });
    const page = await ctx.newPage();
    await page.goto(url);
    await page.getByText('Standort aktiv', { exact: true }).waitFor();
    await page.locator('.tabbar').getByRole('button', { name: 'Finden', exact: true }).click();
    await page.getByText('Keine verlässliche Kompassrichtung verfügbar.', { exact: false }).waitFor();
    assert.equal(await page.locator('.guide__needle').count(), 0);
    await page.evaluate(() => { window.__waiPauseHeading = false; });
    await page.locator('.guide__needle').waitFor();
    assert.equal(await page.getByText('Keine verlässliche Kompassrichtung verfügbar.', { exact: false }).count(), 0);
    await ctx.close();
    console.log('✔ simulated compass: no needle without heading, needle returns when heading resumes');
  }

  // Simulate a stopped demo GPS watch and time passing. This tests the app's
  // timer/guard integration, not physical GPS or hardware lifecycle.
  {
    const ctx = await context();
    await ctx.addInitScript(({ settings, anchor }) => {
      localStorage.setItem('wai.v1.settings', JSON.stringify(settings));
      localStorage.setItem('wai.v1.anchors', JSON.stringify([anchor]));
      const originalNow = Date.now;
      window.__waiOffset = 0;
      Date.now = () => originalNow() + window.__waiOffset;
      window.__waiPauseGps = true;
      const interval = window.setInterval.bind(window);
      window.setInterval = (callback, ms, ...args) => ms === 1600
        ? interval(() => { if (!window.__waiPauseGps && typeof callback === 'function') callback(...args); }, ms)
        : interval(callback, ms, ...args);
    }, { settings, anchor });
    const page = await ctx.newPage();
    await page.goto(url);
    await page.getByText('Standort aktiv', { exact: true }).waitFor();
    await page.evaluate(() => { window.__waiOffset = 9000; });
    await page.getByText('Kein aktueller Standort', { exact: true }).first().waitFor();
    await page.locator('.tabbar').getByRole('button', { name: 'Finden', exact: true }).click();
    await page.getByText('Noch keine Position', { exact: true }).waitFor();
    assert.equal(await page.locator('.guide__needle').count(), 0);
    await page.locator('.tabbar').getByRole('button').first().click();
    await page.getByRole('button', { name: 'Anker setzen', exact: true }).click();
    assert.equal(JSON.parse(await page.evaluate(() => localStorage.getItem('wai.v1.anchors'))).length, 1);
    await page.evaluate(() => { window.__waiPauseGps = false; });
    await page.locator('.tabbar').getByRole('button').first().click();
    await page.getByText('Standort aktiv', { exact: true }).waitFor();
    await ctx.close();
    console.log('✔ simulated GPS: stale fix disappears, cannot create anchor, fresh fix recovers');
  }
} finally {
  await browser.close();
}
