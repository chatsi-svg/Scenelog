import test from 'node:test';
import assert from 'node:assert/strict';
import {generateUtility} from '../src/vendor/100log/core.js';
import {vertexProfileConnection} from '../src/adapters/vertex-profile.js';
import {createConnectionRuntime} from '../server-plugin/vendor/sillytavern/connection-request.js';

const metadata = mode => ({[mode==='express'?'api_key_vertexai':'vertexai_service_account_json']:[{id:'profile-secret',active:false}],
    api_key_openai:[{id:'main-secret',active:true}]});
function fixture(t,{preset,mode='express',manager=true,api='vertexai',region='global',state=metadata(mode)}={}) {
    const calls=[],reads=[];
    t.mock.method(globalThis,'fetch',async (url,options)=>{
        reads.push({url,options});
        assert.equal(url,'/api/secrets/read');
        assert.equal(options.method,'POST');
        return {ok:true,json:async()=>state};
    });
    const profile={id:'collector',api,model:'profile-model',preset:'Saved preset',
        'secret-id':'profile-secret','api-url':region};
    const ctx={
        extensionSettings:{disabledExtensions:[],connectionManager:{profiles:[profile]}},
        CONNECT_API_MAP:{vertexai:{selected:'openai',source:'vertexai'},openai:{selected:'openai',source:'openai'}},
        getRequestHeaders:()=>({'X-CSRF-Token':'test'}),
        ChatCompletionService:{processRequest:async (...args)=>{calls.push(args);return {content:'{"operations":[]}'};}},
    };
    Object.defineProperty(ctx,'chatCompletionSettings',{get:()=>assert.fail('Must not read main chat settings')});
    if(manager) ctx.getPresetManager=()=>({getCompletionPresetByName:name=>name===profile.preset?preset:undefined});
    ctx.ConnectionManagerRequestService=createConnectionRuntime({
        proxies:[],t:value=>String(value),CONNECT_API_MAP:ctx.CONNECT_API_MAP,SillyTavern:{getContext:()=>ctx},
    }).ConnectionManagerRequestService;
    return {ctx,profile,calls,reads,run:signal=>generateUtility(ctx,'Collect memories.','collector',2200,signal)};
}

test('missing preset authenticates with the exact inactive key saved in the profile',async t=>{
    const f=fixture(t);
    assert.equal(await f.run(),'{"operations":[]}');
    assert.equal(f.calls.length,1);
    const [payload,options]=f.calls[0];
    assert.equal(payload.vertexai_auth_mode,'express');
    assert.equal(payload.vertexai_express_project_id,'');
    assert.equal(payload.vertexai_region,'global');
    assert.equal(payload.model,'profile-model');
    assert.equal(payload.secret_id,'profile-secret');
    assert.equal(payload.max_tokens,2200);
    assert.equal(payload.stream,false);
    assert.deepEqual(payload.messages,[{role:'user',content:'Collect memories.'}]);
    assert.equal(options.presetName,undefined);
    assert.equal(payload.temperature,undefined);
    assert.equal(f.profile.preset,'Saved preset');
    assert.equal(f.reads.length,1);
});

test('selected service account determines full authentication even if preset says express',async t=>{
    const f=fixture(t,{mode:'full',preset:{vertexai_auth_mode:'express',vertexai_express_project_id:'wrong-project'}});
    await f.run();
    assert.equal(f.calls[0][0].vertexai_auth_mode,'full');
    assert.equal(f.calls[0][0].vertexai_express_project_id,'');
    assert.equal(f.calls[0][0].secret_id,'profile-secret');
});

test('only the linked preset supplies optional region/project; no generation preset is applied',async t=>{
    const f=fixture(t,{preset:{vertexai_auth_mode:'full',vertexai_region:'europe-west4',vertexai_express_project_id:'profile-project',temperature:0.9},region:''});
    await f.run();
    const [payload,options]=f.calls[0];
    assert.equal(payload.vertexai_auth_mode,'express');
    assert.equal(payload.vertexai_region,'europe-west4');
    assert.equal(payload.vertexai_express_project_id,'profile-project');
    assert.equal(payload.temperature,undefined);
    assert.equal(options.presetName,undefined);
});

test('preset absence and missing manager do not block either credential type',async t=>{
    const f=fixture(t,{mode:'full',manager:false,region:''});
    await f.run();
    delete f.profile.preset;
    await f.run();
    assert.equal(f.calls.length,2);
    for(const [payload] of f.calls){
        assert.equal(payload.vertexai_auth_mode,'full');
        assert.equal(payload.vertexai_region,'us-central1');
    }
});

test('loaded key metadata avoids a network read and the module manager can resolve the linked preset',async t=>{
    const f=fixture(t,{manager:false,region:''});
    const result=await vertexProfileConnection(f.ctx,f.profile,undefined,{
        loadSecrets:async()=>({secret_state:metadata('express')}),
        loadManager:async()=>({getPresetManager:api=>{
            assert.equal(api,'openai');
            return {getCompletionPresetByName:name=>{
                assert.equal(name,'Saved preset');
                return {vertexai_region:'asia-northeast1',vertexai_express_project_id:'linked-project'};
            }};
        }}),
    });
    assert.deepEqual(result,{vertexai_auth_mode:'express',vertexai_region:'asia-northeast1',vertexai_express_project_id:'linked-project'});
    assert.equal(f.reads.length,0);
});

test('missing profile key never falls back to an active key or preset auth mode',async t=>{
    const f=fixture(t,{preset:{vertexai_auth_mode:'express'},state:{api_key_vertexai:[{id:'someone-else',active:true}]}});
    await assert.rejects(f.run(),/저장된 키를 찾지 못/);
    assert.equal(f.calls.length,0);
    delete f.profile['secret-id'];
    await assert.rejects(f.run(),/키가 지정되지/);
    assert.equal(f.calls.length,0);
    assert.equal(f.reads.length,1);
});

test('non-Vertex profiles do not read presets or key metadata',async t=>{
    const f=fixture(t,{api:'openai'});
    f.ctx.getPresetManager=()=>assert.fail('Non-Vertex profile must not read presets');
    await f.run();
    assert.equal(f.calls[0][0].vertexai_auth_mode,undefined);
    assert.equal(f.calls[0][0].vertexai_express_project_id,undefined);
    assert.equal(f.reads.length,0);
});

test('cancellation while reading key metadata never sends a generation request',async t=>{
    const f=fixture(t),controller=new AbortController();
    t.mock.method(globalThis,'fetch',()=>{controller.abort(new Error('collection stopped'));return new Promise(()=>{});});
    await assert.rejects(f.run(controller.signal),/collection stopped/);
    assert.equal(f.calls.length,0);
});

test('metadata HTTP failures preserve the failure and never use a main-chat credential',async t=>{
    const f=fixture(t);
    t.mock.method(globalThis,'fetch',async()=>({ok:false}));
    await assert.rejects(f.run(),/키 정보를 읽지 못/);
    assert.equal(f.calls.length,0);
});
