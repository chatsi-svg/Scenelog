import test from 'node:test';
import assert from 'node:assert/strict';
import {allWorlds,INITIAL_CUSTOM_WORLDS} from '../src/world/catalog.js';
import {BUILTIN_WORLDS} from '../src/world/advanced-library.js';
import {bundledWorldBank} from '../src/world/bundled.js';
import {segmentBundledParagraph} from '../src/world/bundled-segments.js';
import {parseAdvancedWorld,storedWorldToJson,addWorldQuestions,worldPayload,WORLD_COMPILER_PROMPT,WORLD_RECORD_POLICY} from '../src/world/advanced.js';
import {normalizeWorldSelection,worldSelectionPolicy} from '../src/world/selection-policy.js';
import {importWorldFile,deleteCustomWorldFile} from '../src/world/import.js';
import {createSourceRevision} from '../src/context/source-revision.js';

const worlds=allWorlds(BUILTIN_WORLDS,[]);
const expected={'campus-us':33,'campus-uk':35,'romance-fantasy':51,'romance-fantasy-magic':92,'omegaverse':36,'shapeshifter':54,'zombie':35,'call-of-duty':40,'harry-potter':42,'hunger-games':46};

test('all 10 phase1 built-in worlds parse, preserve display_ko on roundtrip, and never leak display_ko to model prompts',()=>{
    assert.equal(worlds.length,11);
    for(const [id,count] of Object.entries(expected)){
        const bank=worlds.find(w=>w.id===id);
        assert.ok(bank,id);
        assert.equal(bank.advanced.records.length,count,id);
        assert.equal(new Set(bank.advanced.records.map(r=>r.id)).size,count);
        const roundtrip=parseAdvancedWorld(storedWorldToJson(bank));
        assert.equal(roundtrip.display_ko?.name,bank.display_ko?.name,id);
        assert.equal(roundtrip.records[0].display_ko?.rule,bank.advanced.records[0].display_ko?.rule,id);
        const req={state:{scope:''},questions:{}};
        const cands=addWorldQuestions(req,bank,'test scene',[0,1,2]);
        assert.ok(!JSON.stringify(req).includes('display_ko'),`${id}: display_ko must never enter Jev request`);
        const payload=worldPayload(bank,cands,Object.fromEntries(cands.map((_,i)=>[`world_record_${i}`,{choice:'yes'}])));
        assert.ok(!payload.includes(bank.advanced.records[0].display_ko.rule),`${id}: display_ko must never enter model payload`);
    }
});

test('phase1 omegaverse records are independently selectable and keep English injection',()=>{
    const world=worlds.find(w=>w.id==='omegaverse');
    const cands=world.advanced.records.slice(0,4);
    const payload=worldPayload(world,cands,Object.fromEntries(cands.map((_,i)=>['world_record_'+i,{choice:i===0?'yes':'no'}])));
    assert.match(payload,/World context:/,'the short world context reaches the RP injection');
    assert.ok(payload.includes(cands[0].rule));
    assert.ok(!payload.includes(cands[1].rule));
});

test('changed or unrecognized sources fall back intact and user-created advanced banks are not rewritten',()=>{
    assert.equal(segmentBundledParagraph('fantasy',1,'Edited source.'),null);
    const custom={id:'advanced-user',name:'Custom',prompt:'Unchanged fixed rules',advanced:{version:1,records:[]}};
    assert.equal(bundledWorldBank(custom),custom);
    const edited={...INITIAL_CUSTOM_WORLDS.find(w=>w.id==='custom-omegaverse'),prompt:'User-edited world.'};
    assert.equal(allWorlds([],[edited])[0].prompt,edited.prompt,'user-edited legacy world keeps its original ID');
    assert.equal(allWorlds([],INITIAL_CUSTOM_WORLDS).length,0,'unmodified legacy initial worlds are hidden');
    const unverifiedStub={id:'custom-harry-potter',name:'해리포터',hint:'',prompt:'',franchise:true,worldRef:'world:version:user-modified-or-unknown',worldStub:true};
    assert.equal(allWorlds([],[unverifiedStub]).length,1,'unverified or edited legacy server stub is preserved');
});

