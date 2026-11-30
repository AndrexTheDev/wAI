#!/usr/bin/env node
/** Real shell and store, synthetic location; no Android device. */
import assert from 'node:assert/strict';
import { chromium } from 'playwright';
const base = process.argv[2] ?? 'http://127.0.0.1:5175/';
const browser = await chromium.launch({ ...(process.env.WAI_CHROMIUM ? { executablePath: process.env.WAI_CHROMIUM } : {}), args: ['--no-sandbox', '--disable-dev-shm-usage'] });
const item = (id,archived=false) => ({id,name:id,category:'other',lat:48,lng:11,source:'gps',createdAt:10000,updatedAt:10000,photos:[],voices:[],favorite:false,archived,trail:[]});
try {
 for (const locale of ['de','en']) for (const scenario of ['rejected','accepted','reset','navigate','quota','double','priority']) {
  const ctx = await browser.newContext({viewport:{width:412,height:900}});
  await ctx.addInitScript(({locale,anchors}) => {
   localStorage.setItem('wai.v1.settings', JSON.stringify({locale,onboardingDone:true}));
   localStorage.setItem('wai.v1.anchors',JSON.stringify(anchors));
   window.anchorQuota = false;
   const setItem = Storage.prototype.setItem;
   Storage.prototype.setItem = function(key, value) {
    if (this === localStorage && key === 'wai.v1.anchors' && window.anchorQuota) throw new DOMException('quota','QuotaExceededError');
    return setItem.call(this, key, value);
   };
   window.CapacitorCustomPlatform={name:'android'};
   window.Capacitor={PluginHeaders:[{name:'Geolocation',methods:['checkPermissions','getCurrentPosition','clearWatch'].map(name=>({name,rtype:'promise'}))}],nativePromise:async(plugin,method)=>{
    if(plugin==='Geolocation' && method==='checkPermissions') return {location:'granted'};
    if(plugin==='Geolocation' && method==='getCurrentPosition') return {timestamp:Date.now(),coords:{latitude:48,longitude:11,accuracy:2}};
    if(plugin==='Geolocation' && method==='clearWatch') return {};
    throw Error('unsupported');
   }};
  },{locale,anchors:scenario==='double' ? [item('first'),item('archived',true)] : [item('first'),item('second'),item('archived',true)]});
  const page=await ctx.newPage(),errors=[];
  page.on('pageerror',e=>errors.push(e.message));
  await page.goto(new URL('src/test/anchorUiHarness.html',base).href);
  await page.locator('html[data-harness-ready=yes]').waitFor({state:'attached'});
  await page.evaluate(({scenario,locale})=>{
   if(scenario==='quota') window.anchorQuota = true;
   // Direct update exercises the reducer's final guard when an action was not
   // included in the optimistic projection.
   if(scenario==='rejected') window.storeHarness.updateAnchor('archived',{archived:false});
   if(scenario==='priority') window.harnessTransition(()=>window.storeHarness.archiveAnchor('archived',false));
   document.querySelector('.anchor-btn').click();
   if(scenario==='double') document.querySelector('.anchor-btn').click();
   if(scenario==='reset') window.storeHarness.clearAllData();
   if(scenario==='navigate') [...document.querySelectorAll('.tabbar button')].find(b => b.getAttribute('aria-label') === (locale === 'de' ? 'Einstellungen' : 'Settings') || b.textContent.trim() === (locale === 'de' ? 'Einstellungen' : 'Settings')).click();
  },{scenario,locale});
  if(scenario==='rejected') {
   await page.getByText(locale==='de' ? 'Anker wurde nicht hinzugefügt' : 'Anchor was not added', {exact:false}).waitFor({timeout:3000});
   assert.equal(await page.locator('.sheet').count(),0, 'no editor for a rejected creation');
   assert.equal(await page.getByRole('button',{name:locale==='de'?'Rückgängig':'Undo',exact:true}).count(),0);
   await page.waitForTimeout(200);
   const anchors=JSON.parse(await page.evaluate(()=>localStorage.getItem('wai.v1.anchors')));
   assert.equal(anchors.length,3);
   assert.equal(anchors.filter(a=>!a.archived).length,3);
  } else if (scenario === 'priority') {
   await page.locator('.sheet').waitFor();
   assert.equal(await page.getByText(locale==='de'?'Anker in dieser Sitzung hinzugefügt':'Anchor added in this session',{exact:true}).count(),0, 'the upgrade prompt must not claim creation');
   assert.equal(await page.getByRole('button',{name:locale==='de'?'Rückgängig':'Undo',exact:true}).count(),0);
   await page.waitForTimeout(400);
   const anchors=await page.evaluate(()=>window.storeHarness.anchors);
   assert.equal(anchors.length,3);
   assert.equal(anchors.filter(a=>!a.archived).length,3);
  } else if (scenario === 'double') {
   await page.locator('.sheet').waitFor();
   await page.waitForTimeout(200);
   const undo = page.getByRole('button',{name:locale==='de'?'Rückgängig':'Undo',exact:true});
   assert.equal(await undo.count(),2, 'each committed creation has its own undo');
   assert.equal(JSON.parse(await page.evaluate(()=>localStorage.getItem('wai.v1.anchors'))).length,4);
   await undo.first().click();
   assert.equal(await page.locator('.sheet').count(),1, 'undoing the first must not close the latest editor');
   await undo.first().click();
   await page.locator('.sheet').waitFor({state:'detached'});
   await page.waitForTimeout(200);
   assert.equal(JSON.parse(await page.evaluate(()=>localStorage.getItem('wai.v1.anchors'))).length,2);
  } else if (scenario === 'quota') {
   await page.locator('.sheet').waitFor();
   await page.getByText(locale==='de'?'Anker in dieser Sitzung hinzugefügt':'Anchor added in this session',{exact:true}).waitFor();
   await page.waitForTimeout(200);
   const saved=JSON.parse(await page.evaluate(()=>localStorage.getItem('wai.v1.anchors')));
   assert.equal(saved.length,3,'a session outcome is not a persistence guarantee');
   assert.equal(await page.evaluate(()=>window.storeHarness.anchors.length),4);
   assert.equal(await page.evaluate(()=>window.storeHarness.storageProblem),true);
   await page.evaluate(()=>{window.anchorQuota=false; window.storeHarness.retryStorage();});
   await page.waitForTimeout(200);
   assert.equal(await page.evaluate(()=>window.storeHarness.storageProblem),false);
   assert.equal(JSON.parse(await page.evaluate(()=>localStorage.getItem('wai.v1.anchors'))).length,4);
  } else if (scenario === 'reset') {
   await page.waitForTimeout(400);
   assert.equal(await page.locator('.sheet').count(),0);
   assert.equal(await page.getByText(locale==='de'?'Anker in dieser Sitzung hinzugefügt':'Anchor added in this session',{exact:true}).count(),0);
   assert.equal(await page.getByText(locale==='de'?'Anker wurde nicht hinzugefügt':'Anchor was not added',{exact:false}).count(),0);
   assert.deepEqual(JSON.parse(await page.evaluate(()=>localStorage.getItem('wai.v1.anchors'))), []);
  } else if (scenario === 'navigate') {
   await page.getByText(locale==='de'?'Anker in dieser Sitzung hinzugefügt':'Anchor added in this session',{exact:true}).waitFor();
   assert.equal(await page.locator('.sheet').count(),0, 'navigation must not be interrupted by a late editor');
   assert.equal((await page.locator('.tabbar .is-active').innerText()).trim(),locale==='de'?'Einstellungen':'Settings');
  } else {
   await page.locator('.sheet').waitFor();
   await page.getByText(locale==='de'?'Anker in dieser Sitzung hinzugefügt':'Anchor added in this session', {exact:true}).waitFor();
   await page.getByRole('button',{name:locale==='de'?'Rückgängig':'Undo',exact:true}).click();
   await page.locator('.sheet').waitFor({state:'detached'});
   await page.waitForTimeout(200);
   const anchors=JSON.parse(await page.evaluate(()=>localStorage.getItem('wai.v1.anchors')));
   assert.equal(anchors.length,3);
   assert.equal(anchors.filter(a=>a.archived).length,1);
  }
  await page.waitForTimeout(100);
  assert.deepEqual(await page.evaluate(()=>Object.keys(window.storeHarness.anchorCreationResults)), [], 'handled outcomes must be acknowledged');
  assert.deepEqual(errors,[]);
  await ctx.close();
  console.log(`✔ ${locale} ${scenario}: editor and feedback match the reduced session state`);
 }
} finally {await browser.close();}
