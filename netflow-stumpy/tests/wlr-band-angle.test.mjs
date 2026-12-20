import {test} from 'node:test';
import assert from 'node:assert/strict';
import {angleBandSegments,projectAngleBands,WLR_ANGLE_MODE,normalizeRenkoBrickAtr} from '../wlr-band-angle.mjs';
import {mountWlrBandShape} from '../wlr-band-shape-ui.mjs';

const step=900000,t0=Date.UTC(2026,11,18,14,30);
const make=values=>values.map((mid,i)=>({t:t0+i*step,upper:mid+.6+i*.01,lower:mid-.6-i*.01}));
const turn=()=>make(Array.from({length:40},(_,i)=>100+Math.min(i,8)*.25-Math.max(0,i-18)*.20));
const model=(rows,now=rows.at(-1).t+step,options={})=>angleBandSegments(rows,{step,now,atrByTime:new Map(rows.map(row=>[row.t,1])),...options});
const start=g=>g.points[0].t,end=g=>g.points.at(-1).t;
const locks=groups=>groups.flatMap(g=>g.segments.filter(s=>s.confirmedAt!==null)
  .map(s=>({t:g.points[s.end].t,dir:s.direction,confirmedAt:s.confirmedAt})));

test('Renko display covers the last 48 hours without creating overlong groups',()=>{
  const rows=make(Array.from({length:288},(_,i)=>100+i*.12));
  const before=structuredClone(rows);
  const groups=model(rows);
  assert.equal(start(groups[0]),rows[96].t);
  assert.equal(end(groups.at(-1)),rows.at(-1).t);
  assert.ok(groups.length>=8);
  assert.deepEqual(rows,before);
  for(const [i,g] of groups.entries()){
    assert.ok(g.segments.length<=3);
    assert.ok(g.points.length<=25);
    if(i>0)assert.equal(start(g),end(groups[i-1]));
    if(i<groups.length-1)assert.ok(g.segments.every(s=>s.confirmedAt!==null));
  }
  assert.equal(groups.at(-1).segments.at(-1).confirmedAt,null);
});

test('Renko emits rising, flat and falling directions without changing prices',()=>{
  const rows=turn(),original=structuredClone(rows),groups=model(rows);
  assert.deepEqual(groups[0].segments.map(s=>s.direction),[1,0,-1]);
  assert.deepEqual(rows,original);
  assert.equal(groups.at(-1).segments.at(-1).confirmedAt,null);
});

test('a retracement under two bricks does not reverse a Renko direction',()=>{
  const rising=Array.from({length:12},(_,i)=>100+i*.5);
  const small=model(make([...rising,105.25,104.75,104.82,105.07,105.25]));
  assert.ok(!small.some(g=>g.segments.some(s=>s.direction===-1)));
  const big=model(make([...rising,105.25,104.75,104.25,104,103.9,103.75]));
  assert.ok(big.some(g=>g.segments.some(s=>s.direction===-1)));
});

test('no live candle or later response is needed to lock existing pivots',()=>{
  const rows=turn(),closed=rows.slice(0,24),prior=model(closed);
  const live={...rows[24],upper:150,lower:148};
  assert.deepEqual(locks(prior),locks(model([...closed,live],live.t+step-1)));
  assert.ok(locks(prior).every(s=>s.confirmedAt>=s.t+2*step));
});

test('both sides of a data gap still appear and do not connect through it',()=>{
  const flat=make(Array.from({length:45},(_,i)=>100+(i%2)*.01));
  const gap=flat.map((r,i)=>({...r,t:r.t+(i>=22?3*step:0)}));
  const groups=model(gap);
  assert.equal(start(groups[0]),gap[0].t);
  assert.equal(end(groups[0]),gap[21].t);
  assert.equal(start(groups[1]),gap[22].t);
  assert.ok(groups.flatMap(g=>g.segments).every(s=>s.direction===0));
});