test('legacy world modes share the same bounded single-pass policy and active-state safeguards',()=>{
    const world=worlds.find(w=>w.id==='omegaverse');
    const requests=[];
    for(const mode of ['strict','balanced','rich']){
        const request={state:{scope:''},questions:{}};
        const candidates=addWorldQuestions(request,world,'An Alpha is recovering after rut.',[0,1,2,3,4,5,6,7,8,9],mode);
        assert.ok(candidates.length<=12);assert.equal(Object.keys(request.questions).length,candidates.length+1);
        assert.ok(request.state.scope.includes(WORLD_RECORD_POLICY));
        assert.match(request.state.scope,/Do not invent active states/);
        assert.match(request.questions.world_record_0.criteria.yes,/condition fits/);
        requests.push(candidates.map(r=>r.id));
    }
    assert.deepEqual(requests[0],requests[1]);assert.deepEqual(requests[1],requests[2]);
    assert.equal(normalizeWorldSelection('unsupported'),'balanced');
    assert.equal(normalizeWorldSelection(undefined),'balanced');
});

test('selection mode is part of the prepared judgment source identity',()=>{
    const revision=createSourceRevision({settings:{},characterStore:{characters:[],npcs:[]},stableFingerprint:JSON.stringify,getContext:()=>({chat:[]}),window:{}});
    const keys=['strict','balanced','rich'].map(characterSelectionMode=>revision.sourceRevisionKey({preferences:{characterSelectionMode}},null));
    assert.equal(new Set(keys).size,3);
});

const sample=()=>({format:'scene-reader-world',version:1,name:'Synthetic world',short_description:'Synthetic testing world.',fixed_rules:'Preserve established limits.',franchise:false,calendar_topics:[],records:[{id:'W001',category:'mechanism',when:'A gate is used.',keywords:['gate'],rule:'The gate requires a key.',source_quote:'The gate requires a key.'}]});
function fixture(fail=false){
    let worlds=[{id:'custom-existing',name:'Existing',prompt:'Existing source'}],writes=0;
    return {loadCustomWorlds:()=>structuredClone(worlds),saveCustomWorlds:next=>{worlds=structuredClone(next);return true;},saveServerSettings:async()=>{writes++;if(fail)throw new Error('Synthetic storage failure');},read:()=>worlds,writes:()=>writes};
}
test('valid uploaded JSON adds an independent world without replacing prior records',async()=>{
    const deps=fixture(),before=structuredClone(deps.read());
    const result=await importWorldFile(deps,JSON.stringify(sample()));
    assert.equal(deps.writes(),1);assert.equal(result.count,1);
    assert.deepEqual(deps.read()[0],before[0]);assert.equal(deps.read()[1].advanced.records[0].rule,sample().records[0].rule);
    const second=await importWorldFile(deps,JSON.stringify(sample()));
    assert.notEqual(result.id,second.id);assert.equal(deps.read().length,3);
});
test('invalid upload performs no writes and failed storage restores existing worlds',async()=>{
    const invalid=fixture(),before=structuredClone(invalid.read());
    await assert.rejects(importWorldFile(invalid,'{invalid'));assert.equal(invalid.writes(),0);assert.deepEqual(invalid.read(),before);
    const failed=fixture(true),saved=structuredClone(failed.read());
    await assert.rejects(importWorldFile(failed,JSON.stringify(sample())),/Synthetic storage failure/);
    assert.deepEqual(failed.read(),saved);
});
test('deleting a custom world removes only the target and rolls back on server failure',async()=>{
    const deps=fixture();
    const added=await importWorldFile(deps,JSON.stringify(sample()));
    assert.equal(deps.read().length,2);
    const removed=await deleteCustomWorldFile(deps,added.id);
    assert.equal(removed.id,added.id);assert.equal(deps.read().length,1);assert.equal(deps.read()[0].id,'custom-existing');
    const failed=fixture(true),saved=structuredClone(failed.read());
    await assert.rejects(deleteCustomWorldFile(failed,'custom-existing'),/Synthetic storage failure/);
    assert.deepEqual(failed.read(),saved);
});
test('external compiler describes the existing schema and functional entry splitting',()=>{
    assert.match(WORLD_COMPILER_PROMPT,/A category is a grouping label/);
    assert.match(WORLD_COMPILER_PROMPT,/without sanitizing/);
    assert.match(WORLD_COMPILER_PROMPT,/mechanism\/active_state\/society\/scope\/knowledge\/consequence/);
    assert.match(WORLD_COMPILER_PROMPT,/0–500 objects \(500 is an upper limit, not a target count/);
    assert.match(WORLD_COMPILER_PROMPT,/60,000 characters/);
    assert.match(WORLD_COMPILER_PROMPT,/display_ko is for Korean UI display only/);
});
