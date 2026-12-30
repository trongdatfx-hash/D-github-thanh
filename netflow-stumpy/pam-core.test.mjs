import test from 'node:test';
import assert from 'node:assert/strict';
import {pamPlan,pamRth,pamLiveSlot,pamLiveQuery,PAM_AUTO_LIMIT,pamQueries,pamAllowed,parseDark,parseGamma,parseFlow,assemblePam,assembleLivePam,pamScore,pamState,paneData,validPam} from './pam-core.mjs';
const source='2026-12-29',target='2026-12-30',plan={source,target};
const T=Date.parse('2026-12-30T13:00:00Z');
const close=Date.parse('2026-12-29T21:00:00Z');
const open=Date.parse('2026-12-29T14:30:00Z');
const darkRows=[
  [739.763,738.76,740.6,7942309274],[738.338,736.92,738.76,7780391333],
  [736.146,735.08,736.92,5888022298],[734.455,733.24,735.08,3686177476],
  [731.974,731.4,733.24,4499914899],[730.405,729.56,731.4,1077684772],
  [728.572,727.72,729.56,6608121980],[727.02,725.88,727.72,2255028463],
  [725.334,724.04,725.88,394898478]
];
const gammaRows=[[725,20582805.5],[726,26302164.42],[727,7880778.56],[728,10929094.8],[729,-17742004.56],[730,-121375657.5],[731,-6476842.3],[732,29357341],[733,78739303],[734,-55454644],[735,189317473],[736,22162494],[737,125923606],[738,-43162046],[739,90803444.5],[740,387578830.9]];
const flowValues=[-369486671,-272679336,-330550357,271904437,-606750010,-565205315,-2820233,256518012,-230878139,2754579,-474644737,60919396,57416716,-212669898,-167727686,-255280936,-301311183,440809525,-339512290,49217546,255723735,-63582374,19951706,47903666,-34381944,275636272];
const darkBody={data:{columns:['price','low','high','notional_usd','distance_pct'],rows:darkRows.map(([p,l,h,v])=>[p,l,h,v,100*(p/736.27-1)])},meta:{symbol:'SPY',from:'2026-12-22',to:source}};
const gammaBody={data:{symbol:'SPY',greek:'gamma',dte:5,date:source,time:new Date(close).toISOString(),unit:'usd_per_1pct_move',total:gammaRows.reduce((s,r)=>s+r[1],0),rows:{columns:['strike','net'],rows:gammaRows}}};
const flowBody={data:flowValues.map((value,i)=>({time:new Date(open+i*900000).toISOString(),date:source,net_delta_usd:value})),meta:{symbol:'SPY',from:source,to:source}};
function fixture(reference={price:736.27}){
  return assemblePam(plan,{dark:parseDark(darkBody,source),gamma:parseGamma(gammaBody,source,T),flow:parseFlow(flowBody,source)},reference,T);
}
test('winter, summer, Thanksgiving/Christmas and pre-RTH previous-session selection',()=>{
  assert.deepEqual(pamPlan(T),{target,source,auto:true,localDay:target});
  assert.equal(pamPlan(Date.parse('2026-06-15T12:00:00Z')).auto,true);
  assert.equal(pamPlan(Date.parse('2026-06-15T12:00:00Z')).source,'2026-06-12');
  const holiday=pamPlan(Date.parse('2026-12-25T13:00:00Z'));
  assert.equal(holiday.target,'2026-12-28');assert.equal(holiday.source,'2026-12-24');assert.equal(holiday.auto,false);
  const after=pamPlan(Date.parse('2026-12-30T21:05:00Z'));
  assert.equal(after.target,'2026-12-31');assert.equal(after.source,target);assert.equal(after.auto,false);
});
test('only three REST calls, correct distinct scope and explicit historical date',()=>{
  const q=pamQueries(source);assert.equal(Object.keys(q).length,3);
  assert.equal(q.dark.params.window,5);assert.equal(q.dark.params.date,source);
  assert.equal(q.gamma.params.dte,5);assert.equal(q.gamma.params.symbol,'SPY');assert.ok(!('expiry' in q.gamma.params));
  assert.equal(q.flow.params.interval,'15m');assert.equal(q.flow.params.dte,5);
});
test('23 automatic / 50 manual cap, provider header and cooldown',()=>{
  assert.equal(pamAllowed({attempts:22,accountUsed:22,accountLimit:50},true,T),true);
  assert.equal(pamAllowed({attempts:23},true,T),false);
  assert.equal(pamAllowed({attempts:10,accountUsed:23,accountLimit:50},true,T),false);
  assert.equal(pamAllowed({attempts:49,accountUsed:49,accountLimit:50},false,T),true);
  assert.equal(pamAllowed({attempts:50},false,T),false);
  assert.equal(pamAllowed({attempts:0},true,T,T+1),false);
});
test('DP parse: compact table, inferred spot, session mismatch and overlap reject',()=>{
  const d=parseDark(darkBody,source);assert.equal(d.bins.length,9);
  assert.ok(Math.abs(d.spot-736.27)<1e-6);
  assert.throws(()=>parseDark(darkBody,target));
  const malformed=structuredClone(darkBody);malformed.data.rows[1][2]=740;
  assert.throws(()=>parseDark(malformed,source));
});
test('gamma rejects stale, wrong scope, partial pagination and mismatched total',()=>{
  const g=parseGamma(gammaBody,source,T);assert.equal(g.rows.length,16);
  assert.throws(()=>parseGamma(gammaBody,target,T));
  for(const patch of [{dte:0},{symbol:'SPX'},{next_cursor:'next'},{total:0},{unit:'shares'}]){
    assert.throws(()=>parseGamma({data:{...gammaBody.data,...patch}},source,T));
  }
});
test('M15 flow excludes afterhours and refuses missing RTH intervals',()=>{
  const body=structuredClone(flowBody);
  body.data.push({date:source,time:new Date(close).toISOString(),net_delta_usd:-9999999999});
  const f=parseFlow(body,source);
  assert.equal(f.total,-2488725519);assert.equal(f.last4,309109700);assert.equal(f.rows.length,26);
  const missing=structuredClone(body);missing.data.splice(10,1);
  assert.throws(()=>parseFlow(missing,source),/chưa đủ/);
  assert.equal(parseFlow({data:flowBody.data.slice(0,14)},source,780).rows.length,14);
});
test('actual DP/GEX overlap reproduces +33 score and previous-session conflict',()=>{
  const s=fixture();assert.ok(validPam(s));
  const m=pamScore(s,736.27);
  assert.ok(Math.abs(m.value-32.81)<.03);
  assert.equal(m.top.price,739.763);assert.equal(m.bottom.price,734.455);
  assert.equal(m.scores.find(z=>z.price===730.405).mass,0);
  assert.match(pamState(m,s.flow).label,/XUNG ĐỘT/);
  assert.equal(pamScore(s,900).usable,false);
});
test('reference shift maps SPYUSDT consistently, missing price uses marked fallback',()=>{
  const shifted=fixture({price:738.27});assert.ok(Math.abs(shifted.offset-2)<1e-6);
  assert.ok(Math.abs(pamScore(shifted,738.27).value-pamScore(fixture(),736.27).value)<1e-6);
  assert.equal(fixture(null).referenceFallback,true);
  assert.throws(()=>assemblePam(plan,{dark:parseDark(darkBody,source)},null,T));
});
test('pane does not repaint old bars; previous-session NDF stays at original timestamps',()=>{
  const s=fixture();
  const bars=[{t:open,c:736.27},{t:T-1800000,c:736.27},{t:T,c:736.27},{t:T+900000,c:736.27}];
  const r=paneData([s],bars,900000,T+900000);
  assert.equal(r.pam[0].value,undefined);assert.equal(r.pam[1].value,undefined);
  assert.ok(Number.isFinite(r.pam[2].value));
  assert.equal(r.flow[0].value,flowValues[0]/1e9);
  assert.equal(r.flow[2].value,undefined);
});

