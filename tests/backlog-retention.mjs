import test from 'node:test';
import assert from 'node:assert/strict';
import {sourceEvidence} from '../src/vendor/100log/evidence.js';
import {selectMemories,projectMemories} from '../src/vendor/100log/memory-selection.js';
import {pendingRechecks,mergePending,pendingReviewReceipts} from '../src/vendor/100log/pending-memories.js';
import {parseMemoryOperations,applyMemoryOperations,memoryRequest,memoryInjection,reconcileMemory,messageSignature,recordMemoryBatch,undoLatestMemoryBatch} from '../src/vendor/100log/memory-engine.js';
import {applyCollectedMemory} from '../src/vendor/100log/collection-result.js';
import {compactMemoryStore} from '../src/vendor/100log/retention.js';
import {resolutionPrompt} from '../src/vendor/100log/collection-prompts.js';
import {memoryBatchCheckpoint,restoreMemoryBatch} from '../src/vendor/100log/batch-checkpoint.js';
const old=(id,kind='fact',importance=3)=>({id,text:id,kind,importance,active:true,origin:'auto',retention:kind==='fact'?'recent':'summary'});
const source={id:1,text:'Dana promised to visit on Friday.',signature:'source1'};
const addition=(text,kind='fact',importance=3)=>({action:'add',text,kind,importance,retention:kind==='fact'?'recent':'summary',sourceId:1,sourceSignature:source.signature,sourceText:source.text,progress:'planned',knowledge:{}});
const parse=operations=>parseMemoryOperations(JSON.stringify({operations}),[source],[],'r',[],{collectorOnly:true});

