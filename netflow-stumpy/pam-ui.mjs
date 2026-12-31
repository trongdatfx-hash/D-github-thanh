import {PAM_BACKUP_KEY,makePamBackup,normalizePamBackups,mergePamBackup} from './pam-backup.mjs?v=20261230-pam5';
import {spectrumLayout} from './spectrum-layout.mjs?v=20261230-pam4';
import {SpectrumPrimitive} from './spectrum-primitive.mjs?v=20261104-oi-smooth1';
import {closeMinute} from './rth-structure.mjs';
import {PAM_PARTS,PAM_AUTO_LIMIT,PAM_DAILY_LIMIT,PAM_LIVE_SLOTS,PAM_LIVE_MAX_AGE,pamNY,pamPlan,pamRth,pamLiveSlot,pamLiveQuery,pamQueries,pamAllowed,parsePamPart,parseGamma,assemblePam,assembleLivePam,validPam,pamScore,pamState,paneData} from './pam-core.mjs?v=20261230-pam5';
const DB_KEY='netflow:pam:records:v1', PREF_KEY='netflow:pam:prefs:v1', REV_KEY='netflow:pam:revision:v1', BACKUP_REV_KEY='netflow:pam:backup-revision:v1';
const PART_LABEL={dark:'Dark Pool 5 phiên',gamma:'GEX SPY 5DTE',flow:'Net Delta M15'};
const fmt=new Intl.NumberFormat('vi-VN',{maximumFractionDigits:2});
const stamp=ms=>new Date(ms).toLocaleString('vi-VN',{timeZone:'Asia/Ho_Chi_Minh',hourCycle:'h23'});
const getPrefs=()=>{try{return JSON.parse(localStorage.getItem(PREF_KEY)||'{}')??{};}catch{return {};}};
function normalize(raw){
  return {version:1,archive:Array.isArray(raw?.archive)?raw.archive.filter(validPam).slice(-35):[],
    liveArchive:Array.isArray(raw?.liveArchive)?raw.liveArchive.filter(s=>validPam(s)&&s.gammaDate===s.target).sort((a,b)=>a.availableAt-b.availableAt).slice(-220):[],
    liveDraft:raw?.liveDraft&&typeof raw.liveDraft==='object'?raw.liveDraft:null,
    draft:raw?.draft&&typeof raw.draft==='object'?raw.draft:null};
}
function notifyOtherTabs(){try{localStorage.setItem(REV_KEY,String(Date.now()));}catch{}}
function currentDraft(record,plan){
  if(record.draft?.target!==plan.target||record.draft?.source!==plan.source){
    record.draft={target:plan.target,source:plan.source,parts:{},claims:{},errors:{}};
  }
  const d=record.draft;d.parts??={};d.claims??={};d.errors??={};return d;
}
function currentLiveDraft(record,plan){
  if(record.liveDraft?.target!==plan.target)record.liveDraft={target:plan.target,claims:{},error:'',blocked:false};
  record.liveDraft.claims??={};
  return record.liveDraft;
}
function newest(record){return [...record.archive,...record.liveArchive].sort((a,b)=>a.target.localeCompare(b.target)||a.availableAt-b.availableAt).at(-1)??null;}
function setText(node,value){if(node.textContent!==value)node.textContent=value;}
function displaySigned(value){return (value>0?'+':'')+fmt.format(value);}
function scoreReadout(score,fallback='CHỜ ĐIỂM'){
  return score?.usable?'PAM '+displaySigned(Math.round(score.value))+' · '+(score.value>20?'HÚT LÊN':score.value< -20?'HÚT XUỐNG':'CÂN BẰNG'):'PAM · '+fallback;
}
function onDay(snapshot,plan){return snapshot?.target===plan.target&&snapshot.source===plan.source;}
// Both cumulative lines are RTH-only. Render each contiguous run separately.
// SPY uses its signed raw taker quote flow.
export function spyTakerNdf(bars,step,sessionClose=closeMinute,nyClock=pamNY,isRth=pamRth){
  if(!(step>0))return [];
  let session='',total=0,previous=null;
  const result=[];
  for(const b of (bars??[]).slice(-10000)){
    if(!Number.isFinite(b.t))continue;
    const time=b.t/1000;
    if(!isRth(b.t,sessionClose)){
      session='';total=0;previous=null;result.push({time});continue;
    }
    const {day}=nyClock(b.t);
    if(day!==session||previous!==null&&b.t-previous!==step){total=0;session=day;}
    previous=b.t;
    if(!Number.isFinite(b.net)){total=0;result.push({time});continue;}
    total+=b.net;
    result.push({time,value:total/1e6});
  }
  return result;
}
function rthNdfLine(points,sessionClose=closeMinute,isRth=pamRth){
  return points.map(p=>Number.isFinite(p.value)&&isRth(p.time*1000,sessionClose)?p:{time:p.time});
}

function splitRthRuns(points,step){
  const runs=[];let run=[],previous=null;
  for(const p of points){
    if(!Number.isFinite(p.value)||(previous!==null&&p.time-previous!==step/1000)){
      if(run.length)runs.push(run);
      run=[];previous=null;
    }
    if(Number.isFinite(p.value)){run.push(p);previous=p.time;}
  }
  if(run.length)runs.push(run);
  return runs;
}

function rangeIntersects(y0,y1,height){return Number.isFinite(y0)&&Number.isFinite(y1)&&Math.max(y0,y1)>=0&&Math.min(y0,y1)<=height;}

