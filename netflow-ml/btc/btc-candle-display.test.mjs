import test from 'node:test';
import assert from 'node:assert/strict';
import {createBodyDisplay,bodySignColor,candleClock,BTC_STRENGTH_COLORS} from './btc-candle-display.mjs';
import {analyze,calculateVolumeStrength} from './engine.mjs';
const step=900000;
function bars(direction){return Array.from({length:620},(_,i)=>{const o=1000+i*direction,body=i===619?-.1*direction:direction;return {t:i*step,o,c:o+body,h:o+2,l:o-2,session:'RTH',day:'2026-12-05'};});}
test('candle color follows body Strength even when price candle is opposite',()=>{
 for(const sign of [1,-1]){const input=bars(sign),out=createBodyDisplay()(input,step),last=out.rows.at(-1),candle=out.candles.at(-1);
 assert.equal(Math.sign(last.adjusted),sign);assert.equal(Math.sign(input.at(-1).c-input.at(-1).o),-sign);
 assert.equal(candle.color,sign>0?BTC_STRENGTH_COLORS.positive:BTC_STRENGTH_COLORS.negative);assert.equal(candle.borderColor,candle.color);assert.equal(candle.wickColor,candle.color);}
});
test('plot and candles use the original body Strength calculation at identical timestamps',()=>{
 const input=bars(1),body=input.map(b=>({...b,v:Math.abs(b.c-b.o)})),expected=analyze(body,step,{strength:calculateVolumeStrength(body,step,{halfLife:2})}),actual=createBodyDisplay()(input,step);
 assert.deepEqual(actual.rows.map(r=>r.adjusted),expected.map(r=>r.adjusted));
 for(let i=0;i<input.length;i++){assert.equal(actual.candles[i].time,input[i].t/1000);assert.equal(actual.candles[i].color,bodySignColor(expected[i].adjusted));}
 assert.equal(actual.candles[0].color,BTC_STRENGTH_COLORS.neutral);
});
test('live close changes recalculate Strength and high/low changes repaint candle',()=>{
 const get=createBodyDisplay(),input=bars(1),a=get(input,step);assert.equal(get(input,step),a);
 const changed=input.map(b=>({...b}));changed.at(-1).c-=30;changed.at(-1).l-=31;const b=get(changed,step);assert.notEqual(b,a);assert.notEqual(b.rows.at(-1).adjusted,a.rows.at(-1).adjusted);assert.equal(b.candles.at(-1).low,changed.at(-1).l);
});
test('zero and missing Strength are neutral',()=>{
 for(const v of [null,undefined,NaN,0])assert.equal(bodySignColor(v),BTC_STRENGTH_COLORS.neutral);
});
test('countdown uses selected interval clock and resets exactly at close',()=>{
 const now=Date.UTC(2026,11,5,2,14,59,250);
 assert.equal(candleClock('15m',now).label,'M15 00:01');
 assert.equal(candleClock('15m',Date.UTC(2026,11,5,2,15)).label,'M15 15:00');
 assert.equal(candleClock('1h',now).label,'H1 45:01');
 assert.equal(candleClock('5m',now).label,'M5 00:01');
 assert.equal(candleClock('30m',now).label,'M30 15:01');
 assert.equal(candleClock('invalid',now),null);
});


