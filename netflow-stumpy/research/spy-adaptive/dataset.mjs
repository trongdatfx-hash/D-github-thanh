import fs from 'node:fs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {sessionAt} from '../../engine.mjs';
import {bodyStrengthRows,buildAdaptiveFeatures,EXPERTS,STEP,applyNeutralThreshold,FEATURE_NAMES,ADAPTIVE_VERSION} from '../../spy-adaptive-core.mjs';
const here=path.dirname(fileURLToPath(import.meta.url)),root=path.resolve(here,'../..');
const maps={SPYUSDT:new Map(),QQQUSDT:new Map()},sources=[];
for(const name of fs.readdirSync(path.join(root,'data/binance/m15')).filter(n=>/^2026-\d\d.json$/.test(n)).sort()){
 const content=fs.readFileSync(path.join(root,'data/binance/m15',name),'utf8'),data=JSON.parse(content);sources.push({name});
 for(const symbol of Object.keys(maps))for(const k of data[symbol]??[]){
  const [t,o,h,l,c,v,end,q,buy]=k;
  if(end>=Date.UTC(2026,10,29))continue;
  maps[symbol].set(t,{t,o,h,l,c,v,end,q,buy,net:2*buy-q,...sessionAt(t)});
 }
}
const bars=[...maps.SPYUSDT.values()].sort((a,b)=>a.t-b.t),qqq=[...maps.QQQUSDT.values()].sort((a,b)=>a.t-b.t);
const base=bodyStrengthRows(bars),features=buildAdaptiveFeatures(bars,{baseRows:base,qqq});
const experts=EXPERTS.map(({alpha,threshold})=>bodyStrengthRows(bars,()=>alpha).map(r=>applyNeutralThreshold(r.adjusted,threshold)));
const rows=features.map((f,i)=>{
 const future=bars[i+4],contiguous=future?.t===f.t+4*STEP;
 const move=contiguous&&f.atr>0?(future.c-bars[i].c)/f.atr:null;
 const target=move===null?null:Math.abs(move)<.5?0:Math.sign(move);
 return {...f,base:base[i].adjusted,experts:experts.map(r=>r[i]),target,targetThrough:contiguous?future.end:null,
  fit:f.ready&&contiguous&&f.session!=='NIGHT'&&f.session!=='WEEKEND',end:bars[i].end};
});
fs.writeFileSync(path.join(here,'dataset.json'),JSON.stringify({version:ADAPTIVE_VERSION,features:FEATURE_NAMES,experts:EXPERTS,sources,bars,qqq,rows}));
console.log(JSON.stringify({bars:bars.length,first:new Date(bars[0].t),last:new Date(bars.at(-1).t),fit:rows.filter(r=>r.fit).length}));
