import test from 'node:test';
import assert from 'node:assert/strict';
import {addWorldQuestions,selectedWorldRecords,worldPayload,WORLD_COMPILER_PROMPT} from '../src/world/advanced.js';
import {characterSelectionPolicy,normalizeCharacterSelection} from '../src/character/selection-policy.js';
import {compilerRequest} from '../src/character/records.js';
import {castCompilerPrompt} from '../src/character/bundles.js';
const candidates=Array.from({length:7},(_,i)=>({id:'W'+i,category:'society',when:'During an ordinary visit',rule:i===5?'Useful background 3.':`Useful background ${i}.`}));
const world={id:'sample',prompt:'Short fixed premise.',advanced:{version:1,records:candidates}};
const answers={world_texture_room:{choice:'yes'},...Object.fromEntries(candidates.map((_,i)=>['world_record_'+i,{choice:i===0?'yes':'texture'}]))};

test('world uses one fixed policy, the same bounded candidates and no second validation stage',()=>{
 const request={state:{scope:''},questions:{}};
 const rows=addWorldQuestions(request,world,'A quiet visit');assert.equal(rows.length,7);
 assert.equal(Object.keys(request.questions).length,8);
 assert.deepEqual(Object.keys(request.questions.world_record_0.criteria),['yes','texture','no']);
 assert.match(request.state.scope,/Ordinary contextual evidence counts/);
 assert.match(request.questions.world_texture_room.instructions,/one-to-one presence alone decides nothing/);
});

test('world preserves all direct rules, draws at most two unique fitting optional entries and stays stable per input',()=>{
 const seen=new Set();
 for(let i=0;i<60;i++){
  const options={seed:'turn'+i};const selected=selectedWorldRecords(world,candidates,answers,false,options);
  assert.equal(selected[0],candidates[0]);assert.ok(selected.length>=2&&selected.length<=3);
  assert.equal(new Set(selected.map(row=>row.rule)).size,selected.length);
  assert.deepEqual(selectedWorldRecords(world,candidates,answers,false,options),selected);
  const payload=worldPayload(world,candidates,answers,false,options);for(const row of selected)assert.ok(payload.includes(row.rule));
  seen.add(selected.map(row=>row.id).join(','));
 }
 assert.ok(seen.size>3,'different inputs vary within eligible stored records');
});

test('focused or paused scenes, missing room answers and failed gates add no optional texture; partial answers retain good rules',()=>{
 assert.deepEqual(selectedWorldRecords(world,candidates,answers,false,{allowTexture:false}),[candidates[0]]);
 for(const choice of ['no','invalid',undefined])assert.deepEqual(selectedWorldRecords(world,candidates,{...answers,world_texture_room:{choice}}),[candidates[0]]);
 assert.deepEqual(selectedWorldRecords(world,candidates,answers,true),[]);
 assert.equal(worldPayload(world,candidates,answers,true),world.prompt);
 const partial={...answers,world_record_2:{choice:'invalid'}};assert.equal(selectedWorldRecords(world,candidates,partial)[0],candidates[0]);
});

test('world adds nothing when no fitting optional entry is supplied and never repeats the fixed premise',()=>{
 const allNo={world_texture_room:{choice:'yes'},world_record_0:{choice:'yes'}};
 assert.deepEqual(selectedWorldRecords(world,candidates,allNo),[candidates[0]]);
 const repeated=[...candidates,{id:'same',rule:world.prompt}];
 assert.ok(!selectedWorldRecords(world,repeated,{...answers,world_record_7:{choice:'texture'}}).some(row=>row.id==='same'));
});

test('character choices change scope instructions without stricter response thresholds or randomized record selection',()=>{
 assert.equal(normalizeCharacterSelection(undefined),'balanced');assert.equal(normalizeCharacterSelection('bad'),'balanced');
 assert.match(characterSelectionPolicy('strict'),/Implicit narrative evidence counts/);
 assert.match(characterSelectionPolicy('balanced'),/Subtle and ordinary reactions count/);
 assert.match(characterSelectionPolicy('rich'),/no quota or random additions/);
 assert.equal(new Set(['strict','balanced','rich'].map(characterSelectionPolicy)).size,3);
});

test('all creators recommend rule-body length without truncating conditions or changing import limits',()=>{
 for(const kind of ['character','persona','npc']){
  const prompt=compilerRequest({id:kind,kind,name:'Sample',source:'A concise sample sheet.',selectedLore:[]});
  assert.match(typeof prompt==='string'?prompt:JSON.stringify(prompt),/150–350 English characters/);
 }
 assert.match(castCompilerPrompt({kind:'character',name:'Sample',source:'Synthetic cast',selectedLore:[]},['Aster','Birch']),/150–350 English characters/);
 assert.match(WORLD_COMPILER_PROMPT,/150–350 English characters/);
 assert.match(WORLD_COMPILER_PROMPT,/not a minimum, hard cap/);
 assert.match(WORLD_COMPILER_PROMPT,/longer/);
 assert.match(WORLD_COMPILER_PROMPT,/1–2,400 characters/);
});
