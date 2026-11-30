#!/usr/bin/env node
/** Isolated localStorage hydration/recovery checks with synthetic records. */
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { chromium } from 'playwright';
const url = process.argv[2] ?? 'http://127.0.0.1:5175/';
const anchor = { id: 'one', name: 'Stored anchor', category: 'other', lat: 48.1, lng: 11.5, source: 'gps', createdAt: 10000, updatedAt: 10000, photos: [], voices: [], favorite: false, archived: false, trail: [] };
const browser = await chromium.launch({ ...(process.env.WAI_CHROMIUM ? { executablePath: process.env.WAI_CHROMIUM } : {}), args: ['--no-sandbox', '--disable-dev-shm-usage'] });
try {
  const invalid = [
    ['date', [{ ...anchor, createdAt: 1e100 }]],
    ['floor', [{ ...anchor, floorLabel: { bad: true } }]],
    ['trail', [{ ...anchor, trail: { length: 2 } }]],
    ['parking', [{ ...anchor, parking: { startedAt: 1, reminderState: 'scheduled', remindAt: 1e100 } }]],
    ['media', [{ ...anchor, photos: [{ file: 'file:///private/photo.jpg', takenAt: 1 }] }]],
    ['duplicate', [anchor, { ...anchor, name: 'Other' }]],
  ];
  for (const [kind, entries] of invalid) {
    const ctx = await browser.newContext({ viewport: { width: 412, height: 900 }, acceptDownloads: true });
    const raw = JSON.stringify(entries, null, 2);
    await ctx.addInitScript(({ raw }) => {
      if (localStorage.getItem('test.initialized')) return;
      localStorage.setItem('test.initialized', 'yes');
      localStorage.setItem('wai.v1.settings', JSON.stringify({ locale: 'de', onboardingDone: true }));
      localStorage.setItem('wai.v1.anchors', raw);
    }, { raw });
    const page = await ctx.newPage();
    const errors = [];
    page.on('pageerror', (e) => errors.push(e.message));
    await page.goto(url);
    await page.getByRole('alert').filter({ hasText: 'Speicherproblem' }).waitFor();
    await page.getByText('Rohdaten bei Lesefehler sichern').click();
    const pending = page.waitForEvent('download');
    await page.getByRole('button', { name: 'Lesbare Rohdaten sichern' }).click();
    const recovery = JSON.parse(await readFile(await (await pending).path(), 'utf8'));
    assert.equal(recovery.entries.find((e) => e.key === 'anchors').raw, raw, kind);
    await page.getByRole('button', { name: 'Speichern erneut versuchen' }).click();
    assert.equal(await page.evaluate(() => localStorage.getItem('wai.v1.anchors')), raw, kind);
    await page.reload();
    await page.getByRole('alert').filter({ hasText: 'Speicherproblem' }).waitFor();
    assert.equal(await page.evaluate(() => localStorage.getItem('wai.v1.anchors')), raw, kind);
    assert.deepEqual(errors, [], kind);
    await ctx.close();
    console.log(`✔ ${kind}: blocked, exact raw recovery, retry and reload preserve original`);
  }
  for (const locale of ['de', 'en']) {
    const ctx = await browser.newContext({ viewport: { width: 412, height: 900 } });
    // Optional omissions match the original local model's non-required fields;
    // native references are synthetic, never dereferenced by this test.
    const saved = { ...anchor, source: undefined, favorite: undefined, archived: undefined, trail: undefined,
      photos: [{ id: 'p', file: 'file:///private/photo.jpg', takenAt: 1 }],
      voices: [{ id: 'v', file: 'file:///private/voice.webm', durationMs: 1000, recordedAt: 1, mime: 'audio/webm' }],
      futureField: { content: 'keep' } };
    await ctx.addInitScript(({ saved, locale }) => {
      if (localStorage.getItem('test.initialized')) return;
      localStorage.setItem('test.initialized', 'yes');
      localStorage.setItem('wai.v1.settings', JSON.stringify({ locale, onboardingDone: true }));
      localStorage.setItem('wai.v1.anchors', JSON.stringify([saved]));
    }, { saved, locale });
    const page = await ctx.newPage();
    const errors = [];
    page.on('pageerror', (e) => errors.push(e.message));
    await page.goto(url);
    await page.locator('.anchor-card__tap').first().click();
    await page.locator('.sheet input').first().waitFor();
    await page.keyboard.press('Escape');
    await page.reload();
    await page.locator('.anchor-card__tap').first().waitFor();
    const actual = JSON.parse(await page.evaluate(() => localStorage.getItem('wai.v1.anchors')))[0];
    assert.equal(actual.photos[0].file, saved.photos[0].file);
    assert.equal(actual.voices[0].file, saved.voices[0].file);
    assert.deepEqual(actual.futureField, saved.futureField);
    assert.deepEqual(errors, []);
    await ctx.close();
    console.log(`✔ ${locale}: optional fields and native media survive hydration and reload`);
  }
} finally { await browser.close(); }
