#!/usr/bin/env node
/** Calls the real React store twice in one task; a simulated geolocation bridge. */
import assert from 'node:assert/strict';
import { chromium } from 'playwright';
const base = process.argv[2] ?? 'http://127.0.0.1:5175/';
const browser = await chromium.launch({ ...(process.env.WAI_CHROMIUM ? { executablePath: process.env.WAI_CHROMIUM } : {}), args: ['--no-sandbox', '--disable-dev-shm-usage'] });
const item = id => ({ id, name: id, category:'other', lat:48, lng:11, source:'gps', createdAt:10000, updatedAt:10000, photos:[], voices:[], favorite:false, archived:false, trail:[] });
try {
 for (const scenario of ['create-create', 'import-create', 'create-import', 'dedup-create', 'share-create', 'id-import-create', 'id-create-import', 'unarchive-create']) {
  const ctx = await browser.newContext();
  await ctx.addInitScript(({anchors}) => {
   localStorage.setItem('wai.v1.settings', JSON.stringify({locale:'en',onboardingDone:true}));
   localStorage.setItem('wai.v1.anchors', JSON.stringify(anchors));
   window.CapacitorCustomPlatform = {name:'android'};
   window.Capacitor = {PluginHeaders:[{name:'Geolocation',methods:['checkPermissions','getCurrentPosition','clearWatch'].map(name => ({name,rtype:'promise'}))}], nativePromise:async (plugin,method) => {
    if (plugin === 'Geolocation' && method === 'checkPermissions') return {location:'granted'};
    if (plugin === 'Geolocation' && method === 'getCurrentPosition') return {timestamp:Date.now(),coords:{latitude:48,longitude:11,accuracy:2}};
    if (plugin === 'Geolocation' && method === 'clearWatch') return {};
    throw Error('unsupported');
   }};
  }, {anchors:scenario.startsWith('id-') ? [item('first')] : scenario === 'unarchive-create' ? [item('first'),item('second'),{...item('archived'), archived:true}] : [item('first'),item('second')]});
  const page = await ctx.newPage(), errors=[];
  page.on('pageerror',e => errors.push(e.message));
  await page.goto(new URL('src/test/anchorQueueHarness.html',base).href);
  await page.locator('html[data-harness-ready=yes]').waitFor({state:'attached'});
  if (scenario.startsWith('id-')) await page.evaluate(() => {
   let calls = 0;
   Object.defineProperty(crypto, 'getRandomValues', {configurable:true, value:a => a.fill(calls++ === 0 ? 0 : 1)});
  });
  const result = await page.evaluate(({scenario, imported}) => {
   const s = window.storeHarness;
   const add = () => s.setAnchor({fix:s.fix});
   const imp = () => s.importAnchors([imported], 'backup');
   if (scenario === 'unarchive-create') { s.archiveAnchor('archived', false); return [add()]; }
   if (scenario === 'create-create') return [add(), add()];
   if (scenario === 'import-create' || scenario === 'id-import-create') return [imp(), add()];
   if (scenario === 'dedup-create') return [s.importAnchors([s.anchors[0]], 'backup'), add(), add()];
   if (scenario === 'share-create') { const {id: _id, ...shared} = imported; return [s.importSharedAnchor(shared), add()]; }
   return [add(), imp()];
  }, {scenario, imported:item(scenario.startsWith('id-') ? 'a_0000000000000000' : 'imported')});
  if (scenario === 'unarchive-create') assert.equal(result[0].reason,'active-anchor-limit', 'queued reactivation must count before creation');
  if (scenario === 'create-create') { assert.equal(result[0].ok,true); assert.equal(result[1].reason,'active-anchor-limit'); }
  if (scenario === 'dedup-create') { assert.equal(result[0],true); assert.equal(result[1].ok,true); assert.equal(result[2].reason,'active-anchor-limit'); }
  if (scenario === 'share-create') { assert.equal(result[0],true); assert.equal(result[1].reason,'active-anchor-limit'); }
  if (scenario === 'id-import-create') { assert.equal(result[0],true); assert.equal(result[1].ok,true); assert.notEqual(result[1].anchor.id, 'a_0000000000000000'); }
  if (scenario === 'id-create-import') { assert.equal(result[0].ok,true); assert.equal(result[1],false); }
  if (scenario === 'import-create') { assert.equal(result[0],true); assert.equal(result[1].reason,'active-anchor-limit'); }
  if (scenario === 'create-import') { assert.equal(result[0].ok,true); assert.equal(result[1],true); }
  await page.waitForTimeout(300);
  const anchors=JSON.parse(await page.evaluate(() => localStorage.getItem('wai.v1.anchors')));
  assert.equal(anchors.length,scenario === 'create-import' ? 4 : scenario === 'id-create-import' ? 2 : 3);
  assert.equal(new Set(anchors.map(a=>a.id)).size, anchors.length);
  if (scenario === 'unarchive-create') assert.equal(anchors.filter(a => !a.archived).length, 3, 'the reducer must reject the queued over-limit creation');
  assert.deepEqual(errors,[]);
  await ctx.close();
  console.log(`✔ ${scenario}: same-task requests respect current and queued additions`);
 }
} finally { await browser.close(); }
