#!/usr/bin/env node
/** Recovery is available before completing onboarding; uses only synthetic data. */
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { chromium } from 'playwright';
const url = process.argv[2] ?? 'http://127.0.0.1:5175/';
const browser = await chromium.launch({ ...(process.env.WAI_CHROMIUM ? { executablePath: process.env.WAI_CHROMIUM } : {}), args: ['--no-sandbox', '--disable-dev-shm-usage'] });
const anchor = { id: 'onboarding', name: 'Example', category: 'car', lat: 48.1, lng: 11.5, source: 'demo', createdAt: 10000, updatedAt: 10000, accuracy: 6, photos: [], voices: [], favorite: false, archived: false, trail: [] };
try {
  for (const locale of ['de-DE', 'en-US']) {
    const ctx = await browser.newContext({ locale, viewport: { width: 320, height: 568 }, acceptDownloads: true });
    await ctx.addInitScript(({ anchor }) => {
      localStorage.setItem('wai.v1.settings', '{broken');
      localStorage.setItem('wai.v1.anchors', JSON.stringify([anchor]));
    }, { anchor: { ...anchor, createdAt: -1 } });
    const page = await ctx.newPage();
    const errors = [];
    page.on('pageerror', (e) => errors.push(e.message));
    await page.goto(url);
    const de = locale === 'de-DE';
    const session = page.getByRole('button', { name: de ? 'Sitzungsstand sichern' : 'Save session data', exact: true });
    await session.waitFor();
    assert.equal(await page.locator('.tabbar').count(), 0, 'onboarding is still active');
    let count = 0;
    page.on('download', () => count++);
    await session.click();
    let dialog = page.getByRole('alertdialog');
    await dialog.getByText(de ? 'Die Daten erfüllen die Prüfregeln' : 'The data does not meet', { exact: false }).waitFor();
    await dialog.locator('.confirm__actions').getByRole('button', { name: de ? 'Abbrechen' : 'Cancel' }).click();
    assert.equal(count, 0);
    const names = [];
    for (let i = 0; i < 2; i++) {
      await session.click();
      dialog = page.getByRole('alertdialog');
      const download = page.waitForEvent('download');
      await dialog.getByRole('button', { name: de ? 'Trotzdem speichern' : 'Save anyway' }).click();
      const file = await download;
      names.push(file.suggestedFilename());
      assert.equal(JSON.parse(await readFile(await file.path(), 'utf8')).anchors[0].createdAt, -1);
    }
    assert.notEqual(names[0], names[1], 'repeated exports must not use the same filename');
    await page.getByText(de ? 'Rohdaten bei Lesefehler sichern' : 'Save raw data after a read error').click();
    const rawDownload = page.waitForEvent('download');
    await page.getByRole('button', { name: de ? 'Lesbare Rohdaten sichern' : 'Save readable raw data' }).click();
    const raw = JSON.parse(await readFile(await (await rawDownload).path(), 'utf8'));
    assert.equal(raw.entries.find((entry) => entry.key === 'settings').raw, '{broken');
    assert.equal(await page.evaluate(() => localStorage.getItem('wai.v1.settings')), '{broken');
    // The warning and its expanded details must not make onboarding or the
    // settings screen untouchable at a small viewport.
    await page.getByRole('button', { name: de ? 'Überspringen' : 'Skip', exact: true }).click();
    await page.locator('.tabbar').getByRole('button', { name: de ? 'Einstellungen' : 'Settings', exact: true }).click();
    await page.getByRole('button', { name: de ? 'Daten exportieren' : 'Export data', exact: true }).click();
    await page.getByRole('alertdialog').locator('.confirm__actions').getByRole('button', { name: de ? 'Abbrechen' : 'Cancel' }).click();
    assert.deepEqual(errors, []);
    await ctx.close();
    console.log(`✔ ${locale}: onboarding recovery, warning/cancel, exact export, distinct filenames, raw settings`);
  }
  {
    const ctx = await browser.newContext({ locale: 'de-DE', viewport: { width: 320, height: 568 }, acceptDownloads: true });
    await ctx.addInitScript(({ anchor }) => {
      localStorage.setItem('wai.v1.settings', JSON.stringify({ locale: 'de', onboardingDone: false }));
      localStorage.setItem('wai.v1.anchors', JSON.stringify([anchor]));
      const set = Storage.prototype.setItem;
      Storage.prototype.setItem = function (key, value) {
        if (key.startsWith('wai.v1.')) throw new DOMException('quota', 'QuotaExceededError');
        return set.call(this, key, value);
      };
    }, { anchor });
    const page = await ctx.newPage();
    await page.goto(url);
    const download = page.waitForEvent('download');
    await page.getByRole('button', { name: 'Sitzungsstand sichern' }).click();
    const payload = JSON.parse(await readFile(await (await download).path(), 'utf8'));
    assert.equal(payload.anchors[0].id, anchor.id);
    assert.equal(await page.getByRole('alertdialog').count(), 0);
    assert.equal(JSON.parse(await page.evaluate(() => localStorage.getItem('wai.v1.anchors')))[0].id, anchor.id);
    await ctx.close();
    console.log('✔ simulated quota: valid onboarding session can be exported directly');
  }
} finally { await browser.close(); }
