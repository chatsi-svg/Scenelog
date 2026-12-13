import assert from 'node:assert/strict';

export async function checkWorldEntries(page,requests,store,setWorldChoice) {
    await page.locator('#scene-reader-quick-button').click();
    await page.locator('[data-sr-tab="flow"]').click();
    assert.equal(await page.locator('#sr-world-manager-list, #sr-world-advanced-json, #sr-world-new, #sr-world-selection-mode').count(),0);
    assert.equal(await page.locator('#sr-tab-flow #sr-world-profile').count(),1);
    await Promise.all([page.waitForResponse(r=>r.url().endsWith('/chat')||r.url().endsWith('/transaction')),page.locator('#sr-world-profile').selectOption('custom-omegaverse')]);
    setWorldChoice('yes');
    await page.locator('[data-sr-tab="characters"]').click();
    assert.equal(await page.locator('#sr-tab-characters #sr-character-selection-mode').count(),1);
    for(const [mode,phrase] of [['strict','prioritize records that directly shape'],['balanced','concretely shape feelings'],['rich','give this interaction individuality']]){
        await Promise.all([page.waitForResponse(r=>r.url().endsWith('/chat')||r.url().endsWith('/transaction')),page.locator('#sr-character-selection-mode').selectOption(mode)]);
        assert.equal(store.chat.preferences.characterSelectionMode,mode);
        const before=requests.filter(r=>r.url.endsWith('/systemone')).length;
        await page.evaluate(async mode=>{
            await mock.emit('GENERATION_ENDED');
            mock.chat.push({name:'User',is_user:true,mes:'The Alpha rests after an established rut and discusses local customs. '+mode});
            await mock.emit('MESSAGE_SENT',mock.chat.length-1);
            await mock.prepare('normal',{},false);await mock.outbound();
        },mode);
        const calls=requests.filter(r=>r.url.endsWith('/systemone')).slice(before);
        assert.equal(calls.length,2,'existing world gate plus character decision only');
        const gate=calls.find(r=>r.body.state?.world_record_candidates?.length);
        assert.ok(gate.body.questions.world_texture_room);
        assert.match(gate.body.state.scope,/Select directly needed world rules/);
        const decision=calls.find(r=>r.body.state?.character_profiles);
        assert.ok(decision.body.state.character_profiles.policy.includes(phrase),'chosen scope reaches the existing request');
        assert.ok(gate.body.state.world_record_candidates.length<=12);
        const outgoing=requests.filter(r=>r.url.endsWith('/api/backends/chat-completions/generate')).at(-1).body;
        assert.match(outgoing.messages.map(m=>m.content).join('\n'),/OMEGAVERSE|Omegaverse/);
        const worldResult=await page.locator('#sr-world-turn-results').textContent();
        assert.match(worldResult,/현재 세계관/,'world result identifies the selected world');
        assert.match(worldResult,/실제 전송문 포함 확인/,'world result distinguishes prepared content from the sent request');
        assert.match(worldResult,/개 후보 → .*개 적용/,'world result displays candidate and applied counts');
        assert.match(await page.locator('#sr-world-turn-results').textContent(),/Jev 직접 관련 · 확신도 .* → 주입/,'world result exposes each selected Jev choice and confidence');
    }
    setWorldChoice('texture');
    await page.evaluate(async()=>{
        await mock.emit('GENERATION_ENDED');
        mock.chat.push({name:'User',is_user:true,mes:'An unhurried public visit leaves room for an ordinary local custom.'});
        await mock.emit('MESSAGE_SENT',mock.chat.length-1);await mock.prepare('normal',{},false);await mock.outbound();
    });
    const optional=store.chat.lastJudgment.worldSelection.appliedIds;
    assert.ok(optional.length>=1&&optional.length<=2,'real Hub applies only one or two eligible texture records');
    assert.deepEqual(store.chat.lastJudgment.worldSelection.appliedIds,optional);
    const savedPayload=store.chat.lastJudgment.worldPayload;
    await page.evaluate(()=>mock.outbound());
    assert.equal(store.chat.lastJudgment.worldPayload,savedPayload,'reassembly cannot accumulate or redraw texture');
    setWorldChoice('yes');
    await page.locator('[data-sr-tab="flow"]').click();
    await page.locator('#sr-advanced-enabled').check();
    await page.locator('#sr-world-advanced').evaluate(e=>e.open=true);
    await page.locator('#sr-world-advanced-copy').click();
    const prompt=await page.evaluate(()=>navigator.clipboard.readText());
    assert.match(prompt,/A category is a grouping label/);
    assert.match(prompt,/150–350 English characters/);
    assert.match(prompt,/"format":"scene-reader-world"/);
    assert.doesNotMatch(prompt,/WORLD SOURCE DATA/);
    const original=JSON.stringify(store.settings.worlds);
    await page.locator('#sr-world-advanced-file').setInputFiles({name:'invalid.json',mimeType:'application/json',buffer:Buffer.from('{invalid')});
    await page.waitForFunction(()=>document.getElementById('sr-world-advanced-status').textContent.includes('처리 실패'));
    assert.equal(JSON.stringify(store.settings.worlds),original);
    await page.evaluate(()=>mock.errors=[]);
    const world={format:'scene-reader-world',version:1,name:'Uploaded synthetic world',short_description:'A synthetic test world.',fixed_rules:'No new rules are invented.',franchise:false,calendar_topics:[],records:[]};
    await page.locator('#sr-world-advanced-file').setInputFiles({name:'synthetic.json',mimeType:'application/json',buffer:Buffer.from(JSON.stringify(world))});
    await page.waitForFunction(()=>document.getElementById('sr-world-advanced-status').textContent.includes('저장 완료'));
    assert.equal(store.settings.worlds.find(w=>w.name===world.name).advanced.records.length,0);
    await page.reload();
    await page.locator('#scene-reader-quick-button').click();
    await page.locator('[data-sr-tab="characters"]').click();
    assert.equal(await page.locator('#sr-character-selection-mode').inputValue(),'rich','mode survives reload');
    console.log('Entry scope browser passed: separate world/character tabs, three character modes, one fixed world policy, existing two calls, outgoing content, file-only creator and reload.');
}
