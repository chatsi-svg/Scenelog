import {createGenerationLifecycle} from '../src/lifecycle/generation.js';
import test from 'node:test';
import assert from 'node:assert/strict';
import {createInjectionWriter} from '../src/injection/writer.js';
import {createHub} from '../src/hub/orchestrator.js';
import {createJobScope,StaleRunError} from '../src/lifecycle/jobs.js';

function writerFixture(){
    const context={mainApi:'openai',chat:[],extensionPrompts:{}};
    const record={preferences:{},lastJudgment:{payload:'SCENE\nPERSON\nEMOTIONS',characterDelivery:{version:1,text:'PERSON\nEMOTIONS',scenePayload:'SCENE'},sourceKey:'source',worldId:'world',worldPayload:'WORLD',statePayload:'EMOTIONS'}};
    const deps={injectionWrite:Promise.resolve(),settings:{enabled:true},characterStore:{},document:{getElementById:()=>null},
        getContext:()=>context,record:()=>record,stateChatKey:()=> 'room',selectedWorld:()=>({id:'world',prompt:'WORLD'}),sourceRevisionKey:()=> 'source',
        INJECT_KEY:'scene',WORLD_INJECT_KEY:'world',STATE_CAPTURE_KEY:'capture',IN_CHAT:1,SYSTEM_ROLE:0,STATE_COLLECTOR_MODE:'profile-output',
        stateRoster:()=>[{id:'person'}],mainOutputStatePrompt:()=>'',isStreamingEnabled:()=>false,macroAvailable:false,
        activeGenerationCycle:{mode:'rp'},activeInjectionPayload:'',activeMacroPayload:'',activeWorldMacroPayload:'',
        setExtensionPrompt:async(key,value)=>{context.extensionPrompts[key]=value;},hub:{report(){}}};
    return {deps,record,writer:createInjectionWriter(deps)};
}

test('repeated memory composition preserves the scene, person, emotions and collection roster',async()=>{
    const {writer,deps,record}=writerFixture();
    const original=structuredClone(record.lastJudgment);
    await writer.applyStoredInjection();
    for(const backlogText of ['MEMORY_ONE','MEMORY_TWO','MEMORY_TWO','']){
        await writer.applyStoredInjection({backlogText});
        for(const text of ['SCENE','PERSON','EMOTIONS'])assert.ok(deps.activeInjectionPayload.includes(text),text+' was dropped');
        assert.equal(deps.activeGenerationCycle.stateRoster.length,1);
        assert.equal(deps.activeGenerationCycle.injection.statePayload,'EMOTIONS');
        assert.equal(deps.activeInjectionPayload.includes('MEMORY_ONE'),backlogText==='MEMORY_ONE');
        assert.equal(deps.activeInjectionPayload.split('MEMORY_TWO').length-1,backlogText==='MEMORY_TWO'?1:0);
        assert.deepEqual(record.lastJudgment,original,'composition never mutates the stored judgment');
    }
});

test('memory composition cannot revive a replaced or invalidated judgment',async()=>{
    const {writer,deps,record}=writerFixture();
    await writer.applyStoredInjection();await writer.applyStoredInjection({backlogText:'MEMORY'});
    record.lastJudgment={...record.lastJudgment,payload:'NEW_SCENE'};
    await writer.applyStoredInjection({backlogText:'MEMORY'});
    assert.ok(!deps.activeInjectionPayload.includes('NEW_SCENE'));
    assert.equal(deps.activeGenerationCycle.stateRoster.length,0);
    record.lastJudgment=null;
    await writer.applyStoredInjection({backlogText:'MEMORY'});
    assert.equal(deps.activeGenerationCycle.stateRoster.length,0);
});

test('an interceptor refresh cannot rejoin a completed preparation rejected by its source check',async()=>{
    const jobs=createJobScope(()=> 'room'),hub=createHub({jobs,getIdentity:()=> 'room',StaleRunError});
    let calls=0;
    const request={type:'normal',sourceKey:'before'};
    await hub.ensurePrepared({key:'initial-source',trigger:'after_commands',request},async()=>{calls++;request.sourceKey='after';});
    // The stored request was updated after preparation, as in the real lifecycle.
    // The source has since reverted: the interceptor rejects it and requests a refresh.
    assert.notEqual(request.sourceKey,'before');
    await hub.ensurePrepared({key:'initial-source',trigger:'interceptor',request:{type:'normal',sourceKey:'before'}},async()=>{calls++;});
    assert.equal(calls,2,'a completed, rejected preparation must not suppress automatic judgment');
});