test('independent price and time zoom preserve exact angles and positive width in every group',()=>{
  const rows=turn(),groups=model(rows);
  for(const [xScale,yScale] of [[6,12],[11,25],[3,9]]){
    for(const g of groups){
      const plot=projectAngleBands(g,time=>((time-t0/1000)/(step/1000))*xScale,price=>200-(price-100)*yScale);
      assert.ok(plot.halfWidth>0);
      plot.segments.forEach(s=>assert.ok(Math.abs((s.y2-s.y1)/(s.x2-s.x1)+s.direction)<1e-10));
      for(let i=1;i<plot.segments.length;i++)assert.equal(plot.segments[i-1].y2,plot.segments[i].y1);
    }
  }
});

test('manual brick sizes are bounded, rounded, and affect reversal sensitivity',()=>{
  assert.equal(normalizeRenkoBrickAtr(''),.50);
  assert.equal(normalizeRenkoBrickAtr('invalid'),.50);
  assert.equal(normalizeRenkoBrickAtr(.01),.10);
  assert.equal(normalizeRenkoBrickAtr(.37),.35);
  assert.equal(normalizeRenkoBrickAtr(17),3);
  const rows=make([...Array.from({length:12},(_,i)=>100+i*.5),105.25,104.75,104.82,105.07,105.25]);
  const sensitive=model(rows,undefined,{brickAtr:.25});
  const steady=model(rows,undefined,{brickAtr:.75});
  assert.ok(sensitive.flatMap(g=>g.segments).some(s=>s.direction===-1));
  assert.ok(!steady.flatMap(g=>g.segments).some(s=>s.direction===-1));
  assert.equal(sensitive.at(-1).brickAtr,.25);
  assert.equal(steady.at(-1).brickAtr,.75);
});

test('auto makes bricks smaller in a trend and larger when the path is noisy',()=>{
  const trend=make(Array.from({length:48},(_,i)=>100+i*.85));
  const noise=make(Array.from({length:48},(_,i)=>100+(i%2)*3));
  assert.equal(model(trend,undefined,{brickMode:'auto'}).at(-1).brickAtr,.35);
  assert.equal(model(noise,undefined,{brickMode:'auto'}).at(-1).brickAtr,.85);
  const altered=make([...Array.from({length:48},(_,i)=>100+i*.85),20]);
  assert.equal(model(altered,altered.at(-1).t+step-1,{brickMode:'auto'}).at(-1).brickAtr,.35);
});

test('the Renko settings restore together and controls only show in the appropriate modes',()=>{
  const values=new Map(),added=[];
  const makeNode=tag=>({tag,value:'',style:{},setAttribute(){},append(...children){this.children=[...(this.children??[]),...children];}});
  const storage={getItem:k=>values.get(k),setItem:(k,v)=>values.set(k,v)};
  const document={createElement:makeNode,getElementById:()=>({closest:()=>({after:(...nodes)=>added.push(...nodes)})})};
  const first=mountWlrBandShape({document,storage,onChange(){}});
  assert.ok(added.slice(1).every(node=>node.hidden));
  first.select.value=WLR_ANGLE_MODE;
  first.select.onchange();
  const reference=added[1].children[0],brickMode=added[2].children[1],input=added[3].children[1];
  assert.equal(added[3].hidden,false);
  input.value='0.75';
  input.onchange();
  brickMode.value='auto';
  brickMode.onchange();
  assert.equal(added[3].hidden,true);
  assert.equal(added[4].hidden,false);
  first.updateBrickReadout(.85);
  assert.match(added[4].textContent,/0,85/);
  reference.checked=false;
  reference.onchange();
  const second=mountWlrBandShape({document,storage,onChange(){}});
  second.restore(null);
  assert.equal(second.select.value,WLR_ANGLE_MODE);
  assert.deepEqual(second.brickSettings(),{brickMode:'auto',brickAtr:.75});
  assert.equal(added[6].children[0].checked,false);
  assert.equal(added[9].hidden,false);
});
