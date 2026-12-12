import assert from 'node:assert/strict';

export async function checkWorldPromptLanguage(page,requests,setGate) {
    await page.locator('#scene-reader-quick-button').click();
    await page.locator('[data-sr-tab="world"]').click();
    const before=requests.filter(r=>r.url.endsWith('/systemone')).length;
    for(const [id,display,title,paused] of [
        ['campus-us','미국 대학·캠퍼스','US university and campus',false],
        ['campus-uk','영국 대학·캠퍼스','UK university and campus',true],
        ['custom-general-world','일반세계','General world',false],
    ]){
        await Promise.all([page.waitForResponse(r=>r.url().endsWith('/chat')||r.url().endsWith('/transaction')),page.locator('#sr-world-profile').selectOption(id)]);
        assert.equal(await page.locator('#sr-world-profile option:checked').textContent(),display);
        setGate(paused?{level:'4',phase:'active'}:{level:'0',phase:'ended'});
        await page.evaluate(async({id,paused})=>{
            await mock.emit('GENERATION_ENDED');
            mock.chat.push({name:'User',is_user:true,mes:paused?'An explicit sexual interaction begins.':'We discuss ordinary life in '+id+'.'});
            await mock.emit('MESSAGE_SENT',mock.chat.length-1);
            await mock.prepare('normal',{},false);
            await mock.outbound();
        },{id,paused});
        const body=requests.filter(r=>r.url.endsWith('/api/backends/chat-completions/generate')).at(-1).body;
        const text=body.messages.map(message=>message.content).join('\n');
        assert.ok(text.includes('Active world: '+title+'.'),id);
        assert.doesNotMatch(text,/[\p{Script=Hangul}]/u,id+' outbound request must not contain UI labels');
        const receipt=await page.evaluate(()=>SceneReaderHub.diagnostics().events.findLast(e=>e.code==='PROMPT_OBSERVED'&&e.phase==='request'));
        assert.equal(receipt.scene,'confirmed');
    }
    const calls=requests.filter(r=>r.url.endsWith('/systemone')).slice(before);
    assert.equal(calls.length,5,'two ordinary turns and one paused turn; no translation calls');
    setGate(null);
    console.log('World language browser passed: Korean selection labels, English actual ordinary/paused world titles and complete outgoing synthetic prompts, unchanged model calls.');
}
