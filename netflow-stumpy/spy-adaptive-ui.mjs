import {adaptiveBodyStrength,validateAdaptiveModel,STEP} from './spy-adaptive-core.mjs?v=20261129-adaptive1';
import {SPY_ADAPTIVE_MODEL} from './spy-adaptive-model.mjs?v=20261129-adaptive1';

export function mountSpyAdaptive({chart,L,controls,actions,writeSeries,requestRender}){
 const label=document.createElement('label'),input=document.createElement('input');
 input.type='checkbox';input.id='spy-adaptive-toggle';input.checked=true;
 label.append(input,'SPY V th�ch nghi � NN th?');
 label.title='��?ng th? n�t �?t xanh ng?c/h?ng trong pane SPY V. M?ng nh? h?c t? d? li?u c? �? �i?u ch?nh EWMA v� v�ng trung t�nh. Gi? nguy�n SPY V g?c, m�u n?n, H1 v� TK V2. Ch�a ki?m ch?ng hi?u qu? giao d?ch.';
 controls.append(label);
 const button=document.createElement('button');button.type='button';button.id='spy-adaptive-mode';button.title=label.title;
 button.setAttribute('aria-controls',input.id);actions.append(button);
 const status=document.createElement('span');status.id='spy-adaptive-status';status.style.cssText='font:12px/1.35 system-ui;color:#bdd5ea;max-width:240px;white-space:normal';
 actions.append(status);
 const line=chart.addSeries(L.BaselineSeries,{
  priceScaleId:'right',baseValue:{type:'price',price:0},topLineColor:'#35edee',bottomLineColor:'#f699f6',
  topFillColor1:'transparent',topFillColor2:'transparent',bottomFillColor1:'transparent',bottomFillColor2:'transparent',
  lineStyle:L.LineStyle.Dashed,lineWidth:2,priceLineVisible:false,lastValueVisible:false,
  crosshairMarkerVisible:true,title:'SPY V th�ch nghi � th?',visible:false,
  priceFormat:{type:'custom',minMove:.01,formatter:v=>v.toFixed(2)}
 },1);
 let valid=true,error='',previousBars=null,previousQqq=null,result=[];
 try{validateAdaptiveModel(SPY_ADAPTIVE_MODEL);}catch(e){valid=false;error=e.message;}
 const sync=()=>{button.textContent='SPY V th�ch nghi: '+(input.checked?'B?T':'T?T');button.setAttribute('aria-pressed',String(input.checked));};
 input.onchange=()=>{sync();requestRender();};button.onclick=()=>{input.checked=!input.checked;input.onchange();};sync();
 return {line,input,button,status,update({bars=[],qqq=[],baseRows=[],symbol,interval,now=0}){
  sync();const supported=symbol==='SPYUSDT'&&interval==='15m',enabled=input.checked&&supported&&valid;
  line.applyOptions({visible:enabled});
  if(!enabled){writeSeries('spyAdaptive',line,[],'adaptive-off');status.textContent=!valid?'NN ch�a s?n s�ng':!supported?'NN � ch? SPY M15': '';status.title=error;return;}
  try{
   if(bars!==previousBars||qqq!==previousQqq){
    result=adaptiveBodyStrength(bars,{qqq,baseRows,model:SPY_ADAPTIVE_MODEL});previousBars=bars;previousQqq=qqq;
   }
   // Whitespace points break the line over warmup and the fit/selection period.
   writeSeries('spyAdaptive',line,result.map(r=>r.ready&&Number.isFinite(r.value)?{time:r.t/1000,value:r.value}:{time:r.t/1000}),'adaptive-v1');
   const last=result.at(-1),ready=last?.ready&&Number.isFinite(last.value),live=last&&last.t+STEP>now;
   status.textContent=ready?`NN th? � ? ${last.alpha.toFixed(2)} � ng�?ng ${last.threshold.toFixed(2)}${live?' � t?m':''}`:
    bars.at(-1)?.t<=SPY_ADAPTIVE_MODEL.selectionThrough?'NN � ngo�i giai �o?n ki?m tra':'NN � ch? �? l?ch s?';
   status.title='�? h?c: 04�08/2026; ch?n m� h?nh: 09/2026; ki?m tra: 10�12/11/2026. Kh�ng v? tr�n giai �o?n h?c/ch?n. N?n �ang ch?y c� th? thay �?i; kh�ng s?a n?n �? ��ng khi th�m d? li?u t��ng lai. Kh�ng d�ng OI. Ch�a c� replay trong n?n v� ch�a ki?m ch?ng l?i nhu?n.';
  }catch(e){line.applyOptions({visible:false});writeSeries('spyAdaptive',line,[],'adaptive-error');status.textContent='NN l?i � gi? SPY V g?c';status.title=e.message;}
 }};
}
