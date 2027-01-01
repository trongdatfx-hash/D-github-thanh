import {gexPotentialCurve} from './gex-potential.mjs?v=20261204-native4';
export const BTC_EXPOSURE_RANGE_PCT=10;
export function btcExposureView(s,{gexRangePct=10,referenceSpot=s.spot}={}){
 if(![5,10,18].includes(gexRangePct))gexRangePct=10;
 const rangePct=gexRangePct,lo=referenceSpot*(1-rangePct/100),hi=referenceSpot*(1+rangePct/100);
 const rows=s.rows.filter(r=>r.strike>=lo&&r.strike<=hi);
 const dexRows=rows;
 const peak=Math.max(1e-30,...rows.flatMap(r=>[r.call,-r.put]));
 const stamp=Number.isFinite(s.snapshotAt)?new Date(s.snapshotAt).toLocaleString('vi-VN',{timeZone:'Asia/Ho_Chi_Minh',day:'2-digit',month:'2-digit',hour:'2-digit',minute:'2-digit',hourCycle:'h23'}):'—';
 const mapping={ratio:1,offset:0},name=s.sliceLabel?'ĐH '+s.sliceLabel:(s.group==='eow'?'EOW':'5DTE');
 const profile={label:'GEX BTC '+name+' · '+stamp+' VN',view:'call-put',relativeToViewport:true,zeroGamma:null,bins:rows.map(r=>({strike:r.strike,force:Math.abs(r.net)/peak*10,sign:Math.sign(r.net),callForce:r.call/peak*10,putForce:-r.put/peak*10})),potential:gexPotentialCurve(rows,referenceSpot,{rangePct})};
 return {rangePct,lo,hi,visibleStrikes:rows.length,totalStrikes:s.rows.length,dexVisibleStrikes:dexRows.length,profile,mapping,dex:{potentialRangePct:rangePct,label:'DEX BTC '+name+' · '+stamp+' VN',spot:referenceSpot,mapping,rows:dexRows.map(r=>({strike:r.strike,call:r.callDex,put:r.putDex,net:r.netDex}))}};
}
