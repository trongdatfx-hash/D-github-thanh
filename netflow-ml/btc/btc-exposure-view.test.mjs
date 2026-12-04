import test from 'node:test';import assert from 'node:assert/strict';
import {btcExposureView} from './btc-exposure-view.mjs';
const row=(strike,n=1)=>({strike,call:2*n,put:-n,net:n,callDex:3*n,putDex:-n,netDex:2*n});
test('exact inclusive ±5% applies to both spectra without modifying collected data',()=>{
 const s={spot:50000,group:'5dte',rows:[row(47499,1e8),row(47500),row(50000),row(52500),row(52501,1e8)]};
 const before=JSON.stringify(s),v=btcExposureView(s,{gexRangePct:5});
 assert.deepEqual(v.profile.bins.map(r=>r.strike),[47500,50000,52500]);
 assert.deepEqual(v.dex.rows.map(r=>r.strike),[47500,50000,52500]);
 assert.equal(v.lo,47500);assert.equal(v.hi,52500);assert.equal(v.visibleStrikes,3);assert.equal(v.totalStrikes,5);
 assert.equal(JSON.stringify(s),before);
 assert.equal(Math.max(...v.profile.bins.map(r=>r.callForce)),10);
});
test('both curves cover ±5% and outside whales cannot alter in-range line',()=>{
 const s={spot:50000,group:'eow',rows:[row(49000),row(51000,2)]},a=btcExposureView(s,{gexRangePct:5}),b=btcExposureView({...s,rows:[...s.rows,row(60000,1e12)]},{gexRangePct:5});
 assert.deepEqual(a.profile.potential,b.profile.potential);
 assert.equal(a.profile.potential.points[0].strike,47500);
 assert.equal(a.profile.potential.points.at(-1).strike,52500);
 assert.equal(a.dex.potentialRangePct,5);assert.match(a.profile.label,/EOW/);
});
test('empty window produces no fabricated exposure',()=>{
 const v=btcExposureView({spot:50000,group:'5dte',rows:[row(60000)]});
 assert.equal(v.visibleStrikes,0);assert.equal(v.profile.potential,null);assert.deepEqual(v.dex.rows,[]);
});