test('the same preparation still shares in-flight work instead of duplicating model calls',async()=>{
    const jobs=createJobScope(()=> 'room'),hub=createHub({jobs,getIdentity:()=> 'room',StaleRunError});
    let calls=0,release;
    const gate=new Promise(resolve=>{release=resolve;});
    const task=async()=>{calls++;await gate;};
    const primary=hub.ensurePrepared({key:'pending',trigger:'after_commands'},task);
    const interceptor=hub.ensurePrepared({key:'pending',trigger:'interceptor'},task);
    release();await Promise.all([primary,interceptor]);assert.equal(calls,1);
});
import {createPromptObserver} from '../src/injection/receipt.js';

function receiptFixture(extra={}){
    const expected={payload:'SCENE',judgmentPayload:'SCENE',sceneRequired:true,worldPayload:'WORLD',characterPayload:'PERSON',statePayload:'EMOTIONS',backlogPayload:'MEMORY',...extra};
    const updates=[],statuses=[],reports=[];
    const observer=createPromptObserver({getExpected:()=>expected,getNames:()=>({}),getCycleId:()=> 'cycle',report:(...event)=>reports.push(event),updateActivity:(text,flags)=>updates.push({text,...flags}),updateStatus:text=>statuses.push(text)});
    observer.start('normal');return {observer,updates,statuses,reports,expected};
}

test('one completion requires both scene data and the collected memory, in assembly and request',()=>{
    const {observer,updates,reports}=receiptFixture();
    const full='SCENE WORLD PERSON EMOTIONS MEMORY';
    const receipt=observer.inspectPrepared(full);
    assert.equal(receipt.backlog,'confirmed');assert.equal(updates.at(-1).done,true);
    assert.match(updates.at(-1).text,/조립 완료/);
    observer.verifyRequest(full);
    assert.equal(updates.at(-1).done,true);assert.match(updates.at(-1).text,/전송 요청/);
    assert.equal(reports.filter(e=>e[1]==='PROMPT_OBSERVED').length,2);
    observer.inspectPrepared('');
    assert.match(updates.at(-1).text,/전송 요청/,'assembly cannot downgrade request evidence');
});

test('missing memory or scene data cannot report completion',()=>{
    for(const [text,reason] of [['SCENE WORLD PERSON EMOTIONS','백로그'],['SCENE WORLD MEMORY','씬판독기']]){
        const {observer,updates}=receiptFixture();
        observer.inspectPrepared(text);assert.notEqual(updates.at(-1).done,true);assert.match(updates.at(-1).text,new RegExp(reason));
        observer.verifyRequest(text);assert.equal(updates.at(-1).error,true);assert.notEqual(updates.at(-1).done,true);
    }
});

test('memory off or empty is not required and missing judgment is not disguised by world or memory',()=>{
    const empty=receiptFixture({backlogPayload:''});
    empty.observer.verifyRequest('SCENE WORLD PERSON EMOTIONS');assert.equal(empty.updates.at(-1).done,true);
    const missing=receiptFixture({payload:'MEMORY',judgmentPayload:null,characterPayload:'',statePayload:''});
    missing.observer.verifyRequest('WORLD MEMORY');assert.equal(missing.updates.at(-1).error,true);assert.notEqual(missing.updates.at(-1).done,true);
});

test('intentional prompt suppression does not require disabled scene or memory blocks',()=>{
    const {observer,updates}=receiptFixture({sceneSuppressed:true});
    const receipt=observer.verifyRequest('WORLD');
    assert.equal(receipt.scene,'not_expected');assert.equal(receipt.backlog,'not_expected');assert.equal(updates.at(-1).done,true);
});

test('a late backlog result cannot restore any injection after the extension was disabled',async()=>{
    const {writer,deps}=writerFixture();
    await writer.applyStoredInjection();
    deps.settings.enabled=false;
    await writer.applyStoredInjection({backlogText:'LATE_MEMORY'});
    assert.equal(deps.activeInjectionPayload,'');
    assert.equal(deps.activeGenerationCycle.injection.backlogPayload,'');
    assert.equal(deps.activeGenerationCycle.stateRoster.length,0);
});

test('disabled generation does not inspect conversation, source records or start preparation',async()=>{
    const forbidden=()=>assert.fail('Disabled generation must not prepare or search');
    const lifecycle=createGenerationLifecycle({settings:{enabled:false},stateChatKey:()=> 'room',hub:{report:forbidden,pendingRequest:forbidden},recentContext:forbidden,sourceRevisionKey:forbidden,record:forbidden});
    await lifecycle.onBeforeGeneration('normal',{},false);
    await lifecycle.prepareFallback('normal');
});
