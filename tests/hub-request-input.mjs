import test from 'node:test';
import assert from 'node:assert/strict';
import {performance} from 'node:perf_hooks';
import {createRequestInput,projectRequestChat} from '../src/context/request-input.js';
import {createContextRuntime} from '../src/context/runtime.js';
import * as messages from '../src/context/messages.js';
import {fixture} from './regression/audit-v012.mjs';
import {installGenerationInterceptor} from '../src/adapters/generation-interceptor.js';

function contextFixture(chat) {
    const context={chat,name1:'User',name2:'Hunter'},record={nonRpOutputIndices:[]};
    let identity='room';
    const input=createRequestInput({getContext:()=>context,getIdentity:()=>identity,getExcluded:()=>record.nonRpOutputIndices});
    const runtime=createContextRuntime({...messages,getContext:()=>context,record:()=>record,settings:{recentTurns:3},MAX_TRANSCRIPT_CHARS:18000,requestInput:input});
    return {input,runtime,record,context,changeRoom:()=>{identity='another';}};
}

test('request text drives RP, OOC, input and context cache keys without changing saved chat',async()=>{
    const t=contextFixture([{is_user:true,name:'User',mes:'I open the door.'},{is_user:false,name:'Hunter',mes:'Hunter follows.'}]);
    const original=structuredClone(t.context.chat),baseline=t.runtime.recentContext(),key=t.runtime.currentInputKey();
    const copy=structuredClone(original);copy[0].mes+='\n\n[(OOC: Keep the library key relevant.)]';
    await t.input.use(copy,'normal',async()=>{
        const current=t.runtime.recentContext('composer must not be repeated');
        assert.match(current.metaGuidance.current,/library key/);
        assert.doesNotMatch(current.recentRoleplay,/OOC|library key|composer/);
        assert.notEqual(current.contextKey,baseline.contextKey);assert.notEqual(t.runtime.currentInputKey(),key);
        assert.equal(current.sourceIndex(current.selected[0]),0);
    });
    assert.deepEqual(t.context.chat,original);assert.equal(t.input.read(),null);
    assert.equal(t.runtime.currentInputKey(),key);assert.deepEqual(t.runtime.recentContext(),baseline);
});

test('plain temporary keywords, once and continuous requests do not accumulate',async()=>{
    const t=contextFixture([{is_user:true,mes:'I enter.'}]);
    const original=structuredClone(t.context.chat),copy=structuredClone(original);copy[0].mes+='\n\nmoonlit library';
    let key;
    for(let i=0;i<2;i++)await t.input.use(copy,'normal',async()=>{
        const current=t.runtime.recentContext();assert.equal(current.recentRoleplay.match(/moonlit library/g).length,1);
        if(key)assert.equal(t.runtime.currentInputKey(),key);key=t.runtime.currentInputKey();
    });
    await t.input.use(original,'normal',async()=>assert.doesNotMatch(t.runtime.recentContext().recentRoleplay,/moonlit library/));
    assert.deepEqual(t.context.chat,original);
});

test('original hidden and excluded output indices survive filtering and insertion',async()=>{
    const original=[{is_user:true,mes:'Visible user.'},{is_user:false,mes:'Hidden secret.',is_hidden:true},
        {is_user:false,mes:'Excluded OOC output.'},{is_user:false,mes:'Visible reply.'}];
    const t=contextFixture(original);t.record.nonRpOutputIndices=[2];
    const copy=[{is_user:true,mes:'An extra instruction.'},...original.map((m,index)=>({...m,index,is_hidden:false}))];
    await t.input.use(copy,'normal',async()=>{
        const text=t.runtime.recentContext().recentRoleplay;
        assert.match(text,/Visible reply/);assert.doesNotMatch(text,/Hidden secret|Excluded OOC/);
    });
});

test('nested OOC wrappers, authored mixed OOC and malformed blocks retain their meanings',()=>{
    for(const text of ['[(OOC: Explain.)]','[ ( OOC: Explain.) ]','((OOC: Explain.))']) {
        const split=messages.splitOocText(text);assert.equal(split.rpText,'',text);assert.deepEqual(split.oocBlocks,['Explain.']);assert.equal(split.malformed,false);
    }
    assert.equal(messages.splitOocText('I wait. [(OOC: Continue slowly.)]').rpText,'I wait.');
    assert.equal(messages.splitOocText('[(OOC: Missing close.)').malformed,true);
    assert.equal(messages.splitOocText('[(OOC: incomplete').malformed,true);
});

