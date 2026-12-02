import test from 'node:test';
import assert from 'node:assert/strict';
import {mountTradyticsGex} from './gex-tradytics-ui.mjs';
test('Direct update has no token field or GitHub navigation and dispatches exposure from one click',async()=>{
 const originals={document:globalThis.document,localStorage:globalThis.localStorage,fetch:globalThis.fetch,addEventListener:globalThis.addEventListener};
 const nodes=new Map(),created=[],calls=[];let html='';
 globalThis.document={hidden:true,createElement:tag=>{created.push(tag);return {append(){},querySelector:s=>nodes.get(s.slice(1)),set innerHTML(v){html=v;for(const m of v.matchAll(/id="([^"]+)"/g))nodes.set(m[1],{});}};},getElementById:id=>nodes.get(id)};
 globalThis.localStorage={getItem:()=>null,setItem(){}};
 globalThis.addEventListener=()=>{};
 globalThis.fetch=async url=>{calls.push(String(url));if(String(url).includes('tradytics-public-config.json'))return {ok:true,json:async()=>({version:1,apiKey:'test-key-public'})};return {ok:false,status:429};};
 try{
  mountTradyticsGex({panel:{prepend(){}},show(){},onChange(){},onDisplayChange(){}});
  assert.equal(created.includes('input'),false);assert.equal(html.includes('/actions/workflows/'),false);
  const button=nodes.get('gex-direct-refresh');assert.equal(typeof button.onclick,'function');
  await button.onclick();
  assert.equal(calls.filter(url=>url.startsWith('https://tradytics.com/')).length,2);
  assert.match(nodes.get('gex-direct-status').textContent,/429/);assert.match(nodes.get('gex-api-usage').textContent,/2 lỗi/);
  assert.equal(button.disabled,false);
  await button.onclick();assert.equal(calls.filter(url=>url.startsWith('https://tradytics.com/')).length,2);
 }finally{Object.assign(globalThis,originals);}
});
