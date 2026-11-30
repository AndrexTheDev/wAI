#!/usr/bin/env node
/** Simulated browser picker and video stream; no real camera or Android. */
import assert from 'node:assert/strict';
import { chromium } from 'playwright';
const url = process.argv[2] ?? 'http://127.0.0.1:5175/';
const browser = await chromium.launch({ ...(process.env.WAI_CHROMIUM ? { executablePath: process.env.WAI_CHROMIUM } : {}), args: ['--no-sandbox', '--disable-dev-shm-usage'] });
const anchor = { id: 'one', name: 'Photo browser', category: 'other', lat: 48, lng: 11, source: 'gps', createdAt: 1, updatedAt: 1, photos: [], voices: [], favorite: false, archived: false, trail: [] };
const words = {
  de: { camera: 'Kamera', gallery: 'Galerie', warning: 'Fotoauswahl läuft', error: 'Kamera nicht verfügbar.', remove: 'Foto vom Anker entfernen' },
  en: { camera: 'Camera', gallery: 'Gallery', warning: 'Photo selection in progress', error: 'Camera unavailable.', remove: 'Remove photo from anchor' },
};
try {
  for (const locale of ['de', 'en']) {
    const ctx = await browser.newContext({ viewport: { width: 412, height: 900 } });
    await ctx.addInitScript(({ anchor, locale }) => {
      localStorage.setItem('wai.v1.settings', JSON.stringify({ locale, onboardingDone: true }));
      localStorage.setItem('wai.v1.anchors', JSON.stringify([anchor]));
      window.fakeVideo = { resolve: null, stopped: false, playStarted: false };
      HTMLVideoElement.prototype.play = () => { window.fakeVideo.playStarted = true; return new Promise(() => {}); };
      Object.defineProperty(navigator, 'mediaDevices', { configurable: true, value: {
        getUserMedia: () => new Promise(resolve => { window.fakeVideo.resolve = () => {
          const stream = document.createElement('canvas').captureStream(1);
          const track = stream.getVideoTracks()[0], stop = track.stop.bind(track);
          track.stop = () => { window.fakeVideo.stopped = true; stop(); };
          resolve(stream);
        }; }),
      } });
    }, { anchor, locale });
    const page = await ctx.newPage(), errors = [];
    page.on('pageerror', e => errors.push(e.message));
    await page.goto(url);
    const open = async () => { await page.locator('.anchor-card__tap').first().click(); await page.locator('.sheet').waitFor(); };
    const close = async () => { await page.keyboard.press('Escape'); await page.locator('.sheet').waitFor({ state: 'detached' }); };
    const gallery = () => page.locator('.sheet').getByRole('button', { name: words[locale].gallery, exact: true });
    const stored = () => page.evaluate(() => JSON.parse(localStorage.getItem('wai.v1.anchors'))[0]);
    await open();
    await page.locator('.sheet').getByRole('button', { name: words[locale].camera, exact: true }).click();
    await page.waitForFunction(() => !!window.fakeVideo.resolve);
    await close(); await page.evaluate(() => window.fakeVideo.resolve());
    await page.waitForFunction(() => window.fakeVideo.stopped);
    assert.equal((await stored()).photos.length, 0);
    await open();
    await page.evaluate(() => { window.fakeVideo.resolve = null; window.fakeVideo.stopped = false; });
    await page.locator('.sheet').getByRole('button', { name: words[locale].camera, exact: true }).click();
    await page.waitForFunction(() => !!window.fakeVideo.resolve);
    await page.evaluate(() => window.fakeVideo.resolve());
    await page.waitForTimeout(100);
    await page.waitForFunction(() => window.fakeVideo.playStarted);
    await close();
    assert.equal(await page.evaluate(() => window.fakeVideo.stopped), true, 'closing stops an active stream even while video play is unresolved');
    await open();
    let chooser = page.waitForEvent('filechooser'); await gallery().click(); chooser = await chooser;
    assert.equal(await gallery().isDisabled(), true);
    await chooser.setFiles([]);
    await gallery().waitFor({ state: 'visible' });
    await page.getByText(words[locale].warning, { exact: false }).waitFor({ state: 'detached' });
    assert.equal(await page.getByText(words[locale].error, { exact: false }).count(), 0, 'cancelling the picker is not a camera failure');
    assert.equal(await gallery().isEnabled(), true);
    chooser = page.waitForEvent('filechooser'); await gallery().click(); chooser = await chooser;
    await close();
    await chooser.setFiles({ name: 'photo.png', mimeType: 'image/png', buffer: Buffer.from('abc') });
    await page.waitForTimeout(100);
    assert.equal((await stored()).photos.length, 0, 'a late file selection must not attach');
    await open();
    await page.evaluate(() => {
      const name = 'ondeviceorientationabsolute' in window ? 'deviceorientationabsolute' : 'deviceorientation';
      window.dispatchEvent(new DeviceOrientationEvent(name, { alpha: 90, absolute: true }));
    });
    await page.waitForTimeout(100);
    chooser = page.waitForEvent('filechooser'); await gallery().click(); chooser = await chooser;
    await chooser.setFiles({ name: 'photo.png', mimeType: 'image/png', buffer: Buffer.from('abc') });
    await page.getByRole('button', { name: words[locale].remove, exact: true }).waitFor();
    assert.equal((await stored()).photos.length, 1);
    assert.equal((await stored()).photos[0].heading, undefined, 'gallery photos cannot inherit current compass heading');
    assert.deepEqual(errors, []); await ctx.close();
    console.log(`✔ ${locale}: delayed browser camera released; cancelled and late gallery selections do not attach`);
  }
} finally { await browser.close(); }
