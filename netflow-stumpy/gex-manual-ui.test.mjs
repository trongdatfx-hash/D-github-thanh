import test from 'node:test';
import assert from 'node:assert/strict';
import {mountTradyticsGex} from './gex-tradytics-ui.mjs';
test('GEX settings have no credential input or dispatch listener and retain reload plus manual workflow link',async()=>{
 const original={document:globalThis.document,localStorage:globalThis.localStorage,fetch:globalThis.fetch,addEventListener:globalThis.addEventListener};
 const nodes=new Map(),created=[],listeners=[];let calls=0,html='';
 globalThis.document={hidden:true,createElement:tag=>{
  created.push(tag);
  return {append(){},querySelector:selector=>nodes.get(selector.slice(1)),set innerHTML(value){html=value;for(const m of value.matchAll(/id="([^"]+)"/g))nodes.set(m[1],{});}};
 },getElementById:id=>nodes.get(id)};
 globalThis.localStorage={getItem:()=>null,setItem(){}};
 globalThis.addEventListener=(...args)=>listeners.push(args);
 globalThis.fetch=async()=>{calls++;throw Error('Unexpected request');};
 try{
  const layer=mountTradyticsGex({panel:{prepend(){}},show(){},onChange(){},onDisplayChange(){}});
  assert.equal(created.includes('input'),false);
  assert.equal(listeners.some(([name])=>name==='dvp:sl-break'),false);
  assert.equal(nodes.has('gex-manual-api'),false);
  assert.equal(nodes.has('gex-manual-workflow'),true);
  assert.match(html,/actions\/workflows\/tradytics-gex.yml/);
  assert.match(html,/target="_blank" rel="noopener noreferrer"/);
  assert.equal(typeof nodes.get('gex-tradytics-refresh').onclick,'function');
  layer.update({refresh:false});assert.equal(calls,0);
 }finally{Object.assign(globalThis,original);}
});
