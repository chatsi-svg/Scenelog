import test from 'node:test';
import assert from 'node:assert/strict';
import {createConflictRecovery} from '../src/storage/conflict-recovery.js';
import {createGenerationLifecycle} from '../src/lifecycle/generation.js';
import {activitySummary} from '../src/debug/activity-summary.js';

const conflict=()=>Object.assign(new Error('synthetic storage conflict'),{code:'STORAGE_CONFLICT',httpStatus:409,storageScope:'storage-test'});
function fixture({changed=false,repeat=false,refreshFails=false}={}){
    const base={chat:{preferences:{},lastJudgment:{payload:'previous'}},history:[]};
    const desired={chatKey:'room',chat:{...base.chat,lastJudgment:{payload:'new'}},history:[]};
    const fresh={chat:changed?{...base.chat,foreign:'server change'}:structuredClone(base.chat),history:[]};
    let calls=0,valid=true,applied=0;
    const routes=[],events=[];
    const post=createConflictRecovery({capture:()=>({session:()=>base}),isCurrent:()=>valid,
        applyFresh:()=>{applied++;},noteDiagnostic:(stage,e)=>events.push({stage,...e}),
        post:async(route,body)=>{
            routes.push(route);
            if(route==='bootstrap'){if(refreshFails)throw new Error('synthetic read failure');return fresh;}
            if(++calls===1||repeat)throw conflict();
            assert.deepEqual(body,desired);return {ok:true};
        }});
    return {post,desired,routes,events,invalidate:()=>{valid=false;},get applied(){return applied;}};
}
test('normal commit performs one request and never reads or hashes a recovery snapshot',async()=>{
    let requests=0,snapshots=0;
    const post=createConflictRecovery({capture:()=>({session:()=>{snapshots++;}}),post:async()=>{requests++;return {ok:true};}});
    await post('transaction',{chatKey:'room'});
    assert.equal(requests,1);assert.equal(snapshots,0);
});
test('revision-only conflict reuses the prepared result with one refresh and one retry',async()=>{
    const f=fixture();await f.post('transaction',f.desired);
    assert.deepEqual(f.routes,['transaction','bootstrap','transaction']);assert.equal(f.applied,0);
    assert.equal(f.events.at(-1).code,'STORAGE_REVISION_RECOVERED');
    assert.equal(f.events.at(-1).storageScope,'storage-test');
});
test('actual changes are not merged or overwritten; latest data is prepared for the next run',async()=>{
    const f=fixture({changed:true});await assert.rejects(f.post('transaction',f.desired),{code:'STORAGE_CONFLICT'});
    assert.deepEqual(f.routes,['transaction','bootstrap']);assert.equal(f.applied,1);
    assert.equal(f.events.at(-1).code,'STORAGE_CONFLICT_CONTENT_CHANGED');
});
test('repeated conflicts are bounded and never perform a second refresh',async()=>{
    const f=fixture({repeat:true});await assert.rejects(f.post('transaction',f.desired),{code:'STORAGE_CONFLICT'});
    assert.deepEqual(f.routes,['transaction','bootstrap','transaction']);assert.equal(f.applied,1);
});
test('a read failure preserves the original storage conflict without retrying inference or writing',async()=>{
    const f=fixture({refreshFails:true});await assert.rejects(f.post('transaction',f.desired),{code:'STORAGE_CONFLICT'});
    assert.deepEqual(f.routes,['transaction','bootstrap']);assert.equal(f.applied,0);
});
test('room/source changes and cancellation during refresh prevent the retry and publication',async()=>{
    for(const kind of ['room','input','abort']){
        const f=fixture(),controller=new AbortController();
        let validations=0;
        await assert.rejects(f.post('transaction',f.desired,{signal:controller.signal,validate:()=>{
            if(++validations===1)return;
            if(kind==='room')f.invalidate();
            if(kind==='abort')controller.abort();
            throw Object.assign(new Error('synthetic stale source'),{code:'STALE_RUN'});
        }}));
        assert.deepEqual(f.routes,['transaction','bootstrap']);assert.equal(f.applied,0);
    }
});
test('other errors and non-session operations never enter recovery',async()=>{
    for(const route of ['settings','key','characters','chat']){
        const f=fixture();await assert.rejects(f.post(route,f.desired));
        // Only transaction writes may opt in even if capture is provided.
        assert.deepEqual(f.routes,[route]);
    }
});
test('safe diagnostics contain no conversation, credentials or requested payload',async()=>{
    const f=fixture();await f.post('transaction',f.desired);
    assert.doesNotMatch(JSON.stringify(f.events),/previous|new|preferences|payload|foreign/);
});

function lifecycleFixture({state='failed',afterWait=false,sourceChanged=false}={}){
    const request={type:'normal',inputKey:'input',contextKey:'context',sourceKey:'source',preparationFailed:!afterWait&&state==='failed'},events=[],calls=[];
    let status=afterWait?'running':state;
    const deps={settings:{enabled:true},stateChatKey:()=> 'room',StaleRunError:class extends Error{},
        hub:{pendingRequest:()=>request,waitPrepared:async()=>{status=state;request.preparationFailed=state==='failed';},snapshot:()=>({state:{status}}),report:(stage,code,detail)=>events.push({stage,code,...detail})},
        currentInputKey:()=> 'input',recentContext:()=>({contextKey:'context'}),sourceRevisionKey:()=>sourceChanged?'changed':'source',record:()=>({}),selectedWorld:()=>null,
        activeGenerationCycle:{injection:{payload:'previous payload'}},clearInjection:async()=>{calls.push('clear');deps.activeGenerationCycle={};},
        applyStoredInjection:async()=>calls.push('apply'),updateStatus:()=>{},updateActivity:()=>{},noteDiagnostic:()=>{}};
    return {lifecycle:createGenerationLifecycle(deps),deps,events,calls,request};
}
test('failed preparation is not reused, even when failure also changed the source snapshot',async()=>{
    for(const sourceChanged of [false,true]){
        const f=lifecycleFixture({sourceChanged});await f.lifecycle.prepareFallback();
        assert.deepEqual(f.calls,['clear']);assert.equal(f.events.at(-1).code,'INTERCEPTOR_PREPARATION_SKIPPED');
        assert.equal(activitySummary(f.events.at(-1)).result,'판독 준비 실패 · 이번 주입 생략');
    }
});
test('a preparation that fails while the interceptor waits is cleared without duplicate execution',async()=>{
    const f=lifecycleFixture({afterWait:true});await f.lifecycle.prepareFallback();
    assert.deepEqual(f.calls,['clear']);assert.equal(f.events.at(-1).code,'INTERCEPTOR_PREPARATION_SKIPPED');
});
test('successful preparation keeps the original slot restoration and reuse path',async()=>{
    const f=lifecycleFixture({state:'prepared'});await f.lifecycle.prepareFallback();
    assert.deepEqual(f.calls,['apply']);assert.equal(f.events.at(-1).code,'INTERCEPTOR_PREPARATION_REUSED');
});
test('an earlier unrelated Hub failure cannot block an explicitly prepared OOC snapshot',async()=>{
    const f=lifecycleFixture({state:'failed'});
    f.request.preparationFailed=false;f.deps.generationMode='ooc_debug';
    f.deps.hub.waitPrepared=async()=>{};
    await f.lifecycle.prepareFallback();
    assert.deepEqual(f.calls,['apply']);assert.equal(f.events.at(-1).code,'INTERCEPTOR_PREPARATION_REUSED');
});
