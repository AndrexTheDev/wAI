#!/usr/bin/env node
/** Untrusted licence input in the browser app and website, in both locales. */
import assert from 'node:assert/strict';
import { chromium } from 'playwright';
const browser = await chromium.launch({ ...(process.env.WAI_CHROMIUM ? { executablePath: process.env.WAI_CHROMIUM } : {}), args: ['--no-sandbox', '--disable-dev-shm-usage'] });
const appUrl = process.argv[2] ?? 'http://127.0.0.1:5175/';
const landingUrl = process.argv[3] ?? 'http://127.0.0.1:5173/';
const malformed = 'WAI1.bnVsbA.' + Buffer.alloc(64).toString('base64url');
try {
  for (const locale of ['de', 'en']) {
    const context = await browser.newContext({ viewport: { width: 375, height: 812 }, reducedMotion: 'reduce' });
    await context.addInitScript(locale => {
      localStorage.setItem('wai.v1.settings', JSON.stringify({ locale, onboardingDone: true }));
      localStorage.setItem('wai.v1.license', JSON.stringify({ plan: 'free' }));
    }, locale);
    const page = await context.newPage();
    const errors = [];
    page.on('pageerror', e => errors.push(e.message));
    await page.goto(appUrl);
    await page.getByRole('button', { name: locale === 'de' ? 'Pro freischalten' : 'Unlock Pro', exact: true }).first().click();
    const sheet = page.locator('.sheet');
    await sheet.getByRole('button', { name: locale === 'de' ? 'Ich habe schon eine Lizenz' : 'I already have a licence' }).click();
    const input = sheet.locator('textarea');
    const activate = sheet.getByRole('button', { name: locale === 'de' ? 'Aktivieren' : 'Activate', exact: true });
    await input.fill(malformed);
    await activate.click();
    await page.getByText(locale === 'de' ? 'Dieser Schlüssel ist ungültig.' : 'This key is not valid.', { exact: true }).waitFor();
    assert.equal(await activate.isEnabled(), true, 'invalid token must not leave activation stuck');
    assert.equal(JSON.parse(await page.evaluate(() => localStorage.getItem('wai.v1.license'))).plan, 'free');
    await input.fill('x'.repeat(16385));
    await sheet.getByRole('alert').getByText(locale === 'de' ? /Lizenztext ist zu lang/ : /licence text is too long/).waitFor();
    assert.equal(await input.inputValue(), 'x'.repeat(16385), 'overlong input is not silently truncated');
    assert.equal(await activate.isDisabled(), true);
    assert.equal(await input.getAttribute('aria-invalid'), 'true');
    await input.fill('broken');
    assert.equal(await activate.isEnabled(), true);
    await page.goto(`${landingUrl}?lang=${locale}`);
    await page.getByText(locale === 'de' ? /die Website schaltet Pro nicht frei/ : /the website does not unlock Pro/).waitFor();
    const siteInput = page.locator('#license-input');
    const siteButton = page.getByRole('button', { name: locale === 'de' ? 'Lizenz prüfen' : 'Verify licence', exact: true });
    await siteInput.fill(malformed);
    await siteButton.click();
    await page.getByText(locale === 'de' ? 'Dieser Schlüssel ist ungültig.' : 'This key is not valid.', { exact: true }).waitFor();
    assert.equal(await siteButton.isEnabled(), true);
    await siteInput.fill('x'.repeat(16385));
    await page.getByRole('alert').getByText(locale === 'de' ? /Lizenztext ist zu lang/ : /licence text is too long/).waitFor();
    assert.equal(await siteInput.inputValue(), 'x'.repeat(16385));
    assert.equal(await siteButton.isDisabled(), true);
    await siteInput.fill('broken');
    assert.equal(await siteButton.isEnabled(), true);
    assert.deepEqual(errors, []);
    await context.close();
    console.log(`✔ ${locale}: app and landing recover from malformed and oversized tokens`);
  }
} finally { await browser.close(); }
