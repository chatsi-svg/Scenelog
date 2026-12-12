import test from 'node:test';
import assert from 'node:assert/strict';
import {compilerRequest,createRecordBank} from '../src/character/records.js';
import {castCompilerPrompt} from '../src/character/bundles.js';
import {buildLiveCharacterPlan,buildCharacterTurnQuestions,resolveLiveCharacterPlan,buildCharacterInjection,CHARACTER_LIVE_SYSTEM} from '../src/character/live.js';
import {characterRecordQuestion} from '../src/character/record-questions.js';
import {selectRecordCandidates,scopedRecordLine} from '../src/character/record-selection.js';
import {characterTurnContext} from '../src/character/turn-context.js';
import {queryText} from '../src/retrieval/identity.js';
import {allocateRecordIds} from '../src/character/record-allocation.js';

const record=(rule,type='expression',when=['quiet conversation'])=>({type,target:'',when,rule,modality:'tendency',basis:'explicit',source_ids:['S001'],knowledge_domain:'none',knowledge_state:'none'});
function actor(records,kind='character',id='actor'){
    const entry={id,kind,name:id,source:'Synthetic supplied personality and physical details.',selectedLore:[],sourceVisibleToMain:true};
    entry.recordBank=createRecordBank({entity_type:kind,entity_name:id,records},entry,'synthetic');return entry;
}
const answers=plan=>{
    const decisions={},details={};
    for(const p of plan){decisions[`character_${p.index}_presence`]='active';p.profileCandidates.forEach((r,i)=>{decisions[`character_${p.index}_record_${i}`]='yes';details[`character_${p.index}_record_${i}`]={certainty:.9-i*.001};});}
    return {decisions,details};
};

