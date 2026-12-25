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
 // the tests and the photo tools reach into the editor through window.__t
 b.onLoad({filter:/src[\\/]editor\.js$/},()=>({contents:fs.readFileSync(R+'/src/editor.js','utf8')+`
window.__t={mountEditor,setLog,openPanel,updateStatus,openPalette,openShare,openSettings,openThread,newComment,renderMembers,compile,finished,renderCC,drawDetails,toast,P:()=>P,LOG:null,
 // a PDF as if it had just been compiled
 showPdf:async(b,o)=>{await showPdf(b);P.lastTiming={status:'success',total:'2.5',tex:'1.8',upload:'0.3',pdf:'0.4',local:useLocal(),runs:1,pages:2,pdfBytes:98000,...o};P.outcome={kind:'ok',text:'Compiled in 2.5 s',s:'2.5',at:Date.now()};renderCC();}};`,loader:'js'}));
}}]}); console.log('built');
