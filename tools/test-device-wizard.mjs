#!/usr/bin/env node
/** Browser fixture for the test-only wizard; not an Android device test. */
import assert from 'node:assert/strict';
import path from 'node:path';
import { createServer } from 'vite';
import { chromium } from 'playwright';
const app = path.resolve('packages/app');
const browser = await chromium.launch({ ...(process.env.WAI_CHROMIUM ? { executablePath: process.env.WAI_CHROMIUM } : {}), args: ['--no-sandbox', '--disable-dev-shm-usage'] });
const oldFlag = process.env.VITE_WAI_TEST_BUILD;
const oldCommit = process.env.VITE_WAI_TEST_COMMIT;
async function serverFor(test) {
  if (test) { process.env.VITE_WAI_TEST_BUILD = '1'; process.env.VITE_WAI_TEST_COMMIT = 'fixture-commit'; }
  else { delete process.env.VITE_WAI_TEST_BUILD; delete process.env.VITE_WAI_TEST_COMMIT; }
  const server = await createServer({ root: app, configFile: path.join(app, 'vite.config.ts'), server: { host: '127.0.0.1', port: 0, strictPort: true }, logLevel: 'error' });
  await server.listen();
  const address = server.httpServer.address();
  if (!address || typeof address === 'string') throw Error('No test server address');
  return { server, url: `http://127.0.0.1:${address.port}/` };
}
try {
  {
    const {server, url} = await serverFor(true);
    try {
      for (const locale of ['de', 'en']) {
        const context = await browser.newContext({ viewport: { width: 320, height: 700 } });
        await context.addInitScript(locale => {
          if (!sessionStorage.getItem('setup')) {
            sessionStorage.setItem('setup', 'yes');
            localStorage.setItem('wai.v1.settings', JSON.stringify({ locale, onboardingDone: true }));
            localStorage.setItem('wai.v1.anchors', JSON.stringify([{ id:'private-id', name:'PRIVATE-ANCHOR-NAME', category:'car', lat:48.1, lng:11.5, source:'gps', createdAt:10000, updatedAt:10000, photos:[], voices:[], favorite:false, archived:false }]));
            localStorage.setItem('wai.v1.license', JSON.stringify({plan:'free',token:'PRIVATE-TOKEN'}));
          }
          Object.defineProperty(navigator, 'share', { configurable:true, value: async (data) => { window.sharedTestReport = data.text; } });
        }, locale);
        const page = await context.newPage();
        const errors = []; page.on('pageerror', e => errors.push(e.message));
        await page.goto(url);
        await page.evaluate(() => { document.documentElement.style.fontSize = '200%'; });
        const navBoxes = await page.locator('.tabbar button').evaluateAll(buttons => buttons.map(button => {
          const r = button.getBoundingClientRect(); return {left:r.left, right:r.right};
        }));
        for (let i = 0; i < navBoxes.length; i++) {
          assert.ok(navBoxes[i].left >= 0 && navBoxes[i].right <= 320, 'all test navigation buttons remain inside viewport');
          if (i) assert.ok(navBoxes[i-1].right <= navBoxes[i].left, 'test navigation buttons do not overlap');
        }
        const open = page.locator('.tabbar').getByRole('button', { name: locale === 'de' ? 'Testplan' : 'Test plan', exact:true });
        await open.click();
        const sheet = page.getByRole('dialog');
        await sheet.getByRole('button', { name:locale === 'de' ? 'Automatische Kurzprüfung starten' : 'Run automatic checks' }).click();
        await sheet.getByText(locale === 'de' ? 'Automatische Prüfung abgeschlossen.' : 'Automatic checks completed.', { exact:false }).waitFor();
        await sheet.getByRole('button', { name:locale === 'de' ? 'Bestanden' : 'Passed', exact:true }).click();
        await sheet.getByLabel(locale === 'de' ? 'Beobachtung (freiwillig, keine privaten Daten)' : 'Observation (optional, no private data)').fill('fixture note');
        await sheet.getByRole('button', { name:locale === 'de' ? 'Notiz speichern' : 'Save note' }).click();
        await sheet.getByRole('button', { name:locale === 'de' ? 'Free testen' : 'Test Free' }).click();
        assert.equal(await sheet.getByRole('button', { name:locale === 'de' ? 'Free testen' : 'Test Free' }).getAttribute('aria-pressed'), 'true');
        await sheet.getByRole('button', { name:locale === 'de' ? 'Nächster Schritt' : 'Next step' }).click();
        await page.evaluate(() => window.dispatchEvent(new ErrorEvent('error', {message:'SECRET-ERROR-TEXT'})));
        await sheet.getByText(locale === 'de' ? 'Bericht vor dem Teilen ansehen' : 'Review report before sharing').click();
        const report = JSON.parse(await sheet.getByLabel(locale === 'de' ? 'Bericht vor dem Teilen ansehen' : 'Review report before sharing').inputValue());
        assert.equal(report.commit, 'fixture-commit');
        assert.equal(report.results.onboarding, 'pass');
        assert.equal(report.plan, 'free');
        assert.ok(report.events.some(x => x.type === 'manual-note' && x.note === 'fixture note'));
        const checks = report.events.find(x => x.type === 'automatic-check');
        for (const check of ['math', 'codec', 'storage', 'backupRoundTrip', 'staleFixRejected', 'legacyProximityBlocked', 'malformedLicenseRejected']) assert.equal(checks.data[check], true, check);
        assert.ok(report.events.some(x => x.type === 'javascript-error'));
        const serialized = JSON.stringify(report);
        for (const secret of ['PRIVATE-ANCHOR-NAME', 'PRIVATE-TOKEN', 'SECRET-ERROR-TEXT', '48.1', '11.5']) assert.ok(!serialized.includes(secret), `excluded ${secret}`);
        await sheet.getByRole('button', { name:locale === 'de' ? 'Bericht teilen' : 'Share report' }).click();
        assert.equal(JSON.parse(await page.evaluate(() => window.sharedTestReport)).results.onboarding, 'pass');
        await page.reload();
        await open.click();
        await page.getByRole('button', { name:locale === 'de' ? 'Free testen' : 'Test Free' }).waitFor();
        assert.equal(await page.getByRole('button', { name:locale === 'de' ? 'Free testen' : 'Test Free' }).getAttribute('aria-pressed'), 'true');
        assert.equal(JSON.parse(await page.evaluate(() => localStorage.getItem('wai.device-test.log.v1'))).results.onboarding, 'pass');
        assert.deepEqual(errors, []);
        await context.close();
        console.log(`✔ ${locale}: wizard, results, Pro/Free, automatic checks, privacy, share and reload`);
      }
      {
        const context = await browser.newContext();
        await context.addInitScript(() => {
          localStorage.setItem('wai.v1.settings', JSON.stringify({ locale:'de', onboardingDone:true }));
          const original = Storage.prototype.setItem;
          Storage.prototype.setItem = function(key, value) {
            if (key === 'wai.device-test.log.v1') throw new DOMException('quota', 'QuotaExceededError');
            return original.call(this, key, value);
          };
          Object.defineProperty(navigator, 'share', { configurable:true, value: async (data) => { window.sharedTestReport = data.text; } });
        });
        const page = await context.newPage(); await page.goto(url);
        await page.locator('.tabbar').getByRole('button', { name:'Testplan', exact:true }).click();
        const sheet = page.getByRole('dialog');
        await sheet.getByRole('alert').filter({ hasText:'Testprotokoll konnte nicht dauerhaft gespeichert werden' }).waitFor();
        await sheet.getByRole('button', { name:'Bestanden', exact:true }).click();
        await sheet.getByRole('button', { name:'Bericht teilen' }).click();
        const report = JSON.parse(await page.evaluate(() => window.sharedTestReport));
        assert.equal(report.diagnosticsStorageFailed, true);
        assert.equal(report.results.onboarding, 'pass', 'volatile result is still exportable');
        await context.close();
        console.log('✔ storage failure is visible and volatile results can still be shared');
      }
    } finally { await server.close(); }
  }
  {
    const {server, url} = await serverFor(false);
    try {
      const context = await browser.newContext();
      await context.addInitScript(() => { localStorage.setItem('wai.v1.settings', JSON.stringify({ locale:'de', onboardingDone:true })); localStorage.setItem('wai.device-test.plan','pro'); });
      const page = await context.newPage(); await page.goto(url);
      await page.locator('.tabbar').waitFor();
      assert.equal(await page.getByRole('button', { name:'Testplan', exact:true }).count(), 0);
      assert.equal(await page.locator('.mini-badge--pro').count(), 0, 'normal build must not honor test-plan data');
      await context.close();
      console.log('✔ normal build excludes wizard entry and test-plan entitlement');
    } finally { await server.close(); }
  }
} finally {
  if (oldFlag === undefined) delete process.env.VITE_WAI_TEST_BUILD; else process.env.VITE_WAI_TEST_BUILD = oldFlag;
  if (oldCommit === undefined) delete process.env.VITE_WAI_TEST_COMMIT; else process.env.VITE_WAI_TEST_COMMIT = oldCommit;
  await browser.close();
}
