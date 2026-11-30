#!/usr/bin/env node
/** Quota failures during import, with isolated data and simulated storage. */
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { chromium } from 'playwright';

const url = process.argv[2] ?? 'http://127.0.0.1:5174/';
const browser = await chromium.launch({
  ...(process.env.WAI_CHROMIUM ? { executablePath: process.env.WAI_CHROMIUM } : {}),
  args: ['--no-sandbox', '--disable-dev-shm-usage'],
});
const original = { id: 'existing', name: 'Bestehend', category: 'car', lat: 48.1, lng: 11.5,
  source: 'demo', createdAt: 10000, updatedAt: 10000, accuracy: 6,
  photos: [], voices: [], favorite: false, archived: false, trail: [] };
const incoming = { ...original, id: 'imported', name: 'Importiert', lat: 48.2, createdAt: 20000, updatedAt: 20000 };
const importData = Buffer.from(JSON.stringify({ app: 'wAI', format: 1, anchors: [incoming] }));

async function setup() {
  const ctx = await browser.newContext({ viewport: { width: 412, height: 732 }, acceptDownloads: true });
  await ctx.addInitScript(({ original }) => {
    if (localStorage.getItem('wai.v1.settings') === null) localStorage.setItem('wai.v1.settings', JSON.stringify({ locale: 'de', onboardingDone: true }));
    if (localStorage.getItem('wai.v1.anchors') === null) localStorage.setItem('wai.v1.anchors', JSON.stringify([original]));
    window.__quotaImport = false;
    const set = Storage.prototype.setItem;
    Storage.prototype.setItem = function (key, value) {
      if (window.__quotaImport && key === 'wai.v1.anchors') throw new DOMException('quota', 'QuotaExceededError');
      return set.call(this, key, value);
    };
  }, { original });
  const page = await ctx.newPage();
  const errors = [];
  page.on('pageerror', (error) => errors.push(error.message));
  await page.goto(url);
  await page.locator('.tabbar').getByRole('button', { name: 'Einstellungen', exact: true }).click();
  return { ctx, page, errors };
}
async function choose(page, bytes = importData) {
  const chooser = page.waitForEvent('filechooser');
  await page.getByRole('button', { name: 'Daten importieren' }).click();
  await (await chooser).setFiles({ name: 'backup.json', mimeType: 'application/json', buffer: bytes });
  await page.getByRole('alertdialog').getByText('Geprüfte Anker in der Datei:', { exact: false }).waitFor();
}
async function importWithQuota(page) {
  await choose(page);
  // Failure starts only after preview, simulating quota changing mid-import.
  assert.equal(await page.getByRole('alertdialog').getByText('Der Speicher meldet ein Problem.', { exact: false }).count(), 0);
  await page.evaluate(() => { window.__quotaImport = true; });
  await page.getByRole('alertdialog').getByRole('button', { name: 'Anker übernehmen' }).click();
  await page.getByRole('alert').filter({ hasText: 'Speicherproblem' }).waitFor();
  assert.deepEqual(JSON.parse(await page.evaluate(() => localStorage.getItem('wai.v1.anchors'))), [original]);
}

