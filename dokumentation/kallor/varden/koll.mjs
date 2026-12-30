import fs from 'node:fs';
const T=JSON.parse(fs.readFileSync('tabeller2027.json'));const P=59600,IBB=86600;
export function year(ai,sats,bg=1.16){ai=Math.floor(ai/100)*100;const k=(x)=>x*P;
 let g=ai<=k(.99)?k(.423):ai<=k(2.72)?k(.423)+.2*(ai-k(.99)):ai<=k(3.11)?k(.77):ai<=k(7.88)?k(.77)-.1*(ai-k(3.11)):k(.293);
 let ga=Math.min(ai,Math.ceil(+(g/100).toFixed(8))*100);const b=ai-ga;const KI=(sats-bg)/100;
 const stat=b>=660300+200?Math.floor((b-660300)*.2):0;const kom=Math.floor(+(b*KI).toFixed(6));const beg=Math.floor(+(b*bg/100).toFixed(6));
 let r=ai<k(.423)?0:Math.min(ai,8.07*IBB)*.07/100;const alp=(r-Math.floor(r)>.5+1e-9?Math.ceil(r):Math.floor(r))*100;
 const redP=Math.min(alp,stat+kom);
 let u=ai<=k(.91)?ai:ai<=k(3.24)?k(.91)+.3874*(ai-k(.91)):ai<=k(8.08)?k(1.813)+.251*(ai-k(3.24)):k(3.027);
 let jsa=Math.max(0,Math.floor(+((u-ga)*KI).toFixed(6)));
 return {ai,ga,b,stat,kom,beg,alp,redP,jsaFull:jsa,k:P}}
export function tax(ai,sats,v){const y=year(ai,sats);let kvarK=y.kom, kvarS=y.stat;let p=y.redP;
 // ordning: pensionsreduktion
 if(v.pFirst==='kom'){const a=Math.min(p,kvarK);kvarK-=a;kvarS-=p-a;}else{const a=Math.min(p,kvarS);kvarS-=a;kvarK-=p-a;}
 const j=Math.min(y.jsaFull,kvarK);kvarK-=j;
 let f=y.b>240000?1500:y.b>40000?Math.floor(+((y.b-40000)*.0075).toFixed(6)):0;f=Math.min(f,kvarK);kvarK-=f;
 const ps=Math.floor(+(Math.min(y.b,1.42*IBB)*.01).toFixed(6));
 const tot=kvarK+kvarS+y.beg+y.alp+ps;return {...y,jsa:j,forv:f,ps,tot};}
if(process.argv[2]!=='lib'){
for(const pFirst of ['stat','kom'])for(const rnd of ['floor','round']){let n=0,bad=[];
for(const r of T){if(r['antal dgr']!=='30B')continue;const hi=+r['inkomst t.o.m.'];if(!hi||hi>80000)continue;const t=tax(hi*12,+r.tabellnr,{pFirst});const m=Math[rnd](t.tot/12);n++;if(m!==+r['kolumn 1'])bad.push([r.tabellnr,hi,m,+r['kolumn 1']]);}
console.log(pFirst,rnd,n,'avvik',bad.length,JSON.stringify(bad.slice(0,6)),JSON.stringify(bad.slice(-6)));}
console.log([...new Set(T.map(r=>r['antal dgr']))], T.find(r=>+r['inkomst fr.o.m.']>80000));}
