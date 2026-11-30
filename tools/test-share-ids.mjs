#!/usr/bin/env node
/** Synthetic share links and random failures; tests both intake paths. */
import assert from 'node:assert/strict';
import { chromium } from 'playwright';
const url = process.argv[2] ?? 'http://127.0.0.1:5175/';
const browser = await chromium.launch({ ...(process.env.WAI_CHROMIUM ? { executablePath: process.env.WAI_CHROMIUM } : {}), args: ['--no-sandbox', '--disable-dev-shm-usage'] });
const original = { id: 'a_0000000000000000', name: 'Existing', category: 'other', lat: 48, lng: 11, source: 'gps', createdAt: 10000, updatedAt: 10000, photos: [], voices: [], favorite: false, archived: false, trail: [] };
const code = 'WAIX1.' + Buffer.from(JSON.stringify({v: 1, a: {n:'Shared', lat: 49, lng: 12, t: 20000}})).toString('base64url');
const labels = {
 de: {share:'Teilen', import:'Importieren', fail:'Anker konnte nicht sicher übernommen werden', invalid:'Dieser Code ist kein gültiger wAI-Anker.'},
 en: {share:'Share', import:'Import', fail:'Anchor could not be imported safely', invalid:'This is not a valid wAI anchor.'},
};
try {
  for (const locale of ['de','en']) for (const path of ['link','manual']) for (const mode of ['collision','throw']) {
    const ctx = await browser.newContext({ viewport: { width: 412, height: 900 } });
    await ctx.addInitScript(({locale, original}) => {
      localStorage.setItem('wai.v1.settings', JSON.stringify({ locale, onboardingDone:true }));
      localStorage.setItem('wai.v1.anchors', JSON.stringify([original]));
      window.idFixture = { mode: 'normal', calls: 0 };
      const random = crypto.getRandomValues.bind(crypto);
      Object.defineProperty(crypto, 'getRandomValues', {configurable:true, value: a => {
        const f = window.idFixture; f.calls++;
        if (f.mode === 'throw') throw Error('unavailable');
        if (f.mode === 'collision' || (f.mode === 'retry' && f.calls === 1)) return a.fill(0);
        return random(a);
      }});
    }, {locale, original});
    const page = await ctx.newPage(), errors = [];
    page.on('pageerror', e => errors.push(e.message));
    await page.goto(url);
    await page.getByText('Existing', {exact:true}).first().waitFor();
    if (path === 'manual') {
      await page.locator('.anchor-card__tap').first().click();
      await page.getByRole('button', {name: labels[locale].share, exact:true}).click();
      await page.locator('.sheet textarea').fill(code);
    }
    await page.waitForTimeout(200);
    const before = JSON.parse(await page.evaluate(() => localStorage.getItem('wai.v1.anchors')));
    await page.evaluate(mode => { window.idFixture.mode = mode; window.idFixture.calls = 0; }, mode);
    const trigger = async () => path === 'manual'
      ? page.locator('.sheet').getByRole('button', {name: labels[locale].import, exact:true}).click()
      : page.evaluate(code => { window.location.hash = code; }, code);
    await trigger();
    await page.getByText(labels[locale].fail, {exact:false}).first().waitFor({timeout:3000});
    assert.ok(await page.evaluate(() => window.idFixture.calls) <= 64);
    assert.deepEqual(JSON.parse(await page.evaluate(() => localStorage.getItem('wai.v1.anchors'))), before);
    if (path === 'link') assert.ok(new URL(page.url()).hash.includes(code), 'failed share remains available to retry');
    else assert.equal(await page.locator('.sheet textarea').inputValue(), code);
    await page.evaluate(() => { window.idFixture.mode = 'retry'; window.idFixture.calls = 0; });
    if (path === 'link') { await page.evaluate(() => { window.location.hash = ''; }); await page.waitForTimeout(100); }
    await trigger();
    if (path === 'link') await page.getByText('Shared', {exact:true}).first().waitFor();
    else await page.locator('.sheet textarea').waitFor({state:'detached'});
    await page.waitForTimeout(250);
    const items = JSON.parse(await page.evaluate(() => localStorage.getItem('wai.v1.anchors')));
    assert.equal(items.length, 2);
    assert.notEqual(items.find(a => a.name === 'Shared').id, original.id);
    if (path === 'link') assert.equal(new URL(page.url()).hash, '');
    assert.deepEqual(errors, []);
    await ctx.close();
    console.log(`✔ ${locale} ${path} ${mode}: safe failure, bounded retry, original preserved`);
  }
} finally { await browser.close(); }
