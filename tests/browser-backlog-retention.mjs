import assert from 'node:assert/strict';
export async function checkBacklogRetention(page,store,getBacklog,prefix){
    store.settings.global.reasonerProfileId='test-profile';
    await page.evaluate(()=>mock.emit('APP_READY'));
    await page.locator('#hundredlog-facts').waitFor({state:'attached'});
    await page.evaluate(async url=>{const {connectBacklogStory}=await import(url);await connectBacklogStory({operationId:'retention',sourceRoom:'empty',targetRoom:ctx.chatId,mode:'continue'});},prefix+'src/vendor/100log/index.js');
    const scope=()=>Object.values(getBacklog().data.characterStores)[0].chatMemoryScopes['test-room'].store;
    const state=()=>scope().chats['test-room'];
    Object.assign(getBacklog().data,{autoMemory:true,reviewEnabled:false,autoCleanup:false});
    scope().facts=[];state().autoMemory={cursor:0,offset:0,journal:[]};getBacklog().revision='retention-seed';
    await page.reload();await page.locator('#scene-reader-quick-button').waitFor();
    await page.evaluate(async()=>{
        mock.chat.splice(0,mock.chat.length,{name:'User',is_user:true,mes:'What is her preference?'},{name:'Hunter',mes:'Dana likes jasmine tea.'});
        ctx.ConnectionManagerRequestService=(await import('/scripts/extensions/shared.js')).ConnectionManagerRequestService;
        await mock.emit('APP_READY');
        mock.memoryReply=()=>({content:JSON.stringify({operations:[{action:'add',kind:'fact',text:'Dana likes jasmine tea.',sourceId:1,evidence:'An incorrectly quoted sentence.',evidenceType:'explicit_statement',importance:3}]})});
    });
    await page.locator('#hundredlog-facts').waitFor({state:'attached'});
    await page.waitForFunction(async prefix=>(await import(prefix+'src/vendor/100log/index.js')).browserTurnEnabled(),prefix);
    const sync=()=>page.evaluate(async prefix=>{const {syncMemories}=await import(prefix+'src/vendor/100log/index.js');await syncMemories({force:true});},prefix);
    await sync();
    assert.equal(scope().facts.length,0);assert.equal(state().pendingMemories?.length,1,JSON.stringify({state:state(),requests:await page.evaluate(()=>mock.memoryRequests),status:await page.evaluate(()=>document.querySelector('#hundredlog-collection-status')?.textContent)}));assert.equal(state().pendingMemories[0].attempted,false);
    assert.equal(await page.evaluate(()=>mock.memoryRequests.length),1,'pending evidence creates no extra request');
    await page.evaluate(()=>{
        mock.chat.push({name:'User',is_user:true,mes:'Then let us walk.'},{name:'Hunter',mes:'They walked on.'});
        mock.memoryReply=prompt=>{
            const rechecks=JSON.parse(prompt.split('These sources permit only the listed rechecks, not unrelated new memories. ')[1].split('\n\n')[0]);
            return {content:JSON.stringify({operations:[],rechecks:rechecks.map(entry=>({entryId:entry.entryId,verdict:'supported',evidence:entry.source.text,evidenceType:'explicit_statement',importance:3,retention:'summary'}))})};
        };
    });
    let failed=false;
    await page.route('**/100log/store/write',async route=>{
        if(!failed){failed=true;await route.fulfill({status:500,json:{error:'synthetic'}});}else await route.continue();
    });
    await sync();
    assert.equal(failed,true);assert.equal(scope().facts.length,0);assert.equal(state().pendingMemories[0].attempted,false,'failed persistence does not consume the review');
    await page.unroute('**/100log/store/write');
    await sync();
    assert.equal(scope().facts.length,1);assert.equal(state().pendingMemories.length,0);
    assert.equal(scope().facts[0].sourceId,1,'review preserves original source identity');
    assert.equal(await page.evaluate(()=>mock.memoryRequests.length),3,'review shares collection; the third request retries only the failed save batch');
    assert.ok(await page.evaluate(()=>mock.memoryRequests[1].includes('RECHECK:')));
    await page.locator('#scene-reader-quick-button').click();await page.locator('#sr-workspace-backlog').click();
    assert.ok(await page.locator('#hundredlog-auto-evict').locator('..').textContent().then(text=>text.includes('기억 한도 초과 시 자동 정리')));
    console.log('Backlog retention browser passed: pending storage excluded from active facts, shared-request verification, failed-save review rollback, original source and control label.');
}