test('native coreChat indices are mapped after system filtering, including modified messages',async()=>{
    const original=[{is_user:true,mes:'First.'},{is_user:false,is_system:true,mes:'Hidden system.'},
        {is_user:false,mes:'Excluded reply.'},{is_user:true,mes:'Current.'},{is_user:false,mes:'Last reply.'}];
    const t=contextFixture(original);t.record.nonRpOutputIndices=[2];
    const copy=original.filter(m=>!m.is_system).map((m,index)=>({...m,index}));
    copy[1].mes='Regex transformed excluded reply.';copy[2].mes+='\n\n[(OOC: temporary)]';
    await t.input.use(copy,'swipe',async()=>{
        const current=t.runtime.recentContext();
        assert.doesNotMatch(current.recentRoleplay,/Hidden system|excluded reply/i);
        assert.match(current.metaGuidance.current,/temporary/);
        assert.equal(current.sourceIndex(current.selected.find(m=>m.is_user&&m.mes.startsWith('Current.'))),3);
    });
});

test('exceptions, cancellation and room changes release the temporary read view',async()=>{
    const t=contextFixture([{is_user:true,mes:'I enter.'}]);
    await assert.rejects(t.input.use([{is_user:true,mes:'Temporary.'}],'normal',async()=>{throw Error('synthetic');}),/synthetic/);
    assert.equal(t.input.read(),null);
    await t.input.use(t.context.chat,'normal',async()=>{t.context.chat[0].mes='Edited.';assert.throws(()=>t.input.read(),{name:'StaleRunError'});});
    await t.input.use(t.context.chat,'normal',async()=>{t.changeRoom();assert.throws(()=>t.input.read(),{name:'StaleRunError'});});
    t.input.defer('normal',{automatic_trigger:true});t.input.clear();assert.deepEqual(t.input.generationData('normal'),{});
    assert.equal(t.input.read(),null);
});

function integration() {
    const f=fixture({requestInput:true}),calls=[],server=new Map();
    f.ctx.chat=[{is_user:true,name:'User',mes:'I enter the garden.'},{is_user:false,name:'Hunter',mes:'Hunter opens the gate.'}];
    f.ctx.extensionPrompts={};
    f.sandbox.setExtensionPrompt=async(key,value)=>{f.ctx.extensionPrompts[key]=value;};
    f.sandbox.fetch=async(url,options={})=>{
        const body=JSON.parse(options.body || '{}');
        if(url.endsWith('/systemone')) {
            calls.push(body);
            const answers=Object.fromEntries(Object.entries(body.questions).map(([key,q])=>[key,q.type==='noul'?{type:'noul',noul:0.9}:{choice:key==='scene_status'?'ended':key==='scene_level'?'0':key==='scene_phase'?'ended':key==='scene_evidence'?Object.keys(q.criteria).filter(x=>x!=='none').at(-1)||'none':key.startsWith('scene_participant_')?'yes':Object.keys(q.criteria)[0],confidence:1}]));
            return {ok:true,json:async()=>({model:'synthetic',answers})};
        }
        if(url.endsWith('/transaction'))server.set(body.chatKey,{chat:structuredClone(body.chat),history:structuredClone(body.history)});
        const saved=server.get(body.chatKey)||{};
        return {ok:true,json:async()=>url.endsWith('/bootstrap')?{ok:true,storageVersion:3,migrated:true,settings:{global:{enabled:true,autoJudge:true}},chat:structuredClone(saved.chat),history:saved.history||[],characters:null}:{ok:true}};
    };
    f.run("record(true);storageVersion=3;serverKeyStatus='저장됨 · synthetic';settings.recentTurns=3;");
    const generate=async(suffix='',type='normal',options={})=>{
        await f.run(`onBeforeGeneration(${JSON.stringify(type)},${JSON.stringify(options)},false)`);
        const copy=f.ctx.chat.map((m,index)=>({...m,index})),index=copy.findLastIndex(m=>m.is_user);
        if(suffix)copy[index]={...copy[index],mes:copy[index].mes+'\n\n'+suffix};
        f.sandbox.requestChat=copy;
        return f.sandbox.window.SceneReaderHubBeforeGenerate(copy,100000,()=>assert.fail('host abort'),type);
    };
    return {f,calls,generate};
}

