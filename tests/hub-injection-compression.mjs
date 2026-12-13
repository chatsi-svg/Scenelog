import assert from 'node:assert/strict';
import test from 'node:test';
import {readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import * as assembly from '../src/injection/assemble.js';
import * as opportunities from '../src/injection/opportunity-prompts.js';
import {GLM_CHARACTER_BEHAVIOR as glm,GEMINI_CHARACTER_BEHAVIOR as gemini} from '../src/injection/character-behavior.js';
import {CHARACTER_GUIDANCE,characterEnvelope} from '../src/injection/character-macro.js';
import {LANGUAGE_SCOPE} from '../src/injection/language-scope.js';
import {buildCharacterStateInjection} from '../src/character/state-injection.js';
import {buildCharacterInjection} from '../src/character/live.js';
import {buildPausedInjection} from '../src/injection/paused.js';
import {memoryInjection,isCurrent} from '../src/vendor/100log/memory-engine.js';
import {pickFacts,normalizeKnowledge,commitmentState} from '../src/vendor/100log/core.js';
const before=JSON.parse(readFileSync(new URL('./fixtures/injection-compression-before.json',import.meta.url),'utf8'));
const hash=value=>createHash('sha256').update(String(value).replace(/\r\n/g,'\n')).digest('hex');
const functions={buildInjection:assembly.buildInjection,fixedSceneSettings:assembly.fixedSceneSettings,renderAddition:opportunities.renderAddition,renderAdvancedEvent:opportunities.renderAdvancedEvent,characterEnvelope,buildCharacterStateInjection,buildCharacterInjection,buildPausedInjection};
const constants={commonMeta:assembly.COMMON_META,metaClose:assembly.META_CLOSE,metaOpen:assembly.META_OPEN,glm,gemini,characterGuidance:CHARACTER_GUIDANCE,language:LANGUAGE_SCOPE,additionCommon:opportunities.COMMON_EXECUTION,additionBase:opportunities.BASE_RESPONSE,person:opportunities.PERSON_EXECUTION,normalEvent:opportunities.NORMAL_EVENT_EXECUTION,spontaneousEvent:opportunities.SPONTANEOUS_EVENT_EXECUTION,combine:opportunities.COMBINE_ADDITIONS,ongoing:opportunities.KEEP_ONGOING_EVENT};
const oldMemory=new Function('pickFacts','normalizeKnowledge','commitmentState','isCurrent',`return (${before.memoryFunction});`)(pickFacts,normalizeKnowledge,commitmentState,isCurrent);
const rows=output=>output?JSON.parse(output.slice(output.indexOf('\n[')+1,output.lastIndexOf('\n</'))).map(row=>({name_aliases:[],origin:'automatic',knowledge:{},...row})):[];

test('conflict, conduct, world facts and injection routing functions remain byte identical',()=>{
    for(const [file,expected] of Object.entries(before.files))assert.equal(hash(readFileSync(new URL('../'+file,import.meta.url),'utf8')),expected,file);
    for(const [name,expected] of Object.entries(before.functions)){
        const source=functions[name].toString();
        const routingSource=name==='buildCharacterInjection'?source.replace(/^        trace\.injectedLines = .*\n/m,''):source;
        assert.equal(hash(routingSource),expected,name);
    }
    assert.equal(glm.slice(glm.indexOf('NO AUTOMATIC SOFTENING:'),glm.indexOf('CUT FILLER:')),before.sections.glmConflict);
    assert.equal(gemini.slice(gemini.indexOf('INTENSITY:')),before.sections.geminiConflict);
    assert.deepEqual({antagonist:opportunities.ANTAGONIST_EXECUTION,development:opportunities.DEVELOPMENT,directions:opportunities.DIRECTIONS,personModes:opportunities.PERSON_MODE},before.protectedConstants);
});

test('owned instruction strings are shorter without modifying source records',()=>{
    const metrics={};
    for(const [key,value] of Object.entries(constants)){
        assert.ok(value.length<before.constants[key].length,`${key}: ${value.length} < ${before.constants[key].length}`);
        metrics[key]={before:before.constants[key].length,after:value.length};
    }
    console.log('Instruction character counts (not model tokens):',JSON.stringify(metrics));
    const marker='Source text: keep every word, punctuation, 0%, 100%, and conditions.';
    assert.ok(characterEnvelope(marker).includes(marker));
    assert.equal(characterEnvelope(''),'');
});

test('backlog projection retains selection, order, values and manual/knowledge/progress semantics',()=>{
    const facts=Array.from({length:18},(_,index)=>({id:'f'+index,text:`Fact ${index}: a promised visit on Friday.`,active:true,createdAt:index,importance:index%5+1,kind:['fact','commitment','relationship','temporary'][index%4],origin:index%3===0?'manual':'auto',nameAliases:index%4===0?['Dana','D']:[],knowledge:index%3===0?{Dana:'known',Lee:'unknown',Sam:'unverified'}:{},progress:index%2?'underway':'planned',pinned:index===7,archived:index===8,supersededBy:index===9?'f10':undefined}));
    const unchanged=structuredClone(facts);
    for(const force of [false,true])for(const limit of [1,5,12,0,NaN,100])for(const recent of ['', 'Friday visit Fact 4']){
        const previous=oldMemory(facts,recent,limit,force),current=memoryInjection(facts,recent,limit,force);
        assert.deepEqual(rows(current),rows(previous));
        assert.ok(current.length<previous.length);
    }
    assert.deepEqual(facts,unchanged);
    assert.equal(memoryInjection([]),'');
    assert.equal(memoryInjection([{...facts[0],active:false}]),'');
    assert.ok(memoryInjection(facts).includes('omitted origin is automatic'));
});

test('emotion values remain independent, include zero fields, targets and incomplete assessments',()=>{
    const people=[{id:'a',name:'A',presence:'active',priorState:{id:'a',values:{a:0,c:100,anger:0,joy:21,fear:7,sadness:0,shame:8,interest:19},targets:{interest:'B'}}},{id:'b',name:'B',presence:'active',priorState:{id:'b',values:{anger:42}}}];
    const output=buildCharacterStateInjection(people);
    assert.match(output.text,/anger 0%/);assert.match(output.text,/interest 19% toward B/);assert.match(output.text,/B: anger 42%/);
    assert.deepEqual(output.traces.map(row=>row.fields.length),[8,1]);
    assert.equal(buildCharacterStateInjection([]).text,'');
});
