#!/usr/bin/env node
/** Real browser contexts: divergent session data must remain separately recoverable. */
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { chromium } from 'playwright';
const url = process.argv[2] ?? 'http://127.0.0.1:5175/';
const browser = await chromium.launch({ ...(process.env.WAI_CHROMIUM ? { executablePath: process.env.WAI_CHROMIUM } : {}), args: ['--no-sandbox', '--disable-dev-shm-usage'] });
const anchor = (id) => ({ id, name: id, category: 'car', lat: 48.1, lng: 11.5, source: 'demo', createdAt: id === 'one' ? 1000 : 2000, updatedAt: id === 'one' ? 1000 : 2000, accuracy: 6, photos: [], voices: [], favorite: false, archived: false, trail: [] });
async function setup(initial = []) {
  const ctx = await browser.newContext({ viewport: { width: 412, height: 732 }, acceptDownloads: true });
  const a = await ctx.newPage();
  await a.goto(url);
  await a.evaluate((initial) => { localStorage.setItem('wai.v1.settings', JSON.stringify({ locale: 'de', onboardingDone: true })); localStorage.setItem('wai.v1.anchors', JSON.stringify(initial)); }, initial);
  await a.reload();
  await a.locator('.tabbar').getByRole('button', { name: 'Einstellungen', exact: true }).click();
  const b = await ctx.newPage();
  await b.goto(url);
  await b.locator('.tabbar').getByRole('button', { name: 'Einstellungen', exact: true }).click();
  return { ctx, a, b };
}
async function importAnchor(page, id) {
  const chooser = page.waitForEvent('filechooser');
  await page.getByRole('button', { name: 'Daten importieren' }).click();
  await (await chooser).setFiles({ name: 'backup.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify({ app: 'wAI', format: 1, anchors: [anchor(id)] })) });
  await page.getByRole('alertdialog').getByRole('button', { name: 'Anker übernehmen' }).click();
}
async function saved(page) { return JSON.parse(await page.evaluate(() => localStorage.getItem('wai.v1.anchors'))); }
try {
  {
    const { ctx, a, b } = await setup();
    await importAnchor(a, 'one');
    await b.getByRole('alert').filter({ hasText: 'Eine andere App-Ansicht' }).waitFor();
    await importAnchor(b, 'two');
    assert.deepEqual((await saved(b)).map(x => x.id), ['one']);
    await b.getByRole('button', { name: 'Speichern erneut versuchen' }).click();
    assert.deepEqual((await saved(b)).map(x => x.id), ['one']);
    await b.getByRole('alert').filter({ hasText: 'Eine andere App-Ansicht' }).waitFor();
    const sessionDownload = b.waitForEvent('download');
    await b.getByRole('button', { name: 'Daten exportieren' }).click();
    const session = JSON.parse(await readFile(await (await sessionDownload).path()));
    assert.deepEqual(session.anchors.map(x => x.id), ['two']);
    await b.getByText('Gespeicherte Rohdaten bei Konflikt sichern').click();
    const recoveryDownload = b.waitForEvent('download');
    await b.getByRole('button', { name: 'Lesbare Rohdaten sichern', exact: true }).click();
    const recovery = JSON.parse(await readFile(await (await recoveryDownload).path()));
    assert.deepEqual(JSON.parse(recovery.entries.find(x => x.key === 'anchors').raw).map(x => x.id), ['one']);
    await b.getByRole('button', { name: 'App-Daten zurücksetzen', exact: true }).click();
    await b.getByRole('alertdialog').getByRole('button', { name: 'App-Daten zurücksetzen', exact: true }).click();
    assert.deepEqual((await saved(b)).map(x => x.id), ['one']);
    await b.reload();
    assert.deepEqual((await saved(b)).map(x => x.id), ['one']);
    await ctx.close();
    console.log('✔ conflicting imports: retry and wipe blocked; session and stored data exported separately');
  }
  {
    const { ctx, a, b } = await setup();
    await a.getByRole('button', { name: 'English', exact: true }).click();
    await b.getByRole('alert').filter({ hasText: 'Eine andere App-Ansicht' }).waitFor();
    await b.getByRole('button', { name: 'Speichern erneut versuchen' }).click();
    assert.equal(JSON.parse(await b.evaluate(() => localStorage.getItem('wai.v1.settings'))).locale, 'en');
    await b.reload();
    await b.locator('.tabbar').getByRole('button', { name: 'Settings', exact: true }).waitFor();
    await ctx.close();
    console.log('✔ settings changes are protected and load in a fresh view');
  }
  {
    const { ctx, a, b } = await setup();
    await b.getByRole('button', { name: 'English', exact: true }).click();
    await importAnchor(a, 'one');
    await b.getByRole('alert').filter({ hasText: 'Another app view changed stored data.' }).waitFor();
    await b.getByText('Save stored raw data after a conflict').waitFor();
    await b.getByRole('button', { name: 'Retry saving', exact: true }).click();
    assert.deepEqual((await saved(b)).map(x => x.id), ['one']);
    await ctx.close();
    console.log('✔ English conflict warning and retry preserve the newer anchors');
  }
  {
    const { ctx, a, b } = await setup([anchor('one')]);
    await a.getByRole('button', { name: 'App-Daten zurücksetzen', exact: true }).click();
    await a.getByRole('alertdialog').getByRole('button', { name: 'App-Daten zurücksetzen', exact: true }).click();
    await b.getByRole('alert').filter({ hasText: 'Eine andere App-Ansicht' }).waitFor();
    await b.getByRole('button', { name: 'Speichern erneut versuchen' }).click();
    assert.deepEqual(JSON.parse((await b.evaluate(() => localStorage.getItem('wai.v1.anchors'))) ?? '[]'), []);
    await ctx.close();
    console.log('✔ deletion from another tab is not undone by a stale retry');
  }
} finally { await browser.close(); }
