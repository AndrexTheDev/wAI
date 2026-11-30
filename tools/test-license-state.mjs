#!/usr/bin/env node
/** Local Pro entitlement, preservation and recovery; synthetic tokens and data only. */
import assert from 'node:assert/strict';
import { chromium } from 'playwright';
import { installTestIssuer, testLicense, testPro } from './license-test-fixture.mjs';
const url = process.argv[2] ?? 'http://127.0.0.1:5175/';
const browser = await chromium.launch({ ...(process.env.WAI_CHROMIUM ? { executablePath: process.env.WAI_CHROMIUM } : {}), args: ['--no-sandbox', '--disable-dev-shm-usage'] });
const anchor = { id: 'archive-fixture', name: 'Archived fixture', category: 'other', lat: 48.1, lng: 11.5, source: 'gps', createdAt: 10000, updatedAt: 10000, photos: [], voices: [], favorite: false, archived: true };
try {
  for (const locale of ['de', 'en']) {
    {
      const context = await browser.newContext({ viewport: { width: 375, height: 812 } });
      await installTestIssuer(context);
      const expiry = Math.floor(Date.now() / 1000) + 120;
      const license = await testLicense({ exp: expiry });
      await context.addInitScript(({ anchor, locale, license }) => {
        if (!localStorage.getItem('wai.v1.settings')) {
          localStorage.setItem('wai.v1.settings', JSON.stringify({ locale, onboardingDone: true }));
          localStorage.setItem('wai.v1.anchors', JSON.stringify([anchor]));
          localStorage.setItem('wai.v1.license', JSON.stringify(license));
        }
        const now = Date.now; window.licenseClockOffset = 0; Date.now = () => now() + window.licenseClockOffset;
      }, { anchor, locale, license });
      const page = await context.newPage();
      const errors = [];
      page.on('pageerror', e => errors.push(e.message));
      await page.goto(url);
      await page.locator('.tabbar').getByRole('button', { name: locale === 'de' ? 'Einstellungen' : 'Settings', exact: true }).click();
      await page.getByText(locale === 'de' ? 'Pro aktiv' : 'Pro active', { exact: true }).first().waitFor();
      await page.evaluate(() => { window.licenseClockOffset = 180_000; });
      await page.getByText(locale === 'de' ? 'Gespeicherte Lizenz abgelaufen' : 'Saved licence expired', { exact: true }).waitFor();
      assert.deepEqual(JSON.parse(await page.evaluate(() => localStorage.getItem('wai.v1.license'))), license);
      await page.getByText(locale === 'de' ? 'Gespeicherten Lizenzschlüssel anzeigen' : 'Show saved licence key', { exact: true }).click();
      assert.equal(await page.getByLabel(locale === 'de' ? 'Gespeicherten Lizenzschlüssel anzeigen' : 'Show saved licence key').inputValue(), license.token);
      await page.evaluate(() => { window.licenseClockOffset = 0; document.dispatchEvent(new Event('visibilitychange')); });
      await page.getByText(locale === 'de' ? 'Pro aktiv' : 'Pro active', { exact: true }).first().waitFor();
      await page.reload();
      await page.locator('.tabbar').getByRole('button', { name: locale === 'de' ? 'Einstellungen' : 'Settings', exact: true }).click();
      await page.getByText(locale === 'de' ? 'Pro aktiv' : 'Pro active', { exact: true }).first().waitFor();
      assert.deepEqual(JSON.parse(await page.evaluate(() => localStorage.getItem('wai.v1.license'))), license);
      assert.deepEqual(errors, []);
      await context.close();
      console.log(`✔ ${locale}: valid test signature, expiry, clock rollback and reload preserve the token`);
    }
    {
      const context = await browser.newContext({ viewport: { width: 375, height: 812 } });
      await installTestIssuer(context);
      await context.addInitScript(({ locale }) => {
        if (!localStorage.getItem('wai.v1.settings')) {
          localStorage.setItem('wai.v1.settings', JSON.stringify({ locale, onboardingDone: true }));
          localStorage.setItem('wai.v1.license', JSON.stringify({ plan: 'free' }));
        }
      }, { locale });
      const page = await context.newPage();
      const errors = []; page.on('pageerror', e => errors.push(e.message));
      await page.goto(url);
      await page.getByRole('button', { name: locale === 'de' ? 'Pro freischalten' : 'Unlock Pro', exact: true }).first().click();
      const sheet = page.locator('.sheet');
      await sheet.getByRole('button', { name: locale === 'de' ? 'Ich habe schon eine Lizenz' : 'I already have a licence' }).click();
      await sheet.locator('textarea').fill(testPro.token);
      await sheet.getByRole('button', { name: locale === 'de' ? 'Aktivieren' : 'Activate', exact: true }).click();
      await sheet.waitFor({ state: 'detached' });
      await page.locator('.tabbar').getByRole('button', { name: locale === 'de' ? 'Einstellungen' : 'Settings', exact: true }).click();
      await page.getByText(locale === 'de' ? 'Pro aktiv' : 'Pro active', { exact: true }).first().waitFor();
      await page.reload();
      await page.locator('.tabbar').getByRole('button', { name: locale === 'de' ? 'Einstellungen' : 'Settings', exact: true }).click();
      await page.getByText(locale === 'de' ? 'Pro aktiv' : 'Pro active', { exact: true }).first().waitFor();
      assert.equal(JSON.parse(await page.evaluate(() => localStorage.getItem('wai.v1.license'))).token, testPro.token);
      assert.deepEqual(errors, []);
      await context.close();
      console.log(`✔ ${locale}: activate valid test token and verify it again after reload`);
    }

    {
      const context = await browser.newContext({ viewport: { width: 375, height: 812 } });
      await installTestIssuer(context);
      const license = await testLicense({ exp: Math.floor(Date.now() / 1000) + 120 });
      await context.addInitScript(({ anchor, locale, license }) => {
        localStorage.setItem('wai.v1.settings', JSON.stringify({ locale, onboardingDone: true }));
        localStorage.setItem('wai.v1.anchors', JSON.stringify([{ ...anchor, archived: false, trail: [] }]));
        localStorage.setItem('wai.v1.license', JSON.stringify(license));
        const now = Date.now; window.licenseClockOffset = 0; Date.now = () => now() + window.licenseClockOffset;
      }, { anchor, locale, license });
      const page = await context.newPage();
      await page.goto(url);
      await page.getByText(locale === 'de' ? 'Standort aktiv' : 'Location active', { exact: true }).waitFor();
      await page.locator('.tabbar').getByRole('button', { name: locale === 'de' ? 'Finden' : 'Find', exact: true }).click();
      await page.getByRole('button', { name: locale === 'de' ? 'Spur aufnehmen' : 'Record trail', exact: true }).click();
      await page.getByRole('button', { name: locale === 'de' ? 'Spur läuft' : 'Recording', exact: true }).waitFor();
      await page.evaluate(() => { window.licenseClockOffset = 180_000; document.dispatchEvent(new Event('visibilitychange')); });
      await page.getByRole('button', { name: locale === 'de' ? 'Spur läuft' : 'Recording', exact: true }).waitFor({ state: 'detached' });
      await page.evaluate(() => { window.licenseClockOffset = 0; document.dispatchEvent(new Event('visibilitychange')); });
      await page.getByRole('button', { name: locale === 'de' ? 'Spur aufnehmen' : 'Record trail', exact: true }).waitFor();
      assert.equal(await page.getByRole('button', { name: locale === 'de' ? 'Spur läuft' : 'Recording', exact: true }).count(), 0);
      await context.close();
      console.log(`✔ ${locale}: expiry stops trail; clock correction does not restart it`);
    }
    {
      const context = await browser.newContext({ viewport: { width: 375, height: 812 } });
      const parked = { ...anchor, category: 'car', archived: false, parking: { startedAt: Date.now(), limitMinutes: 60, remindAt: Date.now() + 3600000, reminderState: 'scheduled' } };
      await context.addInitScript(({ parked, locale }) => {
        localStorage.setItem('wai.v1.settings', JSON.stringify({ locale, onboardingDone: true }));
        localStorage.setItem('wai.v1.anchors', JSON.stringify([parked]));
        localStorage.setItem('wai.v1.license', JSON.stringify({ plan: 'pro' }));
      }, { parked, locale });
      const page = await context.newPage();
      await page.goto(url);
      await page.locator('.carspot__side').click();
      await page.locator('.sheet').getByRole('button', { name: locale === 'de' ? 'Timer stoppen' : 'Stop timer', exact: true }).click();
      await page.locator('.sheet').waitFor({ state: 'detached' });
      assert.equal(JSON.parse(await page.evaluate(() => localStorage.getItem('wai.v1.anchors')))[0].parking, undefined);
      await context.close();
      console.log(`✔ ${locale}: existing reminder can be stopped without Pro`);
    }
    const [prefix, body, signature] = testPro.token.split('.');
    const tampered = `${prefix}.${body}.${signature[0] === 'A' ? 'B' : 'A'}${signature.slice(1)}`;
    for (const [name, license] of [['missing', { plan: 'pro' }], ['invalid', { plan: 'pro', token: 'WAI1.bnVsbA.AAAA' }], ['tampered', { plan: 'pro', token: tampered }], ['expired', await testLicense({ exp: 1001 })]]) {
      const context = await browser.newContext({ viewport: { width: 375, height: 812 }, acceptDownloads: true });
      await installTestIssuer(context);
      await context.addInitScript(({ anchor, locale, license }) => {
        if (!localStorage.getItem('wai.v1.settings')) {
          localStorage.setItem('wai.v1.settings', JSON.stringify({ locale, onboardingDone: true }));
          localStorage.setItem('wai.v1.anchors', JSON.stringify([anchor]));
          localStorage.setItem('wai.v1.license', JSON.stringify(license));
        }
      }, { anchor, locale, license });
      const page = await context.newPage();
      const errors = [];
      page.on('pageerror', error => errors.push(error.message));
      await page.goto(url);
      await page.locator('.tabbar').getByRole('button', { name: locale === 'de' ? 'Einstellungen' : 'Settings', exact: true }).click();
      await page.getByText(locale === 'de' ? (name === 'missing' ? 'Gespeicherter Lizenzschlüssel fehlt' : name === 'expired' ? 'Gespeicherte Lizenz abgelaufen' : 'Gespeicherter Lizenzschlüssel nicht bestätigt') : (name === 'missing' ? 'Saved licence key missing' : name === 'expired' ? 'Saved licence expired' : 'Saved licence key not confirmed'), { exact: true }).waitFor({ timeout: 5000 });
      await page.getByText(locale === 'de' ? 'Free-Version' : 'Free version', { exact: true }).first().waitFor();
      assert.deepEqual(JSON.parse(await page.evaluate(() => localStorage.getItem('wai.v1.license'))), license, 'failed verification must not remove or overwrite saved licence');
      await page.locator('.tabbar').getByRole('button', { name: locale === 'de' ? 'Archiv' : 'Archive', exact: true }).click();
      await page.getByText('Archived fixture', { exact: true }).waitFor();
      await page.getByRole('button', { name: locale === 'de' ? /Archivieren ↺/ : /Archive ↺/ }).click();
      assert.equal(JSON.parse(await page.evaluate(() => localStorage.getItem('wai.v1.anchors')))[0].archived, false, 'saved archives remain recoverable');
      await page.reload();
      assert.deepEqual(JSON.parse(await page.evaluate(() => localStorage.getItem('wai.v1.license'))), license);
      assert.equal(JSON.parse(await page.evaluate(() => localStorage.getItem('wai.v1.anchors')))[0].archived, false);
      assert.deepEqual(errors, []);
      await context.close();
      console.log(`✔ ${locale}: ${name} licence remains recoverable, stored archive accessible`);
    }
  }
} finally { await browser.close(); }
