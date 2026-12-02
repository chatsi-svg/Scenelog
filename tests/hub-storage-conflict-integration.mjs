import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {createRequire} from 'node:module';
import {createRepository} from '../src/storage/repository.js';
import {createWriteQueue} from '../src/lifecycle/jobs.js';
import {chatRef,digest} from '../src/storage/shared-document.js';
const require=createRequire(import.meta.url),plugin=require('../server-plugin/index.cjs'),tx=require('../server-plugin/storage/transactions.cjs');

async function fixture(){
    const directory=await mkdtemp(path.join(tmpdir(),'storage-conflict-test-'));
    const root=path.join(directory,'scene-reader'),room='synthetic-character|chat:room',key='legacy:sessions/'+chatRef(room)+'.json';
    const routes={},calls=[],events=[];
    await plugin.init({get:(name,fn)=>{routes['GET '+name]=fn;},post:(name,fn)=>{routes['POST '+name]=fn;}});
    await tx.writeDocument(root,'metadata:migration-v2',{schemaVersion:2,status:'completed',files:[],converted:[]});
    const initial={chat:{preferences:{settingsContract:4},lastJudgment:{payload:'old verified judgment'}},history:[]};
    await tx.writeDocument(root,key,initial);
    let beforeCommit=null;
    const raw=async(route,body={})=>{
        calls.push(route);
        if(route==='v2/operations/commit'&&beforeCommit){const task=beforeCommit;beforeCommit=null;await task();}
        const res={statusCode:200,status(code){this.statusCode=code;return this;},json(value){this.value=value;return this;}};
        assert.ok(routes['POST /storage/'+route],route);
        await routes['POST /storage/'+route]({user:{directories:{root:directory}},body:{...body,storageProtocol:2}},res);
        return res;
    };
    const deps={STORAGE_API_URL:'/storage',stateChatKey:()=>room,chatReadyKey:room,chatRecords:new Map(),stateHistoryCache:new Map(),
        getContext:()=>({chatId:'room',chat:[],chatMetadata:{}}),getRequestHeaders:()=>({}),queueWrite:createWriteQueue(),
        record:()=>deps.chatRecords.get(room),characterStore:{enabled:true,characters:[],npcs:[],persona:null},
        selectedWorld:()=>({id:'synthetic-world',name:'Synthetic world',prompt:'An ordinary setting.'}),
        clearInjection:async()=>{},invalidateReasonerJobs:()=>{},
        stableFingerprint:digest,window:{},normalizeCharacterStore:store=>structuredClone(store||{}),
        noteDiagnostic:(stage,event)=>events.push({stage,...event}),pluginError:()=> 'Synthetic rejected storage request',
        fetch:async(url,options)=>{const res=await raw(url.slice('/storage/'.length),JSON.parse(options.body));return {ok:res.statusCode===200,status:res.statusCode,json:async()=>res.value};}};
    const repository=createRepository(deps);
    const loaded=await repository.storagePost('bootstrap',{chatKey:room});
    assert.equal(loaded.storageV2.active,true);deps.chatRecords.set(room,loaded.chat);deps.stateHistoryCache.set(room,loaded.history);
    calls.length=0;
    return {deps,repository,room,key,initial,calls,events,root,raw,
        conflictWith:task=>{beforeCommit=task;},
        read:async()=>{const value=await require('../server-plugin/storage/chunks.cjs').reader(root).value((await tx.entry(root,key)).root);return value;},
        close:()=>rm(directory,{recursive:true,force:true})};
}
test('actual plugin: key saves do not change session CAS or add normal-path reads',async()=>{
    const f=await fixture();try{
        const revision=(await tx.entry(f.root,f.key)).revision;
        const saved=await f.raw('retrieval/nanogpt/key',{key:'synthetic-test-key'});assert.equal(saved.statusCode,200);
        assert.equal((await tx.entry(f.root,f.key)).revision,revision);
        f.calls.length=0;
        await f.repository.storagePost('transaction',{chatKey:f.room,chat:{...f.initial.chat,lastJudgment:{payload:'new prepared result'}},history:[]});
        assert.equal(f.calls.includes('bootstrap'),false);
        assert.equal(f.calls.filter(route=>route==='v2/operations/commit').length,1);
        assert.equal((await f.read()).chat.lastJudgment.payload,'new prepared result');
        assert.equal(f.events.some(event=>event.stage==='storage_conflict'),false);
    }finally{await f.close();}
});
test('actual plugin: revision-only conflict retries once with fresh CAS and saves the same result',async()=>{
    const f=await fixture();try{
        f.conflictWith(()=>tx.writeDocument(f.root,f.key,f.initial));
        await f.repository.storagePost('transaction',{chatKey:f.room,chat:{...f.initial.chat,lastJudgment:{payload:'new prepared result'}},history:[]});
        assert.equal(f.calls.filter(route=>route==='bootstrap').length,1);
        assert.equal(f.calls.filter(route=>route==='v2/operations/commit').length,2);
        assert.equal((await f.read()).chat.lastJudgment.payload,'new prepared result');
        assert.ok(f.events.some(event=>event.code==='STORAGE_REVISION_RECOVERED'));
    }finally{await f.close();}
});
test('actual plugin: a real remote edit is preserved, refreshed locally and next judgment needs no reload',async()=>{
    const f=await fixture();try{
        f.conflictWith(()=>tx.writeDocument(f.root,f.key,{...f.initial,chat:{...f.initial.chat,foreign:'remote edit'}}));
        await assert.rejects(f.repository.storagePost('transaction',{chatKey:f.room,chat:{...f.initial.chat,lastJudgment:{payload:'must not be saved'}},history:[]}),{code:'STORAGE_CONFLICT'});
        assert.equal((await f.read()).chat.foreign,'remote edit');
        assert.equal(f.deps.chatRecords.get(f.room).foreign,'remote edit');
        assert.equal(f.calls.filter(route=>route==='v2/operations/commit').length,1);
        f.calls.length=0;
        const next={...f.deps.chatRecords.get(f.room),lastJudgment:{payload:'fresh next judgment'}};
        await f.repository.storagePost('transaction',{chatKey:f.room,chat:next,history:[]});
        assert.equal((await f.read()).chat.foreign,'remote edit');
        assert.equal((await f.read()).chat.lastJudgment.payload,'fresh next judgment');
        assert.equal(f.calls.includes('bootstrap'),false,'next normal commit already has the fresh version');
    }finally{await f.close();}
});
test('actual plugin: linked-story session conflicts recover without changing story contents or calling inference',async()=>{
    const f=await fixture();try{
        await f.repository.sharedStorage.migrate();
        const loaded=await f.repository.storagePost('bootstrap',{chatKey:f.room});
        f.deps.chatRecords.set(f.room,loaded.chat);f.deps.stateHistoryCache.set(f.room,loaded.history);
        const stored=await f.read();f.calls.length=0;
        f.conflictWith(()=>tx.writeDocument(f.root,f.key,stored));
        const next={...loaded.chat,lastJudgment:{payload:'linked prepared result'}};
        await f.repository.storagePost('transaction',{chatKey:f.room,chat:next,history:loaded.history});
        assert.equal(f.calls.filter(route=>route==='bootstrap').length,1);
        assert.equal(f.calls.filter(route=>route==='v2/operations/commit').length,2);
        assert.equal((await f.repository.storagePost('bootstrap',{chatKey:f.room})).chat.lastJudgment.payload,'linked prepared result');
    }finally{await f.close();}
});
