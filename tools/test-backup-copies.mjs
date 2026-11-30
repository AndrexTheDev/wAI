#!/usr/bin/env node
/** File-picker and local-storage simulation, no Android storage/notifications. */
import assert from 'node:assert/strict';
import { chromium } from 'playwright';
const url = process.argv[2] ?? 'http://127.0.0.1:5175/';
const browser = await chromium.launch({ ...(process.env.WAI_CHROMIUM ? { executablePath: process.env.WAI_CHROMIUM } : {}), args: ['--no-sandbox', '--disable-dev-shm-usage'] });
const original = { id: 'original', name: 'Car', category: 'car', lat: 48.1, lng: 11.5, source: 'gps', createdAt: 10000, updatedAt: 10000, accuracy: 3, note: 'Local note', photos: [], voices: [], favorite: false, archived: false, trail: [] };
const backupVersion = { ...original, note: 'Backup-only note', updatedAt: 20000, trail: [{ lat: 48.1, lng: 11.5, t: 1000, accuracy: 2 }, { lat: 48.2, lng: 11.5, t: 2000, accuracy: 3, breakBefore: true }], photos: [{ id: 'local', file: 'file:///private/photo.jpg', takenAt: 3 }], parking: { startedAt: 1000, limitMinutes: 60, remindAt: 100000, reminderState: 'scheduled' } };
const newAnchor = { ...original, id: 'different', name: 'Other', lat: 49, note: 'New note' };
const text = {
  de: { settings: 'Einstellungen', import: 'Daten importieren', title: 'Import prüfen', action: 'Anker übernehmen', checkbox: 'Vorhandene IDs als zusätzliche Kopien importieren', cancel: 'Abbrechen', conflict: 'Eine Anker-ID gehört bereits zu einem anderen Anker.', copyCounts: 'Für diese Sitzung angefragt – neue Anker: 1, zusätzliche Kopien: 1.', changed: 'Bestehende Anker bleiben unverändert', warning: 'Beim Import werden keine Erinnerungen eingerichtet' },
  en: { settings: 'Settings', import: 'Import data', title: 'Review import', action: 'Import anchors', checkbox: 'Import existing IDs as additional copies', cancel: 'Cancel', conflict: 'An anchor ID already belongs to a different anchor.', copyCounts: 'Requested for this session – new anchors: 1, additional copies: 1.', changed: 'Existing anchors remain unchanged', warning: 'Import does not schedule reminders' },
};
async function setup(locale) {
  const context = await browser.newContext({ viewport: { width: 412, height: 812 }, acceptDownloads: true });
  await context.addInitScript(({ locale, original }) => {
    if (!sessionStorage.getItem('copy-fixture')) {
      localStorage.setItem('wai.v1.settings', JSON.stringify({ locale, onboardingDone: true }));
      localStorage.setItem('wai.v1.anchors', JSON.stringify([original]));
      sessionStorage.setItem('copy-fixture', 'yes');
    }
  }, { locale, original });
  const page = await context.newPage(), errors = [];
  page.on('pageerror', e => errors.push(e.message));
  await page.goto(url);
  await page.locator('.tabbar').getByRole('button', { name: text[locale].settings, exact: true }).click();
  const select = async data => {
    const chooser = page.waitForEvent('filechooser');
    await page.getByRole('button', { name: text[locale].import, exact: true }).click();
    await (await chooser).setFiles({ name: 'backup.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(data)) });
    const dialog = page.getByRole('alertdialog');
    await dialog.getByText(text[locale].title, { exact: true }).waitFor();
    return dialog;
  };
  const stored = async () => JSON.parse(await page.evaluate(() => localStorage.getItem('wai.v1.anchors')));
  return { context, page, errors, select, stored };
}
try {
  for (const locale of ['de', 'en']) {
    {
      const { context, page, errors, select, stored } = await setup(locale);
      const data = { app: 'wAI', format: 1, anchors: [backupVersion, newAnchor] };
      let dialog = await select(data);
      const checkbox = dialog.getByRole('checkbox', { name: text[locale].checkbox, exact: true });
      await checkbox.waitFor({ timeout: 3000 });
      assert.equal(await checkbox.isChecked(), false, 'copies are opt-in');
      await checkbox.check();
      await dialog.getByText(text[locale].changed, { exact: false }).waitFor();
      await dialog.getByText(text[locale].warning, { exact: false }).waitFor();
      await dialog.locator('.confirm__actions').getByRole('button', { name: text[locale].cancel, exact: true }).click();
      assert.deepEqual(await stored(), [original]);
      dialog = await select(data);
      assert.equal(await dialog.getByRole('checkbox', { name: text[locale].checkbox, exact: true }).isChecked(), false, 'choice is reset after cancellation');
      await dialog.getByRole('checkbox', { name: text[locale].checkbox, exact: true }).check();
      await dialog.getByRole('button', { name: text[locale].action, exact: true }).click();
      await page.getByText(text[locale].copyCounts, { exact: false }).waitFor();
      await page.waitForTimeout(100);
      const result = await stored();
      assert.equal(result.length, 3); assert.deepEqual(result.find(a => a.id === original.id), original);
      const copy = result.find(a => a.note === 'Backup-only note');
      assert.ok(copy && copy.id !== original.id && copy.id !== newAnchor.id);
      assert.deepEqual(copy.trail, backupVersion.trail);
      assert.deepEqual(copy.photos, []);
      assert.equal(copy.parking.reminderState, 'idle', 'a copied reminder is not claimed to be scheduled');
      assert.equal(result.find(a => a.id === newAnchor.id).note, 'New note');
      await page.reload(); assert.deepEqual(await stored(), result);
      await page.locator('.tabbar').getByRole('button', { name: text[locale].settings, exact: true }).click();
      dialog = await select(data);
      await dialog.getByRole('checkbox', { name: text[locale].checkbox, exact: true }).check();
      await dialog.getByRole('button', { name: text[locale].action, exact: true }).click();
      await page.waitForFunction(() => JSON.parse(localStorage.getItem('wai.v1.anchors')).length === 5);
      const repeated = await stored();
      assert.equal(new Set(repeated.map(a => a.id)).size, 5, 'repeated opt-in import creates fresh independent copies');
      assert.deepEqual(repeated.find(a => a.id === original.id), original);
      assert.deepEqual(errors, []); await context.close();
      console.log(`✔ ${locale}: opt-in copies preserve distinct versions, trail and originals across reload`);
    }
    {
      const { context, page, errors, select, stored } = await setup(locale);
      const conflict = { ...backupVersion, lat: 40 };
      const dialog = await select({ anchors: [conflict] });
      await dialog.getByText(text[locale].conflict, { exact: false }).waitFor();
      const action = dialog.getByRole('button', { name: text[locale].action, exact: true });
      assert.equal(await action.isDisabled(), true);
      const checkbox = dialog.getByRole('checkbox', { name: text[locale].checkbox, exact: true });
      await checkbox.check(); assert.equal(await action.isDisabled(), false);
      await checkbox.uncheck(); assert.equal(await action.isDisabled(), true);
      await checkbox.check(); await action.click();
      await page.waitForTimeout(150);
      const result = await stored();
      assert.equal(result.length, 2); assert.deepEqual(result.find(a => a.id === original.id), original);
      const copy = result.find(a => a.id !== original.id);
      assert.equal(copy.lat, 40); assert.equal(copy.note, 'Backup-only note');
      assert.deepEqual(errors, []); await context.close();
      console.log(`✔ ${locale}: conflicting identities require an explicit independent copy`);
    }
    {
      const { context, page, errors, select, stored } = await setup(locale);
      const dialog = await select({ anchors: [backupVersion] });
      await dialog.getByRole('checkbox', { name: text[locale].checkbox, exact: true }).check();
      await page.evaluate(() => {
        const set = Storage.prototype.setItem;
        window.__copyQuota = true;
        Storage.prototype.setItem = function(key, value) {
          if (window.__copyQuota && key === 'wai.v1.anchors') throw new DOMException('quota', 'QuotaExceededError');
          return set.call(this, key, value);
        };
      });
      await dialog.getByRole('button', { name: text[locale].action, exact: true }).click();
      const alert = page.getByRole('alert').filter({ hasText: locale === 'de' ? 'Speicherproblem' : 'Storage problem' });
      await alert.waitFor();
      assert.deepEqual(await stored(), [original], 'failed storage leaves original on disk');
      await page.evaluate(() => { window.__copyQuota = false; });
      await page.getByRole('button', { name: locale === 'de' ? 'Speichern erneut versuchen' : 'Retry saving', exact: true }).click();
      await alert.waitFor({ state: 'detached' });
      const result = await stored();
      assert.equal(result.length, 2); assert.deepEqual(result.find(a => a.id === original.id), original);
      assert.equal(result.find(a => a.id !== original.id).note, 'Backup-only note');
      assert.deepEqual(errors, []); await context.close();
      console.log(`✔ ${locale}: quota failure preserves original; retry saves the session copy`);
    }
    {
      const { context, page, errors, select, stored } = await setup(locale);
      const reserved = { ...newAnchor, id: 'a_0000000000000000' };
      const dialog = await select({ anchors: [backupVersion, reserved] });
      await dialog.getByRole('checkbox', { name: text[locale].checkbox, exact: true }).check();
      await page.evaluate(() => Object.defineProperty(crypto, 'getRandomValues', { configurable: true, value: array => array.fill(0) }));
      await dialog.getByRole('button', { name: text[locale].action, exact: true }).click();
      await dialog.getByText(locale === 'de' ? 'Kopien konnten nicht sicher angelegt werden.' : 'Copies could not be created safely.', { exact: false }).waitFor();
      assert.deepEqual(await stored(), [original], 'ID allocation failure must not import any anchor');
      assert.deepEqual(errors, []); await context.close();
      console.log(`✔ ${locale}: exhausted ID allocation rejects the entire import`);
    }
    {
      const { context, errors, select, stored } = await setup(locale);
      const raw = { format: 'wAI-raw-recovery', version: 1, unavailable: 0, entries: [{ key: 'anchors', raw: JSON.stringify([backupVersion]) }] };
      const dialog = await select(raw);
      await dialog.getByRole('checkbox', { name: text[locale].checkbox, exact: true }).check();
      await dialog.getByRole('button', { name: text[locale].action, exact: true }).click();
      await new Promise(resolve => setTimeout(resolve, 100));
      const result = await stored();
      assert.equal(result.length, 2); assert.deepEqual(result.find(a => a.id === original.id), original);
      assert.equal(result.find(a => a.id !== original.id).note, 'Backup-only note');
      assert.deepEqual(errors, []); await context.close();
      console.log(`✔ ${locale}: raw recovery also supports independent copies`);
    }
  }
} finally { await browser.close(); }
