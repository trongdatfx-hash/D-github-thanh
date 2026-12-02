import test from 'node:test';
import assert from 'node:assert/strict';
import {recordApiResponse,apiUsageText} from './gex-api-usage.mjs';
const now=Date.parse('2026-12-02T15:00:00Z');
const response=(remaining,ok=true)=>({ok,headers:new Headers({'X-RateLimit-Limit-Day':'50','X-RateLimit-Remaining-Day':String(remaining)})});
test('Read the account quota from existing exposure responses, not a separate request',()=>{
 const first=recordApiResponse(null,response(35),now),second=recordApiResponse(first,response(34),now);
 assert.equal(second.requests,2);assert.equal(second.answered,2);assert.equal(second.provider.used,16);
 const text=apiUsageText(second,null,now);assert.match(text.text,/16\/50/);assert.match(text.text,/34/);assert.match(text.detail,/07:00/);
});
test('Server/browser observations share one account total; parallel responses cannot double count it',()=>{
 const server=recordApiResponse(null,response(20),now),browser=recordApiResponse(null,response(18),now);
 assert.match(apiUsageText(server,browser,now).text,/32\/50/);
 assert.equal(recordApiResponse(browser,response(19),now).provider.used,32);
});
test('Absent headers produces an explicitly partial count; errors do not count against daily quota',()=>{
 let u=recordApiResponse(null,{ok:true},now);u=recordApiResponse(u,{ok:false},now);u=recordApiResponse(u,null,now);
 assert.equal(u.answered,1);assert.equal(u.failed,2);assert.equal(u.requests,3);assert.equal(u.provider,null);
 assert.match(apiUsageText(u,null,now).detail,/chưa phải tổng/);
});
test('Reset is midnight UTC / 07:00 Vietnam, even when saved data still has yesterday quota',()=>{
 const next=Date.parse('2026-12-03T00:00:00Z'),old=recordApiResponse(null,response(5),next-1);
 assert.match(apiUsageText(old,null,next).text,/chưa có số liệu/);
 const fresh=recordApiResponse(old,response(49),next);assert.equal(fresh.answered,1);assert.equal(fresh.provider.used,1);
});
test('Malformed headers cannot invent usage',()=>{
 const u=recordApiResponse(null,response(55),now);assert.equal(u.provider,null);assert.doesNotMatch(apiUsageText(u,null,now).text,/\/50/);
});
