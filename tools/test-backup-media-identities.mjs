#!/usr/bin/env node
/** Browser storage and picker simulation, not an Android filesystem test. */
import assert from 'node:assert/strict';
import { chromium } from 'playwright';
const url = process.argv[2] ?? 'http://127.0.0.1:5175/';
const browser = await chromium.launch({ ...(process.env.WAI_CHROMIUM ? { executablePath: process.env.WAI_CHROMIUM } : {}), args: ['--no-sandbox', '--disable-dev-shm-usage'] });
const original = { id: 'original', name: 'Local original', category: 'other', lat: 48, lng: 11, source: 'gps', createdAt: 1, updatedAt: 1, photos: [], voices: [], favorite: false, archived: false, trail: [] };
const photo = { id: 'p', file: 'data:image/png;base64,YWJj', takenAt: 1 };
const voice = { id: 'v', file: 'data:audio/webm;base64,YWJj', durationMs: 1, recordedAt: 1, mime: 'audio/webm' };
const strings = {
  de: { settings: 'Einstellungen', choose: 'Daten importieren', invalid: 'Ungültiges oder nicht unterstütztes Backup. Es wurde nichts importiert.', confirm: 'Anker übernehmen', warning: 'Speicherproblem' },
  en: { settings: 'Settings', choose: 'Import data', invalid: 'Invalid or unsupported backup. Nothing was imported.', confirm: 'Import anchors', warning: 'Storage problem' },
};
try {
  for (const locale of ['de', 'en']) {
    const context = await browser.newContext({ viewport: { width: 412, height: 812 } });
    await context.addInitScript(({ locale, original }) => {
      if (!sessionStorage.getItem('media-fixture')) {
        localStorage.setItem('wai.v1.settings', JSON.stringify({ locale, onboardingDone: true }));
        localStorage.setItem('wai.v1.anchors', JSON.stringify([original]));
        sessionStorage.setItem('media-fixture', 'yes');
      }
    }, { locale, original });
    const page = await context.newPage(), errors = [];
    page.on('pageerror', e => errors.push(e.message));
    await page.goto(url);
    await page.locator('.tabbar').getByRole('button', { name: strings[locale].settings, exact: true }).click();
    const stored = () => page.evaluate(() => JSON.parse(localStorage.getItem('wai.v1.anchors')));
    const choose = async data => {
      const chooser = page.waitForEvent('filechooser');
      await page.getByRole('button', { name: strings[locale].choose, exact: true }).click();
      await (await chooser).setFiles({ name: 'backup.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(data)) });
    };
    const incoming = { ...original, id: 'incoming', name: 'Imported', photos: [photo], voices: [voice] };
    for (const [index, bad] of [{ ...incoming, photos: [photo, photo] }, { ...incoming, voices: [voice, voice] }].entries()) {
      const data = index === 0 ? { anchors: [bad] } : { format: 'wAI-raw-recovery', version: 1, unavailable: 0, entries: [{ key: 'anchors', raw: JSON.stringify([bad]) }] };
      await choose(data);
      await page.getByText(strings[locale].invalid, { exact: true }).waitFor({ timeout: 3500 });
      assert.equal(await page.getByRole('alertdialog').count(), 0);
      assert.deepEqual(await stored(), [original]);
      // Wait for the toast to disappear before expecting the next error.
      await page.getByText(strings[locale].invalid, { exact: true }).waitFor({ state: 'detached', timeout: 9000 });
    }
    await choose({ anchors: [incoming] });
    await page.getByRole('alertdialog').getByRole('button', { name: strings[locale].confirm, exact: true }).click();
    await page.waitForFunction(() => JSON.parse(localStorage.getItem('wai.v1.anchors')).length === 2);
    const result = await stored();
    await page.reload();
    assert.deepEqual(await stored(), result);
    await page.getByText('Local original', { exact: true }).waitFor();
    await page.getByText('Imported', { exact: true }).waitFor();
    assert.equal(await page.getByRole('alert').filter({ hasText: strings[locale].warning }).count(), 0);
    assert.deepEqual(errors, []);
    await context.close();
    console.log(`✔ ${locale}: duplicate photo/voice IDs reject the entire backup or recovery; valid media survives reload`);
  }
} finally { await browser.close(); }
