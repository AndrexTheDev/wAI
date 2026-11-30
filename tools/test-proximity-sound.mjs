#!/usr/bin/env node
/** Synthetic audio/haptic APIs; cannot establish real device audibility. */
import assert from 'node:assert/strict';
import { chromium } from 'playwright';
import { installTestIssuer, testPro } from './license-test-fixture.mjs';
const url = process.argv[2] ?? 'http://127.0.0.1:5175/';
const browser = await chromium.launch({ ...(process.env.WAI_CHROMIUM ? { executablePath: process.env.WAI_CHROMIUM } : {}), args: ['--no-sandbox', '--disable-dev-shm-usage'] });
try {
  for (const locale of ['de', 'en']) {
    const context = await browser.newContext({ viewport: { width: 375, height: 812 }, reducedMotion: 'reduce' });
    await installTestIssuer(context);
    await context.addInitScript(({ locale, testPro }) => {
      if (!sessionStorage.getItem('sound-fixture')) {
        sessionStorage.setItem('sound-fixture', 'yes');
        localStorage.setItem('wai.v1.settings', JSON.stringify({ locale, onboardingDone: true, proximityFeedback: true, hapticsOnly: true }));
        localStorage.setItem('wai.v1.anchors', JSON.stringify([{ id: 'audio-test', name: 'Audio test', category: 'other', lat: 48.1, lng: 11.5, accuracy: 4, source: 'device', createdAt: 10000, updatedAt: 10000, photos: [], voices: [], favorite: false, archived: false }]));
        localStorage.setItem('wai.v1.license', JSON.stringify(testPro));
      }
      window.soundFixture = { beeps: 0, haptics: [] };
      window.AudioContext = class {
        state = 'running'; currentTime = 0; destination = {};
        createOscillator() { return { frequency: {}, connect: () => ({ connect() {} }), start: () => { window.soundFixture.beeps++; }, stop() {} }; }
        createGain() { return { gain: { exponentialRampToValueAtTime() {} } }; }
      };
      window.CapacitorCustomPlatform = { name: 'android' };
      window.Capacitor = {
        PluginHeaders: [
          { name: 'Geolocation', methods: ['checkPermissions', 'getCurrentPosition', 'clearWatch'].map(name => ({ name, rtype: 'promise' })) },
          { name: 'Haptics', methods: ['impact', 'notification'].map(name => ({ name, rtype: 'promise' })) },
        ],
        nativePromise: async (plugin, method, opts) => {
          if (plugin === 'Haptics') { window.soundFixture.haptics.push({ method, opts }); return {}; }
          if (plugin !== 'Geolocation') throw Error('unsupported');
          if (method === 'checkPermissions') return { location: 'granted', coarseLocation: 'granted' };
          if (method === 'getCurrentPosition') return { timestamp: Date.now(), coords: { latitude: 48.10002, longitude: 11.5, accuracy: 4 } };
          if (method === 'clearWatch') return {};
          throw Error('unexpected method');
        },
      };
    }, { locale, testPro });
    const page = await context.newPage(), errors = [];
    page.on('pageerror', e => errors.push(e.message));
    await page.goto(url);
    await page.getByText(locale === 'de' ? 'Standort aktiv' : 'Location active', { exact: true }).waitFor();
    await page.locator('.tabbar').getByRole('button', { name: locale === 'de' ? 'Finden' : 'Find', exact: true }).click();
    await page.locator('.arrived-card').waitFor();
    assert.equal(await page.evaluate(() => window.soundFixture.beeps), 0, 'haptics-only preference must not produce sound');
    assert.ok((await page.evaluate(() => window.soundFixture.haptics)).some(x => x.method === 'notification'), 'haptics remain available');
    await page.locator('.tabbar').getByRole('button', { name: locale === 'de' ? 'Einstellungen' : 'Settings', exact: true }).click();
    const switcher = page.getByRole('switch', { name: locale === 'de' ? 'Ton für Näherungssignal' : 'Sound for proximity signal', exact: true });
    assert.equal(await switcher.getAttribute('aria-checked'), 'false');
    await switcher.click();
    assert.equal(await switcher.getAttribute('aria-checked'), 'true');
    assert.equal(JSON.parse(await page.evaluate(() => localStorage.getItem('wai.v1.settings'))).hapticsOnly, false);
    await page.reload();
    await page.locator('.tabbar').getByRole('button', { name: locale === 'de' ? 'Einstellungen' : 'Settings', exact: true }).click();
    assert.equal(await switcher.getAttribute('aria-checked'), 'true', 'sound setting survives reload');
    await page.locator('.tabbar').getByRole('button', { name: locale === 'de' ? 'Finden' : 'Find', exact: true }).click();
    await page.locator('.arrived-card').waitFor();
    assert.ok(await page.evaluate(() => window.soundFixture.beeps) > 0, 'sound is available after explicit opt-in');
    await page.locator('.tabbar').getByRole('button', { name: locale === 'de' ? 'Einstellungen' : 'Settings', exact: true }).click();
    await switcher.click();
    assert.equal(await switcher.getAttribute('aria-checked'), 'false');
    const before = await page.evaluate(() => window.soundFixture.beeps);
    await page.locator('.tabbar').getByRole('button', { name: locale === 'de' ? 'Finden' : 'Find', exact: true }).click();
    await page.locator('.arrived-card').waitFor();
    assert.equal(await page.evaluate(() => window.soundFixture.beeps), before, 'disabling sound persists without disabling proximity haptics');
    assert.deepEqual(errors, []);
    await context.close();
    console.log(`✔ ${locale}: haptics-only is silent; optional sound can be enabled and disabled`);
  }
} finally { await browser.close(); }
