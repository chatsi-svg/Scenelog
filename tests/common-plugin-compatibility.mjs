import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {mkdtemp,readFile,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {createStorageHttp} from '../server-plugin/runtime/storage/http.js';
import {createJevClient} from '../server-plugin/runtime/adapters/jev-client.js';

// Exercise retained legacy clients against the current real plugin routes.
const require=createRequire(import.meta.url),plugin=require('../server-plugin/index.cjs');
const directory=await mkdtemp(join(tmpdir(),'scenelog-common-')),routes=new Map(),upstream=[];
const priorFetch=globalThis.fetch;
await plugin.init({get:(path,fn)=>routes.set('GET '+path,fn),post:(path,fn)=>routes.set('POST '+path,fn)});
const user={directories:{root:directory,vectors:join(directory,'vectors')}};
async function transport(url,options={}){
    const path=url.replace('/api/plugins/scene-reader-jev','');
    const handler=routes.get((options.method||'GET')+' '+path);assert.ok(handler,path);
    const response={statusCode:200,on(){},off(){},set(){return this;},send(value){this.value=JSON.parse(value);return this;},status(code){this.statusCode=code;return this;},json(value){this.value=value;return this;}};
    await handler({user,body:JSON.parse(options.body||'{}'),get:name=>options.headers?.[name]||''},response);
    return {ok:response.statusCode===200,status:response.statusCode,json:async()=>response.value};
}
const {storagePost}=createStorageHttp({fetch:transport,getRequestHeaders:()=>({}),STORAGE_API_URL:'/api/plugins/scene-reader-jev/storage'});
const body={state:{text:'Synthetic RP scene'},questions:{q:{type:'choice',instructions:'Choose.',criteria:{yes:'Supported',no:'Unsupported'}}}};
const answers={q:{choice:'yes',confidence:1}};
try{
    assert.equal(plugin.info.id,'scene-reader-jev');
    const existing={continuity:{context:{contract:6,current_situation:'A saved scene.',remaining_effects:'An unresolved effect.'}},preferences:{relationshipDirection:'neutral'}};
    await storagePost('key',{key:'synthetic-official'});
    await storagePost('nanogpt/key',{key:'synthetic-nano'});
    await storagePost('settings',{settings:{global:{enabled:true,jevConnection:'nanogpt'}}});
    await storagePost('transaction',{chatKey:'legacy-room',chat:existing,history:[{assistantIndex:1,marker:'preserved'}]});
    const loaded=await storagePost('bootstrap',{chatKey:'legacy-room'});
    assert.deepEqual(loaded.chat,existing);
    assert.equal(loaded.history[0].marker,'preserved');
    assert.equal(loaded.settings.global.jevConnection,'nanogpt');
    assert.ok(loaded.keyStatus.startsWith('저장됨'));
    globalThis.fetch=async(url,options)=>{
        assert.ok(!url.endsWith('/usage'),'no subscription preflight for either client');
        upstream.push({url,model:JSON.parse(options.body).model});
        if(url.startsWith('https://api.typesafe.ai/')){
            assert.equal(options.headers.Authorization,'Bearer synthetic-official');
            return new Response(JSON.stringify({answers}),{status:200,headers:{'content-type':'application/json'}});
        }
        assert.equal(url,'https://api.nano-gpt.com/api/v1/chat/completions');
        assert.equal(options.headers.Authorization,'Bearer synthetic-nano');
        return {ok:true,status:200,json:async()=>({choices:[{message:{content:JSON.stringify({answers})}}]})};
    };
    const settings={jevConnection:'typesafe',jevOfficialModel:'jev-latest',jevNanoModel:'typesafe/jev-1.13'};
    const client=createJevClient({settings,fetch:transport,getSavedKey:()=>'',serverKeyStatus:'저장됨',getRequestHeaders:()=>({}),JEV_API_URL:'/api/plugins/scene-reader-jev/systemone',StaleRunError:class extends Error{}});
    assert.equal((await client.callJev(body)).answers.q.choice,'yes');
    settings.jevConnection='nanogpt';
    assert.equal((await client.callJev(body)).answers.q.choice,'yes');
    assert.deepEqual(upstream.map(x=>x.model),['jev-latest','typesafe/jev-1.13']);
    assert.deepEqual((await storagePost('bootstrap',{chatKey:'legacy-room'})).chat,existing,'new connections preserve old records');
    const manifest=JSON.parse(await readFile(new URL('../downloads/plugin-manifest.json',import.meta.url),'utf8'));
    assert.equal(manifest.name,'scenelog-server-plugin');
    console.log('Common plugin compatibility passed: retained legacy clients, storage protocol, settings, room/history/continuity, both saved Jev keys, TypeSafe/NanoGPT requests and no subscription preflight.');
}finally{globalThis.fetch=priorFetch;await plugin.exit();await rm(directory,{recursive:true,force:true});}
