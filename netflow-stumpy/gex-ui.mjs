import {mountTradyticsGex} from './gex-tradytics-ui.mjs?v=20261130-gex-auto1';
import {tradyticsStatus} from './gex-tradytics.mjs?v=20261130-gex-auto1';
import {parseGex,drawGex} from './gex-profile.mjs?v=20261126-gex3';
import {gexMapping,closedGexReference,gexReferenceTime,gexReferenceInput,projectGexStrike} from './gex-calibration.mjs?v=20261126-gex3';
import {SpectrumPrimitive} from './spectrum-primitive.mjs?v=20261104-oi-smooth1';
import {readGexState,writeGexState} from './gex-storage.mjs?v=20261127-gex5';
import {fetchSharedGex,publishGexToGitHub,shouldLoadSharedGex} from './gex-github.mjs?v=20261127-gex6';
export function mountGex({chart,price,context}){
  const cvd=document.getElementById('cvd-spectrum-toggle').closest('label'),label=document.createElement('label');
  label.innerHTML='<input id="gex-spectrum-toggle" type="checkbox">Ph? GEX';cvd.after(label);
  const toggle=label.querySelector('input'),settings=document.createElement('details');settings.id='gex-settings';
  settings.innerHTML='<summary>GEX � N?p data</summary><div class="gex-panel"><label class="gex-switch"><input id="gex-panel-toggle" type="checkbox">Hi?n ph? GEX</label><label>D�n chu?i GEX S:�|L:�|P:�<textarea id="gex-data" rows="3" placeholder="S:18.32|L:7579,ZG,ZERO GAMMA|P:7568,-2.2,-1;7668,10,1"></textarea></label><label>M? file d? li?u<input id="gex-file" type="file" accept=".txt,.csv,text/plain,text/csv"></label><div class="gex-buttons"><button id="gex-load" type="button">N?p GEX</button><button id="gex-clear" type="button">X�a GEX</button></div><fieldset><legend>Hi?u ch?nh strike ? SPYUSDT</legend><label>C�ch quy �?i<select id="gex-map-mode"><option value="BASIS">S / thang � x?p x? nh� Pine</option><option value="PAIR_RATIO">C?p gi� c�ng m?c � gi? t? l? %</option><option value="PAIR_SHIFT">C?p gi� c�ng m?c � gi? b�?c strike</option></select></label><label class="gex-scale-field">Thang ngu?n<select id="gex-scale"><option value="10">ES / SPX / CFD � 10 �i?m ? 1 SPY</option><option value="1">SPY / SPYUSDT � 1 �i?m</option></select></label><label class="gex-basis-field">Basis (�i?m ngu?n)<input id="gex-basis" type="number" step="any" value="0"></label><div class="gex-pair-fields"><label>M?c chung � gi? Vi?t Nam<input id="gex-reference-time" type="datetime-local" step="60"></label><button id="gex-chart-reference" type="button">L?y close SPYUSDT ��ng m?c</button><label>Gi� ngu?n t?i m?c tr�n<input id="gex-source-reference" type="number" step="any" inputmode="decimal" placeholder="ES / SPX / SPY theo ngu?n strike"></label><label>Gi� SPYUSDT t?i c�ng m?c<input id="gex-target-reference" type="number" step="any" inputmode="decimal"></label><small>Hai gi� ph?i c�ng th?i �i?m v� gi� ngu?n ph?i c�ng thang v?i strike. �? tr?ng m?c r?i b?m l?y gi�: d�ng n?n v?a ��ng. N�t ch? l?y close SPYUSDT; b?n �i?n gi� ngu?n ��ng m?c ��.</small></div><button id="gex-apply-calibration" type="button">�p d?ng hi?u ch?nh</button><small id="gex-map-description"></small></fieldset><span id="gex-status" role="status">Ch�a n?p d? li?u GEX</span></div>';
  const style=document.createElement('style');
  style.textContent='#gex-settings summary{cursor:pointer;white-space:nowrap;font-size:12px}#gex-settings .gex-panel{position:fixed;top:78px;right:8px;z-index:210;box-sizing:border-box;width:min(430px,calc(100vw - 16px));max-height:calc(100dvh - 92px);overflow:auto;overscroll-behavior:contain;display:flex;flex-direction:column;gap:10px;padding:12px;background:#101e30;color:#e2e8f0;border:1px solid #4a657f;border-radius:9px;box-shadow:0 8px 26px #0008;white-space:normal}#gex-settings label:not(.gex-switch){display:flex;flex-direction:column;align-items:stretch;gap:4px;font-size:12px}#gex-settings .gex-switch{display:flex;gap:7px;align-items:center;min-height:32px}#gex-settings textarea,#gex-settings input:not([type=checkbox]),#gex-settings select{box-sizing:border-box;min-width:0;width:100%;max-width:100%;background:#17283c;color:#e2e8f0;border:1px solid #496178;border-radius:5px;padding:7px;font-size:14px}#gex-settings textarea{resize:vertical}#gex-settings small{font-size:11px;line-height:1.5;white-space:normal;color:#b6c8dd}#gex-settings fieldset{min-width:0;margin:0;padding:9px;border:1px solid #3c536b;display:flex;flex-direction:column;gap:9px}#gex-settings legend{font-size:12px;color:#ffe4a0}#gex-settings .gex-pair-fields{display:flex;flex-direction:column;gap:8px}#gex-settings .gex-buttons{display:flex;gap:8px}#gex-settings button{min-height:36px;white-space:normal}#gex-settings #gex-status{font-size:11px;line-height:1.5;white-space:normal}#gex-settings [hidden]{display:none!important}@media(max-width:600px){#gex-settings .gex-panel{top:66px;max-height:calc(100dvh - 80px);padding:10px;gap:9px}#gex-settings textarea,#gex-settings input:not([type=checkbox]),#gex-settings select{font-size:16px}#gex-settings button{min-height:40px}}';
  settings.append(style);document.querySelector('.chart-actions').append(settings);
  const $=id=>document.getElementById(id),status=$('gex-status'),panelToggle=$('gex-panel-toggle');
  $('gex-scale').value='10';$('gex-basis').value='0';$('gex-map-mode').value='BASIS';
  let profile=null,loadedAt=null,appliedText='',saveState='empty',savedAt=null,draftTimer=null,sharedRevision=null,origin='local',activeMapping=gexMapping({mode:'BASIS',basis:0,scale:10});
  const cloudPanel=document.createElement('fieldset');
  cloudPanel.innerHTML='<legend>GEX d�ng chung � GitHub</legend><button id="gex-cloud-load" type="button">N?p b?n GEX chung</button><details><summary>Quy?n ghi GitHub</summary><label>Token GitHub � ch? phi�n n�y<input id="gex-github-token" type="password" autocomplete="off" spellcheck="false" placeholder="Token ri�ng cho D-github-thanh"></label><small>Fine-grained token: ch?n repository D-github-thanh, quy?n Contents: Read and write. Token ch? d�ng g?i tr?c ti?p t?i api.github.com, kh�ng ghi v�o setup ho?c m? ngu?n. <a href="https://github.com/settings/personal-access-tokens/new" target="_blank" rel="noopener">T?o token tr�n GitHub</a></small></details><button id="gex-cloud-save" type="button">L�u GEX l�n GitHub</button><small>B?n d�ng chung ��?c c�ng khai c�ng website. M?i l?n b?m L�u GEX l�n GitHub s? c?p nh?t d? li?u v� hi?u ch?nh cho c�c thi?t b?. C�c n�t N?p GEX / L�u setup v?n l�u tr�n thi?t b?.</small><span id="gex-cloud-status" role="status">�ang ki?m tra GEX chung�</span>';
  settings.querySelector('.gex-panel').append(cloudPanel);
  let cloudLoading=false,cloudSaving=false,nextCloudCheck=0,cloudSequence=0;
  const currentSnapshot=()=>({text:appliedText,draft:$('gex-data').value,mapping:activeMapping,enabled:toggle.checked,loadedAt,sharedRevision,origin});
  let autoLayer=null;
  const primitive=new SpectrumPrimitive(scope=>{
    const state=context(),auto=autoLayer?.selection(),useAuto=auto?.enabled&&auto.snapshot,shown=useAuto?auto.snapshot.profile:profile,mapping=useAuto?auto.snapshot.mapping:activeMapping;if(!toggle.checked||!shown||state.symbol!=='SPYUSDT'||!Number.isFinite(state.anchor))return;
    drawGex({...scope,profile:shown,mapping,anchor:chart.timeScale().timeToCoordinate(state.anchor/1000),priceToY:v=>price.priceToCoordinate(v)});
  });price.attachPrimitive(primitive);
  function save(){
    clearTimeout(draftTimer);draftTimer=null;
    let result=null;
    try{result=writeGexState(globalThis.localStorage,{...currentSnapshot(),basis:activeMapping.basis??0,scale:String(activeMapping.scale)});savedAt=result.snapshot.savedAt;saveState=result.local&&result.setup?'saved':result.local||result.setup?'partial':'error';}
    catch{saveState='error';}
    update();return result;
  }
  function fields(){const mode=$('gex-map-mode').value;settings.querySelector('.gex-pair-fields').hidden=mode==='BASIS';settings.querySelector('.gex-basis-field').hidden=mode!=='BASIS';settings.querySelector('.gex-scale-field').hidden=mode==='PAIR_RATIO';}
  function describe(){
    const m=activeMapping;
    $('gex-map-description').textContent=m.mode==='BASIS'?'�ang d�ng (strike ? '+m.basis+') � '+m.scale+'. S: kh�ng �? �? x�c �?nh ch�nh l?ch ri�ng c?a SPYUSDT. C?p gi� �?ng th?i gi�p hi?u ch?nh s�t h�n.':'�? neo '+gexReferenceInput(m.referenceTime).replace('T',' ')+' VN � ngu?n '+m.source+' ? SPYUSDT '+m.target+'. '+(m.mode==='PAIR_RATIO'?'Gi? t? l?: gi� = strike � '+m.ratio.toFixed(8)+'.':'Gi? b�?c: gi� = '+m.target+' + (strike ? '+m.source+') � '+m.scale+'.')+' M?c c? �?nh; kh�ng k�o ph? theo gi� live. ��y l� quy �?i tham chi?u, c?n c?p nh?t khi ch�nh l?ch hai th? tr�?ng thay �?i.';
  }
  function update(){
    if(typeof window!=='undefined')void refreshShared(false);
    autoLayer?.update();
    const auto=autoLayer?.selection(),shown=auto?.enabled&&auto.snapshot?auto.snapshot.profile:profile;
    panelToggle.checked=toggle.checked;settings.querySelector('summary').textContent=shown?'GEX � '+(toggle.checked?'B?T':'T?T'):'GEX � N?p data';
    const hasDraft=$('gex-data').value!==appliedText;
    const storageNote=saveState==='error'?' � CH�A L�U: tr?nh duy?t ch?n ho?c b? nh? �? �?y':saveState==='partial'?' � Ch? l�u ��?c m?t b?n; ki?m tra b? nh? tr?nh duy?t':saveState==='restored'?' � �? kh�i ph?c b?n t? l�u':saveState==='saved'?' � �? l�u t? �?ng GEX + setup tr�n thi?t b? n�y':'';
    status.textContent=(profile?profile.bins.length+' m?c � '+(profile.zeroGamma===null?'kh�ng c� Zero Gamma':'Zero Gamma '+projectGexStrike(profile.zeroGamma,activeMapping).toFixed(2))+' � n?p '+new Date(loadedAt).toLocaleString('vi-VN')+(context().symbol!=='SPYUSDT'?' � ch? v? tr�n SPYUSDT':''):'Ch�a n?p d? li?u GEX')+(hasDraft?' � C� b?n nh?p ch�a �p d?ng':'')+(profile||hasDraft||saveState==='error'?storageNote:'');
    if(auto?.enabled)status.textContent=tradyticsStatus(auto.snapshot)+(!auto.snapshot&&profile?' � T?m gi? ph? GEX nh?p tay.':'')+(context().symbol!=='SPYUSDT'?' � ch? v? tr�n SPYUSDT':'');
    describe();primitive.redraw();
  }
  function applyCalibration(){
    try{
      const config={mode:$('gex-map-mode').value,basis:$('gex-basis').value,scale:$('gex-scale').value,source:$('gex-source-reference').value,target:$('gex-target-reference').value,referenceTime:gexReferenceTime($('gex-reference-time').value)};
      if(config.mode!=='BASIS'&&config.referenceTime>context().now)throw Error('M?c hi?u ch?nh ch�a x?y ra.');
      const next=gexMapping(config);activeMapping=next;origin='local';update();save();
    }catch(e){status.textContent=e.message+' Gi? hi?u ch?nh �ang �p d?ng.';}
  }
  $('gex-apply-calibration').onclick=applyCalibration;
  $('gex-map-mode').onchange=()=>{fields();status.textContent='�i?n c�c gi� tr? r?i b?m �p d?ng hi?u ch?nh.';};
  for(const id of ['gex-basis','gex-scale'])$(id).addEventListener('change',()=>{if($('gex-map-mode').value==='BASIS')applyCalibration();});
  $('gex-chart-reference').onclick=()=>{
    const state=context();if(state.symbol!=='SPYUSDT'){status.textContent='Ch?n chart SPYUSDT �? l?y gi� tham chi?u.';return;}
    const input=$('gex-reference-time').value,time=input?gexReferenceTime(input):null;
    if(input&&!Number.isFinite(time)){status.textContent='M?c th?i gian kh�ng h?p l?.';return;}
    const ref=closedGexReference(state.bars??[],{time,step:state.step,now:state.now});
    if(!ref){status.textContent='Kh�ng c� n?n ��ng ��ng m?c trong d? li?u chart; kh�ng thay b?ng n?n g?n nh?t.';return;}
    if(gexReferenceTime($('gex-reference-time').value)!==ref.time)$('gex-source-reference').value='';
    $('gex-reference-time').value=gexReferenceInput(ref.time);$('gex-target-reference').value=String(ref.price);
    status.textContent='�? l?y close SPYUSDT '+ref.price+' � '+gexReferenceInput(ref.time).replace('T',' ')+' VN. �i?n gi� ngu?n ��ng m?c r?i �p d?ng.';
  };
  function loadText(){
    const next=parseGex($('gex-data').value);autoLayer?.setEnabled(false);profile=next;appliedText=$('gex-data').value;origin='local';
    if(activeMapping.mode==='BASIS'){activeMapping=gexMapping({mode:'BASIS',basis:next.spread,scale:activeMapping.scale});$('gex-basis').value=String(next.spread);}
    loadedAt=Date.now();toggle.checked=true;update();return save();
  }
  $('gex-load').onclick=()=>{try{loadText();}catch(e){save();status.textContent=e.message+' D? li?u �ang v? ��?c gi? nguy�n; b?n nh?p ��?c gi? �? s?a.';}};
  $('gex-file').onchange=async event=>{const file=event.target.files?.[0];if(!file)return;if(file.size>1000000){status.textContent='File qu� l?n (t?i �a 1 MB).';return;}try{$('gex-data').value=await file.text();loadText();}catch(e){save();status.textContent=e.message+' � Kh�ng �p d?ng d? li?u l?i.';}};
  $('gex-data').addEventListener('input',()=>{clearTimeout(draftTimer);draftTimer=setTimeout(save,300);});
  $('gex-data').addEventListener('change',save);
  globalThis.addEventListener?.('pagehide',()=>{if(draftTimer!==null)save();});
  $('gex-clear').onclick=()=>{profile=null;loadedAt=null;appliedText='';$('gex-data').value='';toggle.checked=false;origin='local';update();save();};
  toggle.addEventListener('change',()=>{update();save();});
  panelToggle.addEventListener('change',()=>{toggle.checked=panelToggle.checked;update();save();});
  function restoreSnapshot(saved){
    if(saved){
      profile=saved.text?parseGex(saved.text):null;appliedText=saved.text;$('gex-data').value=saved.draft??saved.text;
      try{activeMapping=gexMapping(saved.version===2&&saved.mapping?saved.mapping:{mode:'BASIS',basis:saved.basis??profile?.spread??0,scale:saved.scale==='1'?1:10});}catch{activeMapping=gexMapping({mode:'BASIS',basis:profile?.spread??0,scale:10});}
      $('gex-map-mode').value=activeMapping.mode;$('gex-basis').value=String(activeMapping.basis??profile?.spread??0);$('gex-scale').value=String(activeMapping.scale);
      if(activeMapping.mode!=='BASIS'){$('gex-source-reference').value=String(activeMapping.source);$('gex-target-reference').value=String(activeMapping.target);$('gex-reference-time').value=gexReferenceInput(activeMapping.referenceTime);}
      toggle.checked=Boolean(saved.enabled);loadedAt=saved.loadedAt||Date.now();savedAt=saved.savedAt??loadedAt;saveState='restored';
      sharedRevision=saved.sharedRevision??null;origin=saved.origin==='github'?'github':'local';
    }
  }
  try{restoreSnapshot(readGexState(globalThis.localStorage));}catch{}
  async function refreshShared(force=false){
    if(cloudSaving||cloudLoading||(!force&&(Date.now()<nextCloudCheck||document.hidden)))return;
    cloudLoading=true;nextCloudCheck=Date.now()+300000;const sequence=++cloudSequence;
    $('gex-cloud-load').disabled=true;
    try{
      const remote=await fetchSharedGex();if(sequence!==cloudSequence)return;
      if(force||shouldLoadSharedGex(currentSnapshot(),remote)){if(force)autoLayer?.setEnabled(false);restoreSnapshot(remote);fields();update();save();}
      $('gex-cloud-status').textContent='B?n chung: '+(remote.sourceLabel||'GEX')+' � '+new Date(remote.loadedAt).toLocaleString('vi-VN')+(origin==='github'?' � �? n?p':' � �ang gi? b?n tr�n thi?t b?; b?m N?p b?n GEX chung �? chuy?n sang b?n n�y.');
    }catch(e){if(sequence===cloudSequence)$('gex-cloud-status').textContent=e.message;}
    finally{cloudLoading=false;$('gex-cloud-load').disabled=false;}
  }
  $('gex-cloud-load').onclick=()=>refreshShared(true);
  $('gex-cloud-save').onclick=async()=>{
    if(cloudSaving)return;
    const token=$('gex-github-token').value.trim();
    if(!token){$('gex-cloud-status').textContent='M? Quy?n ghi GitHub v� nh?p token ri�ng cho repository n�y. Token kh�ng c?n thi?t tr�n �i?n tho?i ch? xem.';return;}
    cloudSaving=true;cloudSequence++;$('gex-cloud-save').disabled=true;$('gex-cloud-status').textContent='�ang l�u GEX l�n GitHub�';
    try{
      const snapshot=saveSetup(),result=await publishGexToGitHub({token,state:snapshot});
      sharedRevision=result.state.sharedRevision;origin='github';nextCloudCheck=Date.now()+300000;save();
      $('gex-cloud-status').textContent='�? L�U GITHUB � '+result.commit.slice(0,7)+' � �i?n tho?i m? web ho?c b?m N?p b?n GEX chung. Ch? b�o th�nh c�ng sau khi GitHub x�c nh?n commit.';
    }catch(e){$('gex-cloud-status').textContent=e.message;if(e.status===401)$('gex-github-token').value='';}
    finally{cloudSaving=false;$('gex-cloud-save').disabled=false;}
  };
  function saveSetup(){
    if($('gex-data').value.trim()&&$('gex-data').value!==appliedText){try{loadText();}catch(e){save();throw Error('GEX ch�a h?p l?: '+e.message);}}
    const result=save();if(!result?.setup)throw Error('Kh�ng l�u ��?c d? li?u GEX v�o setup; ki?m tra quy?n l�u tr? ho?c b? nh?');
    return result.snapshot;
  }
  autoLayer=mountTradyticsGex({panel:settings.querySelector('.gex-panel'),onChange:update,show:()=>{toggle.checked=true;}});
  fields();update();return {update,saveSetup};
}



