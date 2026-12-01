import test from 'node:test';
import assert from 'node:assert/strict';
import {mountTradyticsGex} from './gex-tradytics-ui.mjs';
test('Manual button requests an API collection; reload button stays a separate action',async()=>{
 const original={document:globalThis.document,localStorage:globalThis.localStorage,fetch:globalThis.fetch,addEventListener:globalThis.addEventListener};
 const nodes=new Map(),inputs=[];let requests=[];
 globalThis.document={hidden:true,createElement:tag=>{
  const node={append(){},querySelector:selector=>nodes.get(selector.slice(1)),focus(){this.focused=true;},set innerHTML(html){for(const m of html.matchAll(/id="([^"]+)"/g))nodes.set(m[1],{});}};
  if(tag==='input')inputs.push(node);return node;
 },getElementById:id=>nodes.get(id)};
 globalThis.localStorage={getItem:()=>null,setItem(){}};
 globalThis.addEventListener=()=>{};
 globalThis.fetch=async(url,options)=>{requests.push({url,options});return {ok:false,status:403};};
 try{
  mountTradyticsGex({panel:{prepend(){}},show(){},onChange(){},onDisplayChange(){}});
  const button=nodes.get('gex-manual-api'),status=nodes.get('gex-manual-api-status');
  assert.equal(typeof button.onclick,'function');assert.equal(typeof nodes.get('gex-tradytics-refresh').onclick,'function');
  await button.onclick();assert.equal(requests.length,0);assert.match(status.textContent,/Nhập token GitHub/);assert.equal(inputs[0].focused,true);
  inputs[0].value='test-only';
  await button.onclick();assert.equal(requests.length,1);assert.match(requests[0].url,/dispatches$/);
  assert.equal(JSON.parse(requests[0].options.body).inputs.reason,'manual');
  assert.match(status.textContent,/HTTP 403/);assert.equal(button.disabled,false);
 }finally{Object.assign(globalThis,original);}
});
