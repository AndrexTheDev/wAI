#!/usr/bin/env node
/** Synthetic browser and Capacitor callbacks; no real OS notifications. */
import assert from 'node:assert/strict';
import { chromium } from 'playwright';
import { installTestIssuer, testPro } from './license-test-fixture.mjs';
const url = process.argv[2] ?? 'http://127.0.0.1:5175/';
const browser = await chromium.launch({ ...(process.env.WAI_CHROMIUM ? { executablePath: process.env.WAI_CHROMIUM } : {}), args: ['--no-sandbox', '--disable-dev-shm-usage'] });
const anchor = (id, archived = false) => ({ id, name: id, category: 'other', lat: 48.13, lng: 11.58, source: 'gps', createdAt: 10000, updatedAt: 10000, photos: [], voices: [], accuracy: 5, favorite: false, archived, trail: [] });
try {
  for (const locale of ['de', 'en']) {
    {
      const context = await browser.newContext({ viewport: { width: 375, height: 812 } });
      await installTestIssuer(context);
      const anchors = [anchor('archived-one', true), ...Array.from({ length: 8 }, (_, i) => anchor(`active-${i + 1}`)), anchor('archived-two', true)];
      await context.addInitScript(({ anchors, locale, testPro }) => {
        localStorage.setItem('wai.v1.settings', JSON.stringify({ locale, onboardingDone: true }));
        localStorage.setItem('wai.v1.anchors', JSON.stringify(anchors));
        localStorage.setItem('wai.v1.license', JSON.stringify(testPro));
      }, { anchors, locale, testPro });
      const page = await context.newPage();
      const errors = []; page.on('pageerror', e => errors.push(e.message));
      await page.goto(url);
      await page.locator('.tabbar').getByRole('button', { name: locale === 'de' ? 'Finden' : 'Find', exact: true }).click();
      await page.getByText(locale === 'de' ? 'Wähle einen Anker' : 'Choose an anchor', { exact: true }).first().waitFor();
      assert.equal(await page.getByRole('button', { name: /active-/ }).count(), 8, 'all active destinations must be reachable');
      assert.equal(await page.getByRole('button', { name: /archived-/ }).count(), 0, 'archived destinations must not be offered');
      await page.getByRole('button', { name: /active-8/ }).click();
      await page.getByText('active-8', { exact: true }).first().waitFor();
      await page.locator('.tabbar').getByRole('button', { name: locale === 'de' ? 'Archiv' : 'Archive', exact: true }).click();
      assert.equal(await page.locator('button.anchor-card__distance').count(), 0, 'archive distance must not be a dead button');
      assert.deepEqual(errors, []);
      await context.close();
      console.log(`✔ ${locale}: every active destination reachable; archive has no dead guidance shortcut`);
    }
    {
      const context = await browser.newContext({ viewport: { width: 375, height: 812 } });
      await context.addInitScript(({ locale, one, archived }) => {
        localStorage.setItem('wai.v1.settings', JSON.stringify({ locale, onboardingDone: true }));
        localStorage.setItem('wai.v1.anchors', JSON.stringify([one, archived]));
      }, { locale, one: anchor('only-active'), archived: anchor('archived', true) });
      const page = await context.newPage();
      await page.goto(url);
      await page.locator('.tabbar').getByRole('button', { name: locale === 'de' ? 'Finden' : 'Find', exact: true }).click();
      await page.getByText('only-active', { exact: true }).first().waitFor();
      assert.equal(await page.getByRole('button', { name: locale === 'de' ? 'Wähle einen Anker' : 'Choose an anchor', exact: true }).count(), 0, 'a nonworking choose-another button must not be shown for one active anchor');
      await context.close();
      console.log(`✔ ${locale}: single active destination does not offer a dead chooser`);
    }
    {
      const context = await browser.newContext({ viewport: { width: 375, height: 812 } });
      await installTestIssuer(context);
      await context.addInitScript(({ locale, anchors, testPro }) => {
        localStorage.setItem('wai.v1.settings', JSON.stringify({ locale, onboardingDone: true }));
        localStorage.setItem('wai.v1.anchors', JSON.stringify(anchors));
        localStorage.setItem('wai.v1.license', JSON.stringify(testPro));
      }, { locale, anchors: [anchor('trail-one'), anchor('trail-two')], testPro });
      const page = await context.newPage();
      const errors = []; page.on('pageerror', e => errors.push(e.message));
      await page.goto(url);
      await page.locator('.tabbar').getByRole('button', { name: locale === 'de' ? 'Finden' : 'Find', exact: true }).click();
      await page.getByRole('button', { name: /trail-one/ }).click();
      await page.getByRole('button', { name: locale === 'de' ? 'Spur aufnehmen' : 'Record trail', exact: true }).click();
      await page.getByRole('button', { name: locale === 'de' ? 'Spur läuft' : 'Recording', exact: true }).waitFor();
      await page.getByRole('button', { name: locale === 'de' ? 'Wähle einen Anker' : 'Choose an anchor', exact: true }).click();
      await page.getByRole('button', { name: /trail-two/ }).click();
      await page.getByRole('button', { name: locale === 'de' ? 'Spur aufnehmen' : 'Record trail', exact: true }).waitFor({ timeout: 5000 });
      assert.equal(await page.getByRole('button', { name: locale === 'de' ? 'Spur läuft' : 'Recording', exact: true }).count(), 0, 'recording must not follow to a new target');
      assert.deepEqual(errors, []);
      await context.close();
      console.log(`✔ ${locale}: changing destination does not silently record a different trail`);
    }
    for (const failRemove of [false, true]) {
      const context = await browser.newContext({ viewport: { width: 375, height: 812 } });
      await installTestIssuer(context);
      const anchors = [anchor('notify-one'), anchor('notify-two'), anchor('notify-archived', true)];
      await context.addInitScript(({ anchors, locale, failRemove, testPro }) => {
        localStorage.setItem('wai.v1.settings', JSON.stringify({ locale, onboardingDone: true }));
        localStorage.setItem('wai.v1.anchors', JSON.stringify(anchors));
        localStorage.setItem('wai.v1.license', JSON.stringify(testPro));
        window.noticeFixture = { next: 0, listeners: {}, pending: [], removed: [], failRemove };
        window.CapacitorCustomPlatform = { name: 'android' };
        window.Capacitor = {
          PluginHeaders: [{ name: 'LocalNotifications', methods: [{ name: 'addListener', rtype: 'callback' }, { name: 'removeListener', rtype: 'promise' }] }, { name: 'Geolocation', methods: ['checkPermissions', 'getCurrentPosition', 'clearWatch'].map(name => ({ name, rtype: 'promise' })) }],
          nativeCallback: (plugin, method, opts, callback) => {
            if (plugin !== 'LocalNotifications' || method !== 'addListener') throw Error('unexpected listener');
            const f = window.noticeFixture;
            const id = String(++f.next);
            f.listeners[id] = { callback, event: opts.eventName };
            document.documentElement.dataset.noticeRegistrations = String(f.next);
            return new Promise(resolve => f.pending.push(() => resolve(id)));
          },
          nativePromise: async (plugin, method, opts) => {
            if (plugin === 'Geolocation' && method === 'checkPermissions') return { location: 'granted', coarseLocation: 'granted' };
            if (plugin === 'Geolocation' && method === 'getCurrentPosition') return { coords: { latitude: 48.13, longitude: 11.58, accuracy: 5 }, timestamp: Date.now() };
            if (plugin === 'Geolocation' && method === 'clearWatch') return {};
            if (plugin !== 'LocalNotifications' || method !== 'removeListener') throw Error('unexpected method');
            const f = window.noticeFixture;
            f.removed.push(opts.callbackId);
            if (f.failRemove) throw Error('simulated removal failure');
            delete f.listeners[opts.callbackId];
            return {};
          },
        };
      }, { anchors, locale, failRemove, testPro });
      const page = await context.newPage();
      const errors = []; const rejections = [];
      page.on('pageerror', e => errors.push(e.message));
      await page.addInitScript(() => window.addEventListener('unhandledrejection', e => { window.noticeUnhandled = (window.noticeUnhandled || 0) + 1; }));
      await page.goto(url);
      await page.locator('html[data-notice-registrations]').waitFor();
      await page.locator('.anchor-card__tap').first().click();
      await page.locator('.sheet input').first().fill('renamed target');
      await page.keyboard.press('Escape');
      await page.getByText('renamed target', { exact: true }).first().waitFor();
      await page.evaluate(() => { for (const resolve of window.noticeFixture.pending.splice(0)) resolve(); });
      await page.waitForTimeout(200);
      const state = await page.evaluate(() => ({ active: Object.keys(window.noticeFixture.listeners), removed: window.noticeFixture.removed }));
      assert.ok(state.removed.length > 0, 'late registration must be disposed');
      assert.equal(state.active.length, failRemove ? state.removed.length + 1 : 1);
      if (failRemove) {
        await page.evaluate(() => { for (const id of window.noticeFixture.removed) window.noticeFixture.listeners[id]?.callback({ notification: { extra: { anchorId: 'notify-one' } } }); });
        assert.equal(await page.locator('.sheet').count(), 0, 'disposed callbacks must be inert even when removal fails');
      }
      await page.evaluate(() => { for (const entry of Object.values(window.noticeFixture.listeners)) { entry.callback({}); entry.callback({ notification: { extra: { anchorId: 'notify-one' } } }); } });
      await page.locator('.sheet').getByRole('heading', { name: locale === 'de' ? 'Park-Timer' : 'Parking timer' }).waitFor();
      await page.keyboard.press('Escape');
      await page.getByText('renamed target', { exact: true }).first().waitFor();
      await page.getByRole('button', { name: locale === 'de' ? 'Spur aufnehmen' : 'Record trail', exact: true }).click();
      await page.getByRole('button', { name: locale === 'de' ? 'Spur läuft' : 'Recording', exact: true }).waitFor();
      await page.evaluate(() => { for (const entry of Object.values(window.noticeFixture.listeners)) entry.callback({ notification: { extra: { anchorId: 'notify-two' } } }); });
      await page.locator('.sheet').waitFor();
      await page.keyboard.press('Escape');
      await page.getByText('notify-two', { exact: true }).first().waitFor();
      await page.getByRole('button', { name: locale === 'de' ? 'Spur aufnehmen' : 'Record trail', exact: true }).waitFor();
      await page.locator('.tabbar').getByRole('button', { name: locale === 'de' ? 'Archiv' : 'Archive', exact: true }).click();
      await page.evaluate(() => { for (const entry of Object.values(window.noticeFixture.listeners)) entry.callback({ notification: { extra: { anchorId: 'notify-archived' } } }); });
      await page.locator('.sheet').waitFor();
      await page.keyboard.press('Escape');
      assert.equal(await page.locator('.tabbar').getByRole('button', { name: locale === 'de' ? 'Archiv' : 'Archive', exact: true }).getAttribute('aria-current'), 'page', 'archived timer must not launch guidance');
      await page.locator('.tabbar').getByRole('button').first().click();
      await page.locator('.anchor-card__tap').filter({ hasText: 'renamed target' }).click();
      await page.locator('.sheet').getByRole('button', { name: locale === 'de' ? 'Anker löschen' : 'Delete anchor', exact: true }).click();
      await page.getByRole('alertdialog').locator('.confirm__actions').getByRole('button', { name: locale === 'de' ? 'Anker löschen' : 'Delete anchor', exact: true }).click();
      await page.locator('.sheet').waitFor({ state: 'detached' });
      await page.evaluate(() => { for (const entry of Object.values(window.noticeFixture.listeners)) entry.callback({ notification: { extra: { anchorId: 'notify-one' } } }); });
      assert.equal(await page.locator('.sheet').count(), 0, 'events for deleted anchors must be ignored');
      assert.equal(await page.locator('.tabbar').getByRole('button').first().getAttribute('aria-current'), 'page');
      assert.deepEqual(errors, rejections);
      assert.equal(await page.evaluate(() => window.noticeUnhandled || 0), 0);
      await context.close();
      console.log(`✔ ${locale}: delayed listeners, ${failRemove ? 'failed' : 'successful'} removal, current/deleted/archived anchors`);
    }
  }
} finally { await browser.close(); }
