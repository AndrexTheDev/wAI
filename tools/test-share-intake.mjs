#!/usr/bin/env node
/** Share intake with isolated synthetic links and simulated native bridge. */
import assert from 'node:assert/strict';
import { chromium } from 'playwright';
const base = process.argv[2] ?? 'http://127.0.0.1:5175/';
const code = (data) => 'WAIX1.' + Buffer.from(JSON.stringify({ v: 1, a: data })).toString('base64url');
const browser = await chromium.launch({ ...(process.env.WAI_CHROMIUM ? { executablePath: process.env.WAI_CHROMIUM } : {}), args: ['--no-sandbox', '--disable-dev-shm-usage'] });
try {
  const context = await browser.newContext({ viewport: { width: 412, height: 900 } });
  await context.addInitScript(() => {
    if (!localStorage.getItem('wai.v1.settings')) localStorage.setItem('wai.v1.settings', JSON.stringify({ locale: 'de', onboardingDone: true }));
    if (!localStorage.getItem('wai.v1.anchors')) localStorage.setItem('wai.v1.anchors', '[]');
  });
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  await page.goto(base + '?other=keep&code=' + code({ n: 'Shared', lat: 48.1, lng: 11.5 }));
  await page.getByText('Shared', { exact: true }).first().waitFor();
  await page.waitForTimeout(1800);
  const anchors = JSON.parse(await page.evaluate(() => localStorage.getItem('wai.v1.anchors')));
  assert.equal(anchors.length, 1, 'a query link without a timestamp must be consumed only once');
  assert.equal(new URL(page.url()).search, '?other=keep', 'consumed share parameter is removed, unrelated query preserved');
  assert.deepEqual(errors, []);
  await page.reload();
  await page.getByText('Shared', { exact: true }).first().waitFor();
  assert.equal(JSON.parse(await page.evaluate(() => localStorage.getItem('wai.v1.anchors'))).length, 1);
  const nextCode = code({ n: 'Second', lat: 49, lng: 12, t: 10000 });
  await page.evaluate(c => { window.location.hash = c; }, nextCode);
  await page.getByText('Second', { exact: true }).first().waitFor();
  assert.equal(new URL(page.url()).hash, '');
  assert.equal(new URL(page.url()).search, '?other=keep');
  assert.equal(JSON.parse(await page.evaluate(() => localStorage.getItem('wai.v1.anchors'))).length, 2);
  await context.close();
  console.log('✔ query and subsequent hash shares are consumed once; unrelated URL state is retained');
  {
    const context = await browser.newContext({ viewport: { width: 412, height: 900 } });
    await context.addInitScript(() => {
      localStorage.setItem('wai.v1.settings', JSON.stringify({ locale: 'en', onboardingDone: true }));
      localStorage.setItem('wai.v1.anchors', '[]');
    });
    const page = await context.newPage();
    const errors = [];
    page.on('pageerror', error => errors.push(error.message));
    await page.goto(base + '?code=%E0%A4%A');
    await page.locator('.tabbar').waitFor();
    await page.waitForTimeout(500);
    assert.equal(JSON.parse(await page.evaluate(() => localStorage.getItem('wai.v1.anchors'))).length, 0);
    assert.deepEqual(errors, []);
    await context.close();
    console.log('✔ malformed percent escapes do not crash the app or import an anchor');
  }
  {
    const existing = { id: 'manual-original', name: 'Same', category: 'other', lat: 48.1, lng: 11.5, source: 'import', createdAt: 10000, updatedAt: 10000, note: 'old note', photos: [], voices: [], favorite: false, archived: false, trail: [] };
    const context = await browser.newContext({ viewport: { width: 412, height: 900 } });
    await context.addInitScript(({ existing }) => {
      localStorage.setItem('wai.v1.settings', JSON.stringify({ locale: 'de', onboardingDone: true }));
      localStorage.setItem('wai.v1.anchors', JSON.stringify([existing]));
    }, { existing });
    const page = await context.newPage();
    const errors = [];
    page.on('pageerror', error => errors.push(error.message));
    await page.goto(base);
    await page.locator('.anchor-card__tap').first().click();
    await page.getByRole('button', { name: 'Teilen', exact: true }).click();
    const sheet = page.locator('.sheet');
    const input = sheet.locator('textarea');
    for (const invalid of ['?code=%E0%A4%A', 'WAIX1.' + 'A'.repeat(1024 * 1024)]) {
      await input.fill(invalid);
      await sheet.getByRole('button', { name: 'Importieren', exact: true }).click();
      await page.getByText('Dieser Code ist kein gültiger wAI-Anker.', { exact: true }).last().waitFor();
      assert.equal(JSON.parse(await page.evaluate(() => localStorage.getItem('wai.v1.anchors'))).length, 1);
    }
    const differentNote = code({ n: 'Same', cat: 'other', lat: 48.1, lng: 11.5, t: 10000, note: 'new note' });
    await input.fill(differentNote);
    await sheet.getByRole('button', { name: 'Importieren', exact: true }).click();
    await sheet.waitFor({ state: 'detached' });
    await page.waitForTimeout(200);
    const anchors = JSON.parse(await page.evaluate(() => localStorage.getItem('wai.v1.anchors')));
    assert.deepEqual(anchors.map(a => a.note).sort(), ['new note', 'old note']);
    assert.deepEqual(errors, []);
    await context.close();
    console.log('✔ manual share rejects malformed/oversized input and preserves distinct notes');
  }
  for (const delayLaunch of [false, true]) {
    const context = await browser.newContext({ viewport: { width: 412, height: 900 } });
    const incoming = code({ n: 'Native shared', lat: 50, lng: 8 });
    await context.addInitScript(({ incoming, delayLaunch }) => {
      localStorage.setItem('wai.v1.settings', JSON.stringify({ locale: 'en', onboardingDone: true }));
      localStorage.setItem('wai.v1.anchors', '[]');
      window.appFixture = { active: {}, sequence: 0, launchCalls: 0, registrations: 0, launch: 'wai://anchor/' + incoming, delayLaunch, resolveLaunch: null };
      window.CapacitorCustomPlatform = { name: 'android' };
      window.Capacitor = {
        PluginHeaders: [{ name: 'App', methods: [
          { name: 'addListener', rtype: 'callback' }, { name: 'removeListener', rtype: 'promise' },
          { name: 'getLaunchUrl', rtype: 'promise' },
        ] }],
        nativeCallback: async (plugin, method, opts, callback) => {
          if (plugin !== 'App' || method !== 'addListener') throw Error('unexpected listener');
          const f = window.appFixture;
          const id = String(++f.sequence);
          f.registrations++;
          f.active[id] = { event: opts.eventName, callback };
          if (opts.eventName === 'appUrlOpen') document.documentElement.dataset.appListener = 'ready';
          return id;
        },
        nativePromise: async (plugin, method, opts) => {
          if (plugin !== 'App') throw Error('unsupported fixture');
          const f = window.appFixture;
          if (method === 'getLaunchUrl') { f.launchCalls++; if (f.delayLaunch) await new Promise(resolve => { f.resolveLaunch = resolve; document.documentElement.dataset.launchPending = 'yes'; }); return { url: f.launch }; }
          if (method === 'removeListener') { delete f.active[opts.callbackId]; return {}; }
          throw Error('unexpected fixture method');
        },
      };
    }, { incoming, delayLaunch });
    const page = await context.newPage();
    const errors = [];
    page.on('pageerror', error => errors.push(error.message));
    await page.goto(base);
    await page.locator('html[data-app-listener=ready]').waitFor({ state: 'attached' });
    if (delayLaunch) await page.locator('html[data-launch-pending=yes]').waitFor({ state: 'attached' });
    else await page.getByText('Native shared', { exact: true }).first().waitFor();
    await page.evaluate(() => {
      const f = window.appFixture;
      Object.values(f.active).filter(listener => listener.event === 'appUrlOpen').forEach(listener => listener.callback({ url: f.launch }));
    });
    await page.getByText('Native shared', { exact: true }).first().waitFor();
    await page.waitForTimeout(delayLaunch ? 2200 : 1800);
    if (delayLaunch) {
      await page.evaluate(() => window.appFixture.resolveLaunch());
      await page.waitForTimeout(300);
    }
    assert.equal(JSON.parse(await page.evaluate(() => localStorage.getItem('wai.v1.anchors'))).length, 1);
    assert.equal(await page.evaluate(() => window.appFixture.launchCalls), 1, 'launch URL must not be reread on sensor/store renders');
    assert.equal(await page.evaluate(() => Object.values(window.appFixture.active).filter(listener => listener.event === 'appUrlOpen').length), 1);
    assert.equal(await page.evaluate(() => Object.values(window.appFixture.active).filter(listener => listener.event === 'backButton').length), 1);
    assert.deepEqual(errors, []);
    await context.close();
    console.log(`✔ simulated native ${delayLaunch ? 'delayed launch' : 'launch'} + duplicate event: single intake and stable listener`);
  }
} finally { await browser.close(); }
