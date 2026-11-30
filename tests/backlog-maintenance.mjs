import test from 'node:test';
import assert from 'node:assert/strict';
import {collectionText} from '../src/vendor/100log/collection-source.js';
import {memoryRequest,parseMemoryOperations,applyMemoryOperations} from '../src/vendor/100log/memory-engine.js';
import {resolutionPrompt} from '../src/vendor/100log/collection-prompts.js';

test('collection masks nested, attributed, multiline, self-closing, comment and unfinished tags, keeping prose and offsets',()=>{
    for(const hidden of ['<Scene_Info><small>secret\nnumber</small></Scene_Info>','<x a=">">secret</x>','<!-- secret -->','<x/>','<x>secret','<x a="secret']){
        const text='Public before. '+hidden+(hidden.endsWith('>')?' Public after.':'');
        const masked=collectionText(text,[],true);
        assert.equal(masked.length,text.length);assert.ok(masked.startsWith('Public before.'));
        assert.ok(!masked.includes('secret'));assert.ok(!masked.includes('<'));
    }
    assert.equal(collectionText('2 < 5 and 8 > 3.'),'2 < 5 and 8 > 3.');
    assert.equal(collectionText('A<br>B'),'A B');
    assert.equal(collectionText('A <x>secret</x> B',[{start:'A',end:'B'}]),'');
});

test('excluded markup cannot be used as memory or per-person knowledge evidence',()=>{
    const rows=[{id:3,text:'A real event. <status>secret number</status>',signature:'s'}];
    const raw=JSON.stringify({operations:[{action:'add',kind:'fact',text:'A fact.',sourceId:3,evidence:'secret number',evidenceType:'occurred',confidence:1}]});
    assert.equal(parseMemoryOperations(raw,rows,[],'r',[],{collectorOnly:true}).operations.length,0);
});

test('collection instructions use English memory, original evidence, eligible ranges and no forced quotas',()=>{
    const prompt=memoryRequest([], [{id:2,text:'그는 꽃을 싫어한다고 말했다. <status>secret</status>'}],[],'detailed');
    assert.match(prompt,/in English/);assert.match(prompt,/verbatim in its original language/);
    assert.doesNotMatch(prompt,/latest 100|HIGH RECALL|FINAL COVERAGE|Another extension manages/);
    assert.doesNotMatch(prompt,/secret<\/status>|<status>/);
    assert.match(prompt,/Return \{"operations":\[\]\} when no supported change is needed/);
    assert.ok(prompt.length<9500,'instructions stay compact');
    const review=resolutionPrompt([{id:'p',text:'A visit is promised.',kind:'commitment',sourceSignature:'INTERNAL_SIGNATURE',commitment:{status:'planned',originalText:'A visit is promised.',history:['INTERNAL_HISTORY']}}],[]);
    assert.match(review,/A visit is promised/);assert.match(review,/planned/);
    assert.doesNotMatch(review,/INTERNAL_SIGNATURE|INTERNAL_HISTORY/);
});

test('normalized duplicates are rejected within the batch while new occurrences of closed events remain eligible',()=>{
    const value={facts:[],nameAliases:{}};
    const add={action:'add',kind:'fact',text:'A useful fact.',sourceId:1,sourceText:'A useful fact.',sourceSignature:'s',importance:3,knowledge:{}};
    const result=applyMemoryOperations(value,[add,{...add,text:'Ａ useful fact'}],'r');
    assert.equal(result.added,1);
    value.facts[0].active=false;value.facts[0].archived='completed';
    assert.equal(applyMemoryOperations(value,[{...add,sourceId:2}],'r').added,1);
});
import {memoryWork,collectionInterval,exchangeCount} from '../src/vendor/100log/maintenance-policy.js';
import {applyCollectedMemory} from '../src/vendor/100log/collection-result.js';
import {memoryBatchCheckpoint,restoreMemoryBatch} from '../src/vendor/100log/batch-checkpoint.js';
import {messageSignature,reconcileMemory} from '../src/vendor/100log/memory-engine.js';
import {compactMemoryStore} from '../src/vendor/100log/retention.js';
const exchanges=n=>Array.from({length:n},(_,i)=>[{is_user:true,mes:`Question ${i}`},{is_user:false,mes:`Answer ${i}`}]).flat();
const pending={id:'p',kind:'commitment',active:true,origin:'auto',text:'Dana will visit.',commitment:{status:'planned'},knowledge:{}};
const plan=(n,extra={})=>memoryWork({chat:exchanges(n),auto:{cursor:0,offset:0},facts:[],interval:10,...extra});

