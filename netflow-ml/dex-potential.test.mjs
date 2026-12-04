import test from 'node:test';
import assert from 'node:assert/strict';
import {dexPotentialCurve,dexPotentialFor,drawDexPotential} from './dex-potential.mjs';
import {drawDex,exposureLayouts} from './dex-tradytics.mjs';
test('Net Delta signs produce opposite relative curves; balanced and zero Delta cancel',()=>{
 const calc=net=>dexPotentialCurve([{strike:7400,net}],7400);
 const plus=calc(100),minus=calc(-100);assert.equal(plus.method,'gaussian-net-dex');assert.equal(plus.sourceUnit,'shares');
 assert.ok(plus.points[200].value<0);assert.ok(minus.points[200].value>0);
 assert.ok(plus.points.every((p,i)=>Math.abs(p.value+minus.points[i].value)<1e-12));
 assert.ok(dexPotentialCurve([{strike:7400,net:100},{strike:7400,net:-100}],7400).points.every(p=>p.value===0));
 assert.ok(calc(0).points.every(p=>p.value===0));assert.equal(dexPotentialCurve([],7400),null);
});
test('Potential uses signed net, stays relative and leaves source rows untouched',()=>{
 const rows=[{strike:7390,net:100,call:900,put:-800},{strike:7410,net:-40,call:0,put:-40}],before=structuredClone(rows);
 const a=dexPotentialCurve(rows,7400),b=dexPotentialCurve(rows.map(r=>({...r,net:r.net*10,call:0,put:0})),7400);
 assert.deepEqual(rows,before);assert.ok(a.points.every((p,i)=>Math.abs(p.value-b.points[i].value)<1e-12));
 assert.ok(a.points.every(p=>Math.abs(p.value)<=1));
 const s={rows,spot:7400};assert.equal(dexPotentialFor(s),dexPotentialFor({...s,displayRangePct:1}));
 assert.notEqual(dexPotentialFor({...s,rows:rows.map(r=>({...r,net:-r.net}))}),dexPotentialFor(s));
 assert.notEqual(dexPotentialFor({...s,spot:7410}),dexPotentialFor(s));
});
function canvas(){let color;const paths=[],labels=[];return {paths,labels,ctx:new Proxy({beginPath:()=>paths.push({color,points:[]}),moveTo:(x,y)=>paths.at(-1).points.push([x,y]),lineTo:(x,y)=>paths.at(-1).points.push([x,y]),fillText:s=>labels.push(s)},{get:(o,k)=>o[k]??(()=>{}),set:(o,k,v)=>{o[k]=v;if(k==='strokeStyle')color=v;return true;}})};}
test('Desktop and phone lines use DEX own mapping, stay inside their lane and retain sign colors',()=>{
 for(const width of [390,900]){
  const c=canvas(),layout=exposureLayouts(width,60,true).dex,snapshot={spot:7400,rows:[{strike:7380,net:100},{strike:7420,net:-100}],mapping:{ratio:.1,offset:2}};
  drawDexPotential({context:c.ctx,snapshot,layout,priceToY:p=>p-700});
  assert.ok(c.paths.some(p=>p.color==='#41c9ed'));assert.ok(c.paths.some(p=>p.color==='#ffb454'));assert.ok(c.paths.some(p=>p.color==='#94a3b8'));
  const points=c.paths.flatMap(p=>p.points);assert.ok(points.length>300);
  assert.ok(points.every(([x,y])=>Number.isFinite(y)&&x>=layout.x-layout.half-1e-9&&x<=layout.x+layout.half+1e-9));
  assert.ok(points.some(([,y])=>Math.abs(y-(7400*.1+2-700))<1e-8));
 }
});
test('Toggling the line preserves DEX bars and the display range does not renormalize the curve',()=>{
 const snapshot={spot:7400,rows:[{strike:7390,net:100},{strike:7410,net:-100}],mapping:{ratio:.1,offset:0}},layout=exposureLayouts(390,60,true).dex;
 const draw=(lineProfile,range)=>{const c=canvas();drawDex({context:c.ctx,mediaSize:{width:390,height:1000},snapshot,layout,priceToY:p=>p,range,lineProfile});return c;};
 const off=draw(false,3),on=draw(true,3),narrow=draw(true,1);
 assert.ok(!off.labels.some(s=>s.startsWith('UΔ')));assert.ok(on.labels.includes('UΔ · thế năng'));assert.ok(on.labels.includes('DEX 5DTE'));
 const line=c=>c.paths.filter(p=>['#41c9ed','#ffb454','#94a3b8'].includes(p.color));assert.equal(line(off).length,0);assert.deepEqual(line(on),line(narrow));
});
test('Missing mapping and nonfinite price coordinates cannot draw a fabricated line',()=>{
 const c=canvas(),snapshot={spot:7400,rows:[{strike:7400,net:100}]},layout=exposureLayouts(390,60,true).dex;
 drawDexPotential({context:c.ctx,snapshot,layout,priceToY:p=>p});assert.equal(c.paths.length,0);
 drawDexPotential({context:c.ctx,snapshot:{...snapshot,mapping:{ratio:.1,offset:0}},layout,priceToY:()=>null});assert.equal(c.paths.length,0);
});
