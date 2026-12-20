// Signed executed delta flow, measured in equivalent shares.
export function flowSession(time){
  const parts=Object.fromEntries(new Intl.DateTimeFormat('en-CA',{timeZone:'America/New_York',year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',hourCycle:'h23'}).formatToParts(new Date(time)).map(p=>[p.type,p.value]));
  return {day:parts.year+'-'+parts.month+'-'+parts.day,minute:Number(parts.hour)*60+Number(parts.minute)};
}
export function mergeDeltaFlow(previous,body,day,{collectMinutes=false,close=960}={}){
  const data=body?.data??body;
  const orders=[data,data?.orders,data?.rows,data?.flow,data?.items].find(Array.isArray);
  if(!orders)throw Error('Tradytics không trả danh sách giao dịch.');
  const prior=previous?.day===day?previous:{day,cursor:0,bins:{}};
  const bins=Object.fromEntries(Object.entries(prior.bins??{}).map(([k,v])=>[k,{...v}]));
  const minutes = {};
  let cursor=Number(prior.cursor)||0,latestAt=prior.latestAt??null;
  for(const order of [...orders].sort((a,b)=>Number(a.id)-Number(b.id))){
    const id=Number(order.id);
    if(!Number.isSafeInteger(id)||id<=cursor)continue;
    cursor=id;
    const time=Date.parse(order.time),strike=Number(order.strike),delta=Number(order.delta),size=Number(order.size);
    if(!Number.isFinite(time)||order.symbol!=='SPY'||order.dte!==0||order.expiry!==day)continue;
    const session=flowSession(time);
    if(session.day!==day||session.minute<570||session.minute>=close)continue;
    if(!['bought','sold'].includes(order.side)||!['call','put'].includes(order.type)||order.delta==null||!Number.isFinite(delta)||Math.abs(delta)>1||!Number.isFinite(size)||size<=0||!Number.isFinite(strike)||strike<=0)continue;
    const key=String(strike),bin=bins[key]??{strike,call:0,put:0,net:0};
    const amount=delta*size*100*(order.side==='bought'?1:-1);
    bin[order.type]+=amount;bin.net=bin.call+bin.put;bins[key]=bin;
    if (collectMinutes) {
      const minute = Math.floor(time / 60000);
      const strikes = minutes[minute] ??= {};
      const interval = strikes[key] ??= {strike, call:0, put:0, net:0};
      interval[order.type] += amount;
      interval.net = interval.call + interval.put;
    }
    if(!latestAt||time>Date.parse(latestAt))latestAt=new Date(time).toISOString();
  }
  return {day,cursor,bins,latestAt,partial:orders.length>=1000,...(collectMinutes ? {minutes} : {})};
}
export function deltaFlowSeries(flow){
  return {symbol:'SPY',greek:'delta_flow',unit:'shares',snapshotAt:flow.latestAt,rows:Object.values(flow.bins).sort((a,b)=>a.strike-b.strike)};
}

export function addFlowBins(target, source) {
  for (const row of Object.values(source)) {
    const bin = target[row.strike] ??= {strike:row.strike, call:0, put:0, net:0};
    bin.call += row.call;
    bin.put += row.put;
    bin.net = bin.call + bin.put;
  }
}

export function mergeFlowMinutes(prior, incoming) {
  if (!Object.keys(incoming).length) return prior ?? {};
  const minutes = {...prior};
  for (const [minute, rows] of Object.entries(incoming)) {
    const target = {};
    addFlowBins(target, minutes[minute] ?? {});
    addFlowBins(target, rows);
    minutes[minute] = target;
  }
  return minutes;
}

export function recentFlowRows(minutes, snapshotAt, windowMinutes = 15) {
  const end = Math.floor(Date.parse(snapshotAt) / 60000);
  const start = end - windowMinutes + 1;
  const bins = {};
  for (const [minute, strikes] of Object.entries(minutes ?? {})) {
    if (+minute >= start && +minute <= end) addFlowBins(bins, strikes);
  }
  return Object.values(bins);
}