try {
  // A backup can contain two distinct anchors with the same coordinates and
  // creation time. They must not be silently collapsed by share-code dedup.
  {
    const { ctx, page, errors } = await setup();
    const twin = { ...original, id: 'different-id', name: 'Gleiches Ziel', note: 'Wichtige zweite Notiz', photos: [{ id: 'p', file: 'file:///private/photo.jpg', takenAt: 1 }] };
    const already = { ...original, note: 'Backup version must not replace existing' };
    const data = Buffer.from(JSON.stringify({ app: 'wAI', format: 1, anchors: [twin, already] }));
    await choose(page, data);
    const dialog = page.getByRole('alertdialog');
    await dialog.getByText('Neue Anker: 1. Bereits vorhandene Anker: 1;', { exact: false }).waitFor();
    await dialog.getByText('Nicht übernommene native Foto- oder Audio-Dateiverweise: 1.', { exact: false }).waitFor();
    await dialog.getByRole('button', { name: 'Anker übernehmen' }).click();
    await page.waitForFunction(() => JSON.parse(localStorage.getItem('wai.v1.anchors') ?? '[]').length === 2);
    const saved = JSON.parse(await page.evaluate(() => localStorage.getItem('wai.v1.anchors')));
    assert.equal(saved.find((a) => a.id === 'different-id').note, twin.note);
    assert.deepEqual(saved.find((a) => a.id === 'different-id').photos, []);
    await page.getByText('Nicht übernommene native Foto- oder Audiodatei-Verweise: 1.', { exact: false }).waitFor();
    assert.equal(saved.find((a) => a.id === 'existing').note, undefined);
    await choose(page, data);
    await dialog.getByText('Neue Anker: 0. Bereits vorhandene Anker: 2;', { exact: false }).waitFor();
    await dialog.getByRole('button', { name: 'Anker übernehmen' }).click();
    await page.getByText('Für diese Sitzung – neue Anker: 0, bereits vorhanden: 2.', { exact: false }).waitFor();
    const conflicting = { ...original, lat: 40 };
    await choose(page, Buffer.from(JSON.stringify({ app: 'wAI', format: 1, anchors: [conflicting, incoming] })));
    await dialog.getByText('Eine Anker-ID gehört bereits zu einem anderen Anker.', { exact: false }).waitFor();
    assert.equal(await dialog.getByRole('button', { name: 'Anker übernehmen' }).isDisabled(), true);
    await dialog.locator('.confirm__actions').getByRole('button', { name: 'Abbrechen' }).click();
    assert.deepEqual(JSON.parse(await page.evaluate(() => localStorage.getItem('wai.v1.anchors'))), saved);
    await page.reload();
    assert.deepEqual(JSON.parse(await page.evaluate(() => localStorage.getItem('wai.v1.anchors'))), saved);
    await page.locator('.tabbar').getByRole('button', { name: 'Einstellungen', exact: true }).click();
    await page.getByRole('button', { name: 'English', exact: true }).click();
    const chooser = page.waitForEvent('filechooser');
    await page.getByRole('button', { name: 'Import data' }).click();
    await (await chooser).setFiles({ name: 'conflict.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify({ app: 'wAI', format: 1, anchors: [conflicting, incoming] })) });
    const englishDialog = page.getByRole('alertdialog');
    await englishDialog.getByText('New anchors: 1. Already present: 1;', { exact: false }).waitFor();
    await englishDialog.getByText('An anchor ID already belongs to a different anchor.', { exact: false }).waitFor();
    assert.equal(await englishDialog.getByRole('button', { name: 'Import anchors' }).isDisabled(), true);
    await page.keyboard.press('Escape');
    assert.deepEqual(JSON.parse(await page.evaluate(() => localStorage.getItem('wai.v1.anchors'))), saved);
    assert.deepEqual(errors, []);
    await ctx.close();
    console.log('✔ same-place distinct IDs survive; counts and conflicts are shown without replacing data');
  }
  // After failure the session can be saved separately. A reload loses only the
  // unsaved session changes, and the exported copy can then be imported.
  {
    const { ctx, page, errors } = await setup();
    await importWithQuota(page);
    const download = page.waitForEvent('download');
    await page.getByRole('button', { name: 'Daten exportieren' }).click();
    const bytes = await readFile(await (await download).path());
    const snapshot = JSON.parse(bytes);
    await page.getByText('Speichern oder Download gestartet:', { exact: false }).waitFor();
    assert.deepEqual(snapshot.anchors.map((a) => a.id).sort(), ['existing', 'imported']);
    assert.deepEqual(JSON.parse(await page.evaluate(() => localStorage.getItem('wai.v1.anchors'))), [original]);
    await page.reload();
    assert.deepEqual(JSON.parse(await page.evaluate(() => localStorage.getItem('wai.v1.anchors'))), [original]);
    await page.locator('.tabbar').getByRole('button', { name: 'Einstellungen', exact: true }).click();
    await choose(page, bytes);
    await page.getByRole('alertdialog').getByRole('button', { name: 'Anker übernehmen' }).click();
    await page.waitForFunction(() => JSON.parse(localStorage.getItem('wai.v1.anchors') ?? '[]').length === 2);
    await page.reload();
    assert.deepEqual(JSON.parse(await page.evaluate(() => localStorage.getItem('wai.v1.anchors'))).map((a) => a.id).sort(), ['existing', 'imported']);
    assert.deepEqual(errors, []);
    await ctx.close();
    console.log('✔ failed import preserves old storage; separate session export survives reload and restores anchors');
  }
  {
    const { ctx, page, errors } = await setup();
    await importWithQuota(page);
    // Successful writes of settings must not hide failed anchor persistence.
    await page.getByRole('button', { name: 'English', exact: true }).click();
    await page.getByRole('alert').filter({ hasText: 'Storage problem' }).waitFor();
    await page.getByRole('button', { name: 'Retry saving', exact: true }).click();
    await page.getByRole('alert').filter({ hasText: 'Storage problem' }).waitFor();
    assert.deepEqual(JSON.parse(await page.evaluate(() => localStorage.getItem('wai.v1.anchors'))), [original]);
    await page.evaluate(() => { window.__quotaImport = false; });
    await page.getByRole('button', { name: 'Retry saving', exact: true }).click();
    await page.getByRole('alert').filter({ hasText: 'Storage problem' }).waitFor({ state: 'detached' });
    assert.deepEqual(JSON.parse(await page.evaluate(() => localStorage.getItem('wai.v1.anchors'))).map((a) => a.id).sort(), ['existing', 'imported']);
    await page.reload();
    assert.deepEqual(JSON.parse(await page.evaluate(() => localStorage.getItem('wai.v1.anchors'))).map((a) => a.id).sort(), ['existing', 'imported']);
    assert.deepEqual(errors, []);
    await ctx.close();
    console.log('✔ unsuccessful retry stays visible; successful retry persists the session across reload');
  }
} finally { await browser.close(); }
