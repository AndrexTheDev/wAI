#!/usr/bin/env node
/** Synthetic share UI, QR capacity and actual downloaded JSON; no personal data. */
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { chromium } from 'playwright';
import { installTestIssuer, testPro } from './license-test-fixture.mjs';
const url = process.argv[2] ?? 'http://127.0.0.1:5175/';
const browser = await chromium.launch({ ...(process.env.WAI_CHROMIUM ? { executablePath: process.env.WAI_CHROMIUM } : {}), args: ['--no-sandbox', '--disable-dev-shm-usage'] });
const anchor = {
  id: 'share-ui', name: 'Share fixture', category: 'other', lat: 48.1, lng: 11.5, altitude: 10,
  source: 'gps', createdAt: 10000, updatedAt: 10000, note: '界'.repeat(2000), zone: 'private-zone', floorLabel: 'level',
  photos: [{ id: 'p1', file: 'data:image/png;base64,AAAA', takenAt: 10000 }, { id: 'p2', file: 'file:///private/picture.jpg', takenAt: 10000 }],
  voices: [{ id: 'v1', file: 'data:audio/webm;base64,AAAA', recordedAt: 10000, durationMs: 1000, mime: 'audio/webm' }, { id: 'v2', file: 'file:///private/voice.webm', recordedAt: 10000, durationMs: 1000, mime: 'audio/webm' }],
  favorite: false, archived: false, trail: [{ lat: 48.11, lng: 11.51, t: 10000, accuracy: 6 }],
};
try {
  for (const locale of ['de', 'en']) {
    const context = await browser.newContext({ viewport: { width: 412, height: 900 }, acceptDownloads: true });
    await installTestIssuer(context);
    await context.addInitScript(({ anchor, locale, testPro }) => {
      localStorage.setItem('wai.v1.settings', JSON.stringify({ locale, onboardingDone: true }));
      localStorage.setItem('wai.v1.anchors', JSON.stringify([anchor]));
      localStorage.setItem('wai.v1.license', JSON.stringify(testPro));
    }, { anchor, locale, testPro });
    const page = await context.newPage();
    const errors = [];
    page.on('pageerror', error => errors.push(error.message));
    await page.goto(url);
    await page.locator('.anchor-card__tap').first().click();
    await page.getByRole('button', { name: locale === 'de' ? 'Teilen' : 'Share', exact: true }).click();
    const sheet = page.locator('.sheet');
    await sheet.getByText(locale === 'de' ? 'Native Mediendateien fehlen.' : 'Native media files are omitted.', { exact: false }).waitFor();
    await sheet.getByText(locale === 'de' ? 'nicht in wAI importieren' : 'cannot currently be imported into wAI', { exact: false }).waitFor();
    const toggle = sheet.getByRole('switch');
    assert.equal(await toggle.getAttribute('aria-checked'), 'true');
    // Long valid text exceeds QR capacity; report failure, never show the old QR.
    await sheet.getByRole('button', { name: locale === 'de' ? 'Als QR-Code' : 'As QR code' }).click();
    await sheet.getByText(locale === 'de' ? 'QR-Code konnte nicht erstellt werden.' : 'Could not create a QR code.', { exact: false }).waitFor();
    assert.equal(await sheet.locator('.qr-frame').isVisible(), false);
    await toggle.click();
    assert.equal(await toggle.getAttribute('aria-checked'), 'false');
    await sheet.locator('.qr-frame').waitFor({ state: 'visible' });
    const shareCode = await sheet.locator('code').first().getAttribute('title');
    const decoded = JSON.parse(Buffer.from(shareCode.slice('WAIX1.'.length), 'base64url').toString('utf8'));
    assert.equal(decoded.a.note, undefined);
    assert.equal(decoded.a.zone, undefined);
    assert.equal(decoded.a.n, anchor.name);
    const download = page.waitForEvent('download');
    await sheet.getByRole('button', { name: locale === 'de' ? 'Als Datei' : 'As file' }).click();
    const content = await readFile(await (await download).path(), 'utf8');
    const pack = JSON.parse(content);
    assert.equal(pack.anchor.note, undefined);
    assert.equal(pack.anchor.zone, undefined);
    assert.equal(pack.anchor.floorLabel, 'level');
    assert.equal(pack.anchor.trail.length, 1);
    assert.deepEqual(pack.anchor.photos.map(p => p.id), ['p1']);
    assert.deepEqual(pack.anchor.voices.map(v => v.id), ['v1']);
    assert.ok(!content.includes('file:///private/'));
    assert.deepEqual(errors, []);
    await context.close();
    console.log(`✔ ${locale}: QR error/recovery, note toggle and exported file contents`);
  }
  {
    const context = await browser.newContext({ viewport: { width: 412, height: 900 } });
    await installTestIssuer(context);
    const oversized = { ...anchor, note: 'x'.repeat(2001), photos: [], voices: [] };
    await context.addInitScript(({ oversized }) => {
      localStorage.setItem('wai.v1.settings', JSON.stringify({ locale: 'en', onboardingDone: true }));
      localStorage.setItem('wai.v1.anchors', JSON.stringify([oversized]));
    }, { oversized });
    const page = await context.newPage();
    await page.goto(url);
    await page.locator('.anchor-card__tap').first().click();
    await page.getByRole('button', { name: 'Share', exact: true }).click();
    const sheet = page.locator('.sheet');
    await sheet.getByText('Cannot share this code:', { exact: false }).waitFor();
    assert.equal(await sheet.getByRole('button', { name: 'As link', exact: true }).isDisabled(), true);
    assert.equal(await sheet.getByRole('button', { name: 'As QR code' }).isDisabled(), true);
    await sheet.getByRole('switch').click();
    assert.equal(await sheet.getByRole('button', { name: 'As link', exact: true }).isDisabled(), false);
    await context.close();
    console.log('✔ oversized existing note is not silently truncated; excluding it restores sharing');
  }
} finally { await browser.close(); }
