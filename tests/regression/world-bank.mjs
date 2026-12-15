import assert from 'node:assert/strict';
import { parseAdvancedWorld, advancedWorldToStored, storedWorldToJson, worldCandidates, addWorldQuestions, worldPayload, WORLD_COMPILER_PROMPT, WORLD_CALENDAR_TOPICS } from '../../src/world/advanced.js';
import { seasonalWorldNote } from '../../src/world/seasonal.js';
import { allWorlds, INITIAL_CUSTOM_WORLDS, saveCustomWorlds, loadCustomWorlds } from '../../src/world/catalog.js';
import { BUILTIN_WORLDS } from '../../src/world/advanced-library.js';
const raw = {format:'scene-reader-world',version:1,name:'Garden',short_description:'A garden with a moonlit gate.',fixed_rules:'Physical limits apply.',franchise:false,calendar_topics:[],records:[{id:'W001',category:'mechanism',when:'Moonlight reaches the gate.',keywords:['moonlight'],rule:'The gate opens.',source_quote:'The gate opens.'}]};
const parsed = parseAdvancedWorld('\uFEFF```json\n'+JSON.stringify(raw)+'\n```');
const world = advancedWorldToStored(parsed,'garden');
for(const topic of WORLD_CALENDAR_TOPICS){
    const seasonal=parseAdvancedWorld({...raw,calendar_topics:[topic]});
    assert.deepEqual(parseAdvancedWorld(storedWorldToJson(advancedWorldToStored(seasonal,'calendar'))).calendar_topics,[topic]);
    assert.ok(WORLD_COMPILER_PROMPT.includes(`calendar_topics may contain only ${WORLD_CALENDAR_TOPICS.join(', ')}`),'all prompt instructions must accept the same country calendars as the parser');
}
assert.deepEqual(parseAdvancedWorld(storedWorldToJson(world)),parsed);
for (const mutate of [r=>r.version=9,r=>r.records.push(r.records[0]),r=>r.records[0].category='123 bad!',r=>r.records[0].when='',r=>r.records[0].source_quote='',r=>r.calendar_topics=['unknown'],r=>r.records[0].rule='x'.repeat(2401)]) {
    const invalid=structuredClone(raw);mutate(invalid);assert.throws(()=>parseAdvancedWorld(invalid));
}
const request={state:{scope:'Current scene.'},questions:{}};
const candidates=addWorldQuestions(request,world,'Moonlight falls on the gate.');
assert.equal(candidates.length,1);assert.equal(request.state.world_record_candidates[0].source_quote,undefined);
assert.deepEqual(request.state.world_context,{name:world.name,short_description:world.hint});
assert.ok(!JSON.stringify(request.state).includes('Physical limits apply.'),'the gate receives the short description, not the full world source');
assert.equal(worldPayload(world,candidates,{world_record_0:{choice:'no'}}),'World context: A garden with a moonlit gate.\n\nPhysical limits apply.');
assert.match(worldPayload(world,candidates,{world_record_0:{choice:'yes'}}),/Scope: Moonlight reaches the gate\.\nThe gate opens\./);
assert.equal(worldPayload(world,[],{},true),'World context: A garden with a moonlit gate.\n\nPhysical limits apply.','failed selection applies context and fixed world rules without unverified entries');
const many={advanced:{version:1,records:Array.from({length:30},(_,i)=>({...raw.records[0],id:`W${i}`,keywords:[i===29?'needle':'other']}))}};
assert.equal(worldCandidates(many,'needle').length,12);assert.equal(worldCandidates(many,'needle')[0].id,'W29');
assert.equal(worldCandidates(many,'unrelated scene',12,[29])[0].id,'W29','embedding hit reaches world applicability check even without matching words');
assert.equal(worldCandidates(many,'unrelated scene',12,[29]).length,1,'semantic retrieval does not fill a quota with unrelated rules');
const worlds=allWorlds(BUILTIN_WORLDS,[]);
for (const source of BUILTIN_WORLDS) {
    const bank=worlds.find(w=>w.id===source.id);
    assert.ok(bank,source.id);
    if(!bank.advanced)continue;
    assert.ok(bank.advanced.records.length>0,source.id);
    assert.doesNotThrow(()=>parseAdvancedWorld(storedWorldToJson(bank)),source.id);
}
for(const id of ['harry-potter','omegaverse','shapeshifter','romance-fantasy-magic']) assert.ok(worlds.find(w=>w.id===id).advanced?.records.length>0,id);
const edited={...INITIAL_CUSTOM_WORLDS.find(w=>w.id==='custom-harry-potter'),prompt:'My edited canon.'};
assert.equal(allWorlds([], [edited])[0].prompt,edited.prompt,'user-edited legacy world is preserved even with legacy ID');
assert.equal(allWorlds([], INITIAL_CUSTOM_WORLDS).length,0,'unmodified legacy initial worlds are hidden');
let saved=null;globalThis.localStorage={getItem:()=>saved,setItem:(_,v)=>{saved=v;}};
assert.ok(saveCustomWorlds([world]));assert.deepEqual(loadCustomWorlds()[0],world);
const before=saved;assert.equal(saveCustomWorlds([{...world,advanced:{...world.advanced,version:9}}]),false);assert.equal(saved,before);
const date={year:2026,month:10,day:30};
assert.equal(seasonalWorldNote({},date,null),'');
const prefs={seasonalReferences:['us_holidays','college_football','us_university']};
assert.equal(seasonalWorldNote(prefs,null,null),'');
assert.match(seasonalWorldNote(prefs,date,null),/Halloween[\s\S]*college football[\s\S]*US university/);
assert.doesNotMatch(seasonalWorldNote(prefs,date,{advanced:{calendar_topics:['holidays','us_university']}}),/Halloween|US university/);
assert.match(seasonalWorldNote({seasonalReferences:['us_holidays']},{year:2026,month:4,day:5},null),/Easter/);
assert.match(seasonalWorldNote({seasonalReferences:['us_holidays']},{year:2026,month:12,day:25},null),/Christmas/);
assert.equal(seasonalWorldNote({seasonalReferences:['us_holidays']},{year:2026,month:6,day:9},null),'');
console.log('World bank passed: preserved sources, scoped selection, persistence and confirmed-date seasonal deduplication.');

const harry=worlds.find(w=>w.id==='harry-potter');
assert.equal(harry.seasonalProfile,undefined,'world selection does not enable Hogwarts calendar');
assert.ok(harry.prompt.length>0,'fixed rules stay intact');
assert.equal(seasonalWorldNote({},date,harry),'','world alone adds no monthly materials');
const harryBefore=JSON.stringify(harry);
assert.match(seasonalWorldNote({seasonalReferences:['hogwarts']},date,harry),/Hogwarts:.*Halloween/);
assert.equal(JSON.stringify(harry),harryBefore,'optional calendar never rewrites the world');
assert.match(seasonalWorldNote({seasonalReferences:['hogwarts']},date,edited),/Hogwarts:/,'edited world can use explicit optional calendar');
