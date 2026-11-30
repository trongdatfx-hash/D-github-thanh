import test from 'node:test';
import assert from 'node:assert/strict';
import {gexPotentialCurve} from './gex-potential.mjs';
import {buildTradyticsSnapshot,validateTradyticsSnapshot,selectTradyticsProfile} from './gex-tradytics.mjs';
import {drawGex,gexPotentialSegments} from './gex-profile.mjs';
test('Positive net gamma forms a well, negative forms a barrier, equal positions cancel',()=>{
  const rows=[{strike:100,net:10}],options={sigma:1,samples:101,rangePct:5};
  const well=gexPotentialCurve(rows,100,options),barrier=gexPotentialCurve([{strike:100,net:-10}],100,options);
  assert.equal(well.points[50].value,-1);assert.equal(barrier.points[50].value,1);
  for(let i=0;i<101;i++){assert.ok(Math.abs(well.points[i].value-well.points[100-i].value)<1e-12);assert.equal(well.points[i].value,-barrier.points[i].value);}
  const neutral=gexPotentialCurve([...rows,{strike:100,net:-10}],100,options);
  assert.ok(neutral.points.every(p=>p.value===0));assert.equal(gexPotentialCurve([],100),null);
});
test('Potential uses full signed net GEX and stays fixed across display range and source rows stay intact',()=>{
  const time=Date.parse('2026-11-27T23:05:18Z');
  const rows=[{strike:100,call:-900,put:300,net:-600},{strike:104,call:1000,put:0,net:1000}];
  const body={data:{symbol:'SPX',time:new Date(time).toISOString(),date:'2026-11-27',spot:100,greek:'gamma',unit:'usd_per_1pct_move',total:400,levels:{flip:102},rows}};
  const s=validateTradyticsSnapshot(buildTradyticsSnapshot(body,{price:10,time},time,{dte:5})),before=JSON.stringify(s);
  const narrow=selectTradyticsProfile(s,1),wide=selectTradyticsProfile(s,5);
  assert.equal(narrow.bins.length,1);assert.equal(wide.bins.length,2);assert.equal(narrow.potential,wide.potential);
  assert.equal(narrow.zeroGamma,wide.zeroGamma);assert.equal(JSON.stringify(s),before);
  const solo=gexPotentialCurve([rows[0]],100);assert.notDeepEqual(narrow.potential.points,solo.points);
});
test('True Call/Put columns are green/red even for negative call exposure; signed potential can be toggled',()=>{
  for(const width of [320,900]){
    const profile={view:'call-put',label:'GEX 5DTE',zeroGamma:102,bins:[{strike:100,sign:-1,force:10,callForce:10,putForce:3}],potential:gexPotentialCurve([{strike:100,net:-600}],100)};
    const rects=[],texts=[],strokes=[];
    const ctx=new Proxy({measureText:()=>({width:90}),fillRect:(x,y,w,h)=>rects.push({color:ctx.fillStyle,w}),fillText:text=>texts.push({text,color:ctx.fillStyle}),stroke:()=>strokes.push(ctx.strokeStyle)},{get:(o,k)=>o[k]??(()=>{})});
    const scope={context:ctx,mediaSize:{width,height:500},profile,mapping:{ratio:1,offset:0},anchor:100,priceToY:p=>250-(p-100)*10};
    drawGex({...scope,lineProfile:false});assert.equal(strokes.includes('#ffd166'),false);
    assert.ok(texts.some(t=>t.text==='Call'&&t.color==='#35e5b1'));assert.ok(texts.some(t=>t.text==='Put'&&t.color==='#ff6870'));
    const call=rects.find(r=>r.color.startsWith('rgba(43,229,177')),put=rects.find(r=>r.color.startsWith('rgba(255,104,112'));
    assert.ok(call.w>put.w);assert.ok(Math.abs(put.w/call.w-.3)<1e-12);
    drawGex({...scope,lineProfile:true});assert.ok(strokes.includes('#ff6870'));assert.ok(strokes.includes('#94a3b8'));assert.ok(texts.some(t=>t.text==='U · thế năng'));
  }
});

test('Potential coloring uses the inverse U sign and splits the neutral band without changing geometry',()=>{
 const parts=gexPotentialSegments([{strike:100,value:-1},{strike:104,value:1}]);
 assert.deepEqual(parts.map(p=>p.sign),[1,0,-1]);
 assert.equal(parts[0].from.strike,100);assert.equal(parts[2].to.strike,104);
 assert.ok(Math.abs(parts[0].to.value+.01)<1e-12);
 assert.ok(Math.abs(parts[2].from.value-.01)<1e-12);
 assert.deepEqual(gexPotentialSegments([{strike:1,value:0},{strike:2,value:0}]).map(p=>p.sign),[0]);
 assert.deepEqual(gexPotentialSegments([{strike:1,value:NaN},{strike:2,value:1}]),[]);
});
test('Positive Net GEX renders a green potential line on desktop and mobile',()=>{
 for(const width of [320,900]){
  const strokes=[];
  const ctx=new Proxy({measureText:()=>({width:90}),stroke:()=>strokes.push(ctx.strokeStyle)},{get:(o,k)=>o[k]??(()=>{})});
  drawGex({context:ctx,mediaSize:{width,height:500},profile:{bins:[],potential:gexPotentialCurve([{strike:100,net:10}],100)},mapping:{ratio:1,offset:0},anchor:100,priceToY:p=>250-(p-100)*10,lineProfile:true});
  assert.ok(strokes.includes('#35e5b1'));assert.ok(!strokes.includes('#ff6870'));
 }
});
