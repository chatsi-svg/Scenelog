import assert from 'node:assert/strict';
import {translateGoogle} from '../src/vendor/100log/google-translation.js';
let calls=0;
assert.equal(await translateGoogle(''), '');
assert.equal(await translateGoogle('A remembered event.',{headers:{'X-CSRF-Token':'synthetic'},request:async(url,options)=>{
    calls++;assert.equal(url,'/api/translate/google');assert.equal(options.credentials,'same-origin');
    assert.equal(options.headers['X-CSRF-Token'],'synthetic');assert.deepEqual(JSON.parse(options.body),{text:'A remembered event.',lang:'ko'});
    return new Response('기억한 사건');
}}),'기억한 사건');
assert.equal(calls,1);
for(const status of [401,403,404,429,500])await assert.rejects(translateGoogle('Source',{request:async()=>new Response('PRIVATE_RESPONSE',{status})}),error=>!error.message.includes('PRIVATE_RESPONSE'));
await assert.rejects(translateGoogle('Source',{request:async()=>new Response('')}),/비어/);
await assert.rejects(translateGoogle('Source',{request:async()=>{throw new TypeError('PRIVATE_NETWORK');}}),error=>!error.message.includes('PRIVATE_NETWORK'));
const controller=new AbortController();controller.abort();
await assert.rejects(translateGoogle('Source',{signal:controller.signal,request:async(_url,options)=>{options.signal.throwIfAborted();}}),/초과/);
console.log('Google translation passed: host endpoint, CSRF, plain-text response, empty input, HTTP/network errors, cancellation and no response leakage.');
