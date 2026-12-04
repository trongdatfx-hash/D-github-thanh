import {gexPotentialCurve} from './gex-potential.mjs?v=20261204-native4';
export const BTC_EXPOSURE_RANGE_PCT=5;
export function btcExposureView(s,{gexRangePct=10}={}){
 if(![5,10,18].includes(gexRangePct))gexRangePct=10;
 const rangePct=gexRangePct,lo=s.spot*(1-rangePct/100),hi=s.spot*(1+rangePct/100);
 const rows=s.rows.filter(r=>r.strike>=lo&&r.strike<=hi);
 const dexRows=s.rows.filter(r=>r.strike>=s.spot*.95&&r.strike<=s.spot*1.05);
 const peak=Math.max(1e-30,...rows.flatMap(r=>[r.call,-r.put]));
 const mapping={ratio:1,offset:0},name=s.sliceLabel?'ĐH '+s.sliceLabel:(s.group==='eow'?'EOW':'5DTE');
 const profile={label:'GEX BTC '+name+' ±'+rangePct+'%',view:'call-put',relativeToViewport:true,zeroGamma:null,bins:rows.map(r=>({strike:r.strike,force:Math.abs(r.net)/peak*10,sign:Math.sign(r.net),callForce:r.call/peak*10,putForce:-r.put/peak*10})),potential:gexPotentialCurve(rows,s.spot,{rangePct})};
 return {rangePct,lo,hi,visibleStrikes:rows.length,totalStrikes:s.rows.length,dexVisibleStrikes:dexRows.length,profile,mapping,dex:{potentialRangePct:5,label:'DEX BTC '+name+' ±5%',spot:s.spot,mapping,rows:dexRows.map(r=>({strike:r.strike,call:r.callDex,put:r.putDex,net:r.netDex}))}};
}