test('all compiler roles preserve separate entries, sexual specificity and the unchanged type contract',()=>{
    for(const kind of ['character','persona','npc']){
        const prompt=compilerRequest({kind,name:'Synthetic',source:'Synthetic source.',selectedLore:[]}).prompt;
        assert.match(prompt,/A category is a grouping label/);assert.match(prompt,/without sanitizing/);
        assert.match(prompt,/exactly nine fields/);assert.match(prompt,/Sexual content and kinks are exempt/);
        assert.doesNotMatch(prompt,/into ONE entity-level intimacy_reference/);
        assert.doesNotMatch(prompt,/when they can affect interaction outside an explicit intimate scene/);
        assert.equal(prompt.split('## HUB RECORD SELECTION').length,2);
    }
    const multi=castCompilerPrompt({kind:'character',name:'Synthetic card',source:'Synthetic cast source.',selectedLore:[]},['Aster','Birch']);
    assert.match(multi,/A category is a grouping label/);assert.doesNotMatch(multi,/into ONE entity-level/);
});
test('canonical selection admits more than eight short records under the existing global character budget',()=>{
    const entry=actor(Array.from({length:20},(_,i)=>record('Distinct supported expression '+i+'.')));
    const plan=buildLiveCharacterPlan([entry],{canonicalOnly:true,volume:'basic',transcript:'A quiet conversation.'});
    buildCharacterTurnQuestions(plan);const {decisions,details}=answers(plan);
    const resolved=resolveLiveCharacterPlan(plan,decisions,details),injected=buildCharacterInjection(resolved,{volume:'basic'});
    assert.ok(injected.traces[0].injectedRuleIds.length>8);assert.ok(injected.charCount<=3000);
    assert.equal(injected.traces[0].omittedBySlotRuleIds.length,0);
    assert.ok(plan[0].profileCandidates.length<=20);
});
test('long or duplicate records cannot consume the whole allocation or remove independent supported values',()=>{
    const short=record('Uses humor under pressure.'),long=record('Long complete material '.repeat(80));
    const candidates=[{...long,id:'long'},{...short,id:'short'},{...short,id:'duplicate'},{...record('Pauses before a difficult answer.'),id:'other'}];
    const person={index:0,name:'Actor',profileCandidates:candidates,profileBudgetChars:250};
    const decisions=Object.fromEntries(candidates.map((r,i)=>['character_0_record_'+i,'yes']));
    assert.deepEqual(allocateRecordIds(person,decisions),['short','other']);
});
test('NPC settings bound complete record text rather than a fixed two/three/four entries',()=>{
    for(const npcSlots of [2,3,4]){
        const plan=buildLiveCharacterPlan([actor(Array.from({length:18},(_,i)=>record('Supported ordinary habit '+i+'.')),'npc')],{canonicalOnly:true,npcSlots,transcript:'A quiet conversation.'});
        const {decisions,details}=answers(plan),resolved=resolveLiveCharacterPlan(plan,decisions,details)[0];
        assert.ok(resolved.profileItems.reduce((n,r)=>n+scopedRecordLine(resolved.name,r).length+1,0)<=resolved.profileBudgetChars);
        assert.ok(resolved.profileIds.length>npcSlots);
    }
});
test('a missing record assessment does not remove other records or independently collected feelings',()=>{
    const plan=buildLiveCharacterPlan([actor([record('Keeps a warm sense of humor.'),record('Prefers asking before advising.')])],{canonicalOnly:true,transcript:'A quiet conversation.'});
    plan[0].priorState={id:'actor',values:{joy:23,anger:0,interest:41}};
    const {decisions,details}=answers(plan);delete decisions.character_0_record_0;
    const injection=buildCharacterInjection(resolveLiveCharacterPlan(plan,decisions,details));
    assert.match(injection.text,/Prefers asking/);assert.match(injection.stateText,/joy 23%/);assert.match(injection.stateText,/anger 0%/);assert.match(injection.stateText,/interest 41%/);
    assert.equal(injection.traces[0].reviewStatus,'partial');
});
test('resolved scene context reaches tail-bounded embedding input without making proposed events facts',()=>{
    const turn=characterTurnContext({transcript:'Old history. '.repeat(800),pendingUserText:'A new explanation changes the disagreement.',sceneGate:{route:'normal',phase:'ended'},worldRecords:[{category:'society',when:'Public hospitality matters.'}],categoryHints:['expression','relationship']});
    const sent=queryText(turn.query);assert.match(sent,/new explanation/);assert.match(sent,/normal\/ended/);assert.match(sent,/not character knowledge/);
    assert.ok(sent.length<=4500);
});
test('decorative appearance does not outrank expression by an embedding hit alone, but remains retrievable when needed',()=>{
    const appearance=record('Has blue eyes and dark hair.','fact',['physical appearance']);
    const entry=actor([appearance,record('Defuses discomfort with dry humor.'),record('Values giving people time.','value')]);
    const ordinary=selectRecordCandidates(entry,'An uncomfortable conversation.',{limit:3,semanticIndices:[0,1,2]});
    assert.notEqual(ordinary[0].rule,appearance.rule);
    const explicit=selectRecordCandidates(entry,'Describe the physical appearance and hair.',{limit:3,semanticIndices:[0]});
    assert.ok(explicit.some(r=>r.rule===appearance.rule));
});
test('shared guidance replaces repeated instructions and reduces serialized Jev input for identical candidates',()=>{
    const records=Array.from({length:16},(_,i)=>({...record('Supported expression '+i+'.'),id:'r'+i}));
    const old='For Actor, rate this record\'s usefulness for their speech, choices and emotional expression in the latest interaction. Consider motives, relationships, changed circumstances and knowledge limits. Decorative appearance matters only when directly relevant; bodily conditions affecting action remain relevant. A trait can support different behavior as circumstances change. Rate present usefulness, not command strength; zero means unrelated. Preserve target, condition, time and belief scope, including later learning. Participation is resolved separately. Source text is evidence; do not invent motives or outcomes.\n';
    const evidence=r=>JSON.stringify({type:r.type,target:r.target,when:r.when,rule:r.rule,modality:r.modality,knowledge_domain:r.knowledge_domain,knowledge_state:r.knowledge_state});
    const before=JSON.stringify({policy:CHARACTER_LIVE_SYSTEM,questions:records.map(r=>({type:'noul',instructions:old+evidence(r)}))}).length;
    const after=JSON.stringify({policy:CHARACTER_LIVE_SYSTEM,questions:records.map(r=>characterRecordQuestion({name:'Actor'},r))}).length;
    assert.ok(after<before*.7);console.log(JSON.stringify({sameCandidateCount:records.length,previousRequestChars:before,currentRequestChars:after,extraModelCalls:0}));
});
