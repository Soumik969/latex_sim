// The part of pdf.js that works beside the page. iPhones up to iOS 17.3 do not have Promise.withResolvers, and pdf.js does not
// bring it along, so it is put in front here (src/pdfview.js does the same for the page).
import { readFileSync, writeFileSync } from 'node:fs';
const from = new URL('../node_modules/pdfjs-dist/legacy/build/pdf.worker.min.mjs', import.meta.url), to = new URL('../dist/pdf.worker.min.mjs', import.meta.url);
writeFileSync(to, `Promise.withResolvers||=function(){let a,b;const p=new this((x,y)=>{a=x;b=y});return{promise:p,resolve:a,reject:b}};\n${readFileSync(from, 'utf8')}`);
