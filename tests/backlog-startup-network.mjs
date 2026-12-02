import test from 'node:test';
import assert from 'node:assert/strict';
import {createFileStorage} from '../src/vendor/100log/file-storage.js';
import {classifyDiagnosticError} from '../src/vendor/100log/diagnostics.js';

test('storage body timeout releases startup and a late body cannot publish data',async()=>{
    let resolveBody,signal,calls=0;
    const store=createFileStorage({timeoutMs:15,request:async(_url,options)=>{
        calls++;signal=options.signal;
        return {ok:true,json:()=>new Promise(resolve=>{resolveBody=resolve;})};
    }});
    await assert.rejects(store.init(),{code:'REQUEST_TIMEOUT'});
    assert.equal(signal.aborted,true);
    assert.equal(store.ready,false);
    resolveBody({format:'100LOG',schema:1,revision:'late',data:{enabled:true}});
    await new Promise(resolve=>setImmediate(resolve));
    assert.equal(store.ready,false);
    assert.equal(calls,1,'late reads never start migration writes');
});

test('a transport that ignores abort cannot hold the storage queue indefinitely',async()=>{
    const store=createFileStorage({timeoutMs:15,request:()=>new Promise(()=>{})});
    await assert.rejects(store.init(),{code:'REQUEST_TIMEOUT'});
    await assert.rejects(store.init(),{code:'REQUEST_TIMEOUT'});
});

test('HTTP failures retain only recognized server codes and status',async()=>{
    for(const code of ['BACKLOG_MISSING_CHARACTER','BACKLOG_INVALID_INDEX','ENOSPC','PRIVATE_KEY']){
        const store=createFileStorage({request:async()=>new Response(JSON.stringify({code,error:'PRIVATE_RESPONSE'}),{status:422})});
        await assert.rejects(store.init(),error=>{
            assert.equal(error.storageCode,'read_failed');
            assert.equal(error.status,422);
            assert.equal(error.serverCode,code==='PRIVATE_KEY'?null:code);
            assert.doesNotMatch(JSON.stringify(classifyDiagnosticError(error)),/PRIVATE/);
            return true;
        });
    }
});

test('non-JSON and stalled HTTP error bodies preserve bounded failure behavior',async()=>{
    const nonJson=createFileStorage({request:async()=>new Response('PRIVATE_HTML',{status:404})});
    await assert.rejects(nonJson.init(),error=>error.status===404&&error.storageCode==='read_failed'&&error.serverCode===null);
    const stalled=createFileStorage({timeoutMs:15,request:async()=>({ok:false,status:500,json:()=>new Promise(()=>{})})});
    await assert.rejects(stalled.init(),{code:'REQUEST_TIMEOUT'});
});

test('a failed write retains local changes and the remote document',async()=>{
    const remote={format:'100LOG',schema:1,revision:'original',data:{enabled:false}};
    const store=createFileStorage({request:async url=>String(url).endsWith('/write')
        ?new Response(JSON.stringify({code:'BACKLOG_CONFLICT'}),{status:409})
        :new Response(JSON.stringify(remote))});
    await store.init();store.value.enabled=true;
    await assert.rejects(store.save(),error=>error.storageCode==='conflict'&&error.serverCode==='BACKLOG_CONFLICT');
    assert.equal(store.dirty,true);assert.equal(store.value.enabled,true);assert.equal(remote.data.enabled,false);
});

test('settings HTML body timeout stops main before creating a partial screen',async()=>{
    let remote=null,screenSignal,created=0;
    const ctx={extensionSettings:{},getRequestHeaders:()=>({}),accountStorage:{getItem:()=>null},chat:[],chatId:'test',eventTypes:{},eventSource:{on(){}}};
    globalThis.SillyTavern={getContext:()=>ctx};
    globalThis.document={getElementById:()=>null,createElement(){created++;throw Error('Unexpected screen creation');}};
    globalThis.dispatchEvent=()=>{};
    globalThis.fetch=async(url,options)=>{
        if(String(url).includes('settings.html')){screenSignal=options.signal;return {ok:true,status:200,text:()=>new Promise(()=>{})};}
        if(String(url).endsWith('/store/read'))return new Response(JSON.stringify(remote));
        if(String(url).endsWith('/store/write')){remote=JSON.parse(options.body).document;return new Response('{}');}
        return new Response(JSON.stringify({providers:{typesafe:{saved:false},nanogpt:{shared:false}}}));
    };
    const originalSetTimeout=globalThis.setTimeout;
    globalThis.setTimeout=(fn,ms,...args)=>originalSetTimeout(fn,ms===30000?15:ms,...args);
    try {
        const engine=await import('../src/vendor/100log/index.js');
        const stages=[];
        await assert.rejects(engine.main(()=>({}),undefined,stage=>stages.push(stage)),{code:'REQUEST_TIMEOUT'});
        assert.deepEqual(stages,['storage','screen']);
        assert.equal(screenSignal.aborted,true);
        assert.equal(created,0);
        assert.equal(typeof globalThis.SceneLogHundredlogDiagnostics.report,'function');
    } finally {globalThis.setTimeout=originalSetTimeout;}
});
