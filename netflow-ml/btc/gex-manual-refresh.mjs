const DISPATCH='https://api.github.com/repos/trongdatfx-hash/D-github-thanh/actions/workflows/tradytics-gex.yml/dispatches';
export function manualReceipt(status,requestedAt){
  const r=status?.lastManual;
  return r?.mode==='manual'&&Number.isFinite(Date.parse(r.startedAt))&&Date.parse(r.startedAt)>=requestedAt-5000&&Date.parse(r.finishedAt)>=requestedAt?r:null;
}
export async function requestManualGex({token,fetcher=fetch,readStatus,onState=()=>{},now=Date.now,sleep=ms=>new Promise(resolve=>setTimeout(resolve,ms)),timeoutMs=300000}){
  const key=String(token??'').trim();
  if(!key){onState('missing-token');return {outcome:'missing-token'};}
  const requestedAt=now();
  onState('sending');
  let response;
  try{
    response=await fetcher(DISPATCH,{method:'POST',headers:{Accept:'application/vnd.github+json',Authorization:'Bearer '+key,'Content-Type':'application/json'},body:JSON.stringify({ref:'main',inputs:{reason:'manual'}}),signal:AbortSignal.timeout(15000)});
  }catch{onState('network-error');return {outcome:'network-error'};}
  if(!response.ok){onState('dispatch-error',response.status);return {outcome:'dispatch-error',status:response.status};}
  onState('queued');
  const deadline=requestedAt+timeoutMs;
  while(now()<deadline){
    await sleep(15000);
    try{
      const receipt=manualReceipt(await readStatus(key),requestedAt);
      if(!receipt)continue;
      const outcome=receipt.groups?.['5dte']?.outcome??receipt.outcome;
      onState(outcome,receipt);
      return {outcome,receipt};
    }catch{/* A temporary status fetch failure does not dispatch another API job. */}
  }
  onState('timeout');return {outcome:'timeout'};
}
