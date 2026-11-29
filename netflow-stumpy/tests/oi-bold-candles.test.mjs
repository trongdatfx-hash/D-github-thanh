import test from 'node:test';
import assert from 'node:assert/strict';
import {OiBoldCandles,oiBodyWidth,oiBodyContrast} from '../oi-bold-candles.mjs';
test('width emphasizes OI candles while tapering at tight zoom',()=>{
  for(const spacing of [2,3,6,10,30]){assert.ok(oiBodyWidth(spacing)>spacing*.65);assert.ok(oiBodyWidth(spacing)<=spacing*.94);if(spacing>=6)assert.ok(Math.abs(oiBodyWidth(spacing)-spacing*.9)<1e-9);}
  assert.equal(oiBodyWidth(1),0);assert.equal(oiBodyWidth(NaN),0);
});
test('body uses original OHLC and state palette, with no wick or autoscale changes',()=>{
  const primitive=new OiBoldCandles(),drawn=[];let requests=0;
  primitive.attached({chart:{timeScale:()=>({options:()=>({barSpacing:10}),timeToCoordinate:()=>20})},series:{priceToCoordinate:p=>100-p},requestUpdate:()=>requests++});
  primitive.setData([{time:1,open:40,close:60,color:'#123456'}]);
  const context={save(){},restore(){},strokeRect(){},fillRect(...rect){drawn.push({rect,color:this.fillStyle});}};
  primitive.draw({useBitmapCoordinateSpace:fn=>fn({context,horizontalPixelRatio:2,verticalPixelRatio:2,bitmapSize:{width:200,height:200}})});
  assert.equal(requests,1);assert.equal(drawn.length,1);assert.equal(drawn[0].color,oiBodyContrast('#123456').body);assert.equal(drawn[0].rect[1],80);assert.equal(drawn[0].rect[3],40);
  primitive.setData([]);primitive.draw({useBitmapCoordinateSpace(){throw Error('disabled must not paint');}});
  primitive.detached();assert.equal(primitive.series,null);
});
test('downward OI expansion uses vivid purple and a visible white outline',()=>{
  const primitive=new OiBoldCandles(),fills=[];let borders=0;
  primitive.attached({chart:{timeScale:()=>({options:()=>({barSpacing:10}),timeToCoordinate:()=>20})},series:{priceToCoordinate:p=>100-p},requestUpdate(){}});
  primitive.setData([{time:1,open:60,close:40,color:'#18d6a3',oiKind:'down-oi-increase'}]);
  const context={save(){},restore(){},fillRect(){fills.push(this.fillStyle);},strokeRect(){borders++;}};
  primitive.draw({useBitmapCoordinateSpace:fn=>fn({context,horizontalPixelRatio:1,verticalPixelRatio:1,bitmapSize:{width:200,height:200}})});
  assert.deepEqual(fills,['#9333ea']);assert.equal(borders,1);
  assert.equal(oiBodyContrast('#18d6a3','same-sign').border,'#fff3bf');
});
test('white borders mark increasing OI; amber borders mark decreasing OI on both sides',()=>{
  assert.deepEqual(oiBodyContrast('#ff4d70','up-oi-increase'),{body:'#1243be',border:'#ffffff'});
  assert.deepEqual(oiBodyContrast('#18d6a3','down-oi-increase'),{body:'#9333ea',border:'#ffffff'});
  assert.deepEqual(oiBodyContrast('#788391','up-oi-decrease'),{body:'#1351ee',border:'#ffb020'});
  assert.deepEqual(oiBodyContrast('#788391','down-oi-decrease'),{body:'#a855f7',border:'#ffb020'});
});
