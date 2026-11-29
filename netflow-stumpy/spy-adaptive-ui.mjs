import {adaptiveBodyStrength,validateAdaptiveModel,STEP} from './spy-adaptive-core.mjs?v=20261129-wedge-nn1';
import {SPY_ADAPTIVE_MODEL} from './spy-adaptive-model.mjs?v=20261129-adaptive1';
import {createClosedWedgeCache} from './spy-adaptive-wedge.mjs?v=20261129-wedge-nn1';
import {SPY_ADAPTIVE_WEDGE_CONFIG} from './spy-adaptive-wedge-config.mjs?v=20261129-wedge-nn1';

export function mountSpyAdaptive({chart,L,controls,actions,writeSeries,requestRender}){
 const label=document.createElement('label'),input=document.createElement('input');
 input.type='checkbox';input.id='spy-adaptive-toggle';input.checked=true;
 label.append(input,'SPY V thích nghi · NN thử');
 label.title='Đường thử nét đứt xanh ngọc/hồng trong pane SPY V. Mạng nhỏ học từ dữ liệu cũ để điều chỉnh EWMA và vùng trung tính. Giữ nguyên SPY V gốc, màu nến, H1 và TK V2. Chưa kiểm chứng hiệu quả giao dịch.';
 controls.append(label);
 const wedgeLabel=document.createElement('label'),wedgeInput=document.createElement('input');
 wedgeInput.type='checkbox';wedgeInput.id='spy-adaptive-wedge-toggle';wedgeInput.checked=true;
 wedgeLabel.append(wedgeInput,'Nêm hỗ trợ NN');
 wedgeLabel.title='Giảm độ nhạy khi còn nén trong nêm; tăng phản ứng sau phá biên đã đóng khi thân nến và Taker NF cùng hướng. Dùng nêm đã biết trước nến đang tính, độc lập nút vẽ Nêm. Không ép dấu SPY V.';
 controls.append(wedgeLabel);
 const button=document.createElement('button');button.type='button';button.id='spy-adaptive-mode';button.title=label.title;
 button.setAttribute('aria-controls',input.id);actions.append(button);
 const status=document.createElement('span');status.id='spy-adaptive-status';status.style.cssText='font:12px/1.35 system-ui;color:#bdd5ea;max-width:240px;white-space:normal';
 actions.append(status);
 const line=chart.addSeries(L.BaselineSeries,{
  priceScaleId:'right',baseValue:{type:'price',price:0},topLineColor:'#35edee',bottomLineColor:'#f699f6',
  topFillColor1:'transparent',topFillColor2:'transparent',bottomFillColor1:'transparent',bottomFillColor2:'transparent',
  lineStyle:L.LineStyle.Dashed,lineWidth:2,priceLineVisible:false,lastValueVisible:false,
  crosshairMarkerVisible:true,title:'SPY V thích nghi · thử',visible:false,
  priceFormat:{type:'custom',minMove:.01,formatter:v=>v.toFixed(2)}
 },1);
 let valid=true,error='',previousBars=null,previousQqq=null,previousWedge=null,previousStates=null,result=[];
 const wedgeCache=createClosedWedgeCache();
 try{validateAdaptiveModel(SPY_ADAPTIVE_MODEL);}catch(e){valid=false;error=e.message;}
 const sync=()=>{button.textContent='SPY V thích nghi: '+(input.checked?'BẬT':'TẮT');button.setAttribute('aria-pressed',String(input.checked));};
 input.onchange=()=>{sync();requestRender();};button.onclick=()=>{input.checked=!input.checked;input.onchange();};sync();
 wedgeInput.onchange=()=>{previousBars=null;requestRender();};
 return {line,input,wedgeInput,button,status,update({bars=[],qqq=[],baseRows=[],symbol,interval,now=0}){
  sync();const supported=symbol==='SPYUSDT'&&interval==='15m',enabled=input.checked&&supported&&valid;
  line.applyOptions({visible:enabled});
  if(!enabled){writeSeries('spyAdaptive',line,[],'adaptive-off');status.textContent=!valid?'NN chưa sẵn sàng':!supported?'NN · chỉ SPY M15': '';status.title=error;return;}
  try{
   const wedgeStates=wedgeInput.checked?wedgeCache.get(bars,now):null;
   if(bars!==previousBars||qqq!==previousQqq||previousWedge!==wedgeInput.checked||previousStates!==wedgeStates){
    result=adaptiveBodyStrength(bars,{qqq,baseRows,model:SPY_ADAPTIVE_MODEL,now,wedgeStates,wedgeOptions:wedgeInput.checked?SPY_ADAPTIVE_WEDGE_CONFIG:null});previousBars=bars;previousQqq=qqq;previousWedge=wedgeInput.checked;previousStates=wedgeStates;
   }
   // Whitespace points break the line over warmup and the fit/selection period.
   writeSeries('spyAdaptive',line,result.map(r=>r.ready&&Number.isFinite(r.value)?{time:r.t/1000,value:r.value}:{time:r.t/1000}),'adaptive-v1');
   const last=result.at(-1),ready=last?.ready&&Number.isFinite(last.value),live=last&&last.t+STEP>now;
   const wedgeText=!wedgeInput.checked?'':last?.wedgeMode==='inside'?' · nêm nén':last?.wedgeMode==='breakout'?' · phá nêm':last?.wedgeMode==='breakout-wait'?' · chờ lực phá':'';
   status.textContent=ready?`NN thử · α ${last.alpha.toFixed(2)} · ngưỡng ${last.threshold.toFixed(2)}${wedgeText}${live?' · tạm':''}`:
    bars.at(-1)?.t<=SPY_ADAPTIVE_MODEL.selectionThrough?'NN · ngoài giai đoạn kiểm tra':'NN · chờ đủ lịch sử';
   status.title='Mạng học: 04–08/2026; chọn mô hình và tham số nêm: 09/2026; đối chiếu: 01/10–12/11/2026. '+wedgeLabel.title+' Nến đang chạy là tạm; không dùng OI. Chưa có replay trong nến và chưa kiểm chứng lợi nhuận.';
  }catch(e){line.applyOptions({visible:false});writeSeries('spyAdaptive',line,[],'adaptive-error');status.textContent='NN lỗi · giữ SPY V gốc';status.title=e.message;}
 }};
}
