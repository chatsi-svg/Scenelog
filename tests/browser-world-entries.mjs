import assert from 'node:assert/strict';

export async function checkWorldEntries(page,requests,store,setWorldChoice) {
    await page.locator('#scene-reader-quick-button').click();
    await page.locator('[data-sr-tab="flow"]').click();
    assert.equal(await page.locator('#sr-world-manager-list').count(),0);
    assert.equal(await page.locator('#sr-world-advanced-json').count(),0);
    assert.equal(await page.locator('#sr-world-new').count(),0);
    await page.locator('#sr-world-selection-mode').waitFor({state:'visible'});
    await Promise.all([page.waitForResponse(r=>r.url().endsWith('/chat')||r.url().endsWith('/transaction')),page.locator('#sr-world-profile').selectOption('custom-omegaverse')]);
    setWorldChoice('yes');
    for(const [mode,phrase] of [['strict','Omit optional setting texture'],['balanced','concretely shape the present interaction'],['rich','Do not fill a quota']]){
        await Promise.all([page.waitForResponse(r=>r.url().endsWith('/chat')||r.url().endsWith('/transaction')),page.locator('#sr-world-selection-mode').selectOption(mode)]);
        assert.equal(store.chat.preferences.worldSelectionMode,mode);
        const before=requests.filter(r=>r.url.endsWith('/systemone')).length;
        await page.evaluate(async mode=>{
            await mock.emit('GENERATION_ENDED');
            mock.chat.push({name:'User',is_user:true,mes:'The Alpha rests and recovers after an established rut. We discuss local customs. '+mode});
            await mock.emit('MESSAGE_SENT',mock.chat.length-1);
            await mock.prepare('normal',{},false);
            await mock.outbound();
        },mode);
        const calls=requests.filter(r=>r.url.endsWith('/systemone')).slice(before);
        const gates=calls.filter(r=>r.body.state?.world_record_candidates?.length);
        assert.equal(gates.length,1,'one world gate per request');
        assert.ok(gates[0].body.state.scope.includes(phrase),mode+' reaches the actual Jev request');
        assert.match(gates[0].body.state.scope,/do not invent active states/);
        assert.ok(gates[0].body.state.world_record_candidates.length<=12);
        const outgoing=requests.filter(r=>r.url.endsWith('/api/backends/chat-completions/generate')).at(-1).body;
        assert.match(outgoing.messages.map(m=>m.content).join('\n'),/OMEGAVERSE|Omegaverse/);
    }
    await page.locator('#sr-world-advanced').evaluate(e=>e.open=true);
    await page.locator('#sr-world-advanced-copy').click();
    const prompt=await page.evaluate(()=>navigator.clipboard.readText());
    assert.match(prompt,/A category is a grouping label/);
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
    await page.locator('[data-sr-tab="flow"]').click();
    assert.equal(await page.locator('#sr-world-selection-mode').inputValue(),'rich','mode survives reload');
    console.log('World entry browser passed: three saved modes reach actual Jev requests and outgoing prompts; bounded questions, file-only creator and reload.');
}
