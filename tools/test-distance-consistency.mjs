#!/usr/bin/env node
/** Synthetic points and Capacitor geolocation; not an on-device GPS test. */
import assert from 'node:assert/strict';
import { chromium } from 'playwright';
const url = process.argv[2] ?? 'http://127.0.0.1:5175/';
const browser = await chromium.launch({ ...(process.env.WAI_CHROMIUM ? { executablePath: process.env.WAI_CHROMIUM } : {}), args: ['--no-sandbox', '--disable-dev-shm-usage'] });
const item = (id, category, lat, lng, extra = {}) => ({ id, name: id, category, lat, lng, source: 'gps', createdAt: 10000, updatedAt: 10000, accuracy: 2, photos: [], voices: [], favorite: false, archived: false, ...extra });
async function fixture(locale, units, position, anchors) {
  const context = await browser.newContext({ viewport: { width: 320, height: 812 }, reducedMotion: 'reduce' });
  await context.addInitScript(({ locale, units, position, anchors }) => {
    localStorage.setItem('wai.v1.settings', JSON.stringify({ locale, units, onboardingDone: true }));
    localStorage.setItem('wai.v1.anchors', JSON.stringify(anchors));
    window.CapacitorCustomPlatform = { name: 'android' };
    window.Capacitor = {
      PluginHeaders: [{ name: 'Geolocation', methods: ['checkPermissions', 'getCurrentPosition', 'clearWatch'].map(name => ({ name, rtype: 'promise' })) }],
      nativePromise: async (plugin, method) => {
        if (plugin !== 'Geolocation') throw Error('unsupported');
        if (method === 'checkPermissions') return { location: position ? 'granted' : 'denied' };
        if (method === 'getCurrentPosition' && position) return { timestamp: Date.now(), coords: { latitude: position.lat, longitude: position.lng, accuracy: 2 } };
        if (method === 'clearWatch') return {};
        throw Error('unsupported');
      },
    };
  }, { locale, units, position, anchors });
  const page = await context.newPage(), errors = [];
  page.on('pageerror', e => errors.push(e.message));
  await page.goto(url);
  if (position) await page.getByText(locale === 'de' ? 'Standort aktiv' : 'Location active', { exact: true }).waitFor();
  return { context, page, errors };
}
try {
  for (const locale of ['de', 'en']) for (const units of ['metric', 'imperial']) {
    {
      const anchor = item('Date line car', 'car', 0, -179.9999, { createdAt: 20000 });
      const other = item('Further point', 'other', 0, 179.9995, { createdAt: 30000 });
      const { context, page, errors } = await fixture(locale, units, { lat: 0, lng: 179.9999 }, [anchor, other]);
      const expected = units === 'metric' ? '22 m' : '73 ft';
      assert.equal(await page.locator('.carspot__value').innerText(), expected, 'short path across the date line, not missing or around the world');
      assert.equal(await page.locator('.anchor-card').filter({ hasText: 'Date line car' }).locator('.anchor-card__distance').innerText(), expected);
      await page.locator('select').selectOption('nearest');
      assert.equal(await page.locator('.anchor-card__title').first().innerText(), 'Date line car');
      await page.locator('.carspot__main').click();
      assert.equal(await page.locator('.guide__distance-value').innerText(), expected, 'list, car card, sorting and guidance agree');
      assert.deepEqual(errors, []);
      await context.close();
      console.log(`✔ ${locale} ${units}: date-line distance agrees across home, sorting and guidance`);
    }
    {
      const anchor = item('Polar car', 'car', 89.999, 180);
      const { context, page, errors } = await fixture(locale, units, { lat: 89.999, lng: 0 }, [anchor]);
      const expected = units === 'metric' ? '222 m' : '730 ft';
      assert.equal(await page.locator('.carspot__value').innerText(), expected);
      assert.equal(await page.locator('.anchor-card__distance').first().innerText(), expected);
      await page.locator('.carspot__main').click();
      assert.equal(await page.locator('.guide__distance-value').innerText(), expected);
      assert.deepEqual(errors, []);
      await context.close();
      console.log(`✔ ${locale} ${units}: near-pole distance agrees across views`);
    }
    {
      const anchor = item('Distant car', 'car', 0, 90, { floorLabel: 'L2' });
      const { context, page, errors } = await fixture(locale, units, { lat: 0, lng: 0 }, [anchor]);
      const expected = units === 'metric' ? (locale === 'de' ? '10007,6 km' : '10007.6 km') : (locale === 'de' ? '6218,4 mi' : '6218.4 mi');
      assert.equal(await page.locator('.carspot__value').innerText(), expected, 'a distant valid anchor must not silently become a floor label');
      const layout = await page.locator('.carspot').evaluate(card => {
        const main = card.querySelector('.carspot__main').getBoundingClientRect();
        const side = card.querySelector('.carspot__side').getBoundingClientRect();
        const buttons = [...card.querySelectorAll('.carspot__main, .carspot__side')];
        return { mainRight: main.right, sideLeft: side.left, sideRight: side.right, cardRight: card.getBoundingClientRect().right, overflow: buttons.some(button => button.scrollWidth > button.clientWidth) };
      });
      assert.ok(layout.mainRight <= layout.sideLeft && layout.sideRight <= layout.cardRight + 1 && !layout.overflow, `long distance must not overflow its card: ${JSON.stringify(layout)}`);
      assert.equal(await page.locator('.anchor-card__distance').first().innerText(), expected);
      await page.locator('.carspot__main').click();
      assert.equal(await page.locator('.guide__distance-value').innerText(), expected);
      await page.getByText(locale === 'de' ? 'keine Route' : 'not a route', { exact: false }).waitFor();
      assert.deepEqual(errors, []);
      await context.close();
      console.log(`✔ ${locale} ${units}: distant anchors show the same approximate distance`);
    }
  }
  for (const locale of ['de', 'en']) for (const floor of [undefined, '', 'L2']) {
    const anchor = item('No location', 'car', 48.1, 11.5, { floorLabel: floor });
    const { context, page, errors } = await fixture(locale, 'metric', null, [anchor]);
    const main = page.locator('.carspot__main');
    assert.equal(await main.locator('.carspot__value').innerText(), floor || '—');
    assert.equal(await main.locator('.carspot__label').textContent(), floor ? (locale === 'de' ? 'Etagen-Notiz' : 'Floor note') : (locale === 'de' ? 'Entfernung nicht verfügbar' : 'Distance unavailable'));
    assert.deepEqual(errors, []);
    await context.close();
    console.log(`✔ ${locale}: unavailable location is distinct from a user-entered floor note`);
  }
} finally { await browser.close(); }
