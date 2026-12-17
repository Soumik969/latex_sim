import { launch } from './browser.mjs';
import { chromium } from 'playwright-core';
const b=await launch(); const B='http://127.0.0.1:8080/'; const errs=[]; let bad=0;
const ok=(n,v,x='')=>{if(!v)bad++;console.log((v?'ok   ':'FAIL ')+n,x)};
const open=async(w,h,url)=>{const c=await b.newContext({viewport:{width:w,height:h},hasTouch:w<500});const p=await c.newPage();p.on('pageerror',e=>errs.push(e.message));await p.goto(B+url);await p.waitForTimeout(1300);return p};
const W=(p,s)=>p.evaluate(s=>{const e=document.querySelector(s);if(!e)return 0;const r=e.getBoundingClientRect();return Math.round(r.width)},s);
// nothing sticks out at any width
for(const w of [320,360,390,480,700,761,820,900,1000,1100,1200,1280,1281,1366,1440,1920]){
  for(const [n,u] of [['login','?login'],['projects',''],['editor','#/p/demo']]){
    const p=await open(w,800,u);
    const r=await p.evaluate(()=>{const t=[...document.querySelectorAll('.topbar')].find(e=>e.offsetParent);const tb=t&&t.getBoundingClientRect();
      return {over:document.documentElement.scrollWidth-innerWidth,bar:t?t.scrollWidth-t.clientWidth:0,low:t?[...t.querySelectorAll('button,a,span')].filter(e=>e.offsetParent&&e.getBoundingClientRect().height>tb.height).length:0}});
    const phone=w<=760&&n==='editor';
    if(r.over>0||(r.bar>0&&!phone)||r.low) ok(`${n} at ${w}px`,false,JSON.stringify(r)); else if(phone) console.log('     phone bar scroll at',w,r.bar);
    await p.context().close();
  }
}
console.log('     widths done');
let p=await open(1440,860,'#/p/demo');
for(const n of ['comments','review','history','chat']){await p.click(`[data-panel=${n}]`);await p.waitForTimeout(150);ok('panel '+n+' opens',await p.isVisible('#side, .side'));await p.click(`[data-panel=${n}]`);await p.waitForTimeout(100);ok('panel '+n+' closes',!(await p.isVisible('.side')))}
let a=await W(p,'.files'); let g=await p.locator('.gutter[data-g=files]').boundingBox(); await p.mouse.move(g.x+3,300);await p.mouse.down();await p.mouse.move(g.x+83,300,{steps:5});await p.mouse.up(); ok('drag files edge',Math.abs(await W(p,'.files')-a-80)<4,a+' -> '+await W(p,'.files'));
a=await W(p,'.pdf-col'); g=await p.locator('.gutter[data-g=pdf]').boundingBox(); await p.mouse.move(g.x+3,300);await p.mouse.down();await p.mouse.move(g.x-97,300,{steps:5});await p.mouse.up(); ok('drag PDF edge',Math.abs(await W(p,'.pdf-col')-a-100)<4,a+' -> '+await W(p,'.pdf-col'));
const lb=p.locator('.topbar .layout-btn'); ok('two layout buttons',await lb.count()===2);
await lb.nth(0).click(); ok('hide files',!(await p.isVisible('.files'))); await lb.nth(0).click(); ok('show files',await p.isVisible('.files'));
await lb.nth(1).click(); ok('hide PDF',!(await p.isVisible('.pdf-col'))); await lb.nth(1).click(); ok('show PDF',await p.isVisible('.pdf-col'));
await p.click('#file-list li:has-text("references.bib")'); await p.waitForTimeout(400); ok('open a file',(await p.textContent('.tabs .tab.active')).includes('references.bib'));
await p.click('.tabs .tab.active .tab-x'); await p.waitForTimeout(200); ok('close a tab',!(await p.textContent('.tabs')).includes('references.bib'));
await p.click('.cm-content'); await p.keyboard.type('hello there'); ok('type',(await p.textContent('.cm-content')).includes('hello there'));
await p.keyboard.press('Control+f'); ok('search bar',await p.isVisible('.cm-search')); 
ok('search on two rows',await p.evaluate(()=>new Set([...document.querySelectorAll('.cm-search label')].map(e=>Math.round(e.getBoundingClientRect().top))).size===1)); await p.keyboard.press('Escape');
await p.keyboard.press('Control+p'); ok('quick open',await p.isVisible('.palette')); await p.keyboard.type('met'); await p.keyboard.press('Enter'); await p.waitForTimeout(400); ok('quick open goes to file',(await p.textContent('.tabs .tab.active')).includes('methods.tex'));
await p.click('#file-list li:has-text("main.tex")'); await p.waitForTimeout(300); await p.click('#outline-list li:has-text("Results")'); await p.waitForTimeout(300); ok('outline jump',/Line 28/.test(await p.textContent('#statusbar')),(await p.textContent('#statusbar')).trim().slice(0,30));
await p.click('#btn-share'); ok('share dialog',await p.isVisible('dialog[open]')); await p.keyboard.press('Escape');
// compile button: request is held open so the busy state can be seen
let rel; await p.route(/sslip|4790/,async r=>{await new Promise(f=>rel=f);await r.abort()});
await p.click('#btn-compile'); await p.waitForTimeout(700); ok('compile shows busy',await p.evaluate(()=>document.querySelector('#btn-compile').classList.contains('busy')&&document.querySelector('.btn-spin').offsetWidth>0)); 
await p.screenshot({path:'after/x-compiling.png'});
await p.evaluate(()=>{window.__t.toast('Project link copied.')}); await p.context().close();
p=await open(1440,860,'#/p/demo'); await p.evaluate(()=>window.__t.openPanel('settings')); await p.waitForTimeout(200);
const font=p.locator('.set-row:has-text("Editor only") select'); const vals=await font.locator('option').evaluateAll(o=>o.map(x=>x.value)); await font.selectOption(vals[2]); await p.waitForTimeout(500); ok('editor font changes',!/^ui-monospace/.test(await p.evaluate(()=>getComputedStyle(document.querySelector('.cm-scroller')).fontFamily)),vals[2]);
await p.locator('.set-row:has-text("Theme") select').selectOption('dark'); await p.waitForTimeout(200); ok('dark theme',await p.evaluate(()=>document.body.classList.contains('dark'))); await p.context().close();
p=await open(1440,860,''); await p.fill('.search input','thesis'); await p.waitForTimeout(200); ok('project search',await p.locator('.proj-card:visible').count()===1); await p.fill('.search input','zzz'); await p.waitForTimeout(200); ok('no-match message',await p.isVisible('#no-match')); await p.fill('.search input','');await p.waitForTimeout(200);
if(await p.isVisible('dialog[open]'))await p.keyboard.press('Escape');
await p.click('#btn-new'); await p.click('.tpl >> nth=3'); ok('pick a template',await p.locator('.tpl').nth(3).evaluate(e=>e.classList.contains('sel'))&&await p.locator('.tpl.sel').count()===1); await p.keyboard.press('Escape');
await p.click('.proj-card >> nth=0'); await p.waitForTimeout(800); ok('open project',await p.isVisible('#view-editor')); await p.context().close();
p=await open(390,844,'#/p/demo'); for(const n of ['files','pdf','editor']){await p.click(`#mobile-nav [data-pane=${n}]`);ok('phone pane '+n,await p.isVisible({files:'.files',pdf:'.pdf-col',editor:'.editor-col'}[n]))} await p.click('[data-panel=chat]');ok('phone chat',await p.isVisible('.side')); ok('phone compile in reach',await p.evaluate(()=>{const r=document.querySelector('#btn-compile').getBoundingClientRect();return r.right<=innerWidth+1&&r.width>30}));
console.log(errs.length?['page errors:',...errs]:'no page errors', bad?bad+' FAILED':'all passed'); await b.close();
