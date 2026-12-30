// Shared price-pane layout: PAM immediately to the left of weekly SPX/SPY.
export function spectrumLayout(width,anchor,{weekly=true,pam=true}={}){
  if(!Number.isFinite(width)||width<180)return {mobile:true,half:0,centers:[],pam:null};
  const mobile=width<600,margin=8;
  let half=Math.min(width*(mobile?.16:.15),mobile?46:92);
  const pamWidth=pam?Math.min(163,Math.max(64,Math.floor(width*.27))):0;
  const join=pam&&weekly?8:0;
  let gap=Math.max(10,half*.2);
  if(weekly&&pam){
    half=Math.min(half,(width-2*margin-pamWidth-join-gap)/4);
    gap=Math.max(10,half*.2);
    half=Math.min(half,(width-2*margin-pamWidth-join-gap)/4);
  }
  const weekWidth=weekly?4*half+gap:0,total=weekWidth+pamWidth+join;
  // Anchor the weekly pair as before, reserving the immediately adjacent PAM column.
  const desired=weekly&&Number.isFinite(anchor)?anchor+12-pamWidth-join:width-total-margin;
  const left=Math.max(margin,Math.min(width-total-margin,desired));
  const weekLeft=left+pamWidth+join;
  const centers=weekly?[weekLeft+half,weekLeft+3*half+gap]:[];
  if(!pam)return {mobile,half,centers,pam:null};
  const gutter=4,inner=pamWidth-2*gutter;
  const dpWidth=Math.floor(inner*.37),gWidth=Math.floor((inner-dpWidth-4)/2);
  const dpStart=left+gutter,axis=dpStart+dpWidth+4+gWidth;
  return {mobile,half,centers,pam:{left,right:left+pamWidth,width:pamWidth,dpStart,dpWidth,axis,gWidth}};
}
