#!/usr/bin/env node
/** Synthetic browser scenarios for missing and unverified altitude. */
import assert from 'node:assert/strict';
import { chromium } from 'playwright';
import { installTestIssuer, testPro } from './license-test-fixture.mjs';
const url = process.argv[2] ?? 'http://127.0.0.1:5174/';
const browser = await chromium.launch({
  ...(process.env.WAI_CHROMIUM ? { executablePath: process.env.WAI_CHROMIUM } : {}),
  args: ['--no-sandbox', '--disable-dev-shm-usage'],
});
const anchor = {
  id: 'height-fixture', name: 'Height test', category: 'car', lat: 48.1351, lng: 11.582,
  source: 'demo', createdAt: 10000, updatedAt: 10000, accuracy: 6,
  photos: [], voices: [], favorite: false, archived: false, trail: [], floorLabel: '−3',
};
try {
  for (const scenario of [
    { locale: 'de', plan: 'free', altitude: undefined },
    { locale: 'de', plan: 'pro', altitude: undefined },
    { locale: 'en', plan: 'pro', altitude: undefined },
    { locale: 'de', plan: 'pro', altitude: 411 },
    { locale: 'de', plan: 'free', altitude: 420 },
    { locale: 'en', plan: 'pro', altitude: 411, units: 'imperial' },
    { locale: 'en', plan: 'free', altitude: 640 },
    { locale: 'en', plan: 'pro', altitude: 400 },
  ]) {
    const ctx = await browser.newContext({ viewport: { width: 412, height: 900 } });
    await installTestIssuer(ctx);
    await ctx.addInitScript(({ anchor, scenario, testPro }) => {
      localStorage.setItem('wai.v1.settings', JSON.stringify({ locale: scenario.locale, units: scenario.units ?? 'metric', onboardingDone: true }));
      localStorage.setItem('wai.v1.anchors', JSON.stringify([{ ...anchor, altitude: scenario.altitude }]));
      localStorage.setItem('wai.v1.license', JSON.stringify(scenario.plan === 'pro' ? testPro : { plan: 'free' }));
    }, { anchor, scenario, testPro });
    const page = await ctx.newPage();
    const errors = [];
    page.on('pageerror', (e) => errors.push(e.message));
    await page.goto(url);
    await page.getByText(scenario.locale === 'de' ? 'Standort aktiv' : 'Location active', { exact: true }).waitFor();
    await page.locator('.tabbar').getByRole('button', { name: scenario.locale === 'de' ? 'Finden' : 'Find', exact: true }).click();
    const heightCard = page.locator('.card').filter({ hasText: scenario.locale === 'de' ? 'Gespeicherte Etage (selbst eingetragen)' : 'Saved level (entered by you)' });
    await heightCard.waitFor();
    await heightCard.getByText('−3').waitFor();
    if (scenario.altitude === undefined) {
      await heightCard.getByText(scenario.locale === 'de' ? 'Ein Höhenwert fehlt.' : 'An altitude reading is missing.', { exact: false }).waitFor();
    } else {
      await heightCard.getByText(scenario.locale === 'de' ? 'Ungeprüfter Unterschied der Höhenwerte' : 'Unverified difference between altitude readings', { exact: false }).waitFor();
      if (scenario.units === 'imperial') assert.match(await heightCard.innerText(), /ft/);
    }
    const text = await page.locator('.app__body').innerText();
    assert.doesNotMatch(text, /Gleiche Ebene|Same level|Etagen höher|Etagen tiefer|floors up|floors down/);
    if (scenario.plan === 'pro') {
      const tile = page.locator('.tile').filter({ hasText: scenario.locale === 'de' ? 'Höhe' : 'Elevation' }).first();
      await tile.waitFor();
      assert.doesNotMatch(await tile.innerText(), /↑|↓|Gleiche Ebene|Same level/);
      if (scenario.altitude === undefined) assert.match(await tile.innerText(), /—/);
      else assert.match(await tile.innerText(), scenario.locale === 'de' ? /ungeprüft/ : /unverified/);
    }
    assert.deepEqual(errors, []);
    await ctx.close();
    console.log(`✔ ${scenario.locale} ${scenario.plan}, ${scenario.altitude === undefined ? 'missing' : `altitude ${scenario.altitude}`}`);
  }
} finally { await browser.close(); }
