import test from 'node:test';
import assert from 'node:assert/strict';
import {allWorlds,INITIAL_CUSTOM_WORLDS} from '../src/world/catalog.js';
import {BUILTIN_WORLDS} from '../src/world/advanced-library.js';
import {bundledWorldBank} from '../src/world/bundled.js';
import {segmentBundledParagraph} from '../src/world/bundled-segments.js';
import {parseAdvancedWorld,storedWorldToJson,addWorldQuestions,worldPayload,WORLD_COMPILER_PROMPT,WORLD_RECORD_POLICY} from '../src/world/advanced.js';
import {normalizeWorldSelection,worldSelectionPolicy} from '../src/world/selection-policy.js';
import {importWorldFile} from '../src/world/import.js';
import {createSourceRevision} from '../src/context/source-revision.js';

const sources=[...BUILTIN_WORLDS,...INITIAL_CUSTOM_WORLDS];
const worlds=allWorlds(BUILTIN_WORLDS,INITIAL_CUSTOM_WORLDS);
const paragraphs=text=>text.replace(/^<[A-Z_]+>\s*|\s*<\/[A-Z_]+>$/g,'').split(/\n\s*\n/).map(p=>p.trim()).filter(p=>p&&!p.startsWith('#')&&!p.startsWith('{{//'));
const expected={'custom-harry-potter':9,'custom-omegaverse':20,'custom-werewolf':11,
    fantasy:4,'urban-supernatural':4,'science-fiction':4,superhero:4,zombie:4,'post-apocalypse':4,occult:4,creature:4,historical:4};

test('all curated entries reconstruct each complete original paragraph without additions or omissions',()=>{
    for(const source of sources){
        const bank=worlds.find(w=>w.id===source.id);
        if(!bank.advanced){assert.equal(bank.prompt,source.prompt);continue;}
        assert.equal(bank.advanced.records.length,expected[source.id],source.id);
        assert.equal(new Set(bank.advanced.records.map(r=>r.id)).size,bank.advanced.records.length);
        for(const [index,paragraph] of paragraphs(source.prompt).entries()){
            const id=`W${String(index+1).padStart(3,'0')}`;
            const parts=bank.advanced.records.filter(r=>r.id===id||r.id.startsWith(id+'_'));
            if(!parts.length){assert.ok(bank.prompt.includes(paragraph),source.id+' fixed paragraph');continue;}
            assert.equal(parts.map(r=>r.rule).join(' '),paragraph,source.id+' '+id);
            for(const part of parts){assert.ok(paragraph.includes(part.source_quote));assert.ok(part.when);assert.ok(part.keywords.length);}
        }
        assert.doesNotThrow(()=>parseAdvancedWorld(storedWorldToJson(bank)));
    }
});

test('rut phases and recovery are independently selectable while uncertainty remains coupled',()=>{
    const world=worlds.find(w=>w.id==='custom-omegaverse');
    const parts=world.advanced.records.filter(r=>r.id==='W007'||r.id.startsWith('W007_'));
    assert.equal(parts.length,6);
    assert.match(parts.find(r=>r.rule.startsWith('The aftermath')).when,/recovering/);
    const disputed=world.advanced.records.find(r=>r.id==='W011');
    assert.match(disputed.rule,/No reliable scientific test/);
    assert.match(disputed.rule,/Those who claim/);
    const payload=worldPayload(world,parts,Object.fromEntries(parts.map((r,i)=>['world_record_'+i,{choice:r.rule.startsWith('The aftermath')?'yes':'no'}])));
    assert.match(payload,/World context:/,'the short world context reaches the RP injection');
    assert.match(payload,/dehydrated/);assert.doesNotMatch(payload,/At full peak/);
});

test('changed or unrecognized sources fall back intact and user-created advanced banks are not rewritten',()=>{
    assert.equal(segmentBundledParagraph('fantasy',1,'Edited source.'),null);
    const custom={id:'advanced-user',name:'Custom',prompt:'Unchanged fixed rules',advanced:{version:1,records:[]}};
    assert.equal(bundledWorldBank(custom),custom);
    const edited={...INITIAL_CUSTOM_WORLDS.find(w=>w.id==='custom-omegaverse'),prompt:'User-edited world.'};
    assert.equal(allWorlds([],[edited])[0].prompt,edited.prompt);
});

test('legacy world modes share the same bounded single-pass policy and active-state safeguards',()=>{
    const world=worlds.find(w=>w.id==='custom-omegaverse');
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
test('external compiler describes the existing schema and functional entry splitting',()=>{
    assert.match(WORLD_COMPILER_PROMPT,/A category is a grouping label/);
    assert.match(WORLD_COMPILER_PROMPT,/without sanitizing/);
    assert.match(WORLD_COMPILER_PROMPT,/mechanism\/active_state\/society\/scope\/knowledge\/consequence/);
});
