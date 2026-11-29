import test from 'node:test';
import assert from 'node:assert/strict';
import {reconcileMemory, messageSignature,applyMemoryOperations,recordMemoryBatch} from '../src/vendor/100log/memory-engine.js';
const chat=texts=>texts.map(mes=>({name:'NPC',mes}));
function fixture(){
 const messages=chat(['금요일에 만나자.','열쇠를 건넸다. 손을 흔들었다.','마차가 도착했다.']);
 const proof=(id,sourceText)=>({sourceId:id,sourceChatId:'room',sourceText,sourceSignature:messageSignature(messages[id])});
 const fact=(id,text,i)=>({id,text,active:true,origin:'auto',...proof(i,text)});
 const facts=[fact('plan','금요일에 만나자.',0),fact('key','열쇠를 건넸다.',1),fact('wave','손을 흔들었다.',1),fact('ride','마차가 도착했다.',2)];
 const value={facts,candidates:[]};
 const state={autoMemory:{cursor:3,offset:0,journal:[{start:0,sources:messages.map((m,id)=>({id,signature:messageSignature(m)})),changes:[]}]}};
 return {messages,proof,value,state};
}
test('one edited sentence in a batch leaves siblings, alternate proof and manual corrections intact',()=>{
 const {messages,proof,value,state}=fixture();
 value.facts.push({...value.facts[1],id:'protected',pinned:true},{...value.facts[1],id:'supported',supportingEvidence:[{...proof(0,'금요일에 만나자.'),evidence:'금요일에 만나자.',sourceChecked:true}]});
 messages[1].mes='손을 흔들었다.';
 assert.ok(reconcileMemory(value,state,messages,'room'));
 assert.deepEqual(value.facts.map(f=>f.id),['plan','wave','ride','protected','supported']);
 assert.equal(value.facts.at(-1).sourceId,0);
 assert.equal(state.autoMemory.cursor,1);
 assert.equal(state.autoMemory.cadenceCursor,3);
 assert.equal(reconcileMemory(value,state,messages,'room'),false);
});
test('middle deletion rebases unchanged facts without copying the old batch',()=>{
 const {messages,value,state}=fixture();messages.splice(1,1);
 reconcileMemory(value,state,messages,'room',{deleted:1,firstDeleted:1});
 assert.deepEqual(value.facts.map(f=>[f.id,f.sourceId]),[['plan',0],['ride',1]]);
});
test('reroll of an update restores the previous commitment after other batches',()=>{
 const {messages,proof,value,state}=fixture();
 const fact=value.facts[0];fact.kind='commitment';
 messages.push({name:'NPC',mes:'토요일에 만나자.'});
 state.sourceChanges=[];
 const result=applyMemoryOperations(value,[{action:'update',id:'plan',kind:'commitment',text:'토요일에 만나자.',...proof(3,'토요일에 만나자.')}],'room',{sourceChanges:state.sourceChanges});
 assert.equal(result.updated,1);
 recordMemoryBatch(state,{rows:[{id:3,signature:messageSignature(messages[3])}],start:3,offset:0,nextCursor:4,nextOffset:0,changes:result.changes});
 state.autoMemory.undoGroup='later';
 messages.push({name:'NPC',mes:'다른 사건'});
 recordMemoryBatch(state,{rows:[{id:4,signature:messageSignature(messages[4])}],start:4,offset:0,nextCursor:5,nextOffset:0,changes:[{id:'unrelated',before:null,after:{id:'unrelated'}}]});
 messages[3].mes='다른 이야기';
 reconcileMemory(value,state,messages,'room');
 assert.equal(value.facts.find(f=>f.id==='plan').text,'금요일에 만나자.');
});
