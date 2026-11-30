#!/usr/bin/env node
/** Synthetic Capacitor camera/filesystem only; no real camera or disk. */
import assert from 'node:assert/strict';
import { chromium } from 'playwright';
import { installTestIssuer, testPro } from './license-test-fixture.mjs';
const url = process.argv[2] ?? 'http://127.0.0.1:5175/';
const browser = await chromium.launch({ ...(process.env.WAI_CHROMIUM ? { executablePath: process.env.WAI_CHROMIUM } : {}), args: ['--no-sandbox', '--disable-dev-shm-usage'] });
const anchor = { id: 'camera-test', name: 'Photo test', category: 'car', lat: 48, lng: 11, source: 'gps', createdAt: 1, updatedAt: 1, photos: [], voices: [], favorite: false, archived: false, trail: [] };
const words = {
  de: { camera: 'Kamera', timer: 'Park-Timer: Photo test', warning: 'Fotoauswahl läuft', saved: 'Übernahme des Parkschein-Fotos angefragt. Prüfe den Anker; dauerhafte Speicherung ist nicht garantiert.' },
  en: { camera: 'Camera', timer: 'Parking timer: Photo test', warning: 'Photo selection in progress', saved: 'Ticket photo attachment requested. Check the anchor; persistent storage is not guaranteed.' },
};
try {
  for (const locale of ['de', 'en']) {
    const ctx = await browser.newContext({ viewport: { width: 412, height: 900 } });
    await installTestIssuer(ctx);
    await ctx.addInitScript(({ anchor, locale, testPro }) => {
      localStorage.setItem('wai.v1.settings', JSON.stringify({ locale, onboardingDone: true }));
      localStorage.setItem('wai.v1.anchors', JSON.stringify([anchor]));
      localStorage.setItem('wai.v1.license', JSON.stringify(testPro));
      window.fakePhoto = { requests: [], writes: [], pendingWrite: false, resolveWrite: null };
      window.CapacitorCustomPlatform = { name: 'android' };
      window.Capacitor = {
        PluginHeaders: [
          { name: 'Camera', methods: [{ name: 'getPhoto', rtype: 'promise' }] },
          { name: 'Filesystem', methods: ['writeFile', 'getUri'].map(name => ({ name, rtype: 'promise' })) },
          { name: 'App', methods: [ { name: 'addListener', rtype: 'callback' }, { name: 'removeListener', rtype: 'promise' }, { name: 'getLaunchUrl', rtype: 'promise' } ] },
        ],
        nativeCallback: async () => 'test-listener',
        nativePromise: async (plugin, method, opts) => {
          if (plugin === 'App') return {};
          const f = window.fakePhoto;
          if (plugin === 'Camera' && method === 'getPhoto') return new Promise(resolve => f.requests.push(resolve));
          if (plugin === 'Filesystem' && method === 'writeFile') {
            f.writes.push(opts.path);
            if (f.pendingWrite) await new Promise(resolve => { f.resolveWrite = resolve; });
            return { uri: `file:///private/${opts.path}` };
          }
          if (plugin === 'Filesystem' && method === 'getUri') return { uri: `file:///private/${opts.path}` };
          throw Error(`unexpected ${plugin}.${method}`);
        },
      };
    }, { anchor, locale, testPro });
    const page = await ctx.newPage(), errors = [];
    page.on('pageerror', e => errors.push(e.message));
    await page.goto(url);
    const openEditor = async () => { await page.locator('.anchor-card__tap').first().click(); await page.locator('.sheet').waitFor(); };
    const openTimer = async () => { await page.getByRole('button', { name: words[locale].timer, exact: true }).click(); await page.locator('.sheet').waitFor(); };
    const close = async () => { await page.keyboard.press('Escape'); await page.locator('.sheet').waitFor({ state: 'detached' }); };
    const take = () => page.locator('.sheet').getByRole('button', { name: words[locale].camera, exact: true });
    const finishCamera = (index) => page.evaluate((i) => window.fakePhoto.requests[i]({ dataUrl: 'data:image/jpeg;base64,YWJj', format: 'jpeg' }), index);
    const saved = () => page.evaluate(() => JSON.parse(localStorage.getItem('wai.v1.anchors'))[0]);
    const orient = async () => {
      await page.evaluate(() => {
        const name = 'ondeviceorientationabsolute' in window ? 'deviceorientationabsolute' : 'deviceorientation';
        window.dispatchEvent(new DeviceOrientationEvent(name, { alpha: 90, absolute: true }));
      });
      await page.waitForTimeout(100);
    };
    await openEditor();
    await take().click();
    await page.waitForFunction(() => window.fakePhoto.requests.length === 1);
    assert.equal(await take().isDisabled(), true, 'pending camera must not be launched twice');
    await page.getByText(words[locale].warning, { exact: false }).waitFor();
    await close(); await openEditor();
    await orient();
    await take().click(); await page.waitForFunction(() => window.fakePhoto.requests.length === 2);
    await finishCamera(0); await page.waitForTimeout(150);
    assert.equal((await saved()).photos.length, 0, 'late result cannot attach to a reopened editor');
    assert.equal(await page.evaluate(() => window.fakePhoto.writes.length), 0, 'cancelled camera result must not start a file write');
    assert.equal(await take().isDisabled(), true, 'a late older result must not clear the new pending state');
    await finishCamera(1); await page.waitForTimeout(150);
    await page.waitForFunction(() => JSON.parse(localStorage.getItem('wai.v1.anchors'))[0].photos.length === 1);
    assert.equal((await saved()).photos[0].heading, undefined, 'a heading at request time is not the photo direction');
    await close();
    await openTimer();
    await take().click(); await page.waitForFunction(() => window.fakePhoto.requests.length === 3);
    assert.equal(await take().isDisabled(), true);
    await close(); await finishCamera(2); await page.waitForTimeout(150);
    assert.equal((await saved()).photos.length, 1);
    assert.equal(await page.getByText(words[locale].saved, { exact: true }).count(), 0, 'late timer result must not claim success');
    assert.equal(await page.evaluate(() => window.fakePhoto.writes.length), 1);
    await openTimer();
    await page.evaluate(() => { window.fakePhoto.pendingWrite = true; });
    await take().click(); await page.waitForFunction(() => window.fakePhoto.requests.length === 4);
    await finishCamera(3); await page.waitForTimeout(100); await page.waitForFunction(() => !!window.fakePhoto.resolveWrite);
    await close(); await page.evaluate(() => window.fakePhoto.resolveWrite()); await page.waitForTimeout(150);
    assert.equal((await saved()).photos.length, 1, 'write already in flight must not cause a late attachment');
    assert.equal(await page.evaluate(() => window.fakePhoto.writes.length), 2, 'native file may already exist');
    await openTimer(); await page.evaluate(() => { window.fakePhoto.pendingWrite = false; });
    await orient();
    await take().click(); await page.waitForFunction(() => window.fakePhoto.requests.length === 5);
    await finishCamera(4);
    await page.getByText(words[locale].saved, { exact: true }).waitFor();
    await page.waitForTimeout(100);
    assert.equal((await saved()).photos.length, 2, 'current timer request can still complete');
    assert.equal((await saved()).photos[1].heading, undefined, 'a ticket photo has no verified capture direction');
    assert.deepEqual(errors, []);
    await ctx.close();
    console.log(`✔ ${locale}: editor and timer discard late camera results, block duplicate taps and avoid new writes after cancellation`);
  }
} finally { await browser.close(); }
