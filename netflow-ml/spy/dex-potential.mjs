import {gexPotentialCurve} from './gex-potential.mjs?v=20261204-native4';
import {gexPotentialSegments} from './gex-profile.mjs?v=20261204-spy-scale1';
// Relative visualization of signed Net Delta, not gamma, force or a price forecast.
// U_delta(p) = -sum(netDelta_i * exp(-0.5 * ((p-strike_i)/sigma)^2)).
export function dexPotentialCurve(rows,spot,options){
  const curve=gexPotentialCurve(rows,spot,options);
  return curve?{...curve,method:'gaussian-net-dex',sourceUnit:'USDT'}:null;
}
const curves=new WeakMap();
export function dexPotentialFor(snapshot){
  if(!Array.isArray(snapshot?.rows))return null;
  const cached=curves.get(snapshot.rows);
  if(cached?.spot===snapshot.spot&&cached?.rangePct===(snapshot.potentialRangePct??7))return cached.curve;
  const curve=dexPotentialCurve(snapshot.rows,snapshot.spot,{rangePct:snapshot.potentialRangePct??7});
  curves.set(snapshot.rows,{spot:snapshot.spot,rangePct:snapshot.potentialRangePct??7,curve});return curve;
}
export function drawDexPotential({context:ctx,snapshot,layout,priceToY}){
  const curve=dexPotentialFor(snapshot);
  if(!curve||!snapshot?.mapping||!layout)return;
  const {x,half}=layout;let active=null;
  ctx.save();ctx.lineWidth=2.25;ctx.setLineDash([]);
  for(const segment of gexPotentialSegments(curve.points)){
    const a={x:x+segment.from.value*half,y:priceToY(segment.from.strike*snapshot.mapping.ratio+snapshot.mapping.offset)};
    const b={x:x+segment.to.value*half,y:priceToY(segment.to.strike*snapshot.mapping.ratio+snapshot.mapping.offset)};
    if(![a.x,a.y,b.x,b.y].every(Number.isFinite)){if(active!==null)ctx.stroke();active=null;continue;}
    if(active!==segment.sign){
      if(active!==null)ctx.stroke();
      active=segment.sign;ctx.strokeStyle=active>0?'#41c9ed':active<0?'#ffb454':'#94a3b8';ctx.beginPath();ctx.moveTo(a.x,a.y);
    }
    ctx.lineTo(b.x,b.y);
  }
  if(active!==null)ctx.stroke();ctx.restore();
}
