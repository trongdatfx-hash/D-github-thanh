import {gexPotentialCurve} from './gex-potential.mjs?v=20261204-native4';
export const BTC_EXPOSURE_RANGE_PCT=5;
// Keep the collected chain intact. Both histogram and smoothed line use this window.
export function btcExposureView(s){
 const rangePct=BTC_EXPOSURE_RANGE_PCT,lo=s.spot*(1-rangePct/100),hi=s.spot*(1+rangePct/100);
 const rows=s.rows.filter(r=>r.strike>=lo&&r.strike<=hi);
 const peak=Math.max(1e-30,...rows.flatMap(r=>[r.call,-r.put]));
 const mapping={ratio:1,offset:0},name=s.group==='eow'?'EOW':'5DTE';
 const profile={label:'GEX BTC '+name+' ±5%',view:'call-put',relativeToViewport:true,zeroGamma:null,bins:rows.map(r=>({strike:r.strike,force:Math.abs(r.net)/peak*10,sign:Math.sign(r.net),callForce:r.call/peak*10,putForce:-r.put/peak*10})),potential:gexPotentialCurve(rows,s.spot,{rangePct})};
 return {rangePct,lo,hi,visibleStrikes:rows.length,totalStrikes:s.rows.length,profile,mapping,dex:{potentialRangePct:rangePct,label:'DEX BTC '+name+' ±5%',spot:s.spot,mapping,rows:rows.map(r=>({strike:r.strike,call:r.callDex,put:r.putDex,net:r.netDex}))}};
}
