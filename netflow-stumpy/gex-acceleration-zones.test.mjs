import {test} from 'node:test';
import assert from 'node:assert/strict';
import {gexAccelerationZones} from './gex-acceleration-zones.mjs';

const start=Date.parse('2026-12-07T14:30:00Z'),step=900000;
function bars({breakIndex=22,breakPrice=100.6}={}){
 return Array.from({length:24},(_,i)=>{const c=i===breakIndex?breakPrice:100;return {t:start+i*step,o:100,h:i===breakIndex?c+.1:100.1,l:i===breakIndex?99.9:99.9,c};});
}
const profile={bins:[{strike:102,sign:1},{strike:98,sign:-1}]},mapping={ratio:1,offset:0};

test('marks an RTH compression breakout toward the nearest same-sign GEX strike',()=>{
 const zones=gexAccelerationZones(bars(),profile,mapping);
 assert.equal(zones.length,1);assert.equal(zones[0].direction,1);assert.equal(zones[0].target,102);assert.equal(zones[0].trigger,100.1);
});

test('ignores breakouts outside RTH and without a same-direction GEX target',()=>{
 assert.deepEqual(gexAccelerationZones(bars({breakIndex:2}),profile,mapping),[]);
 assert.deepEqual(gexAccelerationZones(bars(),{bins:[{strike:98,sign:-1}]},mapping),[]);
});
