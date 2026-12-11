import assert from 'node:assert/strict';
import {createEmbeddingMaintenance} from '../src/retrieval/maintenance.js';
import {createRecordBank} from '../src/character/records.js';

function fixture({ready=false,withPerson=false,withWorld=true}={}) {
    const chat='room-A',calls=[],diagnostics=[];
    const person={id:'person',kind:'character',name:'Aster',source:'Workshop staff.',selectedLore:[]};
    person.recordBank=createRecordBank({entity_type:'character',entity_name:'Aster',
        records:[{type:'core',target:'self',when:['general'],rule:'Guard an old promise.',modality:'habit',basis:'explicit',source_ids:['S001'],knowledge_domain:'none',knowledge_state:'none'}]},person,'fixture');
    const characters=withPerson?[person]:[];
    const deps={
        characterStore:{characters,npcs:[],persona:null},
        get chatReadyKey(){return ready?chat:'unready';},
        stateChatKey:()=>chat,
        selectedWorld:()=>withWorld?{id:'shared-world',advanced:{records:[{id:'W1',when:'Moonrise',rule:'Gates close at midnight.'}]}}:null,
        shared:()=>false,
        vectorRetrieval:{
            config:()=>({source:'palm'}),
            clear:()=>calls.push('cache.clear'),
            async rebuild(opts){calls.push(['rebuild',opts.kind,opts.bankId,opts.forceRebuild]);return {status:'rebuilt',generatedCount:1,reusedCount:0};},
        },
        invalidateReasonerJobs:()=>calls.push('reasoner.invalidate'),
        clearInjection:async()=>calls.push('injection.clear'),
        jobs:{begin(_slot){let aborted=false;const controller={signal:{aborted:false},abort(){aborted=true;this.signal.aborted=true;}};return {identity:chat,controller,valid:()=>!aborted,owns:()=>!aborted,assert(){if(aborted)throw new Error('cancelled');},finish(){}};}},
        noteDiagnostic:(stage,info)=>diagnostics.push({stage,...info}),
    };
    return {deps,calls,diagnostics,run:createEmbeddingMaintenance(deps).rebuild};
}

{
    const f=fixture();
    const result=await f.run();
    assert.equal(result.worldOnly,true);
    assert.equal(result.bankCount,1);
    assert.equal(result.generatedCount,1);
    assert.deepEqual(f.calls.filter(x=>Array.isArray(x)),[['rebuild','world','shared-world',false]]);
    assert.ok(!f.calls.includes('reasoner.invalidate'));
    assert.ok(!f.calls.includes('injection.clear'));
}
{
    const f=fixture({withPerson:true});
    const result=await f.run({forceRebuild:true});
    assert.equal(result.worldOnly,true);
    assert.equal(result.skippedCharacters,1);
    assert.deepEqual(f.calls.filter(x=>Array.isArray(x)),[['rebuild','world','shared-world',true]]);
}
{
    const f=fixture({ready:true,withPerson:true});
    const result=await f.run();
    assert.equal(result.bankCount,2);
    assert.equal(result.worldOnly,false);
    assert.equal(result.skippedCharacters,0);
    assert.deepEqual(f.calls.filter(x=>Array.isArray(x)).map(x=>x[1]),['character','world']);
    assert.ok(f.calls.includes('reasoner.invalidate'));
    assert.ok(f.calls.includes('injection.clear'));
}
{
    const f=fixture({withPerson:true,withWorld:false});
    await assert.rejects(f.run(),{code:'EMBEDDING_CHAT_NOT_READY'});
    assert.equal(f.diagnostics.at(-1).phase,'preflight');
    assert.equal(f.diagnostics.at(-1).errorKind,'EMBEDDING_CHAT_NOT_READY');
    assert.equal(f.calls.length,0);
}
{
    const f=fixture({ready:true,withWorld:false});
    await assert.rejects(f.run(),{code:'EMBEDDING_NO_TARGETS'});
    assert.equal(f.diagnostics.at(-1).errorKind,'EMBEDDING_NO_TARGETS');
}
console.log('World embedding isolation checks passed: global world-only, full rebuild, unchanged character flow and preflight diagnostics.');
