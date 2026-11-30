import assert from 'node:assert/strict';
import {setImmediate as tick} from 'node:timers/promises';
import {createModelRequestQueue,isModelRequest} from '../server-plugin/model-requests.cjs';
import {requestWithConnectionProfile} from '../src/adapters/connection-profile.js';
import {generateUtility} from '../src/vendor/100log/core.js';

const started = [];
const run = createModelRequestQueue();
const gates = new Map();
function submit(user,id,signal) {
    return run(user, async () => {
        started.push(id);
        await new Promise(resolve => gates.set(id,resolve));
    }, {signal});
}
const controller = new AbortController();
const stream = submit('user','reply');
const cancelled = submit('user','cancelled',controller.signal);
const review = submit('user','review');
const other = submit('other','other');
await tick();
controller.abort(new Error('cancelled'));
await assert.rejects(cancelled,/cancelled/);
assert.deepEqual(started,['reply','other']);
gates.get('reply')();
await stream;
await tick();
assert.deepEqual(started,['reply','other','review']);
const next = submit('user','next');
gates.get('review')();
await review;
await tick();
assert.equal(started.at(-1),'next');
gates.get('next')();
gates.get('other')();
await Promise.all([next,other]);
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