test('four non-overlapping GEX intraday slots, DST and exact daily ceiling',()=>{
  const at=t=>Date.parse(t);
  assert.equal(PAM_AUTO_LIMIT,23);
  assert.equal(pamLiveSlot(at('2026-12-30T14:36:00Z')),576);
  assert.equal(pamLiveSlot(at('2026-12-30T15:06:00Z')),606);
  assert.equal(pamLiveSlot(at('2026-12-30T15:36:00Z')),636);
  assert.equal(pamLiveSlot(at('2026-12-30T16:06:00Z')),666);
  assert.equal(pamLiveSlot(at('2026-12-30T15:10:00Z')),null);
  assert.equal(pamLiveSlot(at('2026-12-30T14:31:00Z')),null);
  assert.equal(pamLiveSlot(at('2026-06-15T13:36:00Z')),576);
  assert.equal(pamLiveSlot(at('2026-12-25T14:36:00Z')),null);
  assert.equal(pamRth(at('2026-12-30T21:00:00Z')),false);
  assert.deepEqual(pamLiveQuery(),{path:'options/exposure',params:{symbol:'SPY',greek:'gamma',by:'strike',dte:5,limit:1000}});
});
test('intraday GEX changes attraction with the same fixed DP and prior NDF, rejects stale or partial source, preserves old bars',()=>{
  const time=Date.parse(target+'T15:00:00Z'),now=time+6*60000;
  const body={data:{...gammaBody.data,date:target,time:new Date(time).toISOString(),rows:{columns:['strike','net'],rows:[[734,900000000],[739,1000000]]},total:901000000}};
  assert.throws(()=>parseGamma(body,target,now));
  const gamma=parseGamma(body,target,now,960,{intraday:true});
  assert.throws(()=>parseGamma(body,target,time+46*60000,960,{intraday:true}));
  assert.throws(()=>parseGamma(gammaBody,target,now,960,{intraday:true}));
  assert.throws(()=>parseGamma({data:{...body.data,next_cursor:'more'}},target,now,960,{intraday:true}));
  const base=fixture({price:738.27}),live=assembleLivePam(base,gamma,null,now);
  assert.ok(validPam(live));assert.equal(live.gammaDate,target);
  assert.equal(live.source,source);assert.equal(live.flow.date,source);assert.deepEqual(live.flow,base.flow);
  assert.equal(live.offset,base.offset);assert.equal(live.referenceFallback,true);
  assert.equal(live.sourceParts.gamma.date,target);
  assert.equal(live.zones.length,base.zones.length);
  assert.ok(pamScore(live,738.27).value<pamScore(base,738.27).value);
  const bars=[{t:time-900000,c:738.27},{t:time,c:738.27},{t:time+900000,c:738.27}];
  const r=paneData([base,live],bars,900000,time+900000);
  assert.equal(r.pam[0].value,pamScore(base,738.27).value);
  assert.equal(r.pam[1].value,pamScore(live,738.27).value);
  assert.equal(r.flow[1].value,undefined);
  assert.throws(()=>assembleLivePam(live,gamma,null,now));
  const mapped=assembleLivePam(base,{...gamma,spot:740},{price:741},now);
  assert.equal(mapped.offset,1);assert.equal(mapped.referenceFallback,false);
});
