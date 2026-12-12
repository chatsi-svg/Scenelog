import assert from 'node:assert/strict';
import {createRecordBank} from '../src/character/records.js';

export async function checkEntryUpgrades(page,store,requests,setReview,setViewportSize) {
    const entry={id:'entry-main',kind:'character',npcRole:'',name:'Hunter',source:'Hunter has several distinctive ways of speaking.',selectedLore:[],sourceVisibleToMain:true};
    const records=Array.from({length:20},(_,i)=>({type:'expression',target:'',when:['quiet conversation'],rule:`Uses supported expression ${i}.`,modality:'habit',basis:'explicit',source_ids:['S001'],knowledge_domain:'none',knowledge_state:'none'}));
    entry.recordBank=createRecordBank({entity_type:'character',entity_name:entry.name,records},entry,'browser-entry');
    store.characters={enabled:true,characters:[entry],npcs:[]};
    store.chat={preferences:{settingsContract:4,characterVolume:'basic',npcRecordLimit:3,newGenerationEnabled:false,appearanceChance:0}};
    setReview(()=>.9);
    try{
        await page.reload();await page.locator('#scene-reader-quick-button').click();
        const before=requests.filter(r=>r.url.endsWith('/systemone')).length;
        await page.evaluate(async()=>{mock.chat.splice(0,mock.chat.length,{is_user:true,mes:'Hunter joins a quiet conversation.'});await mock.emit('MESSAGE_SENT',0);await mock.prepare('normal',{},false);await mock.outbound();});
        const calls=requests.filter(r=>r.url.endsWith('/systemone')).slice(before);
        assert.equal(calls.length,2,'same gate and decision calls, no per-entry model calls');
        const decision=calls.at(-1).body,trace=store.chat.lastJudgment.characterTrace[0];
        assert.ok(trace.injectedRuleIds.length>8,JSON.stringify({id:trace.id,candidates:trace.candidateCount,selected:trace.profileIds.length,injected:trace.injectedRuleIds.length,review:trace.reviewStatus,status:trace.recordStatus,personCount:decision.state.character_profiles.people.length}));assert.ok(trace.blockChars<3000);
        assert.match(decision.state.character_profiles.policy,/indirect texture/);
        assert.ok(Object.keys(decision.questions).filter(key=>/^character_\d+_record_/.test(key)).length<=20);
        const outgoing=requests.filter(r=>r.url.endsWith('/api/backends/chat-completions/generate')).at(-1).body;
        assert.match(outgoing.messages.map(m=>m.content).join('\n'),/Uses supported expression/);
        // The separate world bank remains embeddable after all person files are removed.
        store.characters={enabled:true,characters:[],npcs:[]};store.chat.preferences.selectedWorldId='fantasy';
        await page.reload();await page.locator('#scene-reader-quick-button').click();
        await page.locator('#sr-settings-button').click();await page.locator('#sr-settings-tab-shared').click();
        await page.locator('#sr-embedding-rebuild').evaluate(e=>{for(let p=e.parentElement;p;p=p.parentElement)if(p.tagName==='DETAILS')p.open=true;});
        const modelBefore=requests.filter(r=>r.url.endsWith('/systemone')).length;
        const run=async()=>{await page.locator('#sr-embedding-rebuild').click();await page.waitForFunction(()=>!document.getElementById('sr-embedding-rebuild').disabled&&document.getElementById('sr-embedding-progress').textContent.includes('완료'));};
        await run();const requestBefore=requests.length;await run();
        assert.equal(requests.slice(requestBefore).filter(r=>r.url.endsWith('/vector/insert')).length,0,'world-only add reuses valid vectors');
        page.once('dialog',dialog=>dialog.accept());await page.locator('#sr-embedding-full-rebuild').click();
        await page.waitForFunction(()=>!document.getElementById('sr-embedding-rebuild').disabled);
        assert.ok(requests.slice(requestBefore).some(r=>r.url.endsWith('/vector/insert')),'world-only full actually regenerates');
        assert.equal(requests.filter(r=>r.url.endsWith('/systemone')).length,modelBefore,'embedding adds no Jev calls');
        store.chat.preferences.selectedWorldId='current';
        await page.reload();await page.locator('#scene-reader-quick-button').click();
        await page.locator('#sr-settings-button').click();await page.locator('#sr-settings-tab-shared').click();
        await page.locator('#sr-embedding-rebuild').evaluate(e=>{for(let p=e.parentElement;p;p=p.parentElement)if(p.tagName==='DETAILS')p.open=true;});
        const errorsBefore=await page.evaluate(()=>mock.errors.length);
        await page.locator('#sr-embedding-rebuild').click();
        await page.waitForFunction(()=>!document.getElementById('sr-embedding-rebuild').disabled&&document.getElementById('sr-embedding-progress').textContent.includes('기록이 없습니다'));
        assert.equal(await page.evaluate(()=>mock.errors.length),errorsBefore,'empty target is an informational result');
        const empty=await page.evaluate(()=>SceneReaderHub.diagnostics().events.findLast(e=>e.code==='EMBEDDING_NO_TARGETS'||e.errorKind==='EMBEDDING_NO_TARGETS'));
        assert.equal(empty.status,'skipped');assert.equal(empty.phase,'preflight');
        for(const width of [320,390,1280]){
            await setViewportSize({width,height:850});
            await page.locator('#sr-embedding-rebuild').scrollIntoViewIfNeeded();
            assert.ok(await page.locator('#sr-embedding-rebuild').evaluate(e=>{const r=e.getBoundingClientRect();return r.width>=44&&r.height>=32&&r.left>=0&&r.right<=innerWidth+1;}));
        }
        console.log('Entry upgrade browser passed: >8 complete entries by budget, actual outgoing content, exactly two Jev calls, zero-person world add/full, vector reuse and mobile controls.');
    }finally{setReview(null);}
}
