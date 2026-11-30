#!/usr/bin/env node
/** Simulated ID generator, file picker and MediaRecorder; no Android filesystem. */
import assert from 'node:assert/strict';
import { chromium } from 'playwright';
import { installTestIssuer, testPro } from './license-test-fixture.mjs';
const url = process.argv[2] ?? 'http://127.0.0.1:5175/';
const browser = await chromium.launch({ ...(process.env.WAI_CHROMIUM ? { executablePath: process.env.WAI_CHROMIUM } : {}), args: ['--no-sandbox', '--disable-dev-shm-usage'] });
const id = 'a_0000000000000000';
const anchor = { id: 'anchor', name: 'Media identity', category: 'car', lat: 48, lng: 11, source: 'gps', createdAt: 1, updatedAt: 1, photos: [{ id, file: 'data:image/png;base64,YWJj', takenAt: 1 }], voices: [{ id, file: 'data:audio/webm;base64,YWJj', recordedAt: 1, durationMs: 1000, mime: 'audio/webm' }], favorite: false, archived: false, trail: [] };
const words = {
  de: { gallery: 'Galerie', record: 'Aufnehmen', stop: 'Stopp', error: 'Medienverweis konnte nicht sicher hinzugefügt werden', timer: 'Park-Timer: Media identity', camera: 'Kamera', storage: 'Speicherproblem' },
  en: { gallery: 'Gallery', record: 'Record', stop: 'Stop', error: 'Media reference could not be added safely', timer: 'Parking timer: Media identity', camera: 'Camera', storage: 'Storage problem' },
};
try {
  for (const locale of ['de', 'en']) {
    const ctx = await browser.newContext({ viewport: { width: 412, height: 900 } });
    await installTestIssuer(ctx);
    await ctx.addInitScript(({ locale, anchor, testPro }) => {
      if (!sessionStorage.getItem('identity-fixture')) {
        localStorage.setItem('wai.v1.settings', JSON.stringify({ locale, onboardingDone: true }));
        localStorage.setItem('wai.v1.anchors', JSON.stringify([anchor]));
        localStorage.setItem('wai.v1.license', JSON.stringify(testPro));
        sessionStorage.setItem('identity-fixture', 'yes');
      }
      window.idFixture = { mode: 'collision', calls: 0 };
      window.mediaQuota = false;
      const set = Storage.prototype.setItem;
      Storage.prototype.setItem = function(key, value) {
        if (window.mediaQuota && key === 'wai.v1.anchors') throw new DOMException('quota', 'QuotaExceededError');
        return set.call(this, key, value);
      };
      const original = crypto.getRandomValues.bind(crypto);
      Object.defineProperty(crypto, 'getRandomValues', { configurable: true, value: array => {
        window.idFixture.calls++;
        if (window.idFixture.mode === 'collision') return array.fill(0);
        if (window.idFixture.mode === 'retry' && window.idFixture.calls === 1) return array.fill(0);
        return original(array);
      } });
      Object.defineProperty(navigator, 'mediaDevices', { configurable: true, value: { getUserMedia: async () => ({ getTracks: () => [{ stop() {} }] }) } });
      window.MediaRecorder = class {
        static isTypeSupported() { return true; }
        constructor() { this.mimeType = 'audio/webm'; this.state = 'inactive'; }
        start() { this.state = 'recording'; }
        stop() { this.state = 'inactive'; setTimeout(() => { this.ondataavailable?.({ data: new Blob(['test'], { type: 'audio/webm' }) }); this.onstop?.(); }, 10); }
      };
    }, { locale, anchor, testPro });
    const page = await ctx.newPage(), errors = [];
    page.on('pageerror', e => errors.push(e.message));
    await page.goto(url);
    const stored = () => page.evaluate(() => JSON.parse(localStorage.getItem('wai.v1.anchors'))[0]);
    const open = async () => { await page.locator('.anchor-card__tap').first().click(); await page.locator('.sheet').waitFor(); };
    const gallery = async () => {
      const chooser = page.waitForEvent('filechooser');
      await page.locator('.sheet').getByRole('button', { name: words[locale].gallery, exact: true }).click();
      await (await chooser).setFiles({ name: 'pic.png', mimeType: 'image/png', buffer: Buffer.from('photo') });
    };
    const record = async () => {
      await page.locator('.sheet').getByRole('button', { name: words[locale].record, exact: true }).click();
      await page.locator('.sheet').getByRole('button', { name: words[locale].stop, exact: true }).click();
    };
    const warning = () => page.getByText(words[locale].error, { exact: false });
    await open();
    await page.evaluate(() => { window.idFixture.calls = 0; });
    await gallery();
    await warning().waitFor({ timeout: 3500 });
    assert.equal((await stored()).photos.length, 1, 'failed allocation must not persist duplicate photo IDs');
    assert.ok(await page.evaluate(() => window.idFixture.calls) <= 33, 'ID retries are bounded');
    await warning().waitFor({ state: 'detached', timeout: 9000 });
    await record(); await warning().waitFor({ timeout: 3500 });
    assert.equal((await stored()).voices.length, 1, 'failed allocation must not persist duplicate voice IDs');
    await warning().waitFor({ state: 'detached', timeout: 9000 });
    await page.evaluate(() => { window.idFixture.mode = 'retry'; window.idFixture.calls = 0; });
    await gallery();
    await page.waitForTimeout(200);
    assert.equal((await stored()).photos.length, 2, 'fresh ID on retry adds the photo');
    assert.ok(await page.evaluate(() => window.idFixture.calls) >= 2);
    assert.equal(new Set((await stored()).photos.map(p => p.id)).size, 2);
    await page.evaluate(() => { window.idFixture.mode = 'retry'; window.idFixture.calls = 0; });
    await record(); await page.waitForTimeout(200);
    assert.equal((await stored()).voices.length, 2, 'fresh ID on retry adds the voice');
    assert.equal(new Set((await stored()).voices.map(v => v.id)).size, 2);
    const beforeQuota = await stored();
    await page.evaluate(() => { window.idFixture.mode = 'random'; window.mediaQuota = true; });
    await gallery();
    await page.waitForTimeout(150);
    assert.deepEqual(await stored(), beforeQuota, 'quota failure preserves the earlier persisted media');
    assert.equal(await page.locator('.sheet').getByRole('button', { name: locale === 'de' ? 'Foto vom Anker entfernen' : 'Remove photo from anchor' }).count(), 3, 'new photo remains in session only');
    await page.keyboard.press('Escape');
    const alert = page.getByRole('alert').filter({ hasText: words[locale].storage });
    await alert.waitFor();
    await page.evaluate(() => { window.mediaQuota = false; });
    await page.getByRole('button', { name: locale === 'de' ? 'Speichern erneut versuchen' : 'Retry saving', exact: true }).click();
    await alert.waitFor({ state: 'detached' });
    const result = await stored(); assert.equal(result.photos.length, 3);
    await page.reload();
    await page.getByText('Media identity', { exact: true }).first().waitFor();
    assert.deepEqual(await stored(), result);
    assert.equal(await page.getByRole('alert').filter({ hasText: words[locale].storage }).count(), 0, 'valid data must hydrate after reload');
    assert.deepEqual(errors, []); await ctx.close();
    console.log(`✔ ${locale}: ID collisions reject photo/voice safely; retry and simulated quota recovery preserve media`);
    const timerCtx = await browser.newContext({ viewport: { width: 412, height: 900 } });
    await installTestIssuer(timerCtx);
    await timerCtx.addInitScript(({ locale, anchor, testPro }) => {
      localStorage.setItem('wai.v1.settings', JSON.stringify({ locale, onboardingDone: true }));
      localStorage.setItem('wai.v1.anchors', JSON.stringify([anchor]));
      localStorage.setItem('wai.v1.license', JSON.stringify(testPro));
      Object.defineProperty(crypto, 'getRandomValues', { configurable: true, value: array => array.fill(0) });
      window.mediaWrites = 0;
      window.CapacitorCustomPlatform = { name: 'android' };
      window.Capacitor = {
        PluginHeaders: [ { name: 'Camera', methods: [{ name: 'getPhoto', rtype: 'promise' }] }, { name: 'Filesystem', methods: ['writeFile', 'getUri'].map(name => ({ name, rtype: 'promise' })) } ],
        nativePromise: async (plugin, method) => {
          if (plugin === 'Camera' && method === 'getPhoto') return { dataUrl: 'data:image/jpeg;base64,YWJj', format: 'jpeg' };
          if (plugin === 'Filesystem' && method === 'writeFile') { window.mediaWrites++; return {}; }
          if (plugin === 'Filesystem' && method === 'getUri') return { uri: 'file:///private/photos/test.jpg' };
          return {};
        },
      };
    }, { locale, anchor, testPro });
    const timerPage = await timerCtx.newPage();
    await timerPage.goto(url);
    await timerPage.getByRole('button', { name: words[locale].timer, exact: true }).click();
    await timerPage.locator('.sheet').getByRole('button', { name: words[locale].camera, exact: true }).click();
    await timerPage.getByText(words[locale].error, { exact: false }).waitFor();
    assert.equal(await timerPage.evaluate(() => window.mediaWrites), 1, 'native file may already have been written');
    assert.deepEqual(JSON.parse(await timerPage.evaluate(() => localStorage.getItem('wai.v1.anchors')))[0].photos, anchor.photos);
    assert.equal(await timerPage.getByText(locale === 'de' ? 'Übernahme des Parkschein-Fotos angefragt.' : 'Ticket photo attachment requested.', { exact: false }).count(), 0);
    await timerCtx.close();
    console.log(`✔ ${locale}: timer rejects colliding ID without claiming attachment; native file may remain`);
  }
} finally { await browser.close(); }
