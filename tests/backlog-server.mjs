import test from 'node:test';
import assert from 'node:assert/strict';
import {checkBacklogServer} from '../src/debug/backlog-server.js';

const root='/api/plugins/scene-reader-jev';
const json=(body,status=200)=>new Response(JSON.stringify(body),{status,headers:{'content-type':'application/json'}});

test('reports server identity and version using three read-only requests, without retaining private fields',async()=>{
    const requests=[];
    const result=await checkBacklogServer({headers:()=>({'X-CSRF-Token':'PRIVATE_TOKEN'}),request:async(url,options)=>{
        requests.push([url,options]);
        if(url.endsWith('/health'))return json({service:'scene-reader-jev'});
        if(url.endsWith('/capabilities'))return json({pluginVersion:'1.1.10',user:'PRIVATE_USER',reason:'PRIVATE_REASON'});
        return json({providers:{nanogpt:{saved:true,key:'PRIVATE_KEY'}}});
    }});
    assert.equal(result.plugin.serviceMatched,true);
    assert.equal(result.runtime.pluginVersion,'1.1.10');
    assert.equal(result.backlog.connectionStatusAvailable,true);
    assert.deepEqual(requests.map(([url,o])=>[url,o.method,o.body]),[
        [root+'/health','GET',undefined],[root+'/turn/capabilities','POST','{}'],[root+'/100log/connections/status','POST','{}']
    ]);
    assert.ok(requests.every(([,o])=>o.credentials==='same-origin'&&o.headers['X-CSRF-Token']==='PRIVATE_TOKEN'));
    assert.doesNotMatch(JSON.stringify(result),/PRIVATE|nanogpt|saved|key|user|reason|api\//);
});

test('distinguishes missing routes, HTML responses and redirected paths without retaining URLs or bodies',async()=>{
    const result=await checkBacklogServer({request:async url=>{
        if(url.endsWith('/health'))return json({service:'scene-reader-jev'});
        return {ok:false,status:404,headers:new Headers({'content-type':'text/html'}),redirected:true,
            url:'https://PRIVATE_HOST/login?key=PRIVATE_KEY',json(){throw Error('Must not parse HTML');}};
    }});
    assert.equal(result.plugin.serviceMatched,true);
    assert.deepEqual(result.runtime,{httpStatus:404,responseType:'html',redirected:true,expectedPath:false});
    assert.equal(result.backlog.httpStatus,404);
    assert.doesNotMatch(JSON.stringify(result),/PRIVATE|login/);
});

test('malformed or unrecognized JSON never supplies a server version or connection availability',async()=>{
    const result=await checkBacklogServer({request:async url=>url.endsWith('/health')
        ?new Response('{',{headers:{'content-type':'application/json'}})
        :json({pluginVersion:'PRIVATE_VERSION',providers:[]})});
    assert.equal(result.plugin.serviceMatched,false);
    assert.equal(result.runtime.pluginVersion,undefined);
    assert.equal(result.backlog.connectionStatusAvailable,false);
    assert.doesNotMatch(JSON.stringify(result),/PRIVATE/);
});

test('transport and body hangs are bounded independently, without retries',async()=>{
    let calls=0;const signals=[];
    const result=await checkBacklogServer({timeoutMs:15,request:async(url,options)=>{
        calls++;signals.push(options.signal);
        if(url.endsWith('/health'))return new Promise(()=>{});
        if(url.endsWith('/capabilities'))return {ok:true,status:200,headers:new Headers({'content-type':'application/json'}),json:()=>new Promise(()=>{})};
        throw Error('PRIVATE_FAILURE');
    }});
    assert.equal(calls,3);
    assert.deepEqual(result,{status:'complete',plugin:{error:'timeout'},runtime:{error:'timeout'},backlog:{error:'request_failed'}});
    assert.ok(signals.slice(0,2).every(signal=>signal.aborted));
});
