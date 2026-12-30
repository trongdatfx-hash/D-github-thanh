import test from 'node:test';
import assert from 'node:assert/strict';
import {assemblePam,assembleLivePam,pamScore} from './pam-core.mjs';
import {makePamBackup,normalizePamBackups,mergePamBackup} from './pam-backup.mjs';
const source='2026-12-29',target='2026-12-30',gammaAt=Date.parse(source+'T21:00:00Z'),availableAt=Date.parse(target+'T13:00:00Z'),savedAt=availableAt+10000;
const parts={
  dark:{date:source,from:'2026-12-22',spot:736,bins:[{low:733,high:735,price:734,volume:10},{low:737,high:741,price:739,volume:50}],apiKey:'never save this'},
  gamma:{date:source,time:gammaAt,spot:736,total:500,rows:[{strike:734,net:100},{strike:739,net:400}]},
  flow:{date:source,rows:[{t:gammaAt-900000,value:100,cumulative:100}],total:100,last4:100}
};
const snapshot=assemblePam({source,target},parts,{price:737},availableAt);
test('source backup preserves all normalized bins, strikes, flow, mapped zone and timestamps without secrets',()=>{
 const entry=makePamBackup({...snapshot,sourceParts:parts,apiKey:'not stored'},null,savedAt);
 assert.deepEqual(entry.parts.dark.bins,parts.dark.bins);
 assert.deepEqual(entry.parts.gamma.rows,parts.gamma.rows);
 assert.deepEqual(entry.parts.flow,parts.flow);
 assert.equal(entry.snapshot.offset,1);
 assert.equal(entry.snapshot.availableAt,availableAt);
 assert.equal(entry.savedAt,savedAt);
 assert.deepEqual(pamScore(entry.snapshot,737),pamScore(snapshot,737));
 assert.ok(!JSON.stringify(entry).includes('apiKey'));
 assert.equal(normalizePamBackups({entries:[entry]}).entries.length,1);
});
test('legacy assembled snapshot can be saved explicitly without pretending missing strikes exist',()=>{
 const entry=makePamBackup(snapshot,null,savedAt);
 assert.equal(entry.parts,null);assert.deepEqual(entry.snapshot.zones,snapshot.zones);
 const full=makePamBackup(snapshot,parts,savedAt);
 const next=mergePamBackup({entries:[full]},entry);
 assert.equal(next.entries.length,1);assert.ok(next.entries[0].parts);
 const corrupted={...parts,gamma:{...parts.gamma,rows:[{strike:734,net:123},{strike:739,net:400}]}};
 assert.equal(makePamBackup(snapshot,corrupted,savedAt).parts,null);
 assert.equal(normalizePamBackups({entries:[{...entry,source:'2026-01-01'}]}).entries.length,0);
});

test('mixed-date dynamic snapshot backup retains exact GEX run and last-session DP/NDF',()=>{
  const time=Date.parse(target+'T15:00:00Z'),now=time+60000;
  const gamma={date:target,time,spot:null,total:50,rows:[{strike:734,net:40},{strike:739,net:10}]};
  const live=assembleLivePam({...snapshot,sourceParts:parts},gamma,null,now);
  const entry=makePamBackup(live,null,now+1000);
  assert.equal(entry.snapshot.gammaDate,target);
  assert.equal(entry.parts.gamma.date,target);
  assert.deepEqual(entry.parts.gamma.rows,gamma.rows);
  assert.equal(entry.parts.dark.date,source);assert.equal(entry.parts.flow.date,source);
  assert.deepEqual(pamScore(entry.snapshot,737),pamScore(live,737));
  assert.equal(normalizePamBackups({entries:[entry]}).entries[0].snapshot.gammaAt,time);
});