test('9/10/20 exchanges and invalid interval migration keep collection separate from resolution',()=>{
    assert.equal(plan(9).mode,'none');assert.equal(plan(10).mode,'collect');
    assert.equal(plan(19,{interval:20}).mode,'none');assert.equal(plan(20,{interval:20}).mode,'collect');
    for(const value of [undefined,1,0,-10,10.5,'bad'])assert.equal(collectionInterval(value),10);
    assert.equal(collectionInterval('20'),20);
    assert.equal(plan(1,{facts:[pending]}).mode,'review');
    assert.equal(plan(10,{facts:[pending]}).mode,'collect');
});

test('group replies, greetings, continue, hidden rows and pure OOC do not inflate exchange cadence',()=>{
    const chat=[{mes:'Greeting'},...exchanges(1),{mes:'Second speaker'},{mes:'Continued answer'}, {is_user:true,mes:'(OOC: translate)'},{mes:'[OOC: translated]'}, {is_user:true,mes:'hidden',is_hidden:true},{mes:'hidden',is_hidden:true}];
    assert.equal(exchangeCount(chat),1);
    chat[2].mes='Replacement swipe';assert.equal(exchangeCount(chat),1);
});

test('NSFW pauses new collection, keeps resolution, and confirmed ending collects the pending range once',()=>{
    const scene={available:true,route:'paused'};
    assert.equal(plan(50,{scene}).mode,'none');assert.equal(plan(50,{scene,facts:[pending]}).mode,'review');
    const auto={cursor:0,offset:0,maintenanceV1:{scenePaused:true}};
    assert.equal(plan(2,{auto,scene:{available:true,route:'normal'}}).mode,'collect');
    auto.cursor=4;auto.maintenanceV1={scenePaused:false,reviewCursor:4};
    assert.equal(plan(2,{auto,scene:{available:true,route:'normal'}}).mode,'none');
    assert.equal(plan(2,{auto:{cursor:0,offset:0,maintenanceV1:{scenePaused:true}},scene:{available:false}}).mode,'none');
});

test('protected and closed memories or stable preferences do not trigger resolution requests',()=>{
    for(const facts of [[{...pending,pinned:true}],[{...pending,origin:'manual'}],[{...pending,archived:'completed'}],[{id:'taste',kind:'fact',active:true,text:'Likes tea.',knowledge:{Dana:'known'}}]])assert.equal(plan(1,{facts}).mode,'none');
    assert.equal(plan(1,{facts:[{...pending,kind:'relationship',resolvable:false}]}).mode,'none');
});

test('resolution only cannot add new facts, alter another ID or discard independently valid operations',()=>{
    const rows=[{id:1,text:'Dana visited the library.',signature:'s'}];
    const operations=[{action:'complete',id:'p',sourceId:1,evidence:rows[0].text,evidenceType:'occurred'}, {action:'add',kind:'fact',text:'A new fact.',sourceId:1,evidence:rows[0].text,evidenceType:'occurred'}, {action:'complete',id:'missing',sourceId:1,evidence:'bad',evidenceType:'occurred'}];
    const result=applyCollectedMemory({raw:JSON.stringify({operations}),rows,contextRows:[],facts:[pending],nameAliases:{},sourceChatId:'r',resolutionOnly:true,targetIds:['p']});
    assert.equal(result.result.archived,1);assert.equal(result.result.added,0);
    assert.equal(result.facts[0].archived,'completed');
});

test('failed batch restores the previous checkpoint without erasing a new cancellation exclusion',()=>{
    const value={facts:[pending],aliasSuggestions:[]},state={autoMemory:{cursor:2,offset:0,journal:[],maintenanceV1:{reviewCursor:2}}};
    const before=memoryBatchCheckpoint(value,state);
    value.facts=[];state.sourceChanges=[{id:'p'}];state.autoMemory.cursor=4;state.autoMemory.maintenanceV1.reviewCursor=4;
    state.autoMemory.maintenanceV1.excludedReplies=[{id:3,signature:'cancelled'}];
    assert.equal(restoreMemoryBatch(before,value,state,state.autoMemory,4,4),true);
    assert.equal(state.autoMemory.cursor,2);assert.equal(state.autoMemory.maintenanceV1.reviewCursor,2);
    assert.equal(value.facts[0].id,'p');assert.equal(state.autoMemory.maintenanceV1.excludedReplies.length,1);
});