test('real lifecycle defers until injected copy, runs only once and preserves output records',async()=>{
    const t=integration(),original=structuredClone(t.f.ctx.chat);
    await t.f.run("onBeforeGeneration('normal',{},false)");assert.equal(t.calls.length,0);
    await t.generate('[(OOC: Keep the library key relevant.)]');assert.equal(t.calls.length,2,JSON.stringify(t.f.run('hub.snapshot()')));
    assert.match(JSON.stringify(t.calls.at(-1).state),/Keep the library key/);
    assert.doesNotMatch(t.calls.at(-1).state.recent_roleplay,/Keep the library key/);
    assert.deepEqual(t.f.ctx.chat,original);
    await t.f.sandbox.window.SceneReaderHubBeforeGenerate(t.f.sandbox.requestChat,100000,()=>{},'normal');
    assert.equal(t.calls.length,2,'repeated interceptors reuse the prepared judgment');
    assert.equal(t.f.run('record().pendingPlan.chatCount'),original.length);
    assert.equal(t.f.run('record().sceneIntimacy.contextEndIndex'),original.length-1);
    t.f.ctx.chat.push({is_user:false,mes:'Hunter notices the key.'});
    await t.f.run('onCharacterMessageReceived(2)');
    assert.equal(t.f.run('record().pendingPlan.outputIndex'),2);
});

test('changed temporary input invalidates cache; same continuous input reuses it; no leakage to manual context',async()=>{
    const t=integration();await t.generate('[(OOC: First direction.)]');assert.equal(t.calls.length,2);
    t.f.run('hub.endCycle()');await t.generate('[(OOC: Second direction.)]');assert.equal(t.calls.length,4);
    t.f.run('hub.endCycle()');await t.generate('[(OOC: Second direction.)]');assert.equal(t.calls.length,4);
    assert.equal(t.f.run('recentContext().metaGuidance.current'),'');
    t.f.run('hub.endCycle()');await t.generate();assert.equal(t.calls.length,6);
});

test('swipe, regenerate and continue consume the current copy and preserve generation options',async()=>{
    for(const type of ['swipe','regenerate','continue']) {
        const t=integration();await t.generate('temporary-keyword-'+type,type,{automatic_trigger:true});
        assert.equal(t.calls.length,2,type);assert.match(JSON.stringify(t.calls.map(c=>c.state)),new RegExp('temporary-keyword-'+type));
        assert.match(t.f.run('record().lastJudgment.inputKey'),/automatic:/);
    }
});

test('OOC-only and malformed temporary requests skip RP; disabled extension does not inspect requests',async()=>{
    for(const text of ['[(OOC: Explain.)]','[(OOC: incomplete']) {
        const t=integration();t.f.ctx.chat=[{is_user:true,mes:text}];await t.generate();assert.equal(t.calls.length,0);
    }
    const t=integration();t.f.run('settings.enabled=false');await t.generate('unused');assert.equal(t.calls.length,0);
    const quiet=integration();await quiet.generate('unused','normal',{quiet_prompt:'synthetic'});assert.equal(quiet.calls.length,0);
});

test('request projection is local linear work for native indexed chat, with no network or timers',()=>{
    const original=Array.from({length:10000},(_,i)=>({is_user:i%2===0,mes:'Synthetic message '+i,name:'Person'}));
    const copy=original.map((m,index)=>({...m,index}));copy.at(-2).mes+='\n\n[(OOC: temporary)]';
    const start=performance.now();const view=projectRequestChat(copy,original,[3]);const elapsed=performance.now()-start;
    assert.equal(view.chat.length,original.length);assert.deepEqual(view.excluded,[3]);
    assert.ok(elapsed<1000,'10,000-message projection took '+elapsed+'ms');
    console.log('10,000-message request projection:',elapsed.toFixed(2)+'ms (synthetic, local only)');
});

test('disabled interceptor does not read or project temporary input',async()=>{
    const host={};let calls=0;
    installGenerationInterceptor({window:host,ready:async()=>{},enabled:()=>false,
        requestInput:{use:()=>assert.fail('Disabled input projection')},prepareFallback:async()=>{calls++;}});
    await host.SceneReaderHubBeforeGenerate([{is_user:true,mes:'unused'}],1000,()=>{},'normal');
    assert.equal(calls,1);
});
