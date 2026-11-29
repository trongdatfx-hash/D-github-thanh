import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';
import {CHART_SETUP_KEY,readChartSetup,capturePaneHeightRatios,restorePaneHeightRatios,saveReversalSetup} from '../netflow-stumpy/chart-setup-state.mjs';

const memory=()=>{const data=new Map();return {getItem:key=>data.get(key)??null,setItem:(key,value)=>data.set(key,value)};};
function mockChart(heights,factors=heights){
  const panes=heights.map((height,index)=>({height,factor:factors[index],getHeight(){return this.height;},getStretchFactor(){return this.factor;},setStretchFactor(value){this.factor=value;}}));
  return {panes:()=>panes,timeScale:()=>({getVisibleRange:()=>({from:10,to:20})})};
}
function close(actual,expected){actual.forEach((ratio,index)=>assert.ok(Math.abs(ratio-expected[index])<1e-12));}

test('manual Save setup persists the current pane split through reload and TK V2 updates',()=>{
  const storage=memory(),chart=mockChart([500,250,250],[.67,.26,.07]);
  storage.setItem(CHART_SETUP_KEY,JSON.stringify({version:1,controls:{},tkV2:{roundTripBps:4}}));
  const button={},controls={symbol:{value:'SPYUSDT'},composite:{type:'checkbox',checked:false}};
  const source=readFileSync(new URL('../netflow-stumpy/app.mjs',import.meta.url),'utf8');
  const start=source.indexOf('function saveChartSetup(){'),end=source.indexOf('function resetStudies(){',start);
  const context=vm.createContext({chart,$:id=>id==='chart-save'?button:controls[id],SETUP_CONTROL_IDS:Object.keys(controls),SETUP_STORAGE_KEY:CHART_SETUP_KEY,readChartSetup:()=>readChartSetup(storage),capturePaneHeightRatios,localStorage:storage,gexLayer:{saveSetup:()=>({enabled:true,source:'saved-data'})},daoV2Stats:{saveSetup:()=>true},saveSetupTimer:null,clearTimeout(){},setTimeout(){return 1;}});
  vm.runInContext(source.slice(start,end)+'\nsaveChartSetup();',context);
  assert.equal(button.textContent,'\u2713 50/25/25%');
  let saved=readChartSetup(storage);
  assert.deepEqual(saved.paneHeightRatios,[.5,.25,.25]);
  assert.deepEqual(saved.controls,{symbol:'SPYUSDT',composite:false,'gex-spectrum-toggle':true});
  assert.deepEqual(saved.timeRange,{from:10,to:20});assert.equal(saved.gex.source,'saved-data');
  saveReversalSetup({roundTripBps:8},storage);saved=readChartSetup(storage);
  assert.deepEqual(saved.paneHeightRatios,[.5,.25,.25]);
  const reloaded=mockChart([670,260,70]);
  assert.equal(restorePaneHeightRatios(reloaded,saved.paneHeightRatios),true);
  close(reloaded.panes().map(pane=>pane.factor),[.5,.25,.25]);
});
test('pane ratios use the displayed heights and remain independent of viewport size',()=>{
  close(capturePaneHeightRatios(mockChart([600,300,100])),[.6,.3,.1]);
  close(capturePaneHeightRatios(mockChart([300,150,50])),[.6,.3,.1]);
  const chart=mockChart([100,100,100]);
  assert.equal(restorePaneHeightRatios(chart,[60,30,10]),true);
  close(chart.panes().map(pane=>pane.factor),[.6,.3,.1]);
});
test('old or corrupt pane settings leave existing layout intact for the default fallback',()=>{
  for(const ratios of [undefined,null,[],[.5,.5],[.6,.3,0],[.6,-.1,.5],[.6,NaN,.4],[Infinity,.3,.1],['60',30,10],{}]){
    const chart=mockChart([670,260,70],[.67,.26,.07]);
    assert.equal(restorePaneHeightRatios(chart,ratios),false);
    close(chart.panes().map(pane=>pane.factor),[.67,.26,.07]);
  }
});
test('a temporarily hidden chart uses its stretch factors instead of saving zero heights',()=>{
  close(capturePaneHeightRatios(mockChart([0,0,0],[.6,.3,.1])),[.6,.3,.1]);
  assert.equal(capturePaneHeightRatios(mockChart([0,0,0],[0,0,0])),null);
});

test('saved pane split is reapplied after automatic fullscreen finishes sizing',()=>{
  const chart=mockChart([500,250,250]),frames=[];
  const source=readFileSync(new URL('../netflow-stumpy/app.mjs',import.meta.url),'utf8');
  const start=source.indexOf('function restoreSavedPaneLayout(){'),end=source.indexOf('function resetStudies(){',start);
  const context=vm.createContext({chart,readChartSetup:()=>({paneHeightRatios:[.5,.3,.2]}),restorePaneHeightRatios,requestAnimationFrame:callback=>frames.push(callback),scheduleH1H4Strip(){},scheduleH1Status(){},positionFixedPaneReadouts(){}});
  vm.runInContext(source.slice(start,end)+'\nrestoreSavedPaneLayout();',context);
  chart.panes().forEach(pane=>pane.factor=.01);
  while(frames.length)frames.shift()();
  close(chart.panes().map(pane=>pane.factor),[.5,.3,.2]);
  // Later pane drags are no longer overridden by the restoration.
  chart.panes()[0].factor=.6;
  assert.equal(frames.length,0);assert.equal(chart.panes()[0].factor,.6);
});
