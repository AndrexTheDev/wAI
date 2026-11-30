#!/usr/bin/env node
/** Synthetic notification, location and compass events; not a physical sensor test. */
import assert from 'node:assert/strict';
import { chromium } from 'playwright';
import { installTestIssuer, testPro } from './license-test-fixture.mjs';
const url = process.argv[2] ?? 'http://127.0.0.1:5175/';
const browser = await chromium.launch({ ...(process.env.WAI_CHROMIUM ? { executablePath: process.env.WAI_CHROMIUM } : {}), args: ['--no-sandbox', '--disable-dev-shm-usage'] });
try {
  const scenarios = [
    { accuracy:4, source:'device', eligible:true }, { accuracy:null, source:'device', eligible:false },
    ...['future-source', '__proto__', null, 'gps', 'network', 'manual', 'import', 'demo'].map(source => ({accuracy:4, source, eligible:false})),
    { accuracy:4, source:'gps', eligible:false, free:true },
    { accuracy:4, source:'gps', eligible:false, feedbackOff:true },
  ];
  for (const locale of ['de', 'en']) for (const {accuracy:anchorAccuracy, source:anchorSource, eligible, free = false, feedbackOff = false} of scenarios) {
    const context = await browser.newContext({ viewport: { width: 375, height: 812 }, reducedMotion: 'reduce' });
    await installTestIssuer(context);
    await context.addInitScript(({ locale, anchorAccuracy, anchorSource, testPro, free, feedbackOff }) => {
      const anchor = { id: 'proximity', name: 'Near fixture', category: 'other', lat: 48.1, lng: 11.5, source: anchorSource, createdAt: 10000, updatedAt: 10000, ...(anchorAccuracy === null ? {} : { accuracy: anchorAccuracy }), photos: [], voices: [], favorite: false, archived: false };
      if (!sessionStorage.getItem('proximity-fixture')) {
        sessionStorage.setItem('proximity-fixture', 'yes');
        localStorage.setItem('wai.v1.settings', JSON.stringify({ locale, onboardingDone: true, proximityFeedback: !feedbackOff, hapticsOnly: false }));
        localStorage.setItem('wai.v1.anchors', JSON.stringify([anchor]));
        if (!free) localStorage.setItem('wai.v1.license', JSON.stringify(testPro));
      }
      window.proximityFixture = { watches: [], haptics: [], beeps: 0, timestamp: Date.now() - 1500 };
      window.AudioContext = class {
        state = 'running'; currentTime = 0; destination = {};
        createOscillator() { return { frequency: {}, connect: () => ({ connect() {} }), start: () => { window.proximityFixture.beeps++; }, stop() {} }; }
        createGain() { return { gain: { exponentialRampToValueAtTime() {} } }; }
      };
      window.CapacitorCustomPlatform = { name: 'android' };
      window.Capacitor = {
        PluginHeaders: [
          { name: 'Geolocation', methods: [...['getCurrentPosition', 'checkPermissions', 'clearWatch'].map(name => ({ name, rtype: 'promise' })), { name: 'watchPosition', rtype: 'callback' }] },
          { name: 'Haptics', methods: ['impact', 'notification'].map(name => ({ name, rtype: 'promise' })) },
        ],
        nativePromise: async (plugin, method, opts) => {
          if (plugin === 'Haptics') { window.proximityFixture.haptics.push({ method, opts }); return {}; }
          if (plugin !== 'Geolocation') throw Error('unexpected plugin');
          if (method === 'checkPermissions') return { location: 'granted', coarseLocation: 'granted' };
          if (method === 'getCurrentPosition') return { timestamp: window.proximityFixture.timestamp, coords: { latitude: 48.10002, longitude: 11.5, accuracy: 25 } };
          if (method === 'clearWatch') return {};
          throw Error('unsupported method');
        },
        nativeCallback: async (plugin, method, opts, callback) => {
          if (plugin !== 'Geolocation' || method !== 'watchPosition') throw Error('unexpected callback');
          window.proximityFixture.watches.push(callback);
          document.documentElement.dataset.proximityWatch = 'ready';
          return String(window.proximityFixture.watches.length);
        },
      };
    }, { locale, anchorAccuracy, anchorSource, testPro, free, feedbackOff });
    const page = await context.newPage(), errors = [];
    page.on('pageerror', e => errors.push(e.message));
    await page.goto(url);
    await page.locator('html[data-proximity-watch=ready]').waitFor();
    await page.getByText(locale === 'de' ? 'Standort aktiv' : 'Location active', { exact: true }).waitFor();
    await page.locator('.tabbar').getByRole('button', { name: locale === 'de' ? 'Finden' : 'Find', exact: true }).click();
    await page.getByText(locale === 'de' ? 'Ankunftsanzeige und Näherungssignale pausiert' : 'Arrival display and proximity signals paused', { exact: false }).waitFor({ timeout: 5000 });
    assert.equal(await page.locator('.guide__compass--tier0').count(), 1);
    assert.equal(await page.locator('.arrived-card').count(), 0);
    const emissions = await page.evaluate(() => window.proximityFixture);
    assert.equal(emissions.beeps, 0, 'inaccurate fix must not beep');
    assert.equal(emissions.haptics.filter(x => x.method === 'notification' || x.opts?.style === 'MEDIUM').length, 0, 'inaccurate fix must not trigger strong/medium feedback');
    const eventName = await page.evaluate(() => 'ondeviceorientationabsolute' in window ? 'deviceorientationabsolute' : 'deviceorientation');
    await page.evaluate(name => { const e = new Event(name); Object.defineProperties(e, { alpha: { value: 90 }, absolute: { value: true } }); window.dispatchEvent(e); }, eventName);
    if (eligible) {
      await page.getByText(locale === 'de' ? 'Genauigkeitsbereiche überlappen' : 'Accuracy ranges overlap', { exact: false }).waitFor();
      assert.equal(await page.locator('.guide__needle').count(), 0);
      assert.doesNotMatch(await page.locator('.topbar__sub').first().innerText(), /\d+°/);
    } else {
      await page.getByText(locale === 'de' ? 'Herkunft oder Genauigkeit von Standort oder Anker' : 'The source or accuracy of the location or anchor', { exact: false }).waitFor();
      await page.locator('.guide__needle').waitFor();
    }
    await page.evaluate(() => { const f = window.proximityFixture; f.timestamp += 400; for (const cb of f.watches) cb({ timestamp: f.timestamp, coords: { latitude: 48.10002, longitude: 11.5, accuracy: 4 } }); });
    if (eligible) {
      await page.locator('.arrived-card').waitFor();
      assert.equal(await page.getByText(locale === 'de' ? 'Ankunftsanzeige und Näherungssignale pausiert' : 'Arrival display and proximity signals paused', { exact: false }).count(), 0, 'pause notice clears on recovery');
      const signal = await page.evaluate(() => window.proximityFixture);
      assert.ok(signal.beeps > 0, 'eligible near position produces signal');
      assert.ok(signal.haptics.some(x => x.method === 'notification'));
      assert.equal(await page.locator('.guide__needle').count(), 0, 'overlapping ranges suppress direction even with small reported accuracy');
      await page.evaluate(() => { const f = window.proximityFixture; f.timestamp += 400; for (const cb of f.watches) cb({ timestamp: f.timestamp, coords: { latitude: 48.1003, longitude: 11.5, accuracy: 4 } }); });
      await page.locator('.guide__needle').waitFor();
      await page.locator('.guide__compass--tier2').waitFor();
      assert.equal(await page.getByText(locale === 'de' ? 'Genauigkeitsbereiche überlappen' : 'Accuracy ranges overlap', { exact: false }).count(), 0);
    } else {
      await page.getByText(locale === 'de' ? 'Ankunftsanzeige und Näherungssignale pausiert' : 'Arrival display and proximity signals paused', { exact: false }).waitFor();
      assert.equal((await page.evaluate(() => window.proximityFixture.beeps)), 0, 'unknown anchor accuracy keeps feedback paused');
    }
    if (free || feedbackOff) {
      const switcher = page.getByRole('switch', { name: locale === 'de' ? 'Näher-dran-Signal' : 'Getting-closer signal' });
      assert.equal(await switcher.getAttribute('aria-checked'), 'false');
      if (free) {
        await page.getByRole('tab', { name: locale === 'de' ? 'Karte' : 'Map' }).click();
        await page.getByText(locale === 'de' ? 'Ankunftsanzeige und Näherungssignale pausiert' : 'Arrival display and proximity signals paused', { exact: false }).waitFor();
      }
    }
    assert.equal(JSON.parse(await page.evaluate(() => localStorage.getItem('wai.v1.anchors')))[0].source, anchorSource, 'source is not rewritten');
    if (anchorSource === 'future-source' || anchorSource === null) {
      await page.reload();
      await page.locator('html[data-proximity-watch=ready]').waitFor();
      await page.locator('.tabbar').getByRole('button', { name: locale === 'de' ? 'Finden' : 'Find', exact: true }).click();
      await page.getByText(locale === 'de' ? 'Ankunftsanzeige und Näherungssignale pausiert' : 'Arrival display and proximity signals paused', { exact: false }).waitFor();
      assert.equal(JSON.parse(await page.evaluate(() => localStorage.getItem('wai.v1.anchors')))[0].source, anchorSource);
      assert.equal(await page.locator('.arrived-card').count(), 0);
    }
    assert.deepEqual(errors, []);
    await context.close();
    console.log(`✔ ${locale}: ${eligible ? 'inaccurate fix, overlap and recovery' : `paused for accuracy ${anchorAccuracy}, source ${anchorSource}${free ? ', free' : feedbackOff ? ', feedback off' : ''}`}`);
  }
} finally { await browser.close(); }
