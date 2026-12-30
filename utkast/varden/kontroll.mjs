import fs from 'node:fs';
const url='https://publikationer.konsumentverket.se/downloads/beraknade-hushallskostnader/2989/view';
const G=[['age0','0 år'],['age1to3','1–3 år'],['age4to6','4–6 år'],['age7to10','7–10 år'],['age11to14','11–14 år'],['age15to17','15–17 år'],['age18to24','18–24 år'],['age25to50','25–50 år'],['age51to70','51–70 år'],['age71plus','71+ år']];
const p=(key,label,...v)=>({key,label,perPerson:Object.fromEntries(G.map(([k],i)=>[k,v[i]*100]))});
const h=(key,label,...v)=>({key,label,perHousehold:v.map(x=>x*100)});
const posts=[
p('foodAllMeals','Livsmedel, all mat lagas hemma',1050,1120,1730,2160,2680,3090,2870,2760,2530,2480),
p('foodWithoutWeekdayLunch','Livsmedel, utom lunch på vardagar',720,840,1340,1670,2070,2390,2220,2130,1950,1920),
p('clothing','Kläder och skor',1090,1070,1170,1150,1020,970,880,840,800,730),
p('leisure','Fritid och lek',130,240,420,470,410,530,640,620,610,570),
p('mobilePhone','Mobiltelefon',0,0,0,80,80,140,140,140,110,110),
p('hygiene','Personlig hygien',530,690,180,180,400,610,630,650,630,570),
p('childInsurance','Barn- och ungdomsförsäkring',240,240,240,240,240,240,0,0,0,0),
p('childEquipment','Övrig barnutrustning',1040,580,20,20,0,0,0,0,0,0),
h('consumables','Förbrukningsvaror',210,310,470,570,700,800,910),
h('homeEquipment','Hemutrustning',930,1040,1320,1580,1800,1970,2070),
h('internetMobile','Internet- och mobilabonnemang',1010,1240,1470,1710,1940,2170,2410),
h('otherMedia','Övriga medietjänster',730,780,830,830,830,830,980),
h('electricity','Hushållsel',500,660,880,1090,1270,1440,1610),
h('water','Vatten och avlopp',230,460,690,930,1140,1380,1610),
h('homeInsurance','Hemförsäkring',150,170,210,260,300,350,390)];
const C={year:2027,source:'Konsumentverket',page:'Hushållskostnader 2027',url,checked:'2026-12-29',people:G.map(([key,label])=>({key,label})),maxHousehold:7,posts};
let bad=0;const ok=(n,a,b)=>{if(a!==b)bad++;console.log(a===b?'OK ':'FEL',n,a,b)};
const P=k=>posts.find(x=>x.key===k);
const S1=[3030,2820,2030,2140,2150,2490,2290,2250,2150,1980];
G.forEach(([k,l],i)=>ok('summa '+l,posts.filter(x=>x.perPerson&&!x.key.startsWith('food')).reduce((s,x)=>s+x.perPerson[k],0)/100,S1[i]));
[3760,4660,5870,6970,7980,8940,9980].forEach((s,i)=>ok('summa '+(i+1)+' pers',posts.filter(x=>x.perHousehold).reduce((a,x)=>a+x.perHousehold[i],0)/100,s));
const a=P('foodAllMeals').perPerson,b=P('foodWithoutWeekdayLunch').perPerson;
ok('mat familj (vuxna alla mål, barn 4-6 och 7-10 utan vardagslunch)',(2*a.age25to50+b.age4to6+b.age7to10)/100,8530);
console.log('samma familj, alla mål för alla:',(2*a.age25to50+a.age4to6+a.age7to10)/100);
for(const [k,own,share] of [['electricity',500,270],['water',230,230],['consumables',210,140],['homeEquipment',930,400],['internetMobile',1010,430],['homeInsurance',150,70]]){const v=P(k).perHousehold;ok('flytta '+k,v[0]/100,own);ok('flytta '+k+' fjärdedel',Math.round(v[3]/4/1000)*10,share)}
fs.writeFileSync('konsumentverket.json',JSON.stringify(C,null,2)+'\n');
console.log('fel:',bad);process.exitCode=bad?1:0;
