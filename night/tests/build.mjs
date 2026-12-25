import { createRequire } from 'module'; import fs from 'fs';
const T=import.meta.dirname.replace(/\\/g,'/'), R=T.replace(/\/night\/tests$/,''), S=T+'/site'; const { build } = createRequire(R+'/package.json')('esbuild');
fs.mkdirSync(S+'/dist',{recursive:true});
for (const f of ['index.html','style.css','firebase-config.js','sw.js','manifest.webmanifest']) fs.copyFileSync(R+'/'+f,S+'/'+f);
for (const f of fs.readdirSync(R)) if (/\.(svg|png|ico)$/.test(f)) fs.copyFileSync(R+'/'+f,S+'/'+f);
fs.cpSync(R+'/templates',S+'/templates',{recursive:true});fs.cpSync(R+'/icons',S+'/icons',{recursive:true});for(const d of ['fonts','img'])if(fs.existsSync(R+'/'+d))fs.cpSync(R+'/'+d,S+'/'+d,{recursive:true});
fs.copyFileSync(R+'/dist/pdf.worker.min.mjs',S+'/dist/pdf.worker.min.mjs');
fs.mkdirSync(S+'/dist/katex/fonts',{recursive:true});fs.copyFileSync(R+'/node_modules/katex/dist/katex.min.css',S+'/dist/katex/katex.min.css');for(const f of fs.readdirSync(R+'/node_modules/katex/dist/fonts'))if(f.endsWith('.woff2'))fs.copyFileSync(R+'/node_modules/katex/dist/fonts/'+f,S+'/dist/katex/fonts/'+f);
await build({entryPoints:[R+'/src/app.js'],bundle:true,format:'esm',splitting:true,outdir:S+'/dist',absWorkingDir:R,nodePaths:[R+'/node_modules'],loader:{'.tex':'text'},logLevel:'error',plugins:[{name:'stub',setup(b){
 b.onResolve({filter:/^firebase\//},()=>({path:T+'/stub.mjs'}));
 b.onLoad({filter:/src[\\/]app\.js$/},()=>({contents:fs.readFileSync(R+'/src/app.js','utf8')+'\nwindow.__t={mountEditor,showPdf,setLog,openPanel,updateStatus,openCompilePop,openPalette,renderMembers,toast,P:()=>P,LOG:null};',loader:'js'}));
}}]}); console.log('built');
