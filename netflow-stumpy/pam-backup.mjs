import {validPam,pamZones} from './pam-core.mjs?v=20270101-pam-weekly-live1';
export const PAM_BACKUP_KEY='netflow:pam:saved-source:v1';
export const PAM_BACKUP_LIMIT=100;
const finite=Number.isFinite;
const positive=n=>finite(n)&&n>0;
// Only normalized market data: never credentials, counters or API responses with authentication fields.
function cleanSnapshot(s){
  if(!validPam(s))return null;
  const {version,target,source,availableAt,gammaAt,gammaDate,darkFetchedAt,spot,reference,offset,referenceFallback,gammaTotal}=s;
  return {version,target,source,availableAt,gammaAt,gammaDate,darkFetchedAt:finite(darkFetchedAt)?darkFetchedAt:null,spot,reference,offset,referenceFallback:Boolean(referenceFallback),gammaTotal,
    zones:s.zones.map(({price,low,high,volume,gamma,mass})=>({price,low,high,volume,gamma,mass})),
    flow:{date:s.flow.date,rows:s.flow.rows.map(({t,value,cumulative})=>({t,value,cumulative})),total:s.flow.total,last4:s.flow.last4}};
}
export function cleanPamParts(parts,s){
  const {dark,gamma,flow}=parts??{};
  if(!dark||!gamma||!flow||dark.date!==s.source||flow.date!==s.source||gamma.date!==(s.gammaDate??s.source)||gamma.time!==s.gammaAt)return null;
  if(!Array.isArray(dark.bins)||dark.bins.length!==s.zones.length||dark.bins.length>200||!Array.isArray(gamma.rows)||!gamma.rows.length||gamma.rows.length>1000||!finite(gamma.total)||!Array.isArray(flow.rows)||flow.rows.length!==s.flow.rows.length)return null;
  const bins=dark.bins.map(({price,low,high,volume})=>({price,low,high,volume}));
  if(bins.some((b,i)=>!positive(b.low)||!positive(b.high)||b.high<=b.low||!positive(b.price)||b.price<b.low||b.price>b.high||!positive(b.volume)||(i>0&&bins[i-1].high>b.low+1e-6)))return null;
  const rows=gamma.rows.map(({strike,net})=>({strike,net}));
  if(rows.some((r,i)=>!positive(r.strike)||!finite(r.net)||(i>0&&rows[i-1].strike>=r.strike)))return null;
  const sum=rows.reduce((v,r)=>v+r.net,0),gross=rows.reduce((v,r)=>v+Math.abs(r.net),0);
  if(Math.abs(sum-gamma.total)>Math.max(100,gross*.0001))return null;
  const reconstructed=pamZones({bins},{rows});
  if(reconstructed.some((z,i)=>['low','high','price','volume','gamma','mass'].some(k=>Math.abs(z[k]-s.zones[i][k])>Math.max(1e-7,Math.abs(s.zones[i][k])*1e-8))))return null;
  if(flow.total!==s.flow.total||flow.last4!==s.flow.last4||flow.rows.some((r,i)=>['t','value','cumulative'].some(k=>r[k]!==s.flow.rows[i][k])))return null;
  return {dark:{date:s.source,from:typeof dark.from==='string'?dark.from:null,spot:positive(dark.spot)?dark.spot:null,fetchedAt:finite(dark.fetchedAt)?dark.fetchedAt:null,bins},
    gamma:{date:s.gammaDate??s.source,time:gamma.time,spot:positive(gamma.spot)?gamma.spot:null,total:gamma.total,rows},flow:s.flow};
}
export function makePamBackup(snapshot,parts=null,now=Date.now()){
  const s=cleanSnapshot(snapshot);
  if(!s||!finite(now)||now<s.availableAt)throw Error('Chưa có snapshot PAM hợp lệ để lưu.');
  let normalizedParts=null;
  try{normalizedParts=cleanPamParts(parts??snapshot.sourceParts,s);}catch{}
  return {version:1,target:s.target,source:s.source,savedAt:now,snapshot:s,parts:normalizedParts};
}
export function normalizePamBackups(raw){
  const entries=[];
  for(const e of Array.isArray(raw?.entries)?raw.entries:[]){
    if(e?.version!==1||!finite(e.savedAt))continue;
    try{
      const v=makePamBackup(e.snapshot,e.parts,e.savedAt);
      if(e.target!==v.target||e.source!==v.source)continue;
      const i=entries.findIndex(x=>x.target===v.target);
      if(i<0)entries.push(v);else if(entries[i].savedAt<v.savedAt)entries[i]=v;
    }catch{}
  }
  return {version:1,entries:entries.sort((a,b)=>b.target.localeCompare(a.target)).slice(0,PAM_BACKUP_LIMIT)};
}
export function mergePamBackup(raw,entry){
  const next=normalizePamBackups(raw),newEntry=normalizePamBackups({entries:[entry]}).entries[0];
  if(!newEntry)throw Error('Bản lưu PAM không hợp lệ.');
  const i=next.entries.findIndex(e=>e.target===newEntry.target);
  if(i<0&&next.entries.length>=PAM_BACKUP_LIMIT)throw Error('Đã đạt giới hạn 100 bản lưu PAM; không ghi đè phiên khác.');
  if(i>=0){
    const old=next.entries[i];
    // Never replace the original strike data with a reduced snapshot for the same observation.
    if(old.snapshot.availableAt===newEntry.snapshot.availableAt&&!newEntry.parts&&old.parts)newEntry.parts=old.parts;
    next.entries[i]=newEntry;
  }else next.entries.push(newEntry);
  return {version:1,entries:next.entries.sort((a,b)=>b.target.localeCompare(a.target))};
}
