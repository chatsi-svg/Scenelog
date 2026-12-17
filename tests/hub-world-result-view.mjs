import assert from 'node:assert/strict';
import {createJudgmentView} from '../src/ui/results/judgment.js';

const root={innerHTML:''};
const judgment={worldId:'world-a',worldPayload:'World context: A town\n\nFixed rule\n\nApply the following world rules only within their stated conditions; their presence does not establish an event or grant character knowledge.\n\nScope: At night\nOpen at night.',worldSelection:{candidateIds:['a','b'],appliedIds:['a'],status:'selected'},rawChoices:{world_record_0:{choice:'yes',confidence:.9},world_record_1:{choice:'no',confidence:.8}}};
let ownerUnlocked = false;
const caption={textContent:''};
const view=createJudgmentView({document:{getElementById:id=>id==='sr-caption-world'?caption:root},readState:()=>({settings:{ownerUnlocked}}),record:()=>({lastJudgment:judgment}),getWorldName:()=> 'Town',getWorldBase:()=>({prompt:'Fixed rule',hint:'A town'}),getWorldRecords:()=>[{id:'a',category:'Access',when:'At night',rule:'Open at night.'},{id:'b',category:'Weather',when:'In winter',rule:'Snowy.'}],getWorldReceipt:()=>({world:'confirmed'}),escapeHtml:value=>String(value).replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;')});
view.renderWorldTurnResults();
assert.match(root.innerHTML,/2개 후보 → 1개 적용/);
assert.match(root.innerHTML,/세계관 기록 판정 완료/);
assert.match(root.innerHTML,/실제 전송문 포함 확인/);
assert.match(root.innerHTML,/통과한 기록/);
assert.match(root.innerHTML,/Open at night/);
assert.match(root.innerHTML,/이번 장면에서 제외/);
assert.match(root.innerHTML,/<summary>전체 세계관 주입문<\/summary>/);
assert.doesNotMatch(root.innerHTML,/토큰/);
assert.doesNotMatch(caption.textContent,/토큰/);

ownerUnlocked = true;
view.renderWorldTurnResults();
assert.match(root.innerHTML,/전체 세계관 주입문 · .*?자 \(약 \d+토큰\)/);
assert.match(caption.textContent,/약 \d+토큰/);
console.log('world result view checks passed');
