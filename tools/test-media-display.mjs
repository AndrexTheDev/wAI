#!/usr/bin/env node
/** Fake Capacitor bridge and local asset responses; not an Android WebView test. */
import assert from 'node:assert/strict';
import { chromium } from 'playwright';
import { installTestIssuer, testPro } from './license-test-fixture.mjs';
const url = process.argv[2] ?? 'http://127.0.0.1:5175/';
const browser = await chromium.launch({ ...(process.env.WAI_CHROMIUM ? { executablePath: process.env.WAI_CHROMIUM } : {}), args: ['--no-sandbox', '--disable-dev-shm-usage'] });
const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jRZ8AAAAASUVORK5CYII=', 'base64');
const anchor = { id: 'one', name: 'Media target', category: 'car', lat: 48, lng: 11, source: 'gps', createdAt: 1, updatedAt: 1, photos: [
  { id: 'native', file: 'file:///data/user/0/dev.andrexthedev.wai/files/photos/example.png', takenAt: 1, heading: 225 },
  { id: 'inline', file: `data:image/png;base64,${png.toString('base64')}`, takenAt: 1 },
  { id: 'bad', file: 'https://tracking.example/secret.png', takenAt: 1 },
  { id: 'missing', file: 'file:///data/user/0/dev.andrexthedev.wai/files/photos/missing.png', takenAt: 1 },
], voices: [ { id: 'voice', file: 'file:///data/user/0/dev.andrexthedev.wai/files/voice/example.webm', durationMs: 5000, recordedAt: 1, mime: 'audio/webm' }, { id: 'unsafe', file: 'https://tracking.example/audio.webm', durationMs: 6000, recordedAt: 1, mime: 'audio/webm' } ], favorite: false, archived: false, trail: [] };
const words = { de: { timer: 'Park-Timer: Media target', find: 'Finden', photo: 'Foto', unavailable: 'Foto nicht verfügbar', audioError: 'Sprachnotiz kann nicht wiedergegeben werden', direction: 'Aufnahmerichtung ist nicht verlässlich bekannt' }, en: { timer: 'Parking timer: Media target', find: 'Find', photo: 'Photo', unavailable: 'Photo unavailable', audioError: 'Voice note could not be played', direction: 'Photo direction is not reliably known' } };
try {
  for (const locale of ['de', 'en']) for (const pro of [true, false]) {
    const context = await browser.newContext({ viewport: { width: 412, height: 900 } });
    if (pro) await installTestIssuer(context);
    await context.route('**/_capacitor_file_/**', route => route.request().url().includes('missing') ? route.fulfill({ status: 404, body: 'missing' }) : route.fulfill({ status: 200, contentType: 'image/png', body: png }));
    await context.addInitScript(({ anchor, locale, testPro, pro }) => {
      localStorage.setItem('wai.v1.settings', JSON.stringify({ locale, onboardingDone: true }));
      localStorage.setItem('wai.v1.anchors', JSON.stringify([anchor]));
      if (pro) localStorage.setItem('wai.v1.license', JSON.stringify(testPro));
      window.mediaTest = { audio: [], fail: false, stopped: 0, converted: [] };
      window.CapacitorCustomPlatform = { name: 'android' };
      window.Capacitor = {
        convertFileSrc: path => { window.mediaTest.converted.push(path); return `${location.origin}/_capacitor_file_` + path.slice('file://'.length); },
        PluginHeaders: [{ name: 'Geolocation', methods: [ { name: 'checkPermissions', rtype: 'promise' }, { name: 'getCurrentPosition', rtype: 'promise' }, { name: 'watchPosition', rtype: 'callback' }, { name: 'clearWatch', rtype: 'promise' } ] }],
        nativeCallback: async () => 'watch-id',
        nativePromise: async (plugin, method) => {
          if (plugin === 'Geolocation' && method === 'checkPermissions') return { location: 'granted', coarseLocation: 'granted' };
          if (plugin === 'Geolocation' && method === 'getCurrentPosition') return { coords: { latitude: 48, longitude: 11, accuracy: 4 }, timestamp: Date.now() };
          return {};
        },
      };
      window.Audio = class {
        constructor(src) { this.src = src; window.mediaTest.audio.push(this); }
        play() { return window.mediaTest.fail ? Promise.reject(Error('synthetic playback failure')) : Promise.resolve(); }
        pause() { window.mediaTest.stopped++; }
      };
    }, { anchor, locale, testPro, pro });
    const page = await context.newPage(), errors = [], outside = [];
    page.on('pageerror', e => errors.push(e.message));
    page.on('request', request => { if (request.url().startsWith('https://tracking.example')) outside.push(request.url()); });
    await page.goto(url);
    await page.locator('.anchor-card__tap').first().click();
    const sheet = page.locator('.sheet');
    const images = sheet.locator('img.reference-photo');
    await images.first().waitFor();
    assert.ok((await images.first().getAttribute('src')).includes('/_capacitor_file_/data/'), 'native photo converted for WebView');
    await images.first().evaluate(img => img.decode());
    assert.ok((await images.nth(1).getAttribute('src')).startsWith('data:image/'));
    await images.nth(1).evaluate(img => img.decode());
    await sheet.locator('.reference-photo--unavailable').nth(1).waitFor();
    const voice = sheet.getByRole('button', { name: '5s', exact: true });
    await voice.click();
    assert.ok((await page.evaluate(() => window.mediaTest.audio[0].src)).includes('/_capacitor_file_/data/'));
    await page.keyboard.press('Escape');
    assert.equal(await page.evaluate(() => window.mediaTest.stopped), 1, 'closing editor stops audio');
    await page.locator('.anchor-card__tap').first().click();
    await page.locator('.sheet').getByRole('button', { name: '5s', exact: true }).waitFor();
    await page.keyboard.press('Escape');
    await page.getByRole('button', { name: words[locale].timer, exact: true }).click();
    assert.ok((await page.locator('.sheet img.reference-photo').first().getAttribute('src')).includes('/_capacitor_file_/data/'));
    await page.keyboard.press('Escape');
    await page.locator('.tabbar').getByRole('button', { name: words[locale].find, exact: true }).click();
    if (!pro) await page.getByRole('tab', { name: words[locale].photo, exact: true }).click();
    const findImages = page.locator('img.reference-photo');
    await findImages.first().waitFor();
    await page.getByText(words[locale].direction, { exact: false }).waitFor({ timeout: 3500 });
    assert.equal(await page.locator('.photo-ref__hint').count(), 0, 'legacy direction must not produce a turn instruction');
    assert.ok((await findImages.first().getAttribute('src')).includes('/_capacitor_file_/data/'));
    await page.evaluate(() => { window.mediaTest.fail = true; });
    await page.getByRole('button', { name: locale === 'de' ? '5 s' : '5s', exact: true }).click();
    await page.getByText(words[locale].audioError, { exact: false }).waitFor();
    await page.evaluate(() => { window.mediaTest.fail = false; });
    await page.getByRole('button', { name: locale === 'de' ? '6 s' : '6s', exact: true }).click();
    assert.equal(await page.evaluate(() => window.mediaTest.audio.length), 2, 'unsafe voice URL is never passed to Audio');
    await page.getByRole('button', { name: locale === 'de' ? '5 s' : '5s', exact: true }).click();
    const previousStops = await page.evaluate(() => window.mediaTest.stopped);
    if (pro) await page.locator('.tabbar button').first().click();
    else await page.getByRole('tab', { name: locale === 'de' ? 'Kompass' : 'Compass', exact: true }).click();
    assert.equal(await page.evaluate(() => window.mediaTest.stopped), previousStops + 1, 'leaving media view stops playback');
    const stored = (await page.evaluate(() => JSON.parse(localStorage.getItem('wai.v1.anchors'))))[0];
    assert.deepEqual(stored.photos, anchor.photos); assert.deepEqual(stored.voices, anchor.voices);
    assert.deepEqual(outside, []); assert.deepEqual(errors, []);
    await context.close();
    console.log(`✔ ${locale} ${pro ? 'pro' : 'free'}: local media display, safe sources, errors, and storage preservation`);
  }
  for (const locale of ['de', 'en']) {
    const context = await browser.newContext({ viewport: { width: 412, height: 900 } });
    await installTestIssuer(context);
    const voiceOnly = { ...anchor, photos: [], voices: [{ ...anchor.voices[0], file: 'data:audio/webm;base64,YWJj' }] };
    await context.addInitScript(({ locale, voiceOnly, testPro }) => {
      localStorage.setItem('wai.v1.settings', JSON.stringify({ locale, onboardingDone: true }));
      localStorage.setItem('wai.v1.anchors', JSON.stringify([voiceOnly]));
      localStorage.setItem('wai.v1.license', JSON.stringify(testPro));
      window.voicePlayed = false;
      window.Audio = class { play() { window.voicePlayed = true; return Promise.resolve(); } pause() {} };
    }, { locale, voiceOnly, testPro });
    const page = await context.newPage();
    await page.goto(url);
    await page.locator('.tabbar').getByRole('button', { name: words[locale].find, exact: true }).click();
    await page.getByRole('button', { name: locale === 'de' ? '5 s' : '5s', exact: true }).click();
    assert.equal(await page.evaluate(() => window.voicePlayed), true, 'pro guidance plays a voice even without photos');
    await context.close();
    console.log(`✔ ${locale} pro: voice-only anchor is playable in guidance`);
  }
  for (const locale of ['de', 'en']) {
    const context = await browser.newContext({ viewport: { width: 412, height: 900 } });
    await context.addInitScript(({ locale, anchor }) => {
      localStorage.setItem('wai.v1.settings', JSON.stringify({ locale, onboardingDone: true }));
      localStorage.setItem('wai.v1.anchors', JSON.stringify([anchor]));
    }, { locale, anchor });
    const page = await context.newPage(), errors = [], outside = [];
    page.on('pageerror', e => errors.push(e.message));
    page.on('request', request => { if (request.url().startsWith('https://tracking.example')) outside.push(request.url()); });
    await page.goto(url);
    await page.locator('.anchor-card__tap').first().click();
    const sheet = page.locator('.sheet');
    await sheet.locator('.reference-photo--unavailable').nth(2).waitFor();
    const images = sheet.locator('img.reference-photo');
    assert.equal(await images.count(), 1, 'browser only displays inline photo');
    await images.first().evaluate(img => img.decode());
    await sheet.getByRole('button', { name: '5s', exact: true }).click();
    await sheet.getByText(words[locale].audioError, { exact: false }).waitFor();
    const stored = (await page.evaluate(() => JSON.parse(localStorage.getItem('wai.v1.anchors'))))[0];
    assert.deepEqual(stored.photos, anchor.photos); assert.deepEqual(stored.voices, anchor.voices);
    assert.deepEqual(outside, []); assert.deepEqual(errors, []);
    await context.close();
    console.log(`✔ ${locale} web: unavailable native references remain intact; inline image still renders`);
  }
} finally { await browser.close(); }
