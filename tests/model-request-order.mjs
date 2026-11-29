import assert from 'node:assert/strict';
import {EventEmitter} from 'node:events';
import {setImmediate as tick} from 'node:timers/promises';
import {createModelRequestQueue,isModelRequest} from '../server-plugin/model-requests.cjs';
import {requestWithConnectionProfile} from '../src/adapters/connection-profile.js';
import {generateUtility} from '../src/vendor/100log/core.js';

const started = [];
const attach = createModelRequestQueue();
function worker(user) {
    const events = new EventEmitter();
    const forward = attach(events,user);
    function submit(id) {
        const request = {};
        const sent = forward({request:()=>request,continue:async()=>{started.push(id);}},()=>true);
        return {sent,finish:()=>events.emit('requestfinished',request),fail:()=>events.emit('requestfailed',request)};
    }
    return {submit,close:()=>events.emit('close')};
}
const a=worker('user'), b=worker('user'), c=worker('other');
const stream=a.submit('reply'), cancelled=b.submit('cancelled'), review=b.submit('review'), other=c.submit('other');
await Promise.all([stream.sent,other.sent]);
cancelled.fail();
await cancelled.sent;
assert.deepEqual(started,['reply','other']);
stream.finish();
await review.sent;
assert.deepEqual(started,['reply','other','review']);
const next=a.submit('next');
b.close();
await next.sent;
assert.equal(started.at(-1),'next');
next.finish(); other.finish();
for(const path of ['/api/backends/chat-completions/generate','/api/vector/query','/api/plugins/scene-reader-jev/100log/connections/jev'])assert.ok(isModelRequest(path));
assert.equal(isModelRequest('/api/chats/save'),false);

const profile={id:'p',mode:'cc',name:'test'};
const calls=[];
let unblock;
const service={getProfile:()=>profile,validateProfile:()=>({}),getSupportedProfiles:()=>[profile],
    async sendRequest(_id,messages){
        const text=messages.at(-1).content;
        calls.push(text);
        if(text==='collect')await new Promise(resolve=>{unblock=resolve;});
        return {content:'{"ok":true}'};
    }};
const ctx={ConnectionManagerRequestService:service};
const collection=generateUtility(ctx,'collect','p');
await tick();
const abort=new AbortController();
const stopped=requestWithConnectionProfile(service,'p','',{}, {signal:abort.signal});
const verdict=requestWithConnectionProfile(service,'p','',{}, {testing:true});
abort.abort();
await assert.rejects(stopped);
assert.deepEqual(calls,['collect']);
unblock();
await Promise.all([collection,verdict]);
assert.deepEqual(calls,['collect','Return exactly {"ok":true}.']);
console.log('Scene and backlog share request order, including cancellation, streaming and separate users.');
