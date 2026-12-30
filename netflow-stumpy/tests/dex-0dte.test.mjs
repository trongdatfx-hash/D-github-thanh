import test from 'node:test';
import assert from 'node:assert/strict';
import {DEX_AUTO_LIMIT, DEX_SYMBOLS, claimDexAttempt, dexAutoSession, dexLinePoints,
  dexQuery, dexRequestSession, dexRowsInRange, dexSourceInfo, dexTotals, keepDexSnapshot, readDexSnapshot, smoothDexLine} from '../dex-0dte.mjs';

const day='2026-12-22';
const now=Date.parse(day+'T15:36:00Z');
const session={day,live:true};

test('all scheduled requests share the same 16-attempt ceiling and cannot run after 11:15 NY',()=>{
  let ledger, slots=0;
  for(let minute=0;minute<24*60;minute++){
    const time=Date.parse(day+'T05:00:00Z')+minute*60000;
    const slot=dexAutoSession(time);
    if(!slot)continue;
    slots++;
    assert.ok(slot.minute<675);
    for(const symbol of DEX_SYMBOLS){
      ledger=claimDexAttempt(ledger,slot,symbol);
      assert.ok(ledger);
      assert.equal(claimDexAttempt(ledger,slot,symbol),null);
    }
  }
  assert.equal(slots,8);
  assert.equal(ledger.claims.length,DEX_AUTO_LIMIT);
  assert.equal(dexAutoSession(Date.parse(day+'T16:15:00Z')),null);
  assert.equal(dexAutoSession(Date.parse('2026-12-25T14:31:00Z')),null);
  assert.equal(dexAutoSession(Date.parse('2026-07-15T13:31:00Z')).minute,571);
  assert.equal(claimDexAttempt(ledger,{day:'2026-12-23',minute:571},'SPX').claims.length,1);
});

test('requests use Dealer Exposure Delta and exact same-day expiry',()=>{
  assert.deepEqual(dexQuery('SPX',session),{symbol:'SPX',greek:'delta',dte:0,by:'strike',expiry:day});
  assert.equal(dexQuery('SPY',session).expiry,day);
  assert.deepEqual(dexRequestSession(Date.parse(day+'T14:10:00Z')),{day:'2026-12-21',live:false});
  assert.equal(dexQuery('SPY',dexRequestSession(Date.parse(day+'T21:05:00Z'))).date,day);
});

const response=(symbol='SPX',spot=7350)=>({data:{symbol,greek:'delta',unit:'shares',spot,date:day,
  time:'2026-12-22T15:35:00Z',rows:[{strike:7325,net:-700,expiry:null},{strike:7350,net:1400,expiry:day}]}});
test('parses signed SPX delta across strikes and recognizes missing SPY spot',()=>{
  const parsed=readDexSnapshot(response(),'SPX',session,now);
  assert.equal(parsed.date,day);
  assert.equal(parsed.rows[0].net,-700);
  assert.equal(readDexSnapshot(response('SPY',null),'SPY',session,now).spot,null);
  assert.throws(()=>readDexSnapshot(response('SPX',null),'SPX',session,now),/giá tham chiếu/);
});

test('rejects GEX, wrong expiry and incomplete pages',()=>{
  const wrong={...response().data,greek:'gamma'};
  const other={...response().data,rows:[{strike:7300,net:4,expiry:'2026-12-23'},{strike:7350,net:-8,expiry:day}]};
  assert.throws(()=>readDexSnapshot({data:wrong},'SPX',session,now),/DEX/);
  assert.throws(()=>readDexSnapshot({data:other},'SPX',session,now),/đáo hạn/);
  assert.throws(()=>readDexSnapshot({...response(),next_cursor:'more'},'SPX',session,now),/còn trang/);
});

test('old or older snapshots cannot replace current-session DEX',()=>{
  const current=readDexSnapshot(response(),'SPX',session,now);
  assert.equal(keepDexSnapshot(current,{...current,date:'2026-12-21'}),current);
  assert.equal(keepDexSnapshot(current,{...current,timestamp:current.timestamp-5}),current);
  const latest={...current,timestamp:current.timestamp+5};
  assert.equal(keepDexSnapshot(current,latest),latest);
  assert.deepEqual(dexSourceInfo({data:{rows:[]},meta:{date:'2026-12-21',delayed:true,
    note:'Free plan returns the previous completed session'}}),
  {date:'2026-12-21',delayed:true,freePrevious:true});
});

test('maps the source spot to the SPYUSDT reference and normalizes each line independently',()=>{
  const snapshot={...readDexSnapshot(response(),'SPX',session,now),reference:735};
  assert.deepEqual(dexLinePoints(snapshot,5),[{strike:7325,net:-700,price:732.5,delta:-.5},{strike:7350,net:1400,price:735,delta:1}]);
  const flat={...snapshot,rows:[{strike:7350,net:0},{strike:7400,net:0}]};
  assert.ok(dexLinePoints(flat,5).every(point=>point.delta===0));
});

test('DEX totals use signed source rows and exclude unavailable legacy Call/Put splits',()=>{
  const legacy={spot:100, rows:[{strike:100,net:15},{strike:120,net:-10}]};
  assert.deepEqual(dexTotals(legacy.rows),{net:5,call:null,put:null});
  assert.deepEqual(dexTotals(dexRowsInRange(legacy,5)),{net:15,call:null,put:null});
  assert.equal(dexTotals([]),null);
  assert.deepEqual(dexTotals([{net:9,call:14,put:-5},{net:-2,call:3,put:-5}]),{net:7,call:17,put:-10});
  const data=response().data;
  data.rows[0].call=300;data.rows[0].put=-1000;
  assert.deepEqual(readDexSnapshot({data},'SPX',session,now).rows[0],{strike:7325,net:-700,call:300,put:-1000});
});

test('smoothed curve retains every strike and creates no extra extremes or sign reversals',()=>{
  const knots=[{price:727,delta:-.8},{price:728,delta:-.4},{price:730,delta:1},
    {price:730.5,delta:.4},{price:733,delta:-.6}];
  const segments=6, curve=smoothDexLine(knots,segments);
  assert.deepEqual(curve.filter((_,i)=>i%segments===0),knots);
  for(let i=0;i<knots.length-1;i++){
    const left=knots[i],right=knots[i+1];
    const direction=Math.sign(right.delta-left.delta);
    for(let j=i*segments+1;j<=(i+1)*segments;j++){
      assert.ok(curve[j].price>curve[j-1].price);
      assert.ok(curve[j].delta<=Math.max(left.delta,right.delta));
      assert.ok(curve[j].delta>=Math.min(left.delta,right.delta));
      assert.ok((curve[j].delta-curve[j-1].delta)*direction>=0);
    }
  }
});


test('last automatic slot is 11:14 New York',()=>{
  assert.equal(dexAutoSession(Date.parse('2026-12-22T16:14:00Z')).minute,674);
  assert.equal(dexAutoSession(Date.parse('2026-12-22T16:06:00Z')),null);
  assert.equal(dexAutoSession(Date.parse('2026-12-22T14:35:00Z')),null);
  assert.equal(dexAutoSession(Date.parse('2026-12-22T14:46:00Z')).minute,586);
  const prior={day:'2026-12-22',claims:Array.from({length:20},(_,i)=>'old:'+i)};
  assert.equal(claimDexAttempt(prior,{day:'2026-12-22',minute:674},'SPX'),null);
});
