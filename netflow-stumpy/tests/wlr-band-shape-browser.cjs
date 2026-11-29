const {chromium}=require('playwright');
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const root=path.resolve(__dirname,'../..'),read=p=>JSON.parse(fs.readFileSync(p,'utf8').replace(/^\uFEFF/,''));
(async()=>{
 const browser=await chromium.launch({headless:true,...(process.env.CI?{}:{channel:'msedge'})});
 try{
  const page=await browser.newPage({viewport:{width:1440,height:1000}}),errors=[];
  page.on('pageerror',e=>{errors.push(e.message);console.error('PAGE ERROR:',e.message);});
  await page.addInitScript(()=>{window.WebSocket=class{static CONNECTING=0;static OPEN=1;constructor(){this.readyState=0;}close(){this.readyState=3;}};});
  await page.route('http://wlr.test/**',route=>{
   const pathname=new URL(route.request().url()).pathname;
   if(pathname.endsWith('/data/binance/m15/manifest.json'))return route.fulfill({json:{interval:'15m',months:[],lastTime:Date.now(),updatedAt:new Date().toISOString()}});
   const file=path.resolve(root,pathname==='/'?'index.html':pathname.slice(1));
   if(!file.startsWith(root+path.sep)||!fs.existsSync(file))return route.fulfill({status:404,body:''});
   return route.fulfill({contentType:/\.(mjs|js)$/.test(file)?'text/javascript':file.endsWith('.json')?'application/json':file.endsWith('.css')?'text/css':'text/html',body:fs.readFileSync(file)});
  });
  await page.route('https://fapi.binance.com/**',route=>{
   const u=new URL(route.request().url()),name=u.pathname;
   if(name.endsWith('/exchangeInfo'))return route.fulfill({json:{symbols:read(path.join(root,'netflow-stumpy/symbol-validation.json'))}});
   if(name.endsWith('/time'))return route.fulfill({json:read(path.join(root,'netflow-ml/tests/fixtures/time.json'))});
   if(name.endsWith('/klines')){
    const symbol=u.searchParams.get('symbol');
    const bars=read(path.join(root,`netflow-ml/tests/fixtures/${symbol}.json`));
    return route.fulfill({json:bars.filter(x=>+x[0]>=+u.searchParams.get('startTime')&&+x[0]<=+u.searchParams.get('endTime')).slice(0,+u.searchParams.get('limit'))});
   }
   if(name.endsWith('/depth'))return route.fulfill({json:{lastUpdateId:1,bids:[],asks:[]}});
   if(name.endsWith('/openInterest'))return route.fulfill({json:{symbol:'SPYUSDT',openInterest:'10000',time:Date.now()}});
   return route.fulfill({json:[]});
  });
  await page.goto('http://wlr.test/');
  try{await page.waitForFunction(()=>Number(document.querySelector('#chart').dataset.wlrBandLockedSegments)>5,null,{timeout:45000});}
  catch(e){console.error(await page.evaluate(()=>({url:location.href,status:document.querySelector('#status')?.textContent,chart:document.querySelector('#chart')?.dataset,body:document.body.innerText.slice(-2500)})));throw e;}
  assert.equal(await page.locator('#wlr-band-shape').inputValue(),'segments');
  assert.equal(await page.locator('#spy-adaptive-mode, #spy-adaptive-toggle, #spy-adaptive-wedge-toggle').count(),0);
  assert.equal(await page.locator('#price-chart-style-button, #price-chart-style').count(),0);
  assert.equal(await page.locator('#chart').getAttribute('data-price-chart-style'),'CANDLES');
  await page.waitForFunction(()=>document.querySelector('#chart').dataset.slBreakReplay==='ready',null,{timeout:45000});
  assert.ok(Number(await page.locator('#chart').getAttribute('data-sl-broken-markers'))<=2);
  const palette=await page.evaluate(async()=>{const {oiBodyContrast}=await import('/netflow-stumpy/oi-bold-candles.mjs?v=20261129-oi-border1');return ['up-oi-increase','down-oi-increase','up-oi-decrease','down-oi-decrease'].map(kind=>oiBodyContrast('',kind));});
  assert.deepEqual(palette,[{body:'#1243be',border:'#ffffff'},{body:'#9333ea',border:'#ffffff'},{body:'#1351ee',border:'#ffb020'},{body:'#a855f7',border:'#ffb020'}]);
  assert.equal(await page.locator('#spy-body-divergence-toggle').isChecked(),true);
  assert.equal(await page.locator('#chart').getAttribute('data-spy-body-divergence-source'),'SPY_BODY_FIXED_EWMA');
  await page.waitForFunction(()=>document.querySelector('#h1-score-histogram')?.dataset.selected==='72');
  assert.match(await page.locator('.h1-score-heading').textContent(),/^72 H1/);
  await page.locator('#fullscreen').click();
  await page.locator('#chart-settings > summary').click();
  await page.locator('#wlr-band-shape').selectOption('zigzag');
  assert.equal(await page.locator('#chart').getAttribute('data-wlr-band-shape'),'zigzag');
  await page.locator('#chart-settings > summary').click();
  await page.locator('#spy-body-divergence-mode').click();
  await page.locator('#chart-save').click();
  await page.waitForFunction(()=>document.querySelector('#chart-save').textContent.includes('%'));
  await page.reload();
  await page.waitForFunction(()=>document.querySelector('#chart').dataset.wlrBandShape==='zigzag');
  assert.equal(await page.locator('#wlr-band-shape').inputValue(),'zigzag');
  assert.equal(await page.locator('#spy-body-divergence-toggle').isChecked(),false);
  await page.locator('#spy-body-divergence-mode').click();
  await page.locator('#fullscreen').click();
  await page.locator('#chart-settings > summary').click();
  await page.locator('#wlr-band-shape').selectOption('original');
  assert.equal(await page.locator('#chart').getAttribute('data-wlr-band-locked-segments'),'0');
  await page.locator('#wlr-band-shape').selectOption('segments');
  await page.locator('#price-bands').uncheck();await page.locator('#price-bands').check();
  const divergenceCount=Number(await page.locator('#chart').getAttribute('data-spy-body-divergences'));
  assert.ok(divergenceCount>0);
  await page.locator('#spy-volume-body-toggle').uncheck();
  assert.equal(Number(await page.locator('#chart').getAttribute('data-spy-body-divergences')),divergenceCount);
  await page.locator('#chart-settings > summary').click();
  await page.locator('#fullscreen').click();
  await page.setViewportSize({width:390,height:844});
  await page.screenshot({path:path.join(root,'wlr-band-shape-mobile.png')});
  assert.deepEqual(errors,[]);
  console.log(JSON.stringify({browser:'headless',modes:3,saveReload:true,divergenceToggle:true,bodyHiddenDivergence:true,retiredNN:true,h1Slots:72,hideShow:true,mobile:true,pageErrors:errors}));
 }finally{await browser.close();}
})().catch(e=>{console.error(e);process.exit(1);});
