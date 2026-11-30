#!/usr/bin/env node
/** Browser regression for modal stacking. Runs against isolated fixture data. */
import assert from 'node:assert/strict';
import { chromium } from 'playwright';

const url = process.argv[2] ?? 'http://127.0.0.1:5174/';
const browser = await chromium.launch({
  ...(process.env.WAI_CHROMIUM ? { executablePath: process.env.WAI_CHROMIUM } : {}),
  args: ['--no-sandbox', '--disable-dev-shm-usage'],
});
const fixture = {
  id: 'modal-fixture', name: 'Dialog-Test', category: 'car', lat: 48.1, lng: 11.5,
  source: 'demo', createdAt: 10000, updatedAt: 10000, accuracy: 6,
  photos: [], voices: [], favorite: false, archived: false, trail: [],
};

try {
  const context = await browser.newContext({ viewport: { width: 412, height: 900 } });
  await context.addInitScript(({ fixture }) => {
    localStorage.setItem('wai.v1.settings', JSON.stringify({ locale: 'de', onboardingDone: true }));
    localStorage.setItem('wai.v1.anchors', JSON.stringify([fixture]));
  }, { fixture });
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', (error) => errors.push(error.message));
  await page.goto(url);
  // Existing attributes on the background must survive an entire modal cycle.
  await page.locator('#root').evaluate((node) => node.setAttribute('aria-hidden', 'false'));
  const card = page.locator('.anchor-card__tap').first();
  await card.click();
  const editor = page.locator('.modal-layer .sheet');
  await editor.waitFor();
  assert.equal(await page.locator('#root').getAttribute('aria-hidden'), 'true');
  assert.equal(await page.locator('#root').evaluate((node) => node.hasAttribute('inert')), true);

  const deleteButton = editor.locator('.btn--danger');
  await deleteButton.click();
  const confirm = page.getByRole('alertdialog');
  await confirm.waitFor();
  const layers = page.locator('.modal-layer');
  assert.equal(await layers.count(), 2);
  assert.equal(await layers.nth(0).evaluate((node) => node.hasAttribute('inert')), true);
  assert.equal(await layers.nth(0).getAttribute('aria-hidden'), 'true');
  assert.equal(await layers.nth(1).evaluate((node) => node.hasAttribute('inert')), false);
  const z = await layers.evaluateAll((nodes) => nodes.map((node) => Number(getComputedStyle(node).zIndex)));
  assert.ok(z[1] > z[0], 'confirmation must be above the editor');
  await page.waitForTimeout(100);
  assert.equal(await confirm.evaluate((node) => node.contains(document.activeElement)), true);
  assert.equal(await confirm.locator('.confirm__head button').evaluate((node) => document.activeElement === node && node.getAttribute('aria-label') === 'Abbrechen'), true, 'initial focus must be non-destructive');
  assert.equal(await deleteButton.evaluate((node) => getComputedStyle(node).pointerEvents), 'none');
  await deleteButton.evaluate((node) => node.focus());
  assert.equal(await confirm.evaluate((node) => node.contains(document.activeElement)), true, 'background cannot take focus');

  const confirmDelete = confirm.getByRole('button', { name: 'Anker löschen', exact: true });
  await confirmDelete.focus();
  await page.keyboard.press('Tab');
  assert.equal(await confirm.locator('.confirm__head button').evaluate((node) => document.activeElement === node), true);
  await page.keyboard.press('Shift+Tab');
  assert.equal(await confirmDelete.evaluate((node) => document.activeElement === node), true);
  await page.keyboard.press('Escape');
  await confirm.waitFor({ state: 'detached' });
  await editor.waitFor();
  assert.equal(await deleteButton.evaluate((node) => document.activeElement === node), true, 'focus returns to invoking editor button');
  assert.equal(await layers.first().evaluate((node) => node.hasAttribute('inert')), false);
  assert.equal(JSON.parse(await page.evaluate(() => localStorage.getItem('wai.v1.anchors'))).length, 1);
  await page.keyboard.press('Escape');
  await editor.waitFor({ state: 'detached' });
  assert.equal(await card.evaluate((node) => document.activeElement === node), true, 'focus returns to the original anchor');
  assert.equal(await page.locator('#root').getAttribute('aria-hidden'), 'false');
  assert.equal(await page.locator('#root').evaluate((node) => node.hasAttribute('inert')), false);
  console.log('✔ editor + confirmation: only top responds, focus cycles/restores, background inert');

  // Confirm backdrop closes only the upper dialog; destructive confirmation
  // subsequently removes the anchor and leaves a usable page focus.
  await card.click();
  await page.locator('.sheet .btn--danger').click();
  await page.locator('.modal-layer:not([inert]) > .sheet-backdrop').click({ position: { x: 5, y: 5 } });
  assert.equal(await page.getByRole('alertdialog').count(), 0);
  assert.equal(await page.locator('.sheet').count(), 1);
  await page.locator('.sheet .btn--danger').click();
  await page.getByRole('alertdialog').getByRole('button', { name: 'Anker löschen', exact: true }).click();
  await page.locator('.modal-layer').first().waitFor({ state: 'detached' });
  await page.waitForFunction(() => JSON.parse(localStorage.getItem('wai.v1.anchors') ?? '[]').length === 0);
  await page.waitForTimeout(100);
  assert.equal(await page.locator('.tabbar [aria-current="page"]').evaluate((node) => document.activeElement === node), true);
  console.log('✔ backdrop and delete: only top closes; removed opener gets safe fallback focus');

  // Recreate one fixture anchor without reloading, then open an editor and a
  // Pro sheet; IDs, stacking and focus restoration must work for two sheets.
  await page.evaluate((item) => localStorage.setItem('wai.v1.anchors', JSON.stringify([item])), fixture);
  await page.reload();
  await page.locator('.anchor-card__tap').first().click();
  const favorite = page.locator('.sheet').getByRole('button', { name: /Favorit/ });
  await favorite.click();
  await page.locator('.modal-layer .sheet').nth(1).waitFor();
  const sheets = page.locator('.modal-layer .sheet');
  assert.equal(await sheets.count(), 2);
  const titles = await sheets.evaluateAll((nodes) => nodes.map((node) => node.getAttribute('aria-labelledby')));
  assert.equal(new Set(titles).size, 2, 'open dialogs need unique accessible title IDs');
  assert.equal(await page.locator('.modal-layer').first().evaluate((node) => node.hasAttribute('inert')), true);
  const zs = await page.locator('.modal-layer').evaluateAll((nodes) => nodes.map((node) => Number(getComputedStyle(node).zIndex)));
  assert.ok(zs[1] > zs[0]);
  assert.equal(await sheets.nth(1).evaluate((node) => { const r = node.getBoundingClientRect(); const hit = document.elementFromPoint(r.left + r.width / 2, r.top + 30); return !!hit && node.contains(hit); }), true, 'top sheet is visually hit-testable');
  await page.keyboard.press('Escape');
  assert.equal(await page.locator('.sheet').count(), 1);
  assert.equal(await favorite.evaluate((node) => document.activeElement === node), true);
  await page.keyboard.press('Escape');
  assert.equal(await page.locator('.sheet').count(), 0);
  console.log('✔ editor + Pro: separate title IDs, top layer ordering and focus restoration');
  assert.deepEqual(errors, []);
  await context.close();

  // The transient undo action must remain reachable inside the active editor,
  // not be hidden in the now-inert page behind it.
  const undoContext = await browser.newContext({ viewport: { width: 412, height: 900 } });
  await undoContext.addInitScript(() => {
    localStorage.setItem('wai.v1.settings', JSON.stringify({ locale: 'de', onboardingDone: true }));
    localStorage.setItem('wai.v1.anchors', '[]');
  });
  const undoPage = await undoContext.newPage();
  await undoPage.goto(url);
  await undoPage.getByText('Standort aktiv', { exact: true }).waitFor();
  await undoPage.getByRole('button', { name: 'Anker setzen', exact: true }).click();
  const undo = undoPage.locator('.modal-layer:not([inert]) .toast-wrap').getByRole('button', { name: 'Rückgängig' });
  await undo.click();
  await undoPage.locator('.sheet').waitFor({ state: 'detached' });
  await undoPage.waitForFunction(() => JSON.parse(localStorage.getItem('wai.v1.anchors') ?? '[]').length === 0);
  console.log('✔ undo action stays reachable inside the active modal');
  await undoContext.close();
} finally {
  await browser.close();
}
