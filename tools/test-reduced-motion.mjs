#!/usr/bin/env node
/** CSS/interaction checks in Chromium, not a TalkBack or Android setting test. */
import assert from 'node:assert/strict';
import { chromium } from 'playwright';
const appUrl = process.argv[2] ?? 'http://127.0.0.1:5175/';
const landingUrl = process.argv[3] ?? 'http://127.0.0.1:5173/';
const browser = await chromium.launch({ ...(process.env.WAI_CHROMIUM ? { executablePath: process.env.WAI_CHROMIUM } : {}), args: ['--no-sandbox', '--disable-dev-shm-usage'] });
const anchor = (index) => ({ id: `motion-${index}`, name: `Motion ${index}`, category: 'other', lat: 48.135, lng: 11.582, source: 'demo', createdAt: 10000 + index, updatedAt: 10000, accuracy: 6, photos: [], voices: [], favorite: false, archived: false });
const style = (locator, pseudo) => locator.evaluate((el, pseudo) => {
  const s = getComputedStyle(el, pseudo || null);
  return { animation: s.animationName, playState: s.animationPlayState, transition: s.transitionDuration, opacity: s.opacity, rotate: s.rotate, display: s.display };
}, pseudo);
try {
  for (const locale of ['de', 'en']) {
    const ctx = await browser.newContext({ reducedMotion: 'reduce', viewport: locale === 'de' ? { width: 412, height: 900 } : { width: 320, height: 568 } });
    await ctx.addInitScript(({ anchors, locale }) => {
      localStorage.setItem('wai.v1.settings', JSON.stringify({ locale, onboardingDone: true }));
      localStorage.setItem('wai.v1.anchors', JSON.stringify(anchors));
      localStorage.setItem('wai.v1.license', JSON.stringify({ plan: 'free' }));
    }, { anchors: Array.from({ length: 8 }, (_, i) => anchor(i)), locale });
    const page = await ctx.newPage();
    const errors = [];
    page.on('pageerror', e => errors.push(e.message));
    await page.goto(appUrl);
    await page.getByText(locale === 'de' ? 'Standort aktiv' : 'Location active', { exact: true }).waitFor();
    const ring = page.locator('.anchor-btn__ring').first();
    const card = page.locator('.anchor-list > .anchor-card').nth(7);
    assert.equal((await style(ring)).animation, 'none', 'anchor pulse disabled');
    assert.equal((await style(page.locator('.app'), '::before')).animation, 'none', 'background pseudo-element disabled');
    assert.equal((await style(card)).animation, 'none', 'staggered cards disabled');
    assert.equal((await style(card)).opacity, '1', 'card is not hidden by animation delay');
    await page.locator('.anchor-card__tap').first().click();
    const sheet = page.locator('.sheet');
    await sheet.waitFor();
    assert.equal((await style(sheet)).animation, 'none');
    await sheet.getByRole('button', { name: locale === 'de' ? 'Anker löschen' : 'Delete anchor', exact: true }).click();
    const confirm = page.getByRole('alertdialog');
    await confirm.waitFor();
    assert.equal((await style(confirm)).animation, 'none');
    await page.waitForTimeout(100);
    assert.equal(await confirm.evaluate(el => el.contains(document.activeElement)), true, 'dialog focus remains available');
    await page.keyboard.press('Escape');
    await confirm.waitFor({ state: 'detached' });
    await page.keyboard.press('Escape');
    await sheet.waitFor({ state: 'detached' });
    await page.locator('.anchor-card__distance').first().click();
    await page.locator('.guide__needle').waitFor();
    assert.equal((await style(page.locator('.guide__sweep'))).animation, 'none');
    const needle = page.locator('.guide__needle');
    assert.equal((await style(needle)).transition, '0s');
    const before = (await style(needle)).rotate;
    await page.waitForTimeout(500);
    assert.notEqual((await style(needle)).rotate, before, 'essential live direction still updates');
    await page.getByRole('tab', { name: locale === 'de' ? 'Karte' : 'Map', exact: true }).click();
    await page.locator('.map__user-ring').waitFor({ state: 'attached' });
    assert.equal((await style(page.locator('.map__user-ring'))).animation, 'none');
    await page.emulateMedia({ reducedMotion: 'no-preference' });
    assert.equal((await style(page.locator('.map__user-ring'))).animation, 'map-ping', 'normal animation is retained');
    await page.emulateMedia({ reducedMotion: 'reduce' });
    assert.equal((await style(page.locator('.map__user-ring'))).animation, 'none', 'runtime preference changes apply');
    assert.deepEqual(errors, []);
    await ctx.close();
    console.log(`✔ app ${locale}: reduced animation, visible cards/dialogs, live needle and preference changes`);
  }
  {
    const ctx = await browser.newContext({ reducedMotion: 'reduce', viewport: { width: 320, height: 568 } });
    await ctx.addInitScript(() => localStorage.setItem('wai.v1.settings', JSON.stringify({ locale: 'de', onboardingDone: false })));
    const page = await ctx.newPage();
    await page.goto(appUrl);
    await page.getByRole('heading', { name: 'Ein Tipp reicht' }).waitFor();
    const stepDot = page.locator('span[style*="width: 20px"][style*="transition"]');
    assert.equal((await style(stepDot)).transition, '0s', 'inline transition is suppressed');
    await page.getByRole('button', { name: 'Weiter', exact: true }).click();
    await page.getByRole('heading', { name: 'Umgebung mitnehmen' }).waitFor();
    await ctx.close();
    console.log('✔ app onboarding: inline step transition removed; navigation remains usable');
  }
  {
    const ctx = await browser.newContext({ reducedMotion: 'reduce', viewport: { width: 1280, height: 900 } });
    await ctx.addInitScript(() => {
      window.motionScrolls = [];
      const elementScroll = Element.prototype.scrollIntoView;
      Element.prototype.scrollIntoView = function(options) { window.motionScrolls.push({ target: this.id, behavior: options?.behavior }); return elementScroll.call(this, options); };
      const windowScroll = window.scrollTo.bind(window);
      window.scrollTo = (...args) => { if (typeof args[0] === 'object') window.motionScrolls.push({ target: 'window', behavior: args[0].behavior }); return windowScroll(...args); };
    });
    const page = await ctx.newPage();
    const errors = [];
    page.on('pageerror', e => errors.push(e.message));
    await page.goto(landingUrl);
    await page.locator('.phone-demo__device').waitFor();
    for (const selector of ['.pd-dot', '.pd-map__target-pulse', '.use-cases__ring', '.phone-demo__device', '.hero__marquee-track']) {
      assert.equal((await style(page.locator(selector).first())).animation, 'none', selector);
    }
    assert.equal((await style(page.locator('.hero__title'))).opacity, '1', 'revealed content remains visible');
    assert.equal(await page.evaluate(() => getComputedStyle(document.documentElement).scrollBehavior), 'auto');
    await page.locator('.site-nav__link').first().click();
    assert.equal(await page.evaluate(() => window.motionScrolls.at(-1).behavior), 'auto', 'header scroll honors preference');
    await page.locator('.hero__actions .btn').first().click();
    await page.waitForTimeout(100);
    assert.deepEqual(await page.evaluate(() => window.motionScrolls.at(-1)), { target: 'download', behavior: 'auto' }, 'router hash scroll honors preference');
    await page.locator('.site-footer__top-btn').click();
    assert.equal(await page.evaluate(() => window.motionScrolls.at(-1).behavior), 'auto', 'back to top honors preference');
    // The illustration does not walk automatically; the explicit Auto button
    // remains opt-in and exposes its state to assistive technology.
    const auto = page.getByRole('button', { name: 'Automatic demo walk', exact: true });
    assert.equal(await auto.getAttribute('aria-pressed'), 'false');
    const user = page.locator('.pd-map__user');
    const initial = await user.getAttribute('style');
    await page.waitForTimeout(550);
    assert.equal(await user.getAttribute('style'), initial);
    await auto.click();
    assert.equal(await auto.getAttribute('aria-pressed'), 'true');
    await page.waitForTimeout(550);
    assert.notEqual(await user.getAttribute('style'), initial);
    await auto.click();
    assert.equal(await auto.getAttribute('aria-pressed'), 'false');
    await page.emulateMedia({ reducedMotion: 'no-preference' });
    assert.equal((await style(page.locator('.pd-dot'))).animation, 'pulse-dot');
    await page.locator('.site-nav__link').first().click();
    assert.equal(await page.evaluate(() => window.motionScrolls.at(-1).behavior), 'smooth');
    await auto.focus();
    assert.equal((await style(page.locator('.phone-demo__device'))).playState, 'paused', 'focused demo stays still');
    await page.keyboard.press('Enter');
    assert.equal(await auto.getAttribute('aria-pressed'), 'true');
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await page.locator('.pd-actions button[aria-pressed=false]').waitFor();
    assert.equal(await auto.getAttribute('aria-pressed'), 'false', 'enabling reduced motion stops an ongoing demo walk');
    await page.locator('.lang-switch').click();
    await page.getByRole('button', { name: 'Automatischer Demolauf', exact: true }).waitFor();
    await page.locator('.site-footer a[href*="/legal/privacy"]').click();
    await page.locator('.legal').waitFor();
    await page.locator('.site-nav__link').first().click();
    await page.waitForTimeout(200);
    assert.deepEqual(await page.evaluate(() => window.motionScrolls.at(-1)), { target: 'features', behavior: 'auto' }, 'cross-route header scroll respects preference');
    assert.deepEqual(errors, []);
    await ctx.close();
    console.log('✔ landing: CSS animations and navigation scroll follow live preference');
  }
  for (const locale of ['de', 'en']) {
    const ctx = await browser.newContext({ reducedMotion: 'reduce', viewport: { width: 320, height: 568 }, locale: locale === 'de' ? 'de-DE' : 'en-US' });
    await ctx.addInitScript(() => {
      window.motionScrolls = [];
      const original = Element.prototype.scrollIntoView;
      Element.prototype.scrollIntoView = function(options) { window.motionScrolls.push({ target: this.id, behavior: options?.behavior }); return original.call(this, options); };
    });
    const page = await ctx.newPage();
    const errors = [];
    page.on('pageerror', e => errors.push(e.message));
    await page.goto(`${landingUrl}?lang=${locale}`);
    await page.locator('.menu-toggle').click();
    const menu = page.locator('.mobile-menu');
    await menu.waitFor();
    assert.equal((await style(menu)).animation, 'none');
    await menu.locator('.mobile-menu__nav button').first().click();
    assert.deepEqual(await page.evaluate(() => window.motionScrolls.at(-1)), { target: 'features', behavior: 'auto' });
    await menu.waitFor({ state: 'hidden' });
    assert.deepEqual(errors, []);
    await ctx.close();
    console.log(`✔ landing ${locale} mobile: menu and instant section navigation`);
  }
} finally { await browser.close(); }
