import test from 'node:test';
import assert from 'node:assert/strict';
import {EventEmitter} from 'node:events';
import {setImmediate as tick} from 'node:timers/promises';
import {createServerRequest} from '../server-plugin/server-request.cjs';

test('native model requests retain their server session and order after the browser disconnects', async () => {
    const request=Object.assign(new EventEmitter(),{
        socket:{localAddress:'127.0.0.1',localPort:18737},
        headers:{cookie:'session-user=fixture','x-csrf-token':'fixture-csrf'},
    });
    const calls=[],gates=[];
    const send=async (url,options) => {
        calls.push(url.pathname);
        assert.equal(options.headers.get('Cookie'),'session-user=fixture');
        assert.equal(options.headers.get('X-CSRF-Token'),'fixture-csrf');
        return new Promise(resolve=>gates.push(()=>resolve(Response.json({ok:true}))));
    };
    const first=createServerRequest(request,{owner:'native-user',current:()=>true,send});
    const second=createServerRequest(request,{owner:'native-user',current:()=>true,send});
    const pending=first('/api/backends/chat-completions/generate',{method:'POST',body:'{}'});
    const next=second('/api/plugins/scene-reader-jev/systemone',{method:'POST',body:'{}'});
    await tick();
    request.emit('close');
    assert.deepEqual(calls,['/api/backends/chat-completions/generate']);
    gates[0]();
    assert.equal((await pending).status,200);
    await tick();
    assert.equal(calls.length,2);
    gates[1]();
    assert.equal((await next).status,200);
    await assert.rejects(first('https://example.com/api/backends/chat-completions/generate'),{code:'TURN_REQUEST_NOT_ALLOWED'});
    await assert.rejects(first('/api/secrets/read'),{code:'TURN_REQUEST_NOT_ALLOWED'});
});

test('a queued request checks the current source again before it calls the model', async () => {
    const request={socket:{localAddress:'127.0.0.1',localPort:18737},headers:{}};
    let current=true, release, calls=0;
    const send=async () => {
        calls++;
        return new Promise(resolve=>{release=()=>resolve(Response.json({ok:true}));});
    };
    const api=createServerRequest(request,{owner:'edited-user',current:()=>current,send});
    const first=api('/api/backends/chat-completions/generate');
    const second=api('/api/plugins/scene-reader-jev/systemone');
    const results=Promise.allSettled([first,second]);
    await tick();
    current=false;
    release();
    const finished=await results;
    assert.equal(calls,1);
    assert.ok(finished.every(result=>result.status==='rejected' && result.reason.code==='TURN_SOURCE_CHANGED'));
});