test('completion rollback survives compaction and an earlier independently invalidated progress step',()=>{
    const chat=[{mes:'Dana promised Friday.'},{mes:'Dana rescheduled Saturday.'},{mes:'Dana rescheduled Sunday.'},{mes:'Dana cancelled the visit.'}];
    const proof=id=>({sourceId:id,sourceText:chat[id].mes,sourceSignature:messageSignature(chat[id])});
    const value={facts:[{...structuredClone(pending),...proof(0),sourceChatId:'r',text:chat[0].mes}]};
    const state={autoMemory:{cursor:4,offset:0,journal:[]},sourceChanges:[]};
    for(const id of [1,2])applyMemoryOperations(value,[{action:'update',id:'p',kind:'commitment',text:chat[id].mes,progress:'planned',knowledge:{},...proof(id)}],'r',{sourceChanges:state.sourceChanges});
    applyMemoryOperations(value,[{action:'cancel',id:'p',kind:'commitment',...proof(3)}],'r',{sourceChanges:state.sourceChanges});
    compactMemoryStore(value);assert.equal(value.facts.length,0);
    chat[2].mes='Unrelated Sunday conversation.';reconcileMemory(value,state,chat,'r');
    chat[3].mes='No cancellation.';reconcileMemory(value,state,chat,'r');
    assert.equal(value.facts.length,1);assert.equal(value.facts[0].id,'p');assert.equal(value.facts[0].text,chat[1].mes);
    assert.equal(value.facts[0].commitment.status,'planned');
});

import {collectionContext} from '../src/vendor/100log/collection-source.js';
import {compactBulkHiddenMessages} from '../src/vendor/100log/memory-engine.js';
test('long pending ranges retain adjacent context beyond the recent hundred messages',()=>{
    const chat=exchanges(100);
    const rows=collectionContext({chat,name1:'U',name2:'C'},20);
    assert.equal(rows.length,8);assert.equal(rows.at(-1).id,19);
    assert.equal(memoryWork({chat,auto:{cursor:0,offset:0,maintenanceV1:{scenePaused:true}},facts:[],interval:10,scene:{available:true,route:'normal'}}).mode,'collect');
});

test('source rechecks are scoped independently of the regular collection checkpoint',()=>{
    const auto={cursor:100,offset:0,maintenanceV1:{recheck:{start:2,end:4},reviewCursor:100}};
    assert.equal(memoryWork({chat:exchanges(51),auto,facts:[],interval:10}).mode,'recheck');
    assert.equal(auto.cursor,100);
    assert.equal(memoryWork({chat:exchanges(51),auto,facts:[],interval:10,scene:{available:true,route:'paused'}}).mode,'none');
});

test('bulk-hide summarization preserves uncollected positions and can restore a carried source after unhiding',()=>{
    const chat=exchanges(10),sourceId=1,sourceSignature=messageSignature(chat[sourceId]);
    const state={autoMemory:{cursor:12,offset:0,journal:[{start:0,sources:chat.slice(0,12).map((m,id)=>({id,signature:messageSignature(m)})),changes:[]}],maintenanceV1:{scenePaused:true,reviewCursor:12}}};
    const value={facts:[{...structuredClone(pending),sourceId,sourceSignature,sourceChatId:'r',sourceText:chat[sourceId].mes}]};
    for(let i=0;i<8;i++)chat[i].is_hidden=true;
    const result=compactBulkHiddenMessages(value,state,chat,'r');
    assert.equal(result.applied,true);assert.equal(state.autoMemory.cursor,12);
    assert.equal(state.autoMemory.maintenanceV1.scenePaused,true);assert.equal(value.facts[0].summaryCarryover,true);
    for(let i=0;i<8;i++)chat[i].is_hidden=false;
    reconcileMemory(value,state,chat,'r');
    assert.equal(value.facts[0].sourceId,sourceId);assert.equal(value.facts[0].sourceSignature,messageSignature(chat[sourceId]));
});
