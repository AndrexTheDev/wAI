#!/usr/bin/env node
/** Synthetic Capacitor back events in an isolated browser, not a device test. */
import assert from 'node:assert/strict';
import { chromium } from 'playwright';
import { installTestIssuer, testPro } from './license-test-fixture.mjs';
const url = process.argv[2] ?? 'http://127.0.0.1:5175/';
const fixture = { id: 'back-fixture', name: 'Back test', category: 'other', lat: 48.1, lng: 11.5, source: 'gps', createdAt: 10000, updatedAt: 10000, photos: [], voices: [], favorite: false, archived: false, trail: [] };
const browser = await chromium.launch({ ...(process.env.WAI_CHROMIUM ? { executablePath: process.env.WAI_CHROMIUM } : {}), args: ['--no-sandbox', '--disable-dev-shm-usage'] });
async function makePage(onboardingDone, { quota = false, holdGeo = false, audio = false, locale = 'de' } = {}) {
  const context = await browser.newContext({ viewport: { width: 412, height: 900 } });
  await installTestIssuer(context);
  await context.addInitScript(({ fixture, onboardingDone, quota, holdGeo, audio, locale, testPro }) => {
    localStorage.setItem('wai.v1.settings', JSON.stringify({ locale, onboardingDone }));
    localStorage.setItem('wai.v1.anchors', JSON.stringify([fixture]));
    if (quota) {
      const set = Storage.prototype.setItem;
      Storage.prototype.setItem = function (key, value) {
        if (key === 'wai.v1.anchors') throw new DOMException('quota', 'QuotaExceededError');
        return set.call(this, key, value);
      };
    }
    window.backFixture = { listeners: {}, next: 0, calls: [], failMinimize: false, delayMinimize: false, resolveMinimize: null, holdGeo, geoRequests: 0 };
    if (audio) {
      localStorage.setItem('wai.v1.license', JSON.stringify(testPro));
      window.backAudio = { tracks: [], delay: false, resolve: null };
      const stream = () => {
        const track = { stopped: false, stop() { this.stopped = true; } };
        window.backAudio.tracks.push(track);
        return { getTracks: () => [track] };
      };
      Object.defineProperty(navigator, 'mediaDevices', { configurable: true, value: {
        getUserMedia: () => window.backAudio.delay
          ? new Promise(resolve => { window.backAudio.resolve = () => resolve(stream()); document.documentElement.dataset.audioPending = 'yes'; })
          : Promise.resolve(stream()),
      } });
      window.MediaRecorder = class {
        static isTypeSupported() { return true; }
        constructor() { this.state = 'inactive'; this.mimeType = 'audio/webm'; }
        start() { this.state = 'recording'; }
        stop() { this.state = 'inactive'; setTimeout(() => this.onstop?.(), 0); }
      };
    }
    window.CapacitorCustomPlatform = { name: 'android' };
    window.Capacitor = {
      PluginHeaders: [{ name: 'Geolocation', methods: [
        { name: 'getCurrentPosition', rtype: 'promise' }, { name: 'checkPermissions', rtype: 'promise' },
      ] }, { name: 'App', methods: [
        { name: 'addListener', rtype: 'callback' }, { name: 'removeListener', rtype: 'promise' },
        { name: 'getLaunchUrl', rtype: 'promise' }, { name: 'minimizeApp', rtype: 'promise' }, { name: 'exitApp', rtype: 'promise' },
      ] }],
      nativeCallback: async (plugin, method, opts, callback) => {
        if (plugin !== 'App' || method !== 'addListener') throw Error('unexpected callback');
        const f = window.backFixture;
        const id = String(++f.next);
        f.listeners[id] = { event: opts.eventName, callback };
        if (opts.eventName === 'backButton') document.documentElement.dataset.backListener = 'ready';
        return id;
      },
      nativePromise: async (plugin, method, opts) => {
        const f = window.backFixture;
        if (plugin === 'Geolocation') {
          if (method === 'checkPermissions') { if (f.holdGeo) await new Promise(() => {}); return { location: 'denied' }; }
          if (method === 'getCurrentPosition') {
            f.geoRequests++;
            if (f.holdGeo) await new Promise(() => {});
            throw Error('no position');
          }
        }
        if (plugin !== 'App') throw Error('unsupported fixture plugin');
        if (method === 'getLaunchUrl') return {};
        if (method === 'removeListener') { delete f.listeners[opts.callbackId]; return {}; }
        if (method === 'minimizeApp' || method === 'exitApp') {
          f.calls.push(method);
          if (f.failMinimize) throw Error('simulated failure');
          if (f.delayMinimize) await new Promise(resolve => { f.resolveMinimize = resolve; });
          return {};
        }
        throw Error('unexpected method');
      },
    };
  }, { fixture, onboardingDone, quota, holdGeo, audio, locale, testPro });
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  await page.goto(url);
  return { context, page, errors };
}
const fireBack = page => page.evaluate(() => {
  const entries = Object.values(window.backFixture.listeners).filter(entry => entry.event === 'backButton');
  for (const entry of entries) entry.callback({ canGoBack: false });
  return entries.length;
});
try {
  const { context, page, errors } = await makePage(true);
  await page.locator('html[data-back-listener=ready]').waitFor({ state: 'attached' });
  await page.locator('.anchor-card__tap').first().click();
  await page.locator('.sheet input').first().fill('Changed via back');
  await page.locator('.sheet .btn--danger').click();
  await page.getByRole('alertdialog').waitFor();
  const rapid = await page.evaluate(() => {
    const entries = Object.values(window.backFixture.listeners).filter(entry => entry.event === 'backButton');
    for (const entry of entries) { entry.callback({ canGoBack: false }); entry.callback({ canGoBack: false }); }
    return entries.length;
  });
  assert.equal(rapid, 1, 'Android back must have exactly one active handler');
  await page.getByRole('alertdialog').waitFor({ state: 'detached' });
  await page.locator('.sheet').waitFor();
  assert.equal(JSON.parse(await page.evaluate(() => localStorage.getItem('wai.v1.anchors'))).length, 1);
  assert.equal(await page.locator('.sheet input').first().inputValue(), 'Changed via back');
  assert.equal(await fireBack(page), 1);
  await page.locator('.sheet').waitFor({ state: 'detached' });
  assert.deepEqual(await page.evaluate(() => window.backFixture.calls), []);
  await page.getByText('Changed via back', { exact: true }).first().waitFor();
  assert.equal(JSON.parse(await page.evaluate(() => localStorage.getItem('wai.v1.anchors')))[0].name, 'Changed via back');
  // The top sheet of two is dismissed first, without saving or closing its parent.
  await page.locator('.anchor-card__tap').first().click();
  await page.locator('.sheet').getByRole('button', { name: /Favorit/ }).click();
  await page.locator('.sheet').nth(1).waitFor();
  await fireBack(page);
  await page.locator('.sheet').nth(1).waitFor({ state: 'detached' });
  assert.equal(await page.locator('.sheet').count(), 1);
  await fireBack(page);
  await page.locator('.sheet').waitFor({ state: 'detached' });
  // Non-root tabs return to anchors, not force exit or WebView history.
  await page.locator('.tabbar').getByRole('button', { name: 'Einstellungen', exact: true }).click();
  await fireBack(page);
  await page.locator('.tabbar [aria-current="page"]').getByText('Anker', { exact: true }).waitFor();
  await page.locator('.tabbar').getByRole('button', { name: 'Finden', exact: true }).click();
  await fireBack(page);
  await page.locator('.tabbar [aria-current="page"]').getByText('Anker', { exact: true }).waitFor();
  assert.deepEqual(await page.evaluate(() => window.backFixture.calls), []);
  await page.evaluate(() => { window.backFixture.delayMinimize = true; });
  await fireBack(page);
  await fireBack(page);
  assert.deepEqual(await page.evaluate(() => window.backFixture.calls), ['minimizeApp']);
  await page.evaluate(() => { window.backFixture.resolveMinimize(); window.backFixture.delayMinimize = false; });
  await page.waitForTimeout(50);
  await page.evaluate(() => { window.backFixture.failMinimize = true; });
  await fireBack(page);
  await page.getByText('Die App konnte nicht in den Hintergrund gelegt werden.', { exact: false }).waitFor();
  assert.deepEqual(await page.evaluate(() => window.backFixture.calls), ['minimizeApp', 'minimizeApp']);
  assert.deepEqual(errors, []);
  await context.close();
  console.log('✔ top modal, editor commit, tab navigation, root minimization and failure');
  {
    const { context, page, errors } = await makePage(false, { holdGeo: true });
    await page.locator('html[data-back-listener=ready]').waitFor({ state: 'attached' });
    await page.getByRole('heading', { name: 'Ein Tipp reicht' }).waitFor();
    await page.getByRole('button', { name: 'Weiter', exact: true }).click();
    await page.getByRole('heading', { name: 'Umgebung mitnehmen' }).waitFor();
    await fireBack(page);
    await page.getByRole('heading', { name: 'Ein Tipp reicht' }).waitFor();
    assert.deepEqual(await page.evaluate(() => window.backFixture.calls), []);
    await fireBack(page);
    assert.deepEqual(await page.evaluate(() => window.backFixture.calls), ['minimizeApp']);
    for (let i = 0; i < 3; i++) await page.getByRole('button', { name: 'Weiter', exact: true }).click();
    await page.getByRole('button', { name: 'Standort erneut prüfen' }).click();
    await page.getByRole('button', { name: 'Lädt …' }).waitFor();
    await fireBack(page);
    await page.getByRole('button', { name: 'Lädt …' }).waitFor();
    assert.deepEqual(await page.evaluate(() => window.backFixture.calls), ['minimizeApp']);
    assert.deepEqual(errors, []);
    await context.close();
    console.log('✔ onboarding goes back one step and holds position during a pending permission request');
  }
  {
    const { context, page, errors } = await makePage(true, { audio: true });
    await page.locator('html[data-back-listener=ready]').waitFor({ state: 'attached' });
    await page.locator('.anchor-card__tap').first().click();
    await page.getByRole('button', { name: 'Aufnehmen', exact: true }).click();
    await page.getByRole('button', { name: 'Stopp', exact: true }).waitFor();
    await fireBack(page);
    await page.locator('.sheet').waitFor({ state: 'detached' });
    assert.equal(await page.evaluate(() => window.backAudio.tracks[0].stopped), true);
    assert.equal(JSON.parse(await page.evaluate(() => localStorage.getItem('wai.v1.anchors')))[0].voices.length, 0);
    await page.locator('.anchor-card__tap').first().click();
    await page.evaluate(() => { window.backAudio.delay = true; });
    await page.getByRole('button', { name: 'Aufnehmen', exact: true }).click();
    await page.locator('html[data-audio-pending=yes]').waitFor({ state: 'attached' });
    await fireBack(page);
    await page.locator('.sheet').waitFor({ state: 'detached' });
    await page.evaluate(() => window.backAudio.resolve());
    await page.waitForTimeout(100);
    assert.equal(await page.evaluate(() => window.backAudio.tracks[1].stopped), true);
    assert.equal(JSON.parse(await page.evaluate(() => localStorage.getItem('wai.v1.anchors')))[0].voices.length, 0);
    assert.deepEqual(errors, []);
    await context.close();
    console.log('✔ Back cancels active and delayed synthetic microphone recordings');
  }
  {
    const { context, page, errors } = await makePage(false, { quota: true });
    await page.locator('html[data-back-listener=ready]').waitFor({ state: 'attached' });
    await page.getByRole('alert').first().waitFor();
    await fireBack(page);
    const dialog = page.getByRole('alertdialog');
    await dialog.getByText('Es gibt ein Speicherproblem.', { exact: false }).waitFor();
    assert.deepEqual(await page.evaluate(() => window.backFixture.calls), []);
    await fireBack(page);
    await dialog.waitFor({ state: 'detached' });
    await page.getByRole('heading', { name: 'Ein Tipp reicht' }).waitFor();
    assert.deepEqual(errors, []);
    await context.close();
    console.log('✔ onboarding storage warning is also protected before backgrounding');
  }
  for (const locale of ['de', 'en']) {
    const { context, page, errors } = await makePage(true, { quota: true, locale });
    await page.locator('html[data-back-listener=ready]').waitFor({ state: 'attached' });
    await page.getByRole('alert').first().waitFor();
    await fireBack(page);
    let dialog = page.getByRole('alertdialog');
    await dialog.getByText(locale === 'de' ? 'Es gibt ein Speicherproblem.' : 'There is a storage problem.', { exact: false }).waitFor();
    assert.deepEqual(await page.evaluate(() => window.backFixture.calls), []);
    await fireBack(page);
    await dialog.waitFor({ state: 'detached' });
    assert.deepEqual(await page.evaluate(() => window.backFixture.calls), []);
    await fireBack(page);
    dialog = page.getByRole('alertdialog');
    await dialog.getByRole('button', { name: locale === 'de' ? 'In den Hintergrund' : 'Move to background', exact: true }).click();
    await dialog.waitFor({ state: 'detached' });
    assert.deepEqual(await page.evaluate(() => window.backFixture.calls), ['minimizeApp']);
    assert.equal(JSON.parse(await page.evaluate(() => localStorage.getItem('wai.v1.anchors')))[0].id, fixture.id);
    assert.deepEqual(errors, []);
    await context.close();
    console.log(`✔ ${locale}: storage warning requires confirmation before backgrounding; Back cancels safely`);
  }
} finally { await browser.close(); }
