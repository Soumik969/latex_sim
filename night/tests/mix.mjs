import { launch } from './browser.mjs';
// One browser visits version A, then the site is updated to B while A's files are still in the browser's cache.
import http from 'http';import fs from 'fs';import {execSync} from 'child_process';import { chromium } from 'playwright-core';
const R=import.meta.dirname.replace(/\\/g,'/').replace(/\/night\/tests$/,'');
const {createRequire}=await import('module');const {build}=createRequire(R+'/package.json')('esbuild');const S=import.meta.dirname.replace(/\\/g,'/');
const OLD=process.argv[2]||'eb8e457'; // the version the visitor still has; another commit can be given
const old=f=>execSync(`git -C ${R} show ${OLD}:${f}`,{maxBuffer:1e8});const cur=f=>fs.readFileSync(R+'/'+f);
async function site(get,stamp){fs.writeFileSync(S+'/tmp-app.js',get('src/app.js'));const r=await build({entryPoints:['app.js'],bundle:true,format:'esm',write:false,outfile:'x.js',absWorkingDir:R,nodePaths:[R+'/node_modules'],loader:{'.tex':'text'},logLevel:'error',plugins:[{name:'s',setup(b){b.onResolve({filter:/^app\.js$/},()=>({path:R+'/src/app.js'}));b.onResolve({filter:/^firebase\//},()=>({path:S+'/stub.mjs'}));const src=get('src/app.js').toString();b.onLoad({filter:/src[\\/]app\.js$/},()=>({contents:src,loader:'js'}))}}]});
 let h=get('index.html').toString();if(!stamp)h=h.replace(/\?v=\w+/g,'');return{'/':h,'/style.css':get('style.css'),'/dist/app.js':Buffer.from(r.outputFiles[0].contents),'/firebase-config.js':cur('firebase-config.js'),'/favicon.svg':cur('favicon.svg')}}
const A=await site(old,false);const T={'/':'text/html','/style.css':'text/css'};let now;
http.createServer((q,r)=>{const u=q.url.split('?')[0];if(!now[u]){r.writeHead(404);return r.end()}r.writeHead(200,{'content-type':T[u]||(u.endsWith('svg')?'image/svg+xml':'text/javascript'),'cache-control':u==='/'?'no-cache':'max-age=600'});r.end(now[u])}).listen(8092,'127.0.0.1');
const b=await launch();
for(const [n,stamp] of [['published now',false],['with the fix',true]]){const c=await b.newContext({viewport:{width:1000,height:600}});const p=await c.newPage();let err='';p.on('pageerror',e=>err=e.message);now=A;await p.goto('http://127.0.0.1:8092/');await p.waitForTimeout(1200);const n0=await p.locator('.proj-card').count();now=await site(cur,stamp);err='';await p.goto('about:blank');await p.goto('http://127.0.0.1:8092/');await p.waitForTimeout(1500);
console.log(`${n}: old site ${n0} projects -> after update ${await p.locator('.proj-card').count()} projects`,err?'ERROR '+err:'no errors');await p.screenshot({path:`after/mix-${stamp?'fixed':'broken'}.png`});await c.close()}
await b.close();fs.rmSync(S+'/tmp-app.js');process.exit();
