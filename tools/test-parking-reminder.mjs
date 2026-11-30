#!/usr/bin/env node
/** Parking UI with old anchors and synthetic notification plugin outcomes. */
import assert from 'node:assert/strict';
import { chromium } from 'playwright';
import { installTestIssuer, testPro } from './license-test-fixture.mjs';
const url = process.argv[2] ?? 'http://127.0.0.1:5175/';
const browser = await chromium.launch({ ...(process.env.WAI_CHROMIUM ? { executablePath: process.env.WAI_CHROMIUM } : {}), args: ['--no-sandbox', '--disable-dev-shm-usage'] });
const anchor = { id: 'parking-anchor', name: 'Parktest', category: 'car', lat: 48.1, lng: 11.5, source: 'demo', createdAt: Date.now() - 3 * 3600_000, updatedAt: Date.now() - 3 * 3600_000, accuracy: 6, photos: [], voices: [], favorite: false, archived: false, trail: [] };
try {
  const ctx = await browser.newContext({ viewport: { width: 412, height: 900 } });
  await installTestIssuer(ctx);
  await ctx.addInitScript(({ anchor, testPro }) => {
    localStorage.setItem('wai.v1.settings', JSON.stringify({ locale: 'de', onboardingDone: true }));
    localStorage.setItem('wai.v1.anchors', JSON.stringify([anchor]));
    localStorage.setItem('wai.v1.license', JSON.stringify(testPro));
  }, { anchor, testPro });
  const page = await ctx.newPage();
  const errors = [];
  page.on('pageerror', (err) => errors.push(err.message));
  await page.goto(url);
  await page.getByRole('button', { name: 'Park-Timer: Parktest' }).click();
  await page.locator('.sheet').getByRole('button', { name: 'Timer starten' }).click();
  await page.getByText('Erinnerung konnte nicht geplant werden.', { exact: false }).waitFor();
  await page.waitForFunction(() => JSON.parse(localStorage.getItem('wai.v1.anchors'))[0].parking);
  const stored = JSON.parse(await page.evaluate(() => localStorage.getItem('wai.v1.anchors')))[0];
  assert.equal(stored.parking.reminderState, 'idle', 'failed browser scheduling must not be recorded as scheduled');
  assert.ok(stored.parking.remindAt - Date.now() > 119 * 60000);
  await page.getByRole('button', { name: 'Park-Timer: Parktest' }).click();
  const sheet = page.locator('.sheet');
  assert.equal(await sheet.getByText('Parkzeit überschritten', { exact: true }).count(), 0);
  const remaining = await sheet.locator('.tile').nth(1).locator('.tile__value').innerText();
  assert.ok(!remaining.startsWith('+'), `new timer must not be overdue, got ${remaining}`);
  assert.deepEqual(errors, []);
  await ctx.close();
  console.log('✔ browser scheduling failure is not reported as scheduled; countdown follows the new deadline');
  {
    // Emulate only the Capacitor JS bridge. This does not exercise Android,
    // the operating system scheduler, battery policy, or actual delivery.
    const context = await browser.newContext({ viewport: { width: 412, height: 900 } });
    await installTestIssuer(context);
    await context.addInitScript(({ anchor, testPro }) => {
      localStorage.setItem('wai.v1.settings', JSON.stringify({ locale: 'de', onboardingDone: true }));
      localStorage.setItem('wai.v1.anchors', JSON.stringify([anchor]));
      localStorage.setItem('wai.v1.license', JSON.stringify(testPro));
      window.fakeNotifications = { pending: {}, calls: [], deny: false, failCancel: false, failEarly: false, failMain: false, failChannel: false, delay: false, resolve: null };
      window.fakeApp = { listeners: {}, next: 0 };
      window.CapacitorCustomPlatform = { name: 'android' };
      window.Capacitor = {
        PluginHeaders: [
          { name: 'LocalNotifications', methods: ['checkPermissions', 'requestPermissions', 'createChannel', 'schedule', 'cancel'].map(name => ({ name, rtype: 'promise' })) },
          { name: 'App', methods: [
            { name: 'addListener', rtype: 'callback' }, { name: 'removeListener', rtype: 'promise' }, { name: 'getLaunchUrl', rtype: 'promise' }, { name: 'minimizeApp', rtype: 'promise' },
          ] },
        ],
        nativeCallback: async (plugin, method, opts, callback) => {
          if (plugin !== 'App' || method !== 'addListener') throw Error('unexpected listener');
          const id = String(++window.fakeApp.next);
          window.fakeApp.listeners[id] = { event: opts.eventName, callback };
          return id;
        },
        nativePromise: async (plugin, method, opts) => {
          if (plugin === 'App') {
            if (method === 'getLaunchUrl') return {};
            if (method === 'removeListener') { delete window.fakeApp.listeners[opts.callbackId]; return {}; }
            if (method === 'minimizeApp') return {};
          }
          if (plugin !== 'LocalNotifications') throw Error('unsupported fixture plugin');
          const n = window.fakeNotifications;
          n.calls.push({ method, opts });
          if (method === 'checkPermissions' || method === 'requestPermissions') return { display: n.deny ? 'denied' : 'granted' };
          if (method === 'createChannel') {
            if (n.failChannel) throw Error('channel creation failed');
            if (opts.id !== 'wai-parking') throw Error('wrong channel');
            return {};
          }
          if (method === 'cancel') {
            if (n.failCancel) throw Error('cancel failure');
            for (const item of opts.notifications) delete n.pending[item.id];
            return {};
          }
          if (method === 'schedule') {
            const item = opts.notifications[0];
            if (n.delay) await new Promise(resolve => { n.resolve = resolve; });
            if (n.failEarly && item.title.includes('Vorwarnung')) throw Error('early failure');
            if (n.failMain && item.title.includes('vorgesehener Termin')) throw Error('main failure');
            n.pending[item.id] = item;
            return { notifications: [item] };
          }
          throw Error('unexpected fixture call');
        },
      };
    }, { anchor, testPro });
    const page = await context.newPage();
    const errors = [];
    page.on('pageerror', e => errors.push(e.message));
    await page.goto(url);
    const open = async () => { await page.getByRole('button', { name: 'Park-Timer: Parktest' }).click(); await page.locator('.sheet').waitFor(); };
    const start = () => page.locator('.sheet').getByRole('button', { name: 'Timer starten' }).click();
    const pendingCount = () => page.evaluate(() => Object.keys(window.fakeNotifications.pending).length);
    const savedParking = async () => JSON.parse(await page.evaluate(() => localStorage.getItem('wai.v1.anchors')))[0].parking;
    await open();
    await start();
    await page.getByText('Erinnerung für', { exact: false }).first().waitFor();
    assert.equal(await pendingCount(), 2);
    assert.equal(await page.evaluate(() => window.fakeNotifications.calls.filter(call => call.method === 'createChannel').length), 2);
    assert.equal((await savedParking()).reminderState, 'scheduled');
    const requests = await page.evaluate(() => Object.values(window.fakeNotifications.pending).map(n => n.schedule.at));
    assert.equal(Math.abs(new Date(requests[0]).getTime() - new Date(requests[1]).getTime()), 600000);
    // Early scheduling fails: main is retained and the user is told.
    await page.evaluate(() => { window.fakeNotifications.failEarly = true; });
    await open();
    await start();
    await page.getByText('Vorwarnung nicht bestätigt', { exact: false }).waitFor();
    assert.equal(await pendingCount(), 1);
    assert.equal((await savedParking()).reminderState, 'scheduled');
    // Stop failure must retain the timer instead of pretending it was stopped.
    await open();
    await page.evaluate(() => { window.fakeNotifications.failCancel = true; });
    const beforeFailure = await savedParking();
    const scheduleCalls = await page.evaluate(() => window.fakeNotifications.calls.filter(call => call.method === 'schedule').length);
    await start();
    await page.getByText('Abmeldung nicht bestätigt', { exact: false }).last().waitFor();
    assert.deepEqual(await savedParking(), beforeFailure);
    assert.equal(await page.evaluate(() => window.fakeNotifications.calls.filter(call => call.method === 'schedule').length), scheduleCalls);
    await page.locator('.sheet').getByRole('button', { name: 'Timer stoppen' }).click();
    await page.getByText('Abmeldung nicht bestätigt', { exact: false }).last().waitFor();
    assert.ok(await savedParking());
    assert.equal(await pendingCount(), 1);
    await page.evaluate(() => { window.fakeNotifications.failCancel = false; window.fakeNotifications.failEarly = false; });
    await page.locator('.sheet').getByRole('button', { name: 'Timer stoppen' }).click();
    await page.locator('.sheet').waitFor({ state: 'detached' });
    assert.equal(await pendingCount(), 0);
    assert.equal(await savedParking(), undefined);
    // Closing during a delayed schedule invalidates the result; reopening
    // cannot issue a second operation until the first cleanup is finished.
    await page.evaluate(() => { window.fakeNotifications.delay = true; window.fakeNotifications.resolve = null; });
    await open();
    await start();
    await page.waitForFunction(() => !!window.fakeNotifications.resolve);
    await page.keyboard.press('Escape');
    await page.locator('.sheet').waitFor({ state: 'detached' });
    await open();
    assert.equal(await page.locator('.sheet').getByRole('button', { name: 'Timer starten' }).isDisabled(), true);
    await page.evaluate(() => { window.fakeNotifications.delay = false; window.fakeNotifications.resolve(); });
    await page.waitForFunction(() => [...document.querySelectorAll('.sheet button')].some(b => b.textContent.includes('Timer starten') && !b.disabled));
    assert.equal(await pendingCount(), 0);
    assert.equal((await savedParking()).reminderState, 'idle');
    await page.locator('.sheet').getByText('keine bestätigte Erinnerungsanfrage', { exact: false }).waitFor();
    // Repeat the delayed schedule with a simulated Android system Back event.
    await page.evaluate(() => { window.fakeNotifications.delay = true; window.fakeNotifications.resolve = null; });
    await start();
    await page.waitForFunction(() => !!window.fakeNotifications.resolve);
    const handlers = await page.evaluate(() => {
      const listeners = Object.values(window.fakeApp.listeners).filter(item => item.event === 'backButton');
      for (const item of listeners) item.callback({ canGoBack: false });
      return listeners.length;
    });
    assert.equal(handlers, 1);
    await page.locator('.sheet').waitFor({ state: 'detached' });
    await page.evaluate(() => { window.fakeNotifications.delay = false; window.fakeNotifications.resolve(); });
    await page.waitForTimeout(100);
    assert.equal(await pendingCount(), 0);
    assert.equal((await savedParking()).reminderState, 'idle');
    await open();
    await page.evaluate(() => { window.fakeNotifications.failMain = true; });
    await start();
    await page.getByText('Erinnerung konnte nicht geplant werden.', { exact: false }).waitFor();
    assert.equal((await savedParking()).reminderState, 'idle');
    assert.equal(await pendingCount(), 0);
    await page.evaluate(() => { window.fakeNotifications.failMain = false; window.fakeNotifications.failChannel = true; });
    await open();
    const beforeChannel = await page.evaluate(() => window.fakeNotifications.calls.filter(call => call.method === 'schedule').length);
    await start();
    await page.locator('.sheet').waitFor({ state: 'detached' });
    assert.equal(await page.evaluate(() => window.fakeNotifications.calls.filter(call => call.method === 'schedule').length), beforeChannel);
    assert.equal((await savedParking()).reminderState, 'idle');
    assert.equal(await pendingCount(), 0);
    await page.evaluate(() => { window.fakeNotifications.failChannel = false; window.fakeNotifications.deny = true; });
    await open();
    await start();
    await page.locator('.sheet').waitFor({ state: 'detached' });
    assert.equal((await savedParking()).reminderState, 'idle');
    assert.equal(await pendingCount(), 0);
    assert.deepEqual(errors, []);
    await context.close();
    console.log('✔ simulated native plugin: scheduling, failed cancellation and late cleanup after Escape and Android Back');
  }
  for (const locale of ['de', 'en']) {
    const context = await browser.newContext({ locale: locale === 'de' ? 'de-DE' : 'en-US', viewport: { width: 412, height: 900 } });
    await installTestIssuer(context);
    await context.addInitScript(({ anchor, locale, testPro }) => {
      const first = { ...anchor, id: 'fixture-2e4a7933', parking: { startedAt: Date.now(), limitMinutes: 60, remindAt: Date.now() + 3600000, reminderState: 'scheduled' } };
      const second = { ...anchor, id: 'fixture-30a8cf5', name: 'Other', createdAt: anchor.createdAt + 1000 };
      localStorage.setItem('wai.v1.settings', JSON.stringify({ locale, onboardingDone: true }));
      localStorage.setItem('wai.v1.anchors', JSON.stringify([first, second]));
      localStorage.setItem('wai.v1.license', JSON.stringify(testPro));
    }, { anchor, locale, testPro });
    const page = await context.newPage();
    await page.goto(url);
    const before = await page.evaluate(() => localStorage.getItem('wai.v1.anchors'));
    await page.getByRole('button', { name: locale === 'de' ? 'Park-Timer: Parktest' : 'Parking timer: Parktest' }).click();
    const sheet = page.locator('.sheet');
    await sheet.getByRole('button', { name: locale === 'de' ? 'Timer starten' : 'Start timer' }).click();
    await page.getByText(locale === 'de' ? 'Zwei Anker teilen sich eine System-ID' : 'two anchors share a system ID', { exact: false }).last().waitFor();
    await sheet.getByRole('button', { name: locale === 'de' ? 'Timer stoppen' : 'Stop timer' }).click();
    assert.equal(await page.evaluate(() => localStorage.getItem('wai.v1.anchors')), before);
    await context.close();
    console.log(`✔ ${locale}: colliding notification IDs block both replacement and cancellation`);
  }
} finally { await browser.close(); }
