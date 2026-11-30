#!/usr/bin/env node
/** Synthetic legacy/future categories, including JavaScript prototype names. */
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { chromium } from 'playwright';
const url = process.argv[2] ?? 'http://127.0.0.1:5175/';
const browser = await chromium.launch({ ...(process.env.WAI_CHROMIUM ? { executablePath: process.env.WAI_CHROMIUM } : {}), args: ['--no-sandbox','--disable-dev-shm-usage'] });
const categories = ['__proto__', 'constructor', 'toString', 'future.category', 'future-category'];
const anchors = categories.map((category, i) => ({ id:`test-${i}`, name:`Unknown ${i}`, category, lat:48, lng:11, source:'gps', createdAt:10000+i, updatedAt:10000+i, photos:[], voices:[], favorite:false, archived:i===4, trail:[] }));
const text={de:{find:'Finden',archive:'Archiv',home:'Anker',unknown:'Unbekannte Kategorie',editor:'Die unbekannte Kategorie bleibt erhalten',share:'Teilen',shareError:'Diese Kategorie kann nicht unverändert geteilt werden',link:'Als Link',other:'Sonstiges',save:'Speichern'},en:{find:'Find',archive:'Archive',home:'Anchors',unknown:'Unknown category',editor:'The unknown category is retained',share:'Share',shareError:'This category cannot be shared unchanged',link:'As link',other:'Other',save:'Save'}};
try {
 for(const locale of ['de','en']) {
  const ctx=await browser.newContext({viewport:{width:412,height:900}});
  await ctx.addInitScript(({locale,anchors})=>{
   if (sessionStorage.getItem('category-fixture')) return;
   sessionStorage.setItem('category-fixture','yes');
   localStorage.setItem('wai.v1.settings',JSON.stringify({locale,onboardingDone:true}));
   localStorage.setItem('wai.v1.anchors',JSON.stringify(anchors));
   window.CapacitorCustomPlatform = {name:'android'};
   window.Capacitor = {PluginHeaders:[{name:'Geolocation',methods:['checkPermissions','getCurrentPosition','clearWatch'].map(name=>({name,rtype:'promise'}))}],nativePromise:async(p,m)=>{
    if(p==='Geolocation'&&m==='checkPermissions') return {location:'granted'};
    if(p==='Geolocation'&&m==='getCurrentPosition') return {timestamp:Date.now(),coords:{latitude:48,longitude:11,accuracy:3}};
    if(p==='Geolocation'&&m==='clearWatch') return {};
    throw Error('unsupported');
   }};
  },{locale,anchors});
  const page=await ctx.newPage(), errors=[];
  page.on('pageerror',e=>errors.push(e.message));
  await page.goto(url);
  await page.locator('.anchor-card__tap').first().waitFor({timeout:3000});
  assert.equal(await page.locator('.anchor-card__tap').count(),4);
  assert.equal(await page.getByText(text[locale].unknown,{exact:true}).count(),4);
  await page.locator('.tabbar').getByRole('button',{name:text[locale].find,exact:true}).click();
  assert.equal(await page.getByText(text[locale].unknown,{exact:true}).count(),4);
  await page.getByRole('button',{name:/Unknown 0/}).click();
  await page.getByText(text[locale].unknown,{exact:true}).first().waitFor();
  await page.locator('.tabbar').getByRole('button',{name:text[locale].archive,exact:true}).click();
  await page.getByText('Unknown 4',{exact:true}).first().waitFor();
  assert.equal(await page.getByText(text[locale].unknown,{exact:true}).count(),1);
  await page.locator('.tabbar button').first().click();
  await page.locator('.anchor-card').filter({hasText:'Unknown 0'}).locator('.anchor-card__tap').click();
  await page.locator('.sheet').getByText(text[locale].editor,{exact:false}).waitFor();
  await page.keyboard.press('Escape');
  await page.locator('.sheet').waitFor({state:'detached'});
  await page.waitForTimeout(150);
  let saved=JSON.parse(await page.evaluate(()=>localStorage.getItem('wai.v1.anchors')));
  assert.deepEqual(saved.map(a=>a.category),categories,'opening and closing editor must preserve unknown categories');
  await page.reload();
  await page.locator('.anchor-card').filter({hasText:'Unknown 0'}).locator('.anchor-card__tap').click();
  await page.locator('.sheet').getByRole('button',{name:text[locale].share,exact:true}).click();
  await page.locator('.sheet').getByText(text[locale].shareError,{exact:false}).waitFor();
  assert.equal(await page.locator('.sheet').getByRole('button',{name:text[locale].link,exact:true}).isDisabled(),true);
  await page.keyboard.press('Escape');
  await page.locator('.sheet').waitFor({state:'detached'});
  await page.locator('.anchor-card').filter({hasText:'Unknown 0'}).locator('.anchor-card__tap').click();
  await page.locator('.sheet').getByRole('button',{name:text[locale].other,exact:true}).click();
  await page.locator('.sheet').getByRole('button',{name:text[locale].save,exact:true}).click();
  await page.locator('.sheet').waitFor({state:'detached'});
  await page.waitForTimeout(150);
  saved=JSON.parse(await page.evaluate(()=>localStorage.getItem('wai.v1.anchors')));
  assert.equal(saved.find(a=>a.id==='test-0').category,'other');
  assert.deepEqual(saved.slice(1).map(a=>a.category),categories.slice(1));
  await page.locator('.anchor-card').filter({hasText:'Unknown 0'}).locator('.anchor-card__tap').click();
  await page.locator('.sheet').getByRole('button',{name:text[locale].share,exact:true}).click();
  assert.equal(await page.locator('.sheet').getByRole('button',{name:text[locale].link,exact:true}).isDisabled(),false);
  assert.deepEqual(errors,[]);
  await ctx.close();
  console.log(`✔ ${locale}: unknown category names remain editable and preserved; unsafe sharing is blocked`);
 }
 // Download a real export, then import into an independent empty browser store.
 // Unsupported future fields are not reconstructed; the preview must warn.
 for (const locale of ['de', 'en']) {
  const labels = locale === 'de'
   ? { settings:'Einstellungen', export:'Daten exportieren', import:'Daten importieren', action:'Anker übernehmen', scope:'keine unbekannten Zusatzfelder', unknown:'Unbekannte Kategorie' }
   : { settings:'Settings', export:'Export data', import:'Import data', action:'Import anchors', scope:'not unknown extra fields', unknown:'Unknown category' };
  const source = await browser.newContext({acceptDownloads:true, viewport:{width:412,height:900}});
  await source.addInitScript(({locale, anchors})=>{
   if (sessionStorage.getItem('backup-category-fixture')) return;
   sessionStorage.setItem('backup-category-fixture','yes');
   localStorage.setItem('wai.v1.settings', JSON.stringify({locale,onboardingDone:true}));
   localStorage.setItem('wai.v1.anchors',JSON.stringify(anchors));
  }, {locale, anchors: [{...anchors[0], futureField:'unrecognized'}]});
  const page = await source.newPage(), errors=[];
  page.on('pageerror',e=>errors.push(e.message));
  await page.goto(url);
  await page.locator('.tabbar').getByRole('button',{name:labels.settings,exact:true}).click();
  const download = page.waitForEvent('download');
  await page.getByRole('button',{name:labels.export,exact:true}).click();
  const bytes = await readFile(await (await download).path());
  assert.equal(JSON.parse(bytes).anchors[0].category,'__proto__');
  assert.equal(JSON.parse(bytes).anchors[0].futureField,'unrecognized');
  assert.equal(await page.getByRole('alertdialog').count(),0);
  const destination = await browser.newContext({viewport:{width:412,height:900}});
  await destination.addInitScript(({locale})=>{
   if (sessionStorage.getItem('backup-empty-fixture')) return;
   sessionStorage.setItem('backup-empty-fixture','yes');
   localStorage.setItem('wai.v1.settings',JSON.stringify({locale,onboardingDone:true}));
   localStorage.setItem('wai.v1.anchors','[]');
  }, {locale});
  const target=await destination.newPage();
  target.on('pageerror',e=>errors.push(e.message));
  await target.goto(url);
  await target.locator('.tabbar').getByRole('button',{name:labels.settings,exact:true}).click();
  const chooser=target.waitForEvent('filechooser');
  await target.getByRole('button',{name:labels.import,exact:true}).click();
  await (await chooser).setFiles({name:'backup.json',mimeType:'application/json',buffer:bytes});
  const dialog=target.getByRole('alertdialog');
  await dialog.getByText(labels.scope,{exact:false}).waitFor();
  await dialog.getByRole('button',{name:labels.action,exact:true}).click();
  await dialog.waitFor({state:'detached'});
  await target.waitForFunction(()=>JSON.parse(localStorage.getItem('wai.v1.anchors') || '[]').length===1);
  await target.reload();
  await target.locator('.tabbar button').first().click();
  await target.getByText(labels.unknown,{exact:true}).waitFor();
  const restored=JSON.parse(await target.evaluate(()=>localStorage.getItem('wai.v1.anchors')))[0];
  assert.equal(restored.category,'__proto__');
  assert.equal(restored.futureField,undefined);
  await target.locator('.anchor-card__tap').click();
  await target.locator('.sheet').getByRole('button',{name:text[locale].share,exact:true}).click();
  await target.locator('.sheet').getByText(text[locale].shareError,{exact:false}).waitFor();
  assert.deepEqual(errors,[]);
  await source.close(); await destination.close();
  console.log(`✔ ${locale}: export and import preserve an unknown category across independent stores and reload`);
 }
} finally {await browser.close();}
