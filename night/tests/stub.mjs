import * as Y from 'yjs';
import SRC from './doc/main.tex';
const N=()=>{}; const A=async()=>({});
const H=new URLSearchParams(location.search);
export const initializeApp=N, connectAuthEmulator=N, connectFirestoreEmulator=N, persistentLocalCache=N, persistentMultipleTabManager=N, initializeFirestore=()=>({});
export class GoogleAuthProvider{}
const user={uid:'u1',email:'priya.nair@example.edu',displayName:'Priya Nair',emailVerified:!H.has('verify'),getIdToken:async()=>'x',reload:A};
export const getAuth=()=>({currentUser:user});
export const signInWithPopup=A,createUserWithEmailAndPassword=A,signInWithEmailAndPassword=A,sendEmailVerification=A,sendPasswordResetEmail=A,signOut=A;
export const onAuthStateChanged=(a,f)=>setTimeout(()=>f(H.has('login')?null:user),50);
export class Bytes{constructor(b){this.b=b} static fromUint8Array(b){return new Bytes(b)} toUint8Array(){return this.b}}
const T=(min)=>{const t=Date.now()-min*60e3;return{toMillis:()=>t,toDate:()=>new Date(t)}};
const now={toMillis:()=>Date.now(),toDate:()=>new Date()};
const mk=(s)=>{const d=new Y.Doc();d.getText('t').insert(0,s);return d};
const yd=mk(SRC), yt=yd.getText('t');
const rel=(s,end)=>{const i=SRC.indexOf(s)+(end?s.length:0);return Bytes.fromUint8Array(Y.encodeRelativePosition(Y.createRelativePositionFromTypeIndex(yt,i,end?-1:0)))};
const O='m.okafor@example.edu',L='lena.brandt@example.org';
const p=(name,owner,members,min,x={})=>({name,owner:owner===user.email?'u1':'x',ownerEmail:owner,members,viewers:[],commenters:[],mainFile:'f1',created:T(min),updated:T(min),...x});
const store=new Map([
['projects/demo',p('Thermal drift in gated quantum dots',user.email,[user.email,O,L],90,{commenters:[L],track:H.has('track'),updated:T(14),updatedBy:O})],
['projects/p2',p('PhD thesis',user.email,[user.email],60*24*6,{updated:T(60*5),updatedBy:user.email})],
['projects/p3',p('Group meeting slides, autumn term',O,[O,user.email,L,'s.ito@example.edu','r.lund@example.edu','k.day@example.edu'],60*24*12,{updated:T(60*24*3),updatedBy:L})],
['projects/p4',p('Response to reviewers',L,[L,user.email],60*24*33,{viewers:[user.email]})],
['projects/p5',p('GaAs linear arrays: supplementary material with a really rather long title that needs to be cut',user.email,[user.email,O],60*24*70)],
['projects/p6',p('Travel grant letter',user.email,[user.email],60*24*400)],
['projects/p7',p('Old poster draft',user.email,[user.email],60*24*90,{trashed:T(60*24*3),trashedBy:user.email})],
['projects/p8',p('Ancient notes',user.email,[user.email],60*24*300,{trashed:T(60*24*31),trashedBy:user.email})],
['projects/p9',p('Their trashed thing',O,[O,user.email],60*24*20,{trashed:T(60*24*2)})],
['projects/demo/files/f1',{name:'main.tex'}],['projects/demo/files/f1/updates/a',{u:new Bytes(Y.encodeStateAsUpdate(yd)),t:now}],
['projects/demo/files/f2',{name:'references.bib'}],['projects/demo/files/f2/updates/a',{u:new Bytes(Y.encodeStateAsUpdate(mk('@article{a,title={A}}'))),t:now}],
['projects/demo/files/f3',{name:'sections/methods.tex'}],['projects/demo/files/f3/updates/a',{u:new Bytes(Y.encodeStateAsUpdate(mk('\\section{Methods}'))),t:now}],
['projects/demo/files/d1',{name:'sections',folder:true}],['projects/demo/files/d2',{name:'figures',folder:true}],
['projects/demo/files/f4',{name:'figures/stability.png',binary:true,size:2400,mime:'image/png',data:new Bytes(new Uint8Array(10))}],
['projects/demo/files/f1/versions/v1',{text:'x'.repeat(2104),label:'Sent to Lena',auto:false,by:'u1',name:'Priya Nair',ts:T(60*26)}],
['projects/demo/files/f1/versions/v2',{text:SRC.replace('a single free','one free'),label:'',auto:true,by:'x',name:'Michael Okafor',ts:T(44)}],
['projects/demo/presence/u2',{name:'Michael Okafor',color:'hsl(160 70% 35%)',file:'f1',ts:now}],
['projects/demo/presence/u3',{name:'Lena Brandt',color:'hsl(20 70% 45%)',file:'f1',ts:now}],
['projects/demo/comments/c1',{fid:'f1',from:rel('a single free parameter'),to:rel('a single free parameter',1),quote:'a single free parameter',text:'Is it really one? The lever arm is fitted as well. @priya.nair',by:'x',name:'Lena Brandt',color:'hsl(20 70% 45%)',ts:T(35),replies:[{text:'Good point, I will say “one per device”.',name:'Priya Nair',ts:Date.now()-9e5}]}],
['projects/demo/comments/c2',{fid:'f1',from:rel('holds below 1'),to:rel('holds below 1',1),quote:'holds below 1',text:'Cite the 2024 measurement here.',by:'u1',name:'Priya Nair',color:'hsl(220 70% 45%)',ts:T(12),replies:[]}],
['projects/demo/changes/h1',{fid:'f1',type:'ins',from:rel('with temperature'),to:rel('with temperature',1),by:'x',name:'Michael Okafor',color:'hsl(160 70% 35%)',ts:T(8)}],
['projects/demo/changes/h2',{fid:'f1',type:'del',from:rel(', and give a model'),to:rel(', and give a model',1),by:'x',name:'Michael Okafor',color:'hsl(160 70% 35%)',ts:T(7)}],
['projects/demo/messages/m1',{text:'New data for B1 is in the figures folder.',by:'x',name:'Michael Okafor',color:'hsl(160 70% 35%)',ts:T(50)}],
['projects/demo/messages/m2',{text:'Thanks! I will redo the fit tonight and update the table.',by:'u1',name:'Priya Nair',color:'hsl(220 70% 45%)',ts:T(47)}],
['projects/demo/messages/m3',{text:'Can we submit on Friday?',by:'y',name:'Lena Brandt',color:'hsl(20 70% 45%)',ts:T(3)}],
]);
if(H.has('empty'))for(const k of [...store.keys()])if(/^projects\/[^/]+$/.test(k))store.delete(k);
const strip=p=>p.filter(x=>typeof x==='string'); let n=0;
export const collection=(r,...p)=>({col:true,path:[...(r.path?[r.path]:[]),...strip(p)].join('/')});
export const doc=(r,...p)=>{const path=[...(r.path?[r.path]:[]),...strip(p)].join('/')+(r.col&&!p.length?'/n'+(++n):'');return{path,id:path.split('/').pop()}};
export const query=c=>c, where=N,orderBy=N,limit=N,limitToLast=N, serverTimestamp=()=>now, arrayUnion=N, arrayRemove=N;
const ds=path=>({id:path.split('/').pop(),ref:{path},exists:()=>store.has(path),data:()=>store.get(path),metadata:{}});
const qs=c=>{const d=[...store.keys()].filter(k=>k.startsWith(c.path+'/')&&!k.slice(c.path.length+1).includes('/')).map(ds);return{docs:d,size:d.length,empty:!d.length,forEach:f=>d.forEach(f),metadata:{},docChanges:()=>d.map(x=>({type:'added',doc:x}))}};
const subs=[];const fire=()=>subs.forEach(([r,f])=>f(r.col?qs(r):ds(r.path)));
export const onSnapshot=(r,...a)=>{const f=a.find(x=>typeof x==='function');const e=[r,f];if(r.path==='projects')subs.push(e);setTimeout(()=>f(r.col?qs(r):ds(r.path)),20);return()=>{const i=subs.indexOf(e);if(i>=0)subs.splice(i,1)}};
export const getDoc=async r=>ds(r.path), getDocs=async r=>qs(r), setDoc=async(r,d)=>{(window.__s||=[]).push([r.path,d]);if(/^projects\/[^/]+$/.test(r.path)||/\/versions\//.test(r.path)||/^userprefs\//.test(r.path))store.set(r.path,{...d})}, updateDoc=async(r,d)=>{(window.__w||=[]).push([r.path,Object.keys(d).join()]);const c=r.path.split('/').length===2&&store.get(r.path);if(c)Object.assign(c,Object.fromEntries(Object.entries(d).filter(([,v])=>v!==undefined).map(([k,v])=>{if(v===now){const t=Date.now();v={toMillis:()=>t}}return[k,v]})));fire()}, deleteDoc=async r=>{(window.__d||=[]).push(r.path);store.delete(r.path);fire()}, writeBatch=()=>{const q=[];return{set:(r,d)=>{q.push([r,d])},delete:N,update:N,commit:async()=>{for(const [r,d] of q){(window.__b||=[]).push([r.path,d]);if(/\/versions\//.test(r.path))store.set(r.path,{...d})}}}};
