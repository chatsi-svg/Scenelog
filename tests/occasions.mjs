import assert from 'node:assert/strict';
import {occasionPhase} from '../src/world/occasions.js';
import {seasonalEnabled,seasonalWorldNote} from '../src/world/seasonal.js';

const yearly={id:'birthday',worldId:'current',year:2026,month:1,day:5,name:'Birthday',note:'First together',repeat:'yearly'};
const once={id:'appointment',worldId:'current',year:2027,month:1,day:3,name:'Appointment',note:'Private clinic',repeat:'once'};
const prefs={selectedWorldId:'current',seasonalReferences:[],worldOccasions:[yearly,once]};

assert.equal(seasonalEnabled(prefs,null),true);
assert.match(seasonalWorldNote(prefs,{year:2026,month:12,day:20},null),/Birthday.*within a month/);
assert.match(seasonalWorldNote(prefs,{year:2027,month:1,day:3},null),/Appointment.*today/);
assert.match(seasonalWorldNote(prefs,{year:2027,month:1,day:3},null),/Private clinic/);
assert.equal(occasionPhase(once,{year:2027,month:1,day:5}),'passed');
assert.equal(occasionPhase(once,{year:2027,month:3,day:1}),'expired');
assert.doesNotMatch(seasonalWorldNote(prefs,{year:2027,month:3,day:1},null),/Appointment/);
assert.match(seasonalWorldNote(prefs,{year:2028,month:1,day:5},null),/Birthday.*today/);
assert.equal(seasonalWorldNote({...prefs,selectedWorldId:'other'},{year:2028,month:1,day:5},null),'');
const combined=seasonalWorldNote({...prefs,seasonalReferences:['us_holidays']},{year:2026,month:12,day:25},null);
assert.match(combined,/Christmas/);
assert.match(combined,/Birthday/);
assert.equal((combined.match(/\[SEASONAL_REFERENCE/g)||[]).length,1);
console.log('occasion date and world-scoping checks passed');
