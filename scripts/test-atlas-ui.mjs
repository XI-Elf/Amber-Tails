// Run after the UI fixture is generated; see docs/WATERCOLOR_ATLAS.md.
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const { chromium } = require(process.env.PLAYWRIGHT_PATH || 'playwright');
import { readFileSync, mkdirSync } from 'node:fs';
import assert from 'node:assert/strict';
const browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH || undefined});
const {createServer}=await import('vite');
const server=await createServer({server:{host:'127.0.0.1',port:5179}});await server.listen();
const fixture=readFileSync('.tmp/hero.json','utf8');
const session={access_token:'x',refresh_token:'x',token_type:'bearer',expires_in:999999,expires_at:Math.floor(Date.now()/1000)+999999,user:{id:'00000000-0000-0000-0000-000000000000',email:'test@example.com',aud:'authenticated',role:'authenticated',app_metadata:{},user_metadata:{},created_at:new Date().toISOString()}};
mkdirSync('.tmp/shots',{recursive:true});
const errors=[];
try {
for(const width of [1360,390]) {
 const ctx=await browser.newContext({viewport:{width,height:900},isMobile:width<500,hasTouch:width<500,colorScheme:width<500?"dark":"light"});
 await ctx.addInitScript(s=>localStorage.setItem('sb-jxmkpocjihvasyubftlk-auth-token',s),JSON.stringify(session));
 await ctx.route(/supabase\.co/,r=>{const u=r.request().url();return r.fulfill({json:u.includes('site_role')?'player':u.includes('newspaper_days')?[{day:'2026-12-09',events:1}]:u.includes('newspaper_issue')?[{id:1,occurred_at:'2026-12-09T12:00:00Z',source:'world',hero_id:null,hero_name:null,body:'Проверка отображения выпуска.',score:1}]:u.includes('newspaper_editions')?null:[]})});
 await ctx.route('**/api/game',r=>r.fulfill({body:fixture,contentType:'application/json'}));
 await ctx.route('**/api/world',r=>r.fulfill({status:404,body:''}));
 await ctx.route('**/api/influence**',r=>r.fulfill({json:{available:false,impacts:[],circles:{}}}));
 await ctx.route('**/api/**',r=>{const u=r.request().url();if(u.includes('/api/_lib/') || /\/api\/(game|world|influence)/.test(u))return r.fallback();return r.fulfill({json:{issues:[],entries:[],available:false}})});
 const page=await ctx.newPage();page.on('pageerror',e=>{errors.push(e.message);console.log('ERROR',e.message)});page.on('console',m=>{if(m.type()==='error')console.log('CONSOLE',m.text())});
 for(const [name,path] of [['menu',''],['hero','#/tab/hero'],['encyclopedia','#/tab/knowledge'],['race','#/entry/races/ELF'],['bestiary','#/tab/knowledge/mobs'],['world','#/tab/world'],['characters','#/tab/characters'],['fates','#/tab/fates'],['guilds','#/tab/guilds'],['collection','#/tab/collection'],['diary','#/tab/diary'],['newspaper','#/tab/newspaper']]) {
  await page.goto('http://127.0.0.1:5179/'+path);await page.locator('main').first().waitFor({timeout:60000});await page.waitForTimeout(700);await page.evaluate(()=>document.fonts.ready);
  const overflow=await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth+1);
  assert.equal(overflow,false,`${width} ${name} overflow`);
  await page.screenshot({path:`.tmp/shots/${name}-${width}.png`,fullPage:!['bestiary','hero'].includes(name)});
  if(name!=='menu') {
   assert.equal(await page.locator('#site-navigation button').count(),7);
   assert.equal(await page.locator('.painted-sky').isVisible(),true);
   assert.equal(await page.locator('.app').evaluate(el=>getComputedStyle(el).getPropertyValue('--ink').trim()),'#000');
  }
  if(name==='hero') {
   for(const [label,id] of [['Снаряжение','gear'],['Связи','skills'],['Обзор','overview'],['Хроника','chronicle']]) {
    await page.locator('.sheet-tabs').getByRole('button',{name:label,exact:true}).click();
    assert.equal(await page.locator(`#hero-${id}`).isVisible(),true);
    assert.equal(await page.locator('.sheet-tabs button[aria-pressed=true]').count(),1);
   }
  }
  if(name==='encyclopedia') {
   if(width<500) {await page.locator('.wiki-mobile-nav select').selectOption('races');await page.waitForURL('**/knowledge/races');}
   else {await page.locator('.wiki-sidebar').getByRole('link',{name:'Народы',exact:true}).click();await page.waitForURL('**/knowledge/races');}
  }
  if(name==='world') {
   await page.locator('.city-pin').first().focus();await page.keyboard.press('Enter');await page.locator('.map-selection .city').waitFor();
   assert.equal(await page.locator('.map-selection').isVisible(),true);
   await page.screenshot({path:`.tmp/shots/world-selected-${width}.png`,fullPage:!['bestiary','hero'].includes(name)});
   await page.getByRole('button',{name:'Закрыть сведения'}).click();assert.equal(await page.locator('.map-selection.is-open').count(),0);
   await page.getByRole('button',{name:'Приблизить',exact:true}).click();assert.equal(await page.getByRole('button',{name:'Отдалить',exact:true}).isEnabled(),true);
  }
  if(name==='hero'&&width<500) {await page.locator('.nav-toggle').click();assert.equal(await page.locator('#site-navigation').isVisible(),true);await page.locator('#site-navigation').getByRole('button',{name:'Мир',exact:true}).click();await page.waitForURL('**/world');assert.equal(await page.locator('#site-navigation').isVisible(),true);await page.locator('#utility-navigation').waitFor({state:'detached'});}
  console.log('PASS',width,name);
 }
 await ctx.close();
}
} finally { await browser.close(); await server.close(); }
assert.deepEqual(errors,[]);console.log('No runtime errors');
