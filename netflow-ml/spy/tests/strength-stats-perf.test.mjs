import test from 'node:test';import assert from 'node:assert/strict';
import {strengthStatistics as reference} from './fixtures/strength-stats-reference.mjs';
import {strengthStatistics} from '../strength-stats.mjs';
import {analyze,composite,flowAlignment,sessionAt} from '../engine.mjs';
test('running summary equals reference for all historical cohorts and fee levels',()=>{
 const step=900000,start=Date.parse('2026-11-01T00:00Z');
 const raw=Array.from({length:2880},(_,i)=>{const t=start+i*step,o=50000+Math.sin(i*.05)*200,c=o+Math.sin(i*1.3)*40,q=1e6+(i%20)*10000,buy=q*(.5+.3*Math.sin(i*.3));return {t,end:t+step-1,o,c,h:Math.max(o,c)+30,l:Math.min(o,c)-30,v:30,q,buy,sell:q-buy,net:2*buy-q,nf:100*(2*buy-q)/q,...sessionAt(t)};});
 const p=analyze(raw,step),rows={SPYUSDT:p,COMPOSITE:analyze(composite(raw,raw,step),step),alignment:flowAlignment(p,p,{step})};
 for(const tradeCost of [0,.05,.2])assert.deepEqual(strengthStatistics(rows,'SPYUSDT','COMPOSITE',step,{tradeCost}),reference(rows,'SPYUSDT','COMPOSITE',step,{tradeCost}));
});
