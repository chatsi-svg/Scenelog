import {digest} from '../src/storage/shared-document.js';
import test from 'node:test';
import assert from 'node:assert/strict';
import {createEmbeddingMaintenance} from '../src/retrieval/maintenance.js';
import {createVectorRetrieval} from '../src/retrieval/vectors.js';
import {createJobScope} from '../src/lifecycle/jobs.js';
import {createWorldLibrary} from '../src/world/shared-library.js';
import {loadCustomWorlds,saveCustomWorlds,setWorldScope,allWorlds} from '../src/world/catalog.js';
import {bankIdentity} from '../src/retrieval/bank-identity.js';
import {createRecordBank} from '../src/character/records.js';
import {safeDetail} from '../src/debug/events.js';
import {createPagedTransport} from '../src/storage/paged-transport.js';
import {createRequire} from 'node:module';
import {mkdtemp,readFile,rm} from 'node:fs/promises';
import path from 'node:path';
import {tmpdir} from 'node:os';
import {bindEmbeddingMaintenance} from '../src/ui/embedding-maintenance.js';

let scope=0;
function fixture({characters=false,world=true,ready=true,sharedMode=true}={}) {
    const local=new Map();globalThis.localStorage={getItem:k=>local.get(k)||null,setItem:(k,v)=>local.set(k,v)};setWorldScope('embedding-synthetic-'+(++scope));
    let room='room-A',version=1,settings={retrievalProvider:'transformers'},clears=0;
    const records=[1,2].map(n=>({id:'W00'+n,category:'mechanism',when:'A synthetic gate is used.',keywords:['gate'],rule:'Synthetic gate rule '+n,source_quote:'Synthetic gate rule '+n}));
    const source={id:'advanced-synthetic',name:'Synthetic world',hint:'Synthetic test.',prompt:'Preserve synthetic world limits.',advanced:{version:1,calendar_topics:[],records}};
    const docs=new Map(),requests=[],events=[],vectors=new Map(),reads=[];
    const row={id:source.id,activeVersion:'world:version:1'};docs.set(row.activeVersion,structuredClone(source));
    saveCustomWorlds(world?[{id:source.id,name:source.name,hint:source.hint,prompt:'',worldRef:row.activeVersion,worldStub:true,advancedStub:true}]:[]);
    const paged={capabilities:async()=>({schemaVersion:2}),select:async(_key,path)=>path[0]==='items'?world?{...row}:null:2,
        read:async key=>{reads.push(key);return structuredClone(docs.get(key)||null);},write:async(key,value)=>docs.set(key,structuredClone(value))};
    createWorldLibrary({paged,noteDiagnostic(){}});
    const entry={id:'actor',kind:'character',name:'Actor',source:'Actor knows the gate.'};
    entry.recordBank=createRecordBank({entity_type:'character',entity_name:'Actor',records:[{type:'knowledge',target:'gate',when:['using the gate'],rule:'Actor knows the gate.',modality:'fact',basis:'explicit',source_ids:['S001'],knowledge_domain:'professional',knowledge_state:'knows'}]},entry,'synthetic');
    const jobs=createJobScope(()=>room);
    const vector=createVectorRetrieval({getSettings:()=>settings,getRequestHeaders:()=>({}),fetch:async(url,options)=>{
        if(url.endsWith('/api/secrets/read'))return {ok:true,json:async()=>({api_key_makersuite:true})};
        const body=JSON.parse(options.body);requests.push({url,body});
        const key=JSON.stringify([body.source,body.model,body.collectionId]);if(!vectors.has(key))vectors.set(key,new Set());const hashes=vectors.get(key);
        if(url.endsWith('/list'))return {ok:true,json:async()=>[...hashes]};
        if(url.endsWith('/insert'))for(const item of body.items)hashes.add(item.hash);
        if(url.endsWith('/delete'))for(const hash of body.hashes)hashes.delete(hash);
        return {ok:true,json:async()=>({})};
    }});
    const deps={characterStore:{characters:characters?[entry]:[],npcs:[]},get chatReadyKey(){return ready?room:'unprepared';},stateChatKey:()=>room,shared:()=>sharedMode,
        selectedWorldId:()=>world?source.id:undefined,selectedWorld:()=>world?allWorlds([],loadCustomWorlds()).find(w=>w.id===source.id):null,
        jobs,vectorRetrieval:vector,invalidateReasonerJobs:()=>jobs.invalidate(),clearInjection:async()=>{clears++;},noteDiagnostic:(stage,detail)=>events.push({stage,...safeDetail(detail)})};
    return {source,docs,row,requests,events,vectors,reads,deps,paged,maintenance:createEmbeddingMaintenance(deps),clears:()=>clears,
        switchRoom:()=>{room='room-B';},storageMode:value=>{sharedMode=value;},model:()=>{settings={retrievalProvider:'palm'};},change:records=>{row.activeVersion='world:version:'+(++version);docs.set(row.activeVersion,{...structuredClone(source),advanced:{...source.advanced,records}});}};
}

