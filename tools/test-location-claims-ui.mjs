#!/usr/bin/env node
/** Browser rendering and accessible disclosure; not a device sensor test. */
import assert from 'node:assert/strict';
import { chromium } from 'playwright';
const browser = await chromium.launch({ ...(process.env.WAI_CHROMIUM ? { executablePath: process.env.WAI_CHROMIUM } : {}), args: ['--no-sandbox', '--disable-dev-shm-usage'] });
try {
  for (const locale of ['de', 'en']) {
    const context = await browser.newContext({ viewport: { width: 375, height: 812 }, reducedMotion: 'reduce' });
    const page = await context.newPage();
    const errors = [];
    page.on('pageerror', e => errors.push(e.message));
    await page.goto(`http://127.0.0.1:5173/?lang=${locale}`);
    const faq = page.locator('#faq');
    const question = locale === 'de' ? 'Und wenn kein GPS-Signal da ist?' : 'What if there is no GPS signal?';
    await faq.getByRole('button', { name: question }).click();
    const answer = faq.getByRole('region').filter({ hasText: locale === 'de' ? '60 Sekunden' : '60 seconds' });
    await answer.waitFor({ state: 'visible' });
    assert.match(await answer.innerText(), locale === 'de' ? /keine verlässliche Fehlermarge/ : /no reliable error margin/);
    assert.match(await page.title(), /wAI/);
    await context.addInitScript(locale => localStorage.setItem('wai.v1.settings', JSON.stringify({ locale, onboardingDone: true })), locale);
    await page.goto('http://127.0.0.1:5175/');
    await page.getByRole('button', { name: locale === 'de' ? 'So funktioniert’s' : 'How it works', exact: true }).click();
    const sheet = page.locator('.sheet');
    await sheet.getByText(locale === 'de' ? /höchstens 60 Sekunden/ : /at most 60 seconds/).waitFor({ state: 'visible' });
    assert.match(await sheet.innerText(), locale === 'de' ? /keine verlässliche Fehlermarge/ : /no reliable error margin/);
    assert.deepEqual(errors, []);
    await context.close();
    console.log(`✔ ${locale}: FAQ and in-app help disclose step estimate limits`);
  }
} finally { await browser.close(); }
