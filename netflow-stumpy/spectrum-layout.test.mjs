import test from 'node:test';
import assert from 'node:assert/strict';
import {spectrumLayout} from './spectrum-layout.mjs';

test('PAM group stays immediately left of SPX/SPY weekly profiles on all screen widths and anchors',()=>{
  for(const width of [180,185,220,260,320,375,599,600,768,900,1440,2400]){
    for(const anchor of [-100,0,width/3,width-100,width+300,null]){
      const g=spectrumLayout(width,anchor,{weekly:true,pam:true});
      const {pam,centers,half}=g;
      assert.ok(pam.left>=Math.floor(width*.34)&&pam.right<=width-8);
      assert.ok(pam.dpStart+pam.dpWidth<=pam.axis-pam.gWidth);
      assert.ok(pam.axis+pam.gWidth<=pam.right);
      assert.ok(pam.right<centers[0]-half-2);
      assert.ok(centers[0]+half+2<centers[1]-half-2);
      assert.ok(centers[1]+half+2<=width);
      assert.ok(half>0);
    }
  }
});
test('each independent mode works and leaves no empty PAM column when switched off',()=>{
  const weekly=spectrumLayout(900,500,{weekly:true,pam:false});
  assert.equal(weekly.pam,null);assert.equal(weekly.centers.length,2);
  const pam=spectrumLayout(900,null,{weekly:false,pam:true});
  assert.equal(pam.centers.length,0);assert.equal(pam.pam.right,892);
  const neither=spectrumLayout(900,500,{weekly:false,pam:false});
  assert.equal(neither.centers.length,0);assert.equal(neither.pam,null);
  assert.equal(spectrumLayout(160,100).pam,null);
});