test('stub world with no characters and no character-room readiness supports add/full embedding',async()=>{
    const f=fixture({ready:false});
    const add=await f.maintenance.rebuild();assert.equal(add.recordCount,2);assert.equal(add.generatedCount,2);
    const body=f.requests.find(r=>r.url.endsWith('/insert')).body;
    assert.equal(body.collectionId,`scene-reader-world-${(await import('../src/retrieval/identity.js')).hash32(bankIdentity('world',f.source.id,f.source.advanced.records,true))}`,'initial installed identifier retained');
    assert.equal((await f.maintenance.rebuild({forceRebuild:true})).generatedCount,2);
    assert.ok(f.events.some(e=>e.worldStub&&e.worldLoadStatus==='loaded'&&e.worldRecordCount===2&&e.characterRecordCount===0&&e.targetRecordCount===2));
});
test('shared index is reused across characters, a fresh library and a single-record source edit',async()=>{
    const f=fixture();await f.maintenance.rebuild();f.switchRoom();
    assert.equal((await f.maintenance.rebuild()).reusedCount,2);
    createWorldLibrary({paged:f.paged,noteDiagnostic(){}});
    const changed=structuredClone(f.source.advanced.records);changed[0].rule='A changed gate rule.';f.change(changed);
    const result=await f.maintenance.rebuild();assert.equal(result.generatedCount,1);assert.equal(result.reusedCount,1);
    assert.equal(new Set(f.requests.map(r=>r.body.collectionId)).size,1,'world edits retain the installed index ID');
});
test('model change uses its own vector scope and returns to reuse on subsequent runs',async()=>{
    const f=fixture();await f.maintenance.rebuild();f.model();
    assert.equal((await f.maintenance.rebuild()).generatedCount,2);
    assert.equal((await f.maintenance.rebuild()).reusedCount,2);
});
test('public world reuse is independent of the character room’s legacy/shared storage mode',async()=>{
    for(const sharedMode of [false,true]){
        const f=fixture({sharedMode});await f.maintenance.rebuild();f.storageMode(!sharedMode);f.switchRoom();
        assert.equal((await f.maintenance.rebuild()).reusedCount,2);
        assert.equal(new Set(f.requests.map(r=>r.body.collectionId)).size,1);
    }
});
test('empty world records produce a diagnosed no-target result without touching vectors',async()=>{
    const f=fixture();f.change([]);await assert.rejects(f.maintenance.rebuild(),{code:'EMBEDDING_NO_TARGETS'});
    assert.equal(f.requests.length,0);assert.equal(f.clears(),0);
    const last=f.events.at(-1);assert.equal(last.phase,'preflight');assert.equal(last.worldRecordCount,0);assert.equal(last.targetRecordCount,0);
    assert.equal(last.status,'skipped');
    assert.ok(!JSON.stringify(last).includes(f.source.name));
});
test('character-only and combined full embedding keep their original target scopes',async()=>{
    const c=fixture({characters:true,world:false});assert.equal((await c.maintenance.rebuild()).recordCount,1);
    const both=fixture({characters:true});const result=await both.maintenance.rebuild({forceRebuild:true});assert.equal(result.bankCount,2);assert.equal(result.recordCount,3);
    assert.ok(both.requests.some(r=>r.body.collectionId.startsWith('scene-reader-character-')));
    assert.ok(both.requests.some(r=>r.body.collectionId.startsWith('scene-reader-world-')));
});
test('failed original loading preserves vectors, source documents and prepared injection',async()=>{
    const f=fixture();await f.maintenance.rebuild();f.row.activeVersion='world:version:missing';
    const before=JSON.stringify([...f.docs]),vectors=JSON.stringify([...f.vectors].map(([k,v])=>[k,[...v]])),calls=f.requests.length,clears=f.clears();
    await assert.rejects(f.maintenance.rebuild(),{code:'EMBEDDING_WORLD_LOAD_FAILED',causeCode:'WORLD_SOURCE_MISSING'});
    assert.equal(JSON.stringify([...f.docs]),before);assert.equal(JSON.stringify([...f.vectors].map(([k,v])=>[k,[...v]])),vectors);
    assert.equal(f.requests.length,calls);assert.equal(f.clears(),clears);assert.equal(f.events.at(-1).phase,'world_load');assert.equal(f.maintenance.isBusy(),false);
});
test('cancellation during original loading cannot start embedding or leave a stuck busy job',async()=>{
    const f=fixture();let release;f.deps.loadWorld=()=>new Promise(r=>{release=r;});
    const maintenance=createEmbeddingMaintenance(f.deps),run=maintenance.rebuild();assert.equal(maintenance.isBusy(),true);
    maintenance.cancel();release();await assert.rejects(run,error=>['AbortError','StaleRunError'].includes(error.name));
    assert.equal(f.requests.length,0);assert.equal(maintenance.isBusy(),false);
});
test('world selection changes during hydration cannot apply another world',async()=>{
    const f=fixture();f.deps.loadWorld=async()=>{f.deps.selectedWorld=()=>null;};
    await assert.rejects(f.maintenance.rebuild(),{name:'StaleRunError'});assert.equal(f.requests.length,0);
});
test('world index anchors round-trip through the unchanged real storage plugin',async()=>{
    const require=createRequire(import.meta.url),tx=require('../server-plugin/storage/transactions.cjs'),chunks=require('../server-plugin/storage/chunks.cjs'),paths=require('../server-plugin/storage/paths.cjs');
    const base=await mkdtemp(path.join(tmpdir(),'hub-world-index-'));
    try{
        const post=async(route,b={})=>{
            if(route==='v2/capabilities')return {schemaVersion:2};
            if(route==='v2/metadata'){const documents={};for(const key of b.keys)documents[key]=await tx.entry(base,key);return {documents};}
            if(route==='v2/parts/read')return {parts:await Promise.all(b.hashes.map(async hash=>({hash,text:await readFile(paths.location(base,'chunks',hash),'utf8')})))};
            if(route==='v2/operations/begin')return {operation:await tx.begin(base,b)};
            if(route==='v2/operations/part'){await chunks.put(base,b.hash,b.text);return {ok:true};}
            if(route==='v2/operations/commit')return {operation:await tx.commit(base,b.operationId,b.roots)};
            if(route==='v2/operations/status')return {operation:await tx.status(base,b.operationId)};
            throw Error('Unexpected synthetic route '+route);
        };
        const world={id:'advanced-original-id',advanced:{records:[{id:'W001',rule:'Original rule.'}]}};
        const config={source:'palm',model:'gemini-embedding-001'};
        const one=createWorldLibrary({paged:createPagedTransport(post),post}),bank=await one.embeddingBank(world,config,true);
        assert.equal(bank,bankIdentity('world',world.id,world.advanced.records,true));
        const two=createWorldLibrary({paged:createPagedTransport(post),post});
        const edited={...world,advanced:{records:[{id:'W001',rule:'Changed rule.'}]}};
        assert.equal(await two.embeddingBank(edited,config,true),bank);
        const live=require('../server-plugin/storage/live-documents.cjs');
        const state=await tx.snapshot(base),reader=chunks.reader(base);const documents=Object.assign({},...await Promise.all(Object.values(state.buckets).map(ref=>reader.value(ref))));const selection=await live.select(base,documents);
        assert.ok(Object.keys(selection.documents).some(key=>key.startsWith('world:embedding-index:')),'ordinary cleanup retains the anchor');
    }finally{assert.ok(path.basename(base).startsWith('hub-world-index-'));await rm(base,{recursive:true,force:true});}
});
test('an initial index-anchor race reuses the verified winner without retrying inference',async()=>{
    const f=fixture(),events=[],winner='shared-world-'+'a'.repeat(64);
    f.paged.write=async(key)=>{f.docs.set(key,{version:1,worlds:{[digest(f.source.id)]:{bankId:winner}}});throw Object.assign(Error('Synthetic conflict'),{code:'STORAGE_CONFLICT',storageScope:'synthetic-index-race'});};
    const library=createWorldLibrary({paged:f.paged,noteDiagnostic:(stage,data)=>events.push({stage,...data})});
    assert.equal(await library.embeddingBank(f.source,{source:'palm',model:'synthetic'},true),winner);
    assert.equal(f.requests.length,0);
    assert.ok(events.some(e=>e.stage==='storage_resolution'&&e.storageScope==='synthetic-index-race'&&e.status==='succeeded'));
});

