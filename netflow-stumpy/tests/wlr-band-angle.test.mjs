import {test} from 'node:test';
import assert from 'node:assert/strict';
import {angleBandSegments,projectAngleBands,WLR_ANGLE_MODE} from '../wlr-band-angle.mjs';
import {mountWlrBandShape} from '../wlr-band-shape-ui.mjs';

const step=900000,t0=Date.UTC(2026,11,18,14,30);
const make=values=>values.map((mid,i)=>({t:t0+i*step,upper:mid+.6+i*.01,lower:mid-.6-i*.01}));
const turn=()=>make(Array.from({length:30},(_,i)=>100+Math.min(8,i)*.2-Math.max(0,i-16)*.15));
const model=(rows,now=rows.at(-1).t+step)=>angleBandSegments(rows,{step,now,atrByTime:new Map(rows.map(row=>[row.t,1]))});
const locks=state=>state.segments.filter(segment=>segment.confirmedAt!==null).map(s=>({t:state.points[s.end].t,dir:s.direction,confirmedAt:s.confirmedAt}));

test('0/±45 mode limits the latest view to a continuous rising, flat and falling sequence',()=>{
  const rows=turn(),original=structuredClone(rows),result=model(rows);
  assert.deepEqual(result.segments.map(s=>s.direction),[1,0,-1]);
  assert.equal(result.closed,24);
  assert.equal(result.segments.at(-1).confirmedAt,null);
  assert.deepEqual(rows,original);
  for(let i=1;i<result.segments.length;i++)assert.equal(result.segments[i-1].end,result.segments[i].start);
});

test('change in a live bar cannot change any locked pivot before its confirmation',()=>{
  const rows=turn(),before=rows.slice(0,18),prior=model(before);
  const live={...rows[18],upper:150,lower:148};
  assert.deepEqual(locks(prior),locks(model([...before,live],live.t+step-1)));
  assert.ok(prior.segments.every(s=>s.confirmedAt===null||s.confirmedAt>=prior.points[s.end].t+2*step));
});

test('a flat market stays flat and a break in timestamps starts a new channel',()=>{
  const flat=make(Array.from({length:32},(_,i)=>100+(i%2)*.01));
  assert.deepEqual(model(flat).segments.map(s=>s.direction),[0]);
  const gap=flat.map((r,i)=>({...r,t:r.t+(i>=22?3*step:0)}));
  assert.equal(model(gap).points[0].t,gap[22].t);
});

test('independent price and time zoom preserve exact pixel slopes and a shared positive width',()=>{
  const result=model(turn()),slopes=[];
  for(const [xScale,yScale] of [[6,12],[11,25],[3,9]]){
    const plot=projectAngleBands(result,time=>((time-t0/1000)/(step/1000))*xScale,price=>200-(price-100)*yScale);
    assert.ok(plot.halfWidth>0);
    plot.segments.forEach(s=>assert.ok(Math.abs((s.y2-s.y1)/(s.x2-s.x1)+s.direction)<1e-10));
    for(let i=1;i<plot.segments.length;i++)assert.equal(plot.segments[i-1].y2,plot.segments[i].y1);
    slopes.push(plot.segments.map(s=>s.direction));
  }
  slopes.forEach(s=>assert.deepEqual(s,[1,0,-1]));
});

test('the extra Gốc reference option is only visible in the 3-segment mode and restores with it',()=>{
  const values=new Map(),added=[];
  const makeNode=tag=>({tag,value:'',style:{},setAttribute(){},append(...children){this.children=[...(this.children??[]),...children];}});
  const storage={getItem:k=>values.get(k),setItem:(k,v)=>values.set(k,v)};
  const document={createElement:makeNode,getElementById:()=>({closest:()=>({after:(...nodes)=>added.push(...nodes)})})};
  const first=mountWlrBandShape({document,storage,onChange(){}});
  const reference=added[1].children[0];
  assert.equal(added[1].hidden,true);
  first.select.value=WLR_ANGLE_MODE;
  first.select.onchange();
  assert.equal(added[1].hidden,false);
  reference.checked=false;
  reference.onchange();
  const second=mountWlrBandShape({document,storage,onChange(){}});
  second.restore(null);
  assert.equal(second.select.value,WLR_ANGLE_MODE);
  assert.equal(added[3].children[0].checked,false);
  assert.equal(added[3].hidden,false);
});
