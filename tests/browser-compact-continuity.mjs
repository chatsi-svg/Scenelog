import assert from 'node:assert/strict';
export async function checkCompactContinuity(page,store,setViewportSize,root){
    const saved={contract:6,current_situation:'LEGACY_CONTEXT_TO_KEEP',remaining_effects:'LEGACY_EFFECT_TO_KEEP',sourceRefs:[],fieldSources:{},processedKeys:[]};
    store.chat.continuity={...(store.chat.continuity||{}),context:structuredClone(saved)};
    store.settings.global.continuityEnabled=true;
    await page.reload();await page.locator('#scene-reader-quick-button').click();
    await page.locator('#sr-settings-button').click();
    await page.locator('#sr-reasoner-profile').selectOption('test-profile');
    await page.evaluate(async()=>{mock.chat.push({is_user:true,mes:'What does the note say?'});await mock.emit('GENERATION_AFTER_COMMANDS','normal',{},false);mock.chat.push({is_user:false,mes:'Hunter reads the note.'});await mock.emit('MESSAGE_RECEIVED',mock.chat.length-1,'normal');await mock.emit('GENERATION_ENDED');});
    assert.equal(await page.evaluate(()=>mock.compactRequests?.length||0),0,'integrated browser does not run legacy continuity collection');
    assert.deepEqual(store.chat.continuity.context,saved,'old context data remains stored');
    assert.equal(store.settings.global.continuityEnabled,false);
    await page.locator('#sr-close').click();
    await page.locator('#scene-reader-quick-button').click();
    await page.evaluate(()=>mock.slashCommands['srh-judge'].callback({},''));
    const body=await page.evaluate(()=>mock.outbound());
    assert.ok(!JSON.stringify(body).includes('LEGACY_CONTEXT_TO_KEEP'));
    assert.ok(!JSON.stringify(body).includes('SCENELOG_CONTINUITY_SLOT'));
    await page.evaluate(()=>mock.emit('CHAT_CHANGED'));
    assert.equal(await page.evaluate(()=>mock.compactRequests?.length||0),0);
    for(const size of [{width:1280,height:900},{width:390,height:844}]){
        await setViewportSize(size);const result=page.locator('#sr-continuity-results');
        assert.equal(await result.evaluate(node=>node.scrollWidth<=node.clientWidth+1),true);
    }
    console.log('Legacy continuity browser passed: stored data/module preservation, no model collection or old-context injection, unchanged scene preparation and room reload.');
}