export function mountPam({chart,price,context,chartSetup,settings,openProfileDb,profileStore,request,readUsage,cooldown,fetchTargetReference,getKey,afterAccepted,onUsage,canRun,batchLock,getWeeklyTargets=()=>({top:null,bottom:null,source:'',old:false}),layoutFor=(width,state,pam)=>spectrumLayout(width,null,{weekly:false,pam}),onLayoutChange=()=>{}}){
  const preferences=getPrefs();
  const ext=chartSetup?.gex?.pam;
  let enabled=typeof preferences.enabled==='boolean'?preferences.enabled:ext?.enabled??true;
  let automatic=typeof preferences.auto==='boolean'?preferences.auto:ext?.auto??true;
  const chartBias=document.createElement('span');chartBias.id='pam-chart-bias';
  chartBias.textContent='PAM · CHỜ DATA';
  chartBias.style.cssText='display:inline-flex;align-items:center;padding:4px 7px;white-space:nowrap;font-size:11px;font-weight:700;font-variant-numeric:tabular-nums;border:1px solid currentColor;border-radius:5px;background:#101e30;color:#a7b5c6';
  settings.after(chartBias);
  const targetStrip=document.createElement('span');targetStrip.id='pam-chart-targets';
  targetStrip.style.cssText='display:inline-flex;gap:6px;align-items:center;flex-wrap:wrap;font-size:11px;font-weight:700;font-variant-numeric:tabular-nums';
  const topChip=document.createElement('span'),bottomChip=document.createElement('span');
  topChip.style.cssText='color:#36e3b1;background:#102923;border:1px solid #287c65;border-radius:5px;padding:4px 7px;white-space:nowrap';
  bottomChip.style.cssText='color:#ff858b;background:#311e27;border:1px solid #914852;border-radius:5px;padding:4px 7px;white-space:nowrap';
  const gammaChip=document.createElement('span');
  gammaChip.style.cssText='color:#e7b35a;background:#231f27;border:1px solid currentColor;border-radius:5px;padding:4px 7px;white-space:nowrap';
  targetStrip.append(topChip);targetStrip.append(bottomChip);targetStrip.append(gammaChip);chartBias.after(targetStrip);
  const label=document.createElement('label');label.innerHTML='<input id="pam-toggle" type="checkbox">DVP PAM';
  const weekly=document.getElementById('gex-spectrum-toggle')?.closest('label');
  if(weekly)weekly.after(label);else document.querySelector('.toggles')?.append(label);
  const toggle=label.querySelector('input');toggle.checked=enabled;
  const panel=document.createElement('fieldset');panel.className='pam-panel';
  panel.innerHTML='<legend>DVP Price Attraction Map</legend><label class="dex-toggle"><input type="checkbox" data-pam-show> Phổ Dark Pool + GEX 5DTE và pane NDF</label><label class="dex-toggle"><input type="checkbox" data-pam-auto> Tự nạp nguồn từ 08:00 ET + GEX 5DTE động 4 lần RTH</label><button type="button" data-pam-fetch>Nạp PAM hiện tại / thử lại nguồn thiếu</button><button type="button" data-pam-live-gamma>Cập nhật GEX PAM ngay (1 API)</button><button type="button" data-pam-save-source>Lưu data nguồn PAM</button><label>Bản PAM đã lưu<select data-pam-saved></select></label><button type="button" data-pam-restore-source>Nạp data PAM đã lưu</button><button type="button" data-pam-return-live>Quay về PAM hiện tại</button><small data-pam-backup-status role="status"></small><small data-pam-status role="status"></small><strong data-pam-bias></strong><small data-pam-flow></small><small data-pam-quota></small><small>DP tím (5 phiên đã đóng) · GEX 5DTE động tại 09:36, 10:06, 10:36, 11:06 ET · NDF RTH phiên trước (Free không có NDF live) · Hai biên lấy GEX tuần SPX/SPY, không đổi điểm PAM ±100. Pane NDF: cả hai line chỉ trong RTH · nét liền Σ C Taker NF SPY (triệu USDT, LIVE) · nét đứt NDF options (tỷ USD, T-1) · xanh lá khi dương, đỏ khi âm. Hai trục độc lập, không so giao cắt. Nến gắn phiên theo giờ mở.</small>';
  panel.style.cssText='display:grid;gap:6px;padding:8px;border:1px solid #6b5e8d;border-radius:6px;min-width:0';
  settings.querySelector('.dex-panel').append(panel);
  const find=s=>panel.querySelector(s),show=find('[data-pam-show]'),auto=find('[data-pam-auto]'),button=find('[data-pam-fetch]'),status=find('[data-pam-status]'),biasNode=find('[data-pam-bias]'),flowNode=find('[data-pam-flow]'),quotaNode=find('[data-pam-quota]');
  const liveButton=find('[data-pam-live-gamma]'),saveSource=find('[data-pam-save-source]'),savedSelect=find('[data-pam-saved]'),restoreSource=find('[data-pam-restore-source]'),returnLive=find('[data-pam-return-live]'),backupStatus=find('[data-pam-backup-status]');
  show.checked=enabled;auto.checked=automatic;
  const L=globalThis.LightweightCharts;
  let record=normalize(null),busy=false,initialized=false,message='',series=null,lastSignature='',lastAutoCheck=0;
  let paintPending=false,archiveRevision=0;
  let backups=normalizePamBackups(null),viewBackup=null,backupReady=false,backupBusy=false,backupMessage='',menuSignature='';
  const latest=()=>newest(record);
  const active=()=>{if(viewBackup)return viewBackup.snapshot;const plan=pamPlan(Date.now(),closeMinute);const s=latest();return onDay(s,plan)?s:null;};
  const saveCandidate=()=>viewBackup?.snapshot??latest();
  const backupViewStale=(s,plan=pamPlan(Date.now(),closeMinute))=>Boolean(viewBackup&&s&&!onDay(s,plan));
  function persistPrefs(){try{localStorage.setItem(PREF_KEY,JSON.stringify({enabled,auto:automatic}));}catch{}}
  function syncToggles(){toggle.checked=show.checked=enabled;auto.checked=automatic;persistPrefs();}
  function updateLocal(next){record=normalize(next);archiveRevision++;lastSignature='';update();}
  async function readRecord(){return normalize(await profileStore(DB_KEY));}
  async function readBackups(){return normalizePamBackups(await profileStore(PAM_BACKUP_KEY));}
  function refreshSavedMenu(prefer=null){
    const entries=backups.entries,signature=entries.map(e=>e.target+'|'+e.savedAt+'|'+Boolean(e.parts)).join(';');
    if(signature!==menuSignature||!savedSelect.options?.length){
      const previous=prefer??savedSelect.value;
      const options=entries.map(e=>{
        const option=document.createElement('option');option.value=e.target;option.textContent='Nguồn '+e.source+' · mục tiêu '+e.target+(e.parts?' · đủ 3 nguồn':' · phổ đã ghép');return option;
      });
      if(!options.length){const option=document.createElement('option');option.value='';option.textContent='Chưa có bản lưu';options.push(option);}
      savedSelect.replaceChildren(...options);
      if(entries.some(e=>e.target===previous))savedSelect.value=previous;
      else savedSelect.value=entries[0]?.target??'';
      menuSignature=signature;
    }else if(prefer&&entries.some(e=>e.target===prefer))savedSelect.value=prefer;
  }
  // Separate key: automatic archive retention and older tabs cannot overwrite manual data.
  async function storeBackup(entry){
    const db=await openProfileDb();
    return new Promise((resolve,reject)=>{
      const tx=db.transaction('profiles','readwrite'),store=tx.objectStore('profiles'),req=store.get(PAM_BACKUP_KEY);
      let next;
      req.onsuccess=()=>{
        try{next=mergePamBackup(req.result,entry);store.put(next,PAM_BACKUP_KEY);}
        catch(error){try{tx.abort();}catch{}reject(error);}
      };
      tx.oncomplete=()=>resolve(next);
      tx.onabort=()=>reject(tx.error??Error('Không lưu được bản nguồn PAM.'));
      tx.onerror=()=>reject(tx.error??Error('Lỗi bộ nhớ PAM.'));
    });
  }
  async function saveSourceData(){
    if(backupBusy||busy||!backupReady||!saveCandidate())return;
    const s=saveCandidate();
    const draft=record.draft?.target===s.target&&record.draft?.source===s.source?record.draft.parts:null;
    backupBusy=true;backupMessage='Đang lưu nguồn…';present();
    try{
      const entry=makePamBackup(s,viewBackup?.parts??s.sourceParts??draft);
      backups=await storeBackup(entry);
      refreshSavedMenu(entry.target);
      backupMessage='Đã lưu nguồn '+entry.source+' · '+(backups.entries.find(e=>e.target===entry.target)?.parts?'đủ 3 nguồn':'phổ đã ghép, không còn đủ strike gốc')+' · 0 API.';
      try{localStorage.setItem(BACKUP_REV_KEY,String(Date.now()));}catch{}
    }catch(error){backupMessage='Không lưu được: '+String(error?.message??'lỗi bộ nhớ').slice(0,150);}
    finally{backupBusy=false;update();}
  }
  async function restoreSourceData(){
    if(backupBusy||busy||!backupReady||!savedSelect.value)return;
    const target=savedSelect.value;
    backupBusy=true;backupMessage='Đang nạp bản lưu…';present();
    try{
      backups=await readBackups();refreshSavedMenu(target);
      const entry=backups.entries.find(e=>e.target===target);
      if(!entry)throw Error('Bản đã chọn không còn hợp lệ.');
      viewBackup=entry;enabled=true;syncToggles();onLayoutChange();onUsage();lastSignature='';
      backupMessage='Đã nạp nguồn '+entry.source+' · 0 API · tự nạp PAM tạm dừng khi xem bản lưu.';
    }catch(error){backupMessage='Không nạp được: '+String(error?.message??'lỗi bộ nhớ').slice(0,150);}
    finally{backupBusy=false;update();}
  }
  function returnToLive(){
    viewBackup=null;lastSignature='';backupMessage='Đã quay về dữ liệu phiên hiện tại.';onUsage();update();
  }
  // The claim and each partial response are atomic across tabs on this device.
  async function mutate(fn){
    const db=await openProfileDb();
    return new Promise((resolve,reject)=>{
      const tx=db.transaction('profiles','readwrite'),store=tx.objectStore('profiles'),get=store.get(DB_KEY);
      let next,result;
      get.onsuccess=()=>{try{next=normalize(get.result);result=fn(next);store.put(next,DB_KEY);}catch(error){tx.abort();reject(error);}};
      tx.oncomplete=()=>resolve({record:next,result});
      tx.onabort=()=>reject(tx.error??Error('Không ghi được bộ nhớ PAM.'));
      tx.onerror=()=>reject(tx.error??Error('Lỗi bộ nhớ PAM.'));
    });
  }
  async function claim(plan,kind,manual){
    const answer=await mutate(next=>{
      const d=currentDraft(next,plan),old=d.claims[kind];
      if(next.archive.some(s=>onDay(s,plan))||d.parts[kind]||old?.pendingUntil>Date.now()||(!manual&&old?.attempts))return false;
      d.claims[kind]={attempts:(old?.attempts??0)+1,pendingUntil:Date.now()+120000,at:Date.now()};
      delete d.errors[kind];return true;
    });
    updateLocal(answer.record);
    return answer.result;
  }
  async function finishPart(plan,kind,part,error){
    const answer=await mutate(next=>{
      if(next.draft?.target!==plan.target||next.draft?.source!==plan.source)return;
      const d=currentDraft(next,plan);
      if(d.claims[kind])d.claims[kind].pendingUntil=0;
      if(part){d.parts[kind]=part;delete d.errors[kind];}
      else d.errors[kind]=String(error?.message??'Lỗi dữ liệu').slice(0,180);
    });
    updateLocal(answer.record);notifyOtherTabs();
  }
  async function publish(plan){
    const d=record.draft;
    if(!d||d.target!==plan.target||!PAM_PARTS.every(k=>d.parts?.[k]?.date===plan.source))return false;
    let reference=null;
    try{reference=await fetchTargetReference(new Date(d.parts.gamma.time).toISOString());}catch{}
    let snapshot;
    try{snapshot=assemblePam(plan,d.parts,reference,Date.now());snapshot.sourceParts=d.parts;}catch(error){
      const failed=await mutate(next=>{if(next.draft?.target===plan.target)next.draft.assemblyError=String(error.message).slice(0,160);});
      updateLocal(failed.record);throw error;
    }
    const answer=await mutate(next=>{
      if(next.archive.some(s=>onDay(s,plan)))return false;
      next.archive=[...next.archive.filter(s=>s.target!==plan.target),snapshot].sort((a,b)=>a.target.localeCompare(b.target)).slice(-35);
      return true;
    });
    updateLocal(answer.record);notifyOtherTabs();
    return true;
  }
  function mayRequest(autoCall){return pamAllowed(readUsage(),autoCall,Date.now(),cooldown());}
  // Intraday GEX only. The Free tier refuses today's Net Delta timeline.
  async function collectLive(manual=false,slot=null){
    if(viewBackup||backupBusy||busy||!enabled||!initialized||(!manual&&!automatic)||!canRun())return;
    const now=Date.now(),plan=pamPlan(now,closeMinute);
    if(!pamRth(now,closeMinute)||(!manual&&pamLiveSlot(now,closeMinute)!==slot))return;
    busy=true;message='';present();
    let accepted=false,credential=null;
    const run=async()=>{
      updateLocal(await readRecord());
      const base=record.archive.find(s=>onDay(s,plan));
      if(!base){message='Nạp đủ ba nguồn nền PAM trước khi cập nhật GEX động.';return;}
      if(!mayRequest(!manual)){message='Dừng tại giới hạn API / thời gian chờ Tradytics.';return;}
      if(!manual&&record.liveDraft?.target===plan.target&&(record.liveDraft.blocked||record.liveDraft.claims?.[slot]))return;
      credential=await getKey(manual);
      if(!credential?.key){message='Dùng khóa Tradytics đã lưu hoặc dán tại mục GEX.';return;}
      if(!pamRth(Date.now(),closeMinute)||pamPlan(Date.now(),closeMinute).target!==plan.target||(!manual&&pamLiveSlot(Date.now(),closeMinute)!==slot))return;
      const claimKey=manual?'manual':String(slot);
      const claimed=await mutate(next=>{
        const d=currentLiveDraft(next,plan),old=d.claims[claimKey];
        if(Object.values(d.claims).some(c=>c.pendingUntil>Date.now())||(!manual&&(d.blocked||old)))return false;
        d.claims[claimKey]={attempts:(old?.attempts??0)+1,at:Date.now(),pendingUntil:Date.now()+120000};
        d.error='';if(manual)d.blocked=false;
        return true;
      });
      updateLocal(claimed.record);if(!claimed.result)return;
      try{
        const q=pamLiveQuery(),raw=await request(q.path,q.params,credential.key,'PAM GEX 5DTE động',response=>{accepted ||= Boolean(response?.ok);onUsage();});
        const gamma=parseGamma(raw,plan.target,Date.now(),closeMinute(plan.target),{intraday:true});
        let reference=null;
        if(Number.isFinite(gamma.spot)&&gamma.spot>0)try{reference=await fetchTargetReference(new Date(gamma.time).toISOString());}catch{}
        const done=await mutate(next=>{
          const d=currentLiveDraft(next,plan);if(d.claims[claimKey])d.claims[claimKey].pendingUntil=0;
          const baseline=next.archive.find(s=>onDay(s,plan));
          const previous=next.liveArchive.filter(s=>onDay(s,plan)).at(-1)??baseline;
          if(!baseline||!previous||gamma.time<=previous.gammaAt)return false;
          const snapshot=assembleLivePam(baseline,gamma,reference,Date.now());
          next.liveArchive=[...next.liveArchive,snapshot].sort((a,b)=>a.availableAt-b.availableAt).slice(-220);
          return true;
        });
        updateLocal(done.record);notifyOtherTabs();
        message=done.result?'Đã cập nhật GEX PAM động · 1 API mới · NDF vẫn phiên trước.':'Snapshot GEX chưa đổi · giữ dữ liệu gần nhất.';
      }catch(error){
        const failed=await mutate(next=>{
          const d=currentLiveDraft(next,plan);if(d.claims[claimKey])d.claims[claimKey].pendingUntil=0;
          d.error=String(error?.message??'Không nhận được GEX động.').slice(0,180);
          if(error?.status===401||error?.status===403)d.blocked=true;
        });
        updateLocal(failed.record);notifyOtherTabs();
        message='GEX động chưa cập nhật; giữ snapshot gần nhất.';
      }
    };
    try{
      const locks=globalThis.navigator?.locks;
      if(locks)await locks.request(batchLock,{ifAvailable:true},lock=>lock?run():undefined);
      else await run();
    }catch(error){message=String(error?.message??'Không hoàn tất GEX động.').slice(0,200);}
    finally{
      if(accepted&&credential)try{await afterAccepted(credential);}catch{}
      busy=false;onUsage();update();
    }
  }
  async function collect(manual=false){
    if(viewBackup||backupBusy||busy||!enabled||!initialized||(!manual&&!automatic))return;
    if(!canRun()){if(manual){message='GEX đang gọi API; thử lại khi hoàn tất.';present();}return;}
    const plan=pamPlan(Date.now(),closeMinute);
    if(!manual&&!plan.auto)return;
    busy=true;message='';present();
    let accepted=false,credential=null,attempted=0;
    const run=async()=>{
      updateLocal(await readRecord());
      if(record.archive.some(s=>onDay(s,plan))){message='Đã nạp đủ ba nguồn của phiên; không gọi API lại.';return;}
      const d=record.draft?.target===plan.target?record.draft:null;
      if(d&&PAM_PARTS.every(k=>d.parts?.[k]?.date===plan.source)){
        await publish(plan);message='Đã ghép dữ liệu lưu cục bộ · 0 API mới.';return;
      }
      credential=await getKey(manual);
      if(!credential?.key){message='Dùng khóa Tradytics đã lưu hoặc dán khóa tại mục GEX.';return;}
      const queries=pamQueries(plan.source);
      for(const kind of PAM_PARTS){
        if(pamPlan(Date.now(),closeMinute).target!==plan.target)break;
        if(!mayRequest(!manual)){message='Dừng tại giới hạn API / thời gian chờ Tradytics.';break;}
        if(!await claim(plan,kind,manual))continue;
        attempted++;
        try{
          const q=queries[kind];
          const raw=await request(q.path,q.params,credential.key,'PAM '+PART_LABEL[kind],response=>{
            accepted ||= Boolean(response?.ok);onUsage();
          });
          const part=parsePamPart(kind,raw,plan.source,Date.now(),closeMinute(plan.source));
          await finishPart(plan,kind,part,null);
        }catch(error){
          await finishPart(plan,kind,null,error);
          if(error?.status===401||error?.status===403||Date.now()<cooldown())break;
        }
      }
      if(await publish(plan))message='Đã nạp PAM · '+attempted+' lượt API mới.';
      else if(!message)message='Chưa đủ ba nguồn · chỉ nhấn nạp lại để yêu cầu nguồn thiếu.';
    };
    try{
      const locks=globalThis.navigator?.locks;
      if(locks)await locks.request(batchLock,{ifAvailable:true},lock=>lock?run():undefined);
      else await run();
    }catch(error){message=String(error?.message??'Không hoàn tất PAM.').slice(0,200);}
    finally{
      if(accepted&&credential)try{await afterAccepted(credential);}catch{}
      busy=false;onUsage();update();
    }
  }
  function addPane(){
    if(series||!L?.HistogramSeries||!L?.BaselineSeries)return;
    const before=chart.panes(),factors=before.map(p=>p.getStretchFactor?.()??1);
    const count=before.length;
    const signedLine={baseValue:{type:'price',price:0},topLineColor:'#36e3b1',bottomLineColor:'#ff6870',topFillColor1:'transparent',topFillColor2:'transparent',bottomFillColor1:'transparent',bottomFillColor2:'transparent',lineWidth:2};
    const spyOptions={...signedLine,priceScaleId:'right',lineStyle:L.LineStyle?.Solid??0,
      priceLineVisible:false,lastValueVisible:true,title:'Σ C Taker NF SPY',
      priceFormat:{type:'custom',minMove:.01,formatter:x=>fmt.format(x)+'M'}};
    const spyTaker=chart.addSeries(L.BaselineSeries,spyOptions,count);
    const flow=chart.addSeries(L.HistogramSeries,{priceScaleId:'left',title:'NDF M15',base:0,priceLineVisible:false,lastValueVisible:false,
      priceFormat:{type:'custom',minMove:.01,formatter:x=>fmt.format(x)+'B'}},count);
    const ndfOptions={...signedLine,priceScaleId:'left',lineStyle:L.LineStyle?.Dashed??2,title:'NDF Σ',priceLineVisible:false,lastValueVisible:false,
      priceFormat:{type:'custom',minMove:.01,formatter:x=>fmt.format(x)+'B'}};
    const cumulative=chart.addSeries(L.BaselineSeries,ndfOptions,count);
    spyTaker.priceScale().applyOptions({autoScale:true,visible:true,scaleMargins:{top:.12,bottom:.12}});
    flow.priceScale().applyOptions({autoScale:true,visible:true,scaleMargins:{top:.12,bottom:.12}});
    series={spyTaker,flow,cumulative,spyOptions,ndfOptions,spyRuns:[],ndfRuns:[],index:count,showsLiveValue:true};
    try{
      const panes=chart.panes(),saved=chartSetup?.paneHeightRatios;
      if(Array.isArray(saved)&&saved.length===panes.length&&saved.every(n=>Number.isFinite(n)&&n>0))
        panes.forEach((p,i)=>p.setStretchFactor(saved[i]));
      else{
        const total=factors.reduce((s,n)=>s+n,0)||1;
        panes.forEach((p,i)=>p.setStretchFactor(i<count?factors[i]/total*.83:.17));
      }
    }catch{}
    lastSignature='';
  }
  function removePane(){
    if(!series)return;
    const {spyTaker,flow,cumulative,spyRuns,ndfRuns,index}=series;series=null;
    for(const s of [spyTaker,flow,cumulative,...spyRuns,...ndfRuns])try{chart.removeSeries(s);}catch{}
    try{if(chart.panes().length>index&&chart.panes()[index]?.getSeries?.().length===0)chart.removePane(index);}catch{}
    lastSignature='';
  }
  function updateRuns(anchor,pool,options,points,step){
    const runs=splitRthRuns(points,step),latest=runs.pop()??[];
    anchor.setData(latest);
    while(pool.length>runs.length)chart.removeSeries(pool.pop());
    while(pool.length<runs.length)pool.push(chart.addSeries(L.BaselineSeries,{...options,title:'',lastValueVisible:false},series.index));
    runs.forEach((run,i)=>pool[i].setData(run));
  }
  function refreshPane(state){
    const visible=enabled&&state.symbol==='SPYUSDT';
    if(!visible){removePane();return;}
    addPane();if(!series)return;
    const bars=state.bars??[],step=state.step,last=bars.at(-1),first=bars[0];
    const signature=[archiveRevision,bars.length,first?.t,last?.t,last?.net,step].join('|');
    if(signature===lastSignature)return;
    lastSignature=signature;
    const showLiveValue=Boolean(last&&pamRth(last.t,closeMinute));
    if(series.showsLiveValue!==showLiveValue){series.spyTaker.applyOptions({lastValueVisible:showLiveValue});series.showsLiveValue=showLiveValue;}
    const data=paneData(viewBackup?[viewBackup.snapshot]:[...record.archive,...record.liveArchive],bars,step,Date.now());
    updateRuns(series.spyTaker,series.spyRuns,series.spyOptions,spyTakerNdf(bars,step),step);
    series.flow.setData(data.flow);
    updateRuns(series.cumulative,series.ndfRuns,series.ndfOptions,rthNdfLine(data.cumulative),step);
  }
  const primitive=new SpectrumPrimitive(({context:ctx,mediaSize})=>{
    const state=context();
    if(!enabled||state.symbol!=='SPYUSDT'||mediaSize.width<180)return;
    const s=active(),last=state.bars?.at(-1);
    if(!last||!Number.isFinite(last.c))return;
    const {width,height}=mediaSize;
    const visible=chart.timeScale().getVisibleRange?.();
    if(visible&&Number(visible.to)*1000+(state.step??900000)<last.t-(state.step??900000))return;
    const stale=backupViewStale(s),score=s&&state.live&&!stale?pamScore(s,last.c):null,direction=pamState(score,s?.flow);
    const targets=viewBackup?{}:getWeeklyTargets(state);
    const profile=layoutFor(width,state,enabled)?.pam;
    if(!profile)return;
    const {left:profileLeft,width:profileWidth,dpStart,dpWidth,axis,gWidth}=profile;
    const small=profileWidth<120,header=42;

    const priceY=p=>price.priceToCoordinate(p+(s?.offset??0));
    ctx.font=(small?'10':'11')+'px system-ui,sans-serif';
    ctx.textBaseline='top';ctx.textAlign='left';

    // A right-aligned CURRENT snapshot overlay, not a historical signal.
    // Do not anchor to first post-snapshot candle: it can be behind the spectra.
    const bandRight=profileLeft-4;
    const bandLeft=Math.max(2,bandRight-Math.max(120,Math.min(320,width*.35)));
    if(targets.source&&bandRight>bandLeft+10&&state.live){
      const labels=[];
      for(const [z,c,name] of [[targets.top,'#36e3b1','↑ PAM tuần'],[targets.bottom,'#ff6870','↓ PAM tuần']]){
        if(!z)continue;
        const lo=price.priceToCoordinate(z.low),hi=price.priceToCoordinate(z.high),middle=price.priceToCoordinate(z.price);
        if(!Number.isFinite(middle))continue;
        const intersects=rangeIntersects(lo,hi,height);
        if(intersects){
          const top=Math.max(0,Math.min(lo,hi)),bottom=Math.min(height,Math.max(lo,hi));
          ctx.globalAlpha=.19;ctx.fillStyle=c;ctx.fillRect(bandLeft,top,bandRight-bandLeft,Math.max(1,bottom-top));ctx.globalAlpha=1;
          ctx.strokeStyle=c;ctx.lineWidth=1;ctx.setLineDash([5,4]);
          for(const y of [lo,hi,middle]){
            if(y<0||y>height)continue;
            ctx.beginPath();ctx.moveTo(bandLeft,y);ctx.lineTo(bandRight,y);ctx.stroke();
          }
          ctx.setLineDash([]);
        }
        // If offscreen, label the actual target price at the edge, never an invented band.
        const edge=middle<0?' ↑':middle>height?' ↓':'';
        const text=name+' '+fmt.format(z.price)+(targets.old?' · CŨ':'')+edge;
        const available=bandRight-bandLeft-8;
        const tw=Math.min(available,ctx.measureText(text).width);
        labels.push({text,c,tw,x:bandRight-tw-4,y:Math.max(2,Math.min(height-17,middle-14))});
      }
      labels.sort((a,b)=>a.y-b.y);
      if(labels.length===2&&labels[1].y-labels[0].y<17){
        labels[1].y=Math.min(height-17,labels[0].y+17);
        labels[0].y=Math.max(2,labels[1].y-17);
      }
      for(const l of labels){
        ctx.fillStyle='rgba(14,23,38,.95)';ctx.fillRect(l.x-3,l.y,l.tw+6,15);
        ctx.fillStyle=l.c;ctx.fillText(l.text,l.x,l.y,l.tw);
      }
    }

    if(!s)return;
    const maxD=Math.max(1,...s.zones.map(z=>z.volume)),maxG=Math.max(1,...s.zones.map(z=>Math.abs(z.gamma)));
    ctx.save();ctx.beginPath();ctx.rect(profileLeft,0,profileWidth,height);ctx.clip();
    ctx.fillStyle='rgba(8,18,32,.34)';ctx.fillRect(profileLeft,0,profileWidth,height);
    ctx.fillStyle='#091526';ctx.fillRect(profileLeft,0,profileWidth,header);
    const scoreLabel=stale?'PAM CŨ · '+s.source:scoreReadout(score,state.live?'CHỜ ĐIỂM':'CHỜ GIÁ LIVE');
    ctx.font='600 '+(small?'11':'12')+'px system-ui,sans-serif';ctx.fillStyle=stale?'#e7b35a':direction.color;
    ctx.fillText(scoreLabel,profileLeft+4,6,profileWidth-8);
    ctx.font=(small?'10':'11')+'px system-ui,sans-serif';
    ctx.fillStyle='#bba4ef';ctx.fillText('DP',dpStart,25,dpWidth);
    ctx.fillStyle='#99d7b9';ctx.fillText('5DTE',axis-gWidth,25,gWidth*2);
    for(const z of s.zones){
      const lo=priceY(z.low),hi=priceY(z.high);
      if(!rangeIntersects(lo,hi,height))continue;
      const top=Math.max(header,Math.min(lo,hi)),bottom=Math.min(height,Math.max(lo,hi));
      if(bottom<top)continue;
      const cy=(top+bottom)/2,barH=Math.max(2,Math.min(9,Math.max(1,bottom-top)-1));
      ctx.fillStyle='rgba(155,131,213,.75)';ctx.fillRect(dpStart,cy-barH/2,dpWidth*z.volume/maxD,barH);
      const gw=gWidth*Math.abs(z.gamma)/maxG;
      ctx.fillStyle=z.gamma>=0?'rgba(54,227,177,.78)':'rgba(255,104,112,.78)';
      ctx.fillRect(z.gamma>=0?axis:axis-gw,cy-barH/2,gw,barH);
    }
    ctx.strokeStyle='rgba(188,199,214,.28)';ctx.beginPath();ctx.moveTo(axis,header);ctx.lineTo(axis,height);ctx.stroke();
    if(s.referenceFallback){
      ctx.fillStyle='rgba(14,23,38,.90)';ctx.fillRect(profileLeft,Math.max(header,height-19),profileWidth,18);
      ctx.fillStyle='#ffb45b';ctx.fillText('Quy đổi xấp xỉ',profileLeft+4,Math.max(header,height-16),profileWidth-8);
    }
    ctx.restore();
  });
  price.attachPrimitive(primitive);
  function present(){
    const plan=pamPlan(Date.now(),closeMinute),s=viewBackup?.snapshot??latest(),fresh=onDay(s,plan),stale=backupViewStale(s,plan),draft=record.draft?.target===plan.target?record.draft:null;
    const missing=PAM_PARTS.filter(k=>!draft?.parts?.[k]);
    const problems=missing.map(k=>PART_LABEL[k]+(draft?.errors?.[k]?' · '+draft.errors[k]:' · chờ')).join(' | ');
    const liveDraft=record.liveDraft?.target===plan.target?record.liveDraft:null;
    const intraday=Boolean(s&&s.gammaDate===s.target);
    const age=s?Math.max(0,Math.floor((Date.now()-s.gammaAt)/60000)):0;
    const gammaFresh=intraday&&Date.now()-s.gammaAt<=PAM_LIVE_MAX_AGE;
    const gammaTime=s?stamp(s.gammaAt):'—';
    const text=viewBackup?'Đang xem bản lưu '+s.source+' · mục tiêu '+s.target+(stale?' · CŨ, không tính điểm live':' · đúng phiên')+' · nạp lần đầu '+stamp(s.availableAt)+' VN':fresh?'Nguồn '+s.source+' · nạp '+stamp(s.availableAt)+' VN · mục tiêu phiên '+s.target:
      (s?'Snapshot cũ '+s.source+' · ':'')+'Cần phiên '+plan.source+(problems?' · '+problems:'');
    setText(status,(busy?'Đang nạp · ':'')+text+(s?' · GEX '+(intraday?'RTH ':'phiên trước ')+gammaTime+' VN · tuổi '+age+' phút':'')+(liveDraft?.error?' · GEX động: '+liveDraft.error:'')+(message?' · '+message:''));
    status.style.color=fresh?'#acd8c4':'#e7b35a';
    const state=context(),last=state.bars?.at(-1),score=fresh&&state.symbol==='SPYUSDT'&&state.live?pamScore(s,last?.c):null;
    const direction=pamState(score,s?.flow);
    const targets=viewBackup?{}:getWeeklyTargets(state);
    setText(biasNode,stale?'PAM CŨ · '+s.source+' · chỉ xem phổ':score?.usable?'PAM '+displaySigned(Math.round(score.value))+' · '+direction.label:'PAM · '+(fresh?'chờ giá live / ngoài vùng':'chờ snapshot đúng phiên'));
    biasNode.style.color=stale?'#e7b35a':direction.color;
    chartBias.hidden=!enabled||state.symbol!=='SPYUSDT';
    chartBias.style.display=chartBias.hidden?'none':'inline-flex';
    setText(chartBias,stale?'PAM CŨ · '+s.source:scoreReadout(score,!fresh?'CHỜ DATA':!state.live?'CHỜ GIÁ LIVE':'NGOÀI VÙNG'));
    chartBias.style.color=stale?'#e7b35a':direction.color;
    setText(gammaChip,!fresh?'GEX 5DTE — · NDF T-1':(viewBackup?'BẢN LƯU · ':'')+(intraday?'GEX 5DTE '+(gammaFresh?'':'TRỄ ')+new Date(s.gammaAt).toLocaleTimeString('vi-VN',{timeZone:'Asia/Ho_Chi_Minh',hour:'2-digit',minute:'2-digit',hourCycle:'h23'})+' · '+age+'p':'GEX 5DTE T-1')+' · NDF T-1');
    gammaChip.style.color=fresh&&gammaFresh&&!viewBackup?'#36e3b1':'#e7b35a';
    gammaChip.title=s?'GEX 5DTE cho điểm PAM · nguồn '+gammaTime+' VN; nạp '+stamp(s.availableAt)+' VN. NDF và Dark Pool: '+s.source+'. '+(s.referenceFallback?'Quy đổi SPYUSDT xấp xỉ.':''):'Chờ dữ liệu GEX và NDF của phiên phù hợp.';
    chartBias.title=stale?'Bản lưu phiên '+s.source+'; không tính điểm PAM cho phiên hiện tại.':score?.usable?direction.label+' · NDF phiên RTH trước':fresh?'Chờ giá live hoặc giá ngoài vùng ảnh hưởng PAM.':'Chờ Dark Pool, GEX 5DTE và Net Delta phiên phù hợp.';
    targetStrip.hidden=chartBias.hidden;
    targetStrip.style.display=targetStrip.hidden?'none':'inline-flex';
    for(const [chip,z,name] of [[topChip,targets.top,'↑ PAM trên'],[bottomChip,targets.bottom,'↓ PAM dưới']]){
      setText(chip,name+' tuần '+(z?fmt.format(z.price)+(targets.old?' · CŨ':''):'—'));
      chip.title=z?'GEX tuần '+targets.source+' · đáo hạn '+targets.expiry+' · '+targets.stamp+' VN; vùng '+fmt.format(z.low)+' – '+fmt.format(z.high)+'; tâm '+fmt.format(z.price)+(targets.old?' · snapshot cũ hoặc quy đổi xấp xỉ':''):targets.source?'Không có GEX dương tuần đủ điều kiện ở phía này.':'Chờ GEX tuần đúng kỳ hoặc giá live.';
      chip.style.opacity=z?(targets.old?'.8':'1'):'.65';
    }
    const targetText=targets.source?' · GEX tuần '+targets.source+(targets.old?' CŨ':'')+' · Trên '+(targets.top?fmt.format(targets.top.price):'—')+' / Dưới '+(targets.bottom?fmt.format(targets.bottom.price):'—'):' · Chờ biên GEX tuần';
    setText(flowNode,s?'NDF RTH '+s.source+': '+displaySigned(s.flow.total/1e9)+' tỷ USD · 4 M15 cuối '+displaySigned(s.flow.last4/1e9)+' tỷ'+targetText+(s.referenceFallback?' · quy đổi SPYUSDT xấp xỉ':''):'Net Delta · chưa có dữ liệu');
    const u=readUsage(),attempts=Object.values(draft?.claims??{}).reduce((n,c)=>n+(c.attempts??0),0),liveAttempts=Object.values(liveDraft?.claims??{}).reduce((n,c)=>n+(c.attempts??0),0);
    setText(quotaNode,'PAM nền '+attempts+' lượt · GEX động '+liveAttempts+' lượt · tự động tối đa 7 · toàn hệ thống tự động ≤'+PAM_AUTO_LIMIT+'/50 lượt/ngày UTC'+(u.accountUsed==null?'':' · Tài khoản '+u.accountUsed+'/'+u.accountLimit));
    button.disabled=Boolean(viewBackup)||backupBusy||busy||!initialized||!enabled;
    liveButton.disabled=button.disabled||!pamRth(Date.now(),closeMinute)||!record.archive.some(s=>onDay(s,plan));
    refreshSavedMenu();
    saveSource.disabled=backupBusy||busy||!backupReady||!saveCandidate();
    savedSelect.disabled=backupBusy||!backupReady||!backups.entries.length;
    restoreSource.disabled=backupBusy||busy||!backupReady||!backups.entries.length;
    returnLive.disabled=backupBusy||!viewBackup;
    const savedInfo=backups.entries.length?backups.entries.length+' bản nguồn trên thiết bị · mới nhất '+backups.entries[0].source:'Chưa lưu data nguồn PAM trên thiết bị.';
    setText(backupStatus,(backupReady?savedInfo:'Đang đọc bộ nhớ bản lưu…')+(backupMessage?' · '+backupMessage:'')+(viewBackup?' · ĐANG XEM BẢN LƯU':''));
    backupStatus.style.color=viewBackup||backupMessage?'#e7b35a':'#b6c8dd';
  }
  function update(){
    if(paintPending)return;paintPending=true;
    requestAnimationFrame(()=>{
      paintPending=false;
      try{refreshPane(context());present();primitive.redraw();}catch(error){message='PAM chưa vẽ được: '+String(error?.message??'lỗi chart').slice(0,120);setText(status,message);}
    });
  }
  function setVisible(value){enabled=value;syncToggles();onLayoutChange();update();if(enabled)tick();}
  toggle.addEventListener('change',()=>setVisible(toggle.checked));show.addEventListener('change',()=>setVisible(show.checked));
  auto.addEventListener('change',()=>{automatic=auto.checked;syncToggles();tick();});
  button.addEventListener('click',()=>void collect(true));
  liveButton.addEventListener('click',()=>void collectLive(true));
  saveSource.addEventListener('click',()=>void saveSourceData());
  restoreSource.addEventListener('click',()=>void restoreSourceData());
  returnLive.addEventListener('click',returnToLive);
  globalThis.addEventListener('storage',e=>{
    if(e.key===BACKUP_REV_KEY)void readBackups().then(next=>{backups=next;update();}).catch(()=>{});
    if(e.key===REV_KEY)void readRecord().then(updateLocal).catch(()=>{});
    if(e.key===PREF_KEY){const p=getPrefs();enabled=p.enabled??enabled;automatic=p.auto??automatic;toggle.checked=show.checked=enabled;auto.checked=automatic;onLayoutChange();update();}
  });
  function tick(){
    if(viewBackup||backupBusy||!initialized||busy||!enabled||!automatic||document.hidden||!canRun()||Date.now()-lastAutoCheck<15000)return;
    const plan=pamPlan(Date.now(),closeMinute);
    const now=Date.now(),minute=pamNY(now).minute;
    if(!plan.auto||!mayRequest(true))return;
    if(record.archive.some(s=>onDay(s,plan))){
      const slot=pamLiveSlot(now,closeMinute),d=record.liveDraft?.target===plan.target?record.liveDraft:null;
      if(slot==null||d?.blocked||d?.claims?.[slot])return;
      lastAutoCheck=now;void collectLive(false,slot);return;
    }
    // A tab first opened after RTH can still get the baseline between weekly calls.
    // Avoid the weekly windows and leave room within the provider's 5/min limit.
    if(minute>=570&&minute<675&&(minute%15<4||minute%15>11))return;
    const d=record.draft?.target===plan.target?record.draft:null;
    if(d?.assemblyError||d&&PAM_PARTS.every(k=>d.parts?.[k]||d.claims?.[k]?.attempts)&&!PAM_PARTS.every(k=>d.parts?.[k]))return;
    lastAutoCheck=now;void collect(false);
  }
  void readBackups().then(next=>{backups=next;}).catch(()=>{backupMessage='Không đọc được bản nguồn PAM đã lưu.';}).finally(()=>{backupReady=true;update();});
  void readRecord().then(updateLocal).catch(()=>{message='Không đọc được bộ nhớ PAM.';}).finally(()=>{initialized=true;update();tick();});
  update();
  return {tick,update,isBusy:()=>busy,profileEnabled:()=>enabled,autoEnabled:()=>enabled&&automatic&&!viewBackup,saveSetup:()=>({enabled,auto:automatic})};
}
