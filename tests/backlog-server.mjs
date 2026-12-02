import test from 'node:test';
import assert from 'node:assert/strict';
import {checkBacklogServer,interpretServerChecks} from '../src/debug/backlog-server.js';
import {createFileStorage} from '../src/vendor/100log/file-storage.js';
const root='/api/plugins/scene-reader-jev';
const json=(body,status=200,headers={})=>new Response(JSON.stringify(body),{status,headers:{'content-type':'application/json',...headers}});
const options={createIsolated:()=>null};
function reply(url){
    const path=new URL(url,'https://test.invalid').pathname;
    if(path.endsWith('/health'))return json({service:'scene-reader-jev'});
    if(path.endsWith('/turn/capabilities'))return json({pluginVersion:'1.1.11',user:'PRIVATE_USER'});
    return json({providers:{nanogpt:{saved:true,key:'PRIVATE_KEY'}}});
}
test('bounded diagnostics use only status routes and OPTIONS, never retry memory reads or writes',async()=>{
    const requests=[];
    const result=await checkBacklogServer({...options,headers:()=>({'X-CSRF-Token':'PRIVATE_TOKEN'}),request:async(url,o)=>{requests.push([new URL(url,'https://test.invalid').pathname,o]);return reply(url);}});
    assert.equal(result.plugin.serviceMatched,true);assert.equal(result.runtime.pluginVersion,'1.1.11');assert.equal(result.backlog.connectionStatusAvailable,true);
    assert.deepEqual(requests.map(([url,o])=>[url,o.method,o.body]),[
        [root+'/turn/capabilities','POST','{}'],[root+'/100log/connections/status','POST','{}'],[root+'/100log/store/read','OPTIONS',undefined],
        [root+'/storage/v2/capabilities','POST','{}'],[root+'/health','GET',undefined]
    ]);
    assert.ok(requests.every(([,o])=>o.credentials==='same-origin'&&o.cache==='no-store'));
    assert.doesNotMatch(JSON.stringify(result),/PRIVATE|nanogpt|saved|api\//);
});
test('page wrapper failures are compared against an isolated transport and the frame is always closed',async()=>{
    let closed=0;
    const result=await checkBacklogServer({request:async()=>new Response('<pre>Cannot POST /api/plugins/scene-reader-jev/turn/capabilities</pre>',{status:404,headers:{'content-type':'text/html'}}),createIsolated:()=>({request:async url=>reply(url),close:()=>closed++})});
    assert.equal(closed,1);assert.equal(result.runtime.bodyKind,'route_not_found');
    assert.ok(result.assessment.findings.includes('runtime:page_transport_differs'));
    assert.equal(result.assessment.rootCause,'not_confirmed');
});
test('original failing storage response retains metadata without URL, body, cookies, key or server banners',async()=>{
    const store=createFileStorage({request:async()=>new Response('<html>PRIVATE_BODY</html>',{status:404,headers:{'content-type':'text/html','server':'PRIVATE_HOST','set-cookie':'PRIVATE_COOKIE','x-scenelog-plugin':'1.1.11','x-scenelog-build':'a'.repeat(64),'via':'PRIVATE_PROXY'}})});
    await assert.rejects(store.init(),error=>{
        assert.equal(error.storageEvidence.httpStatus,404);assert.equal(error.storageEvidence.pluginVersion,'1.1.11');assert.equal(error.storageEvidence.bodyKind,'html');
        assert.equal(error.storageEvidence.intermediaryHeaders.via,true);assert.doesNotMatch(JSON.stringify(error),/PRIVATE/);return true;
    });
});
test('server report is allowlisted and inconsistent observed statuses are surfaced without attributing blame',async()=>{
    const result=await checkBacklogServer({...options,request:async url=>url.includes('/health')?json({service:'scene-reader-jev',diagnostics:{schema:1,loadedVersion:'1.1.11',diskVersion:'1.1.11',diskMatchesLoaded:false,releaseMatchesLoaded:false,duplicateCandidates:1,routes:{runtime:true},observed:{runtime:{reached:true,finished:true,httpStatus:200}},user:'PRIVATE_USER',files:{'PRIVATE_PATH':{present:true}}}}):new Response('PRIVATE_HTML',{status:404})});
    assert.ok(result.assessment.findings.includes('runtime:server_client_status_differs'));
    assert.ok(result.assessment.findings.includes('loaded_code_differs_from_disk'));
    assert.ok(result.assessment.findings.includes('critical_files_differ_from_release'));
    assert.doesNotMatch(JSON.stringify(result),/PRIVATE/);
    assert.deepEqual(interpretServerChecks({plugin:{server:{routes:{runtime:false}}}},null).findings,['runtime:server_route_missing']);
});
test('hanging transports and bodies preserve known HTTP evidence and finish within deadlines',async()=>{
    let calls=0;
    const result=await checkBacklogServer({...options,timeoutMs:15,request:async url=>{
        calls++;
        if(url.includes('/health'))throw Error('PRIVATE_FAILURE');
        if(url.includes('/turn/'))return {ok:false,status:404,headers:new Headers({'content-type':'application/json'}),json:()=>new Promise(()=>{})};
        return new Promise(()=>{});
    }});
    assert.equal(calls,5);assert.equal(result.runtime.error,'timeout');assert.equal(result.runtime.httpStatus,404);
    assert.equal(result.backlog.error,'timeout');assert.equal(result.plugin.error,'request_failed');
});
test('oversized and malformed diagnostic responses cannot leak content or stall diagnostics',async()=>{
    const result=await checkBacklogServer({...options,request:async url=>url.includes('/health')?json({service:'scene-reader-jev',pluginVersion:'PRIVATE_VERSION'}):new Response('PRIVATE'.repeat(20000),{status:404})});
    assert.equal(result.runtime.bodyKind,'too_large');assert.doesNotMatch(JSON.stringify(result),/PRIVATE/);
});
