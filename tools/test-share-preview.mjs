#!/usr/bin/env node
/** Local landing preview with synthetic share data, not a hosted deployment test. */
import assert from 'node:assert/strict';
import { chromium } from 'playwright';
const base = (process.argv[2] ?? 'http://127.0.0.1:5173/').replace(/\/$/, '');
const code = 'WAIX1.' + Buffer.from(JSON.stringify({ v: 1, a: { n: 'Synthetic preview', lat: 48.1, lng: 11.5, note: 'Synthetic note' } })).toString('base64url');
const browser = await chromium.launch({ ...(process.env.WAI_CHROMIUM ? { executablePath: process.env.WAI_CHROMIUM } : {}), args: ['--no-sandbox', '--disable-dev-shm-usage'] });
try {
  for (const locale of ['de', 'en']) {
    const context = await browser.newContext({ locale: locale === 'de' ? 'de-DE' : 'en-US' });
    const page = await context.newPage();
    const errors = [];
    page.on('pageerror', error => errors.push(error.message));
    await page.goto(`${base}/a/?lang=${locale}&ref=fixture#${code}`);
    await page.getByRole('heading', { name: 'Synthetic preview' }).waitFor();
    await page.getByText('Synthetic note').waitFor();
    await page.getByText(locale === 'de' ? 'URL-Abfrageparameter' : 'URL query parameter', { exact: false }).waitFor();
    assert.equal(new URL(page.url()).hash, '#' + code);
    await page.goto(`${base}/a/?lang=${locale}&code=${code}`);
    await page.getByRole('heading', { name: 'Synthetic preview' }).waitFor();
    for (const category of ['__proto__', 'constructor', 'toString', 'future.category', '']) {
      const future = 'WAIX1.' + Buffer.from(JSON.stringify({v:1,a:{n:'Future preview',cat:category,lat:48,lng:11}})).toString('base64url');
      await page.goto(`${base}/a/?lang=${locale}#${future}`);
      await page.getByRole('heading',{name:'Future preview'}).waitFor();
      await page.getByText(locale === 'de' ? 'Unbekannte Kategorie' : 'Unknown category', {exact:true}).waitFor();
    }
    await page.goto(`${base}/a/?lang=${locale}&code=%E0%A4%A`);
    await page.getByText(locale === 'de' ? 'Kein Anker-Code in diesem Link.' : 'No anchor code in this link.', { exact: true }).waitFor();
    assert.deepEqual(errors, []);
    await context.close();
    console.log(`✔ ${locale}: fragment/query compatibility, future categories and malformed URL`);
  }
} finally { await browser.close(); }