test('typographic evidence recovers the original quotation without matching changed claims',()=>{
    assert.deepEqual(sourceEvidence('She said “Friday”.\n  Then left.','She said "Friday". Then left.'),{status:'normalized',evidence:'She said “Friday”.\n  Then left.'});
    assert.equal(sourceEvidence('She did not agree.','She did agree.').status,'unverified');
    assert.equal(sourceEvidence('Price: 15.','Price: 51.').status,'unverified');
    const text='She said “Friday”.';
    const parsed=parseMemoryOperations(JSON.stringify({operations:[{action:'add',kind:'fact',text:'She said Friday.',sourceId:1,evidence:'She said "Friday".',evidenceType:'explicit_statement'}]}),[{...source,text}],[],'r',[],{collectorOnly:true});
    assert.equal(parsed.operations[0].sourceText,text);assert.equal(parsed.operations[0].evidenceStatus,'normalized');
});
test('bad citations are pending only for well-formed additions; sibling facts survive',()=>{
    const result=parse([{action:'add',kind:'fact',text:'A promised visit.',sourceId:1,evidence:'mismatch',evidenceType:'explicit_statement'},
        {action:'add',kind:'fact',text:'A valid fact.',sourceId:1,evidence:source.text,evidenceType:'explicit_statement'},
        {action:'add',kind:'fact',text:'No source.',sourceId:99,evidence:'bad',evidenceType:'explicit_statement'},
        {action:'add',kind:'made_up_kind',text:'Malformed.',sourceId:1,evidence:'bad',evidenceType:'explicit_statement'}]);
    assert.equal(result.pending.length,1);assert.equal(result.operations.length,1);assert.equal(result.rejected,2);
    assert.doesNotMatch(memoryInjection([], '',40,true),/promised visit/);
});
test('missing evidence never completes, overwrites or patches an existing fact',()=>{
    const prior={...old('p','commitment'),commitment:{status:'planned'}};
    const result=applyCollectedMemory({raw:JSON.stringify({operations:[{action:'complete',id:'p',sourceId:1,evidence:'bad',evidenceType:'occurred'}]}),rows:[source],contextRows:[],sourceChatId:'r',facts:[prior],resolutionOnly:true,targetIds:['p']});
    assert.equal(result.facts[0].active,true);assert.equal(result.parsed.pending.length,0);
});
test('old ongoing/lasting memories beat recent mundane details regardless of proposal order',()=>{
    const baseline=[old('promise','commitment',5),old('relationship','relationship',5),old('secret','knowledge',4),old('past','fact',3),old('meal','fact',1)];
    const ops=[addition('new meal','fact',1),addition('new promise','commitment',5),{...addition('new preference','fact',4),retention:'summary'}];
    const run=items=>{const value={facts:structuredClone(baseline)};const result=applyMemoryOperations(value,items,'r',{autoEvict:true,memoryLimit:5});return {ids:value.facts.filter(f=>f.active).map(f=>f.text).sort(),result};};
    const a=run(ops),b=run([...ops].reverse());
    assert.deepEqual(a.ids,b.ids);assert.deepEqual(a.ids,['new preference','new promise','promise','relationship','secret']);
    assert.equal(a.result.evicted,2);assert.equal(a.result.added,2);assert.equal(a.result.skipped,1);
});
test('lower-value new facts are deferred rather than evicting existing facts',()=>{
    for(const importance of [1,3]){
        const value={facts:[old('established','fact',5)]};
        const result=applyMemoryOperations(value,[addition('new','fact',importance)],'r',{autoEvict:true,memoryLimit:1});
        assert.equal(result.added,0);assert.equal(result.evicted,0);assert.equal(value.facts[0].active,true);
    }
});
test('age decides only after lasting value, evidence and importance are equal',()=>{
    const value={facts:[old('oldest','fact',3)]};
    const result=applyMemoryOperations(value,[addition('newer','fact',3)],'r',{autoEvict:true,memoryLimit:1});
    assert.equal(result.added,1);assert.equal(result.evicted,1);
    assert.equal(value.facts.find(f=>f.active).text,'newer');
});
test('protected records can exceed configured limit and are never displaced',()=>{
    const facts=[{...old('manual'),origin:'manual'},{...old('locked'),pinned:true}];
    const value={facts};applyMemoryOperations(value,[addition('important','commitment',5)],'r',{autoEvict:true,memoryLimit:1});
    assert.deepEqual(value.facts.map(f=>f.id),['manual','locked']);
});
test('capacity off preserves old records and applies supported closure before new additions',()=>{
    const value={facts:Array.from({length:40},(_,i)=>old('f'+i))};
    assert.equal(applyMemoryOperations(value,[addition('new')],'r',{}).added,0);
    value.facts[0].kind='temporary';
    const result=applyMemoryOperations(value,[addition('new'),{...addition('unused'),action:'archive',id:'f0'}],'r',{});
    assert.equal(result.archived,1);assert.equal(result.added,1);
});
test('reroll restores a capacity-displaced memory after store compaction',()=>{
    const chat=[{mes:'Old observation.',name:'Dana'},{mes:source.text,name:'Dana'}];
    const fact={...old('old','fact',1),sourceId:0,sourceChatId:'r',sourceText:chat[0].mes,sourceSignature:messageSignature(chat[0])};
    const state={sourceChanges:[],autoMemory:{cursor:2,offset:0,journal:[]}};
    const value={facts:[fact],chats:{r:state}};
    const op={...addition('New promise','commitment',5),sourceSignature:messageSignature(chat[1])};
    const result=applyMemoryOperations(value,[op],'r',{autoEvict:true,memoryLimit:1,sourceChanges:state.sourceChanges});
    recordMemoryBatch(state,{rows:[{id:1,signature:messageSignature(chat[1])}],start:1,offset:0,nextCursor:2,nextOffset:0,changes:result.changes});
    compactMemoryStore(value);assert.equal(value.facts.length,1);assert.notEqual(value.facts[0].id,'old');
    chat[1].mes='No visit was arranged.';
    reconcileMemory(value,state,chat,'r');
    assert.deepEqual(value.facts.map(f=>f.id),['old']);assert.equal(value.facts[0].active,true);
});
test('capacity undo preserves an explicit later manual correction',()=>{
    const state={autoMemory:{cursor:2,offset:0,journal:[]}};
    const value={facts:[old('old','fact',1)]};
    const result=applyMemoryOperations(value,[addition('new','commitment',5)],'r',{autoEvict:true,memoryLimit:1});
    recordMemoryBatch(state,{rows:[source],start:1,offset:0,nextCursor:2,nextOffset:0,changes:result.changes});
    const displaced=value.facts.find(f=>f.id==='old');displaced.text='manual correction';displaced.pinned=true;
    undoLatestMemoryBatch(value,state);assert.equal(displaced.text,'manual correction');assert.equal(displaced.pinned,true);
});
test('pending review is bounded and completed judgments do not repeat across reloads',()=>{
    const chat=Array.from({length:6},(_,i)=>({mes:'A distinct fact '+i,name:'Dana'}));
    const entries=chat.map((m,i)=>({id:'p'+i,text:'claim'+i,kind:'fact',sourceId:i,sourceChatId:'r',sourceSignature:messageSignature(m),attempted:false}));
    const selected=pendingRechecks(entries,chat,'r',messageSignature);assert.equal(selected.length,3);
    const merged=mergePending(entries,[],selected.map(entry=>({id:entry.entryId,accepted:false})),chat,'r',messageSignature);
    assert.deepEqual(pendingRechecks(JSON.parse(JSON.stringify(merged)),chat,'r',messageSignature).map(row=>row.entryId),['p3','p4','p5']);
    assert.equal(pendingRechecks(merged,chat,'r',messageSignature,{manual:true}).length,3);
    chat[0].mes='Changed.';assert.equal(mergePending(merged,[],[],chat,'r',messageSignature).length,5);
});
test('pending review excludes hidden/tagged/range-excluded material and stays within source budget',()=>{
    const chat=[{mes:'x'.repeat(1900)},{mes:'<status>hidden secret</status>'},{mes:'Visible [[secret]]'},{mes:'hidden',is_hidden:true}];
    const entries=chat.map((m,i)=>({id:'p'+i,text:'claim',sourceId:i,sourceChatId:'r',sourceSignature:messageSignature(m)}));
    const chosen=pendingRechecks(entries,chat,'r',messageSignature,{excludedRanges:[{start:'[[',end:']]'}]});
    assert.equal(chosen.length,1);assert.equal(chosen[0].source.text,'Visible');
});
test('the same pending evidence does not earn a new attempt by changing whitespace',()=>{
    const chat=[{mes:'Dana likes tea.'}];
    const entry={id:'p',text:'Dana likes tea.',kind:'fact',sourceId:0,sourceChatId:'r',sourceSignature:messageSignature(chat[0])};
    const receipts=pendingReviewReceipts([], [entry],[{id:'p',accepted:false}],chat);
    chat[0].mes='Dana  likes tea.';
    const candidate={...entry,sourceSignature:messageSignature(chat[0])};
    const merged=mergePending([], [candidate],[],chat,'r',messageSignature,receipts);
    assert.equal(pendingRechecks(merged,chat,'r',messageSignature).length,0);
    chat[0].mes='Dana likes tea and confirmed it again.';
    const fresh=mergePending([], [{...entry,sourceSignature:messageSignature(chat[0])}],[],chat,'r',messageSignature,receipts);
    assert.equal(pendingRechecks(fresh,chat,'r',messageSignature).length,1);
    assert.equal(mergePending(fresh,[],[],chat,'r',messageSignature,[],[{text:entry.text,active:true}]).length,0,'a normally collected fact also clears the equivalent pending claim');
});
test('malformed optional corrections do not discard independently valid new memories',()=>{
    const result=applyCollectedMemory({raw:JSON.stringify({operations:[{...addition('Valid.'),evidence:source.text,evidenceType:'occurred'}],rechecks:[null,{},'bad'],reassessments:[null,{},'bad']}),rows:[source],contextRows:[],facts:[],sourceChatId:'r'});
    assert.equal(result.result.added,1);
});
test('pending recheck activates only its listed claim and does not require valid siblings',()=>{
    const entry={entryId:'pending',text:'Dana promised a Friday visit.',kind:'commitment',source};
    const run=evidence=>applyCollectedMemory({raw:JSON.stringify({operations:[],rechecks:[{entryId:'pending',verdict:'supported',evidence,evidenceType:'promise',progress:'planned',importance:5,retention:'summary'},{entryId:'unknown',verdict:'supported',evidence:source.text}]}),rows:[{id:2,text:'Other text.',signature:'s2'}],contextRows:[],sourceChatId:'r',facts:[],recheckEntries:[entry]});
    assert.equal(run(source.text).result.added,1);assert.equal(run('wrong').result.added,0);
});
test('metadata reassessment cannot modify a protected fact or factual content',()=>{
    const input={rows:[source],contextRows:[],sourceChatId:'r',facts:[old('a'),{...old('b'),pinned:true}]};
    const result=applyCollectedMemory({...input,raw:JSON.stringify({operations:[],reassessments:[{id:'a',retention:'summary',importance:5,sourceId:1,evidence:source.text,text:'invented'},{id:'b',retention:'recent',importance:1,sourceId:1,evidence:source.text},{id:'bad',importance:5}]})});
    assert.equal(result.facts[0].text,'a');assert.equal(result.facts[0].retention,'summary');assert.equal(result.facts[1].importance,3);assert.ok(result.receipts.length);
});
test('store failure restores pending counters with facts and source receipts',()=>{
    const value={facts:[old('old')]},state={pendingMemories:[{id:'p',attempted:false}],autoMemory:{cursor:0,offset:0,journal:[]}};
    const checkpoint=memoryBatchCheckpoint(value,state);
    state.pendingMemories[0].attempted=true;value.facts=[];state.autoMemory.cursor=2;
    assert.equal(restoreMemoryBatch(checkpoint,value,state,state.autoMemory,2,undefined),true);
    assert.equal(state.pendingMemories[0].attempted,false);assert.equal(value.facts.length,1);
});
test('prompt projection omits history, translations, internal signatures and verbose knowledge receipts',()=>{
    const record={...old('x','commitment'),translatedKo:{text:'PRIVATE_TRANSLATION'},sourceSignature:'PRIVATE_SIG',knowledgeEvidence:{Dana:{reason:'PRIVATE_REASON'}},commitment:{status:'planned',originalText:'A visit',history:['PRIVATE_HISTORY']}};
    const text=JSON.stringify(projectMemories([record]));assert.doesNotMatch(text,/PRIVATE_/);assert.match(text,/A visit/);
    const prompt=memoryRequest([record],[{...source,signature:'PRIVATE_SOURCE_SIG'}],[],'detailed',{}, {restrictedIds:[1],rejectedMemories:[{text:'Do not restore.',sourceId:1,sourceSignature:'PRIVATE_REJECTION_SIG'}]});
    assert.match(prompt,/overrides intensity/);assert.match(prompt,/Default zero/);assert.doesNotMatch(prompt,/PRIVATE_/);
    assert.doesNotMatch(resolutionPrompt([record],[]),/PRIVATE_/);
    assert.ok(selectMemories([record],1).retained.has('x'));
});
