#!/usr/bin/env node
/** Artificial React transitions and Suspense, synthetic bridge; not an Android test. */
import assert from 'node:assert/strict';
import { chromium } from 'playwright';
const base = process.argv[2] ?? 'http://127.0.0.1:5175/';
const browser = await chromium.launch({ ...(process.env.WAI_CHROMIUM ? { executablePath: process.env.WAI_CHROMIUM } : {}), args: ['--no-sandbox','--disable-dev-shm-usage'] });
const item=(id,archived=false)=>({id,name:id,category:'other',lat:48,lng:11,source:'gps',createdAt:10000,updatedAt:10000,photos:[],voices:[],favorite:false,archived,trail:[]});
async function fixture(anchors) {
 const context=await browser.newContext();
 await context.addInitScript(({anchors})=>{
  localStorage.setItem('wai.v1.settings',JSON.stringify({locale:'en',onboardingDone:true}));
  localStorage.setItem('wai.v1.anchors',JSON.stringify(anchors));
  window.CapacitorCustomPlatform={name:'android'};
  window.Capacitor={PluginHeaders:[{name:'Geolocation',methods:['checkPermissions','getCurrentPosition','clearWatch'].map(name=>({name,rtype:'promise'}))}],nativePromise:async(p,m)=>{
   if(p==='Geolocation'&&m==='checkPermissions')return {location:'granted'};
   if(p==='Geolocation'&&m==='getCurrentPosition')return {timestamp:Date.now(),coords:{latitude:48,longitude:11,accuracy:2}};
   if(p==='Geolocation'&&m==='clearWatch')return {};throw Error('unsupported');
  }};
 },{anchors});
 const page=await context.newPage(),errors=[];
 page.on('pageerror',e=>errors.push(e.message));
 page.on('console',message=>{if(message.type()==='error' && /Maximum update depth/.test(message.text()))errors.push(message.text());});
 await page.goto(new URL('src/test/anchorQueueHarness.html',base).href);
 await page.locator('html[data-harness-ready=yes]').waitFor({state:'attached'});
 return {context,page,errors};
}
try {
 {
  const {context,page,errors}=await fixture([item('first'),item('second'),item('archived',true)]);
  const result=await page.evaluate(()=>{
   window.harnessTransition(()=>window.storeHarness.archiveAnchor('archived',false));
   return window.storeHarness.setAnchor({fix:window.storeHarness.fix});
  });
  assert.equal(result.reason,'active-anchor-limit','queued reactivation counts even at a lower priority');
  await page.waitForTimeout(500);
  assert.equal((await page.evaluate(()=>window.storeHarness.anchors)).filter(a=>!a.archived).length,3);
  assert.deepEqual(errors,[]);
  await context.close();
  console.log('✔ a pending lower-priority unarchive is counted before creating');
 }
 {
  const {context,page,errors}=await fixture([item('first'),item('second'),item('third')]);
  const result=await page.evaluate(()=>{
   window.harnessTransition(()=>window.storeHarness.archiveAnchor('third',true));
   return window.storeHarness.setAnchor({fix:window.storeHarness.fix});
  });
  assert.equal(result.reason,'active-anchor-limit','a pending archive cannot free capacity before commit');
  await page.waitForTimeout(500);
  const anchors=await page.evaluate(()=>window.storeHarness.anchors);
  assert.equal(anchors.length,3,'no unexpectedly accepted creation may appear after a rejected request');
  assert.equal(anchors.find(a=>a.id==='third').archived,true);
  assert.deepEqual(errors,[]);
  await context.close();
  console.log('✔ a lower-priority archive does not free capacity before commit');
 }
 {
  const {context,page,errors}=await fixture([item('first'),item('second')]);
  await page.evaluate(imported=>{window.blockImport();window.harnessTransition(()=>window.storeHarness.importAnchors([imported],'backup'));},item('blocked-import'));
  await page.locator('html[data-import-suspended=yes]').waitFor({state:'attached'});
  assert.equal(await page.evaluate(()=>window.storeHarness.deleteAnchor('blocked-import')), 'missing', 'a suspended render is not committed state');
  await page.evaluate(()=>{window.previousHarness = window.storeHarness; window.storeHarness.archiveAnchor('first',false);});
  await page.waitForTimeout(150);
  assert.equal(await page.evaluate(()=>window.previousHarness !== window.storeHarness),true,'the later request committed while the transition was blocked');
  const result=await page.evaluate(()=>window.storeHarness.setAnchor({fix:window.storeHarness.fix}));
  assert.equal(result.reason,'active-anchor-limit','a later committed request must not erase an earlier suspended import');
  await page.evaluate(()=>window.releaseImport());
  await page.waitForTimeout(500);
  assert.equal((await page.evaluate(()=>window.storeHarness.anchors)).length,3);
  assert.deepEqual(errors,[]);
  await context.close();
  console.log('✔ a later commit cannot discard a still-suspended import projection');
 }
 {
  const {context,page,errors}=await fixture([item('first'),item('archived',true)]);
  await page.evaluate(()=>{
   window.harnessTransition(()=>window.storeHarness.archiveAnchor('archived',false));
   window.storeHarness.updateAnchor('first',{name:'renamed'});
  });
  await page.waitForTimeout(800);
  const snapshot=await page.evaluate(()=>({items:window.storeHarness.anchors,stored:JSON.parse(localStorage.getItem('wai.v1.anchors'))}));
  assert.equal(snapshot.items.find(a=>a.id==='archived').archived,false,'transition must eventually commit');
  assert.equal(snapshot.items.find(a=>a.id==='first').name,'renamed');
  assert.deepEqual(snapshot.stored,snapshot.items);
  assert.deepEqual(errors,[], 'persistence must not spin while lower-priority work is pending');
  await context.close();
  console.log('✔ persistence size updates do not starve a pending transition');
 }
} finally {await browser.close();}