test('different worlds with identical initial records receive separate mutable indexes',async()=>{
    const f=fixture(),library=createWorldLibrary({paged:f.paged,noteDiagnostic(){}}),config={source:'palm',model:'synthetic'};
    const first=await library.embeddingBank(f.source,config,true);
    const other={...f.source,id:'advanced-other-world'};
    const second=await library.embeddingBank(other,config,true);
    assert.notEqual(first,second);
    const reloaded=createWorldLibrary({paged:f.paged,noteDiagnostic(){}});
    assert.equal(await reloaded.embeddingBank({...other,advanced:{records:[]}},config,true),second);
    assert.equal(await reloaded.embeddingBank(f.source,config,true),first);
});
test('empty-target UI finishes with an informational message instead of a retained failure',async()=>{
    const listeners=new Map(),activity=[];
    const element=id=>({disabled:false,hidden:true,textContent:'',setAttribute(){},removeAttribute(){},querySelector(){return this;},addEventListener(type,fn){listeners.set(id+':'+type,fn);}});
    const ids=['sr-embedding-rebuild','sr-embedding-full-rebuild','sr-embedding-cancel','sr-embedding-progress'];
    const nodes=Object.fromEntries(ids.map(id=>[id,element(id)]));
    bindEmbeddingMaintenance({document:{getElementById:id=>nodes[id]},window:{confirm:()=>true},
        embeddingMaintenance:{rebuild:async()=>{throw Object.assign(Error('No targets'),{code:'EMBEDDING_NO_TARGETS'});},cancel(){}},
        runUiTask:promise=>promise,updateActivity:(message,options)=>activity.push({message,...options})});
    await listeners.get('sr-embedding-rebuild:click')();
    assert.equal(nodes['sr-embedding-rebuild'].disabled,false);assert.equal(nodes['sr-embedding-cancel'].hidden,true);
    assert.match(nodes['sr-embedding-progress'].textContent,/기록이 없습니다/);
    assert.equal(activity.at(-1).done,true);assert.ok(!activity.some(row=>row.error));
});
