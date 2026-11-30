import assert from 'node:assert/strict';
export async function checkBacklogMaintenance(page,store,getBacklog,prefix){
    store.settings.global.reasonerProfileId='test-profile';
    await page.evaluate(()=>mock.emit('APP_READY'));
    await page.locator('#hundredlog-facts').waitFor({state:'attached'});
    await page.evaluate(async url=>{
        const {connectBacklogStory}=await import(url);
        await connectBacklogStory({operationId:'maintenance',sourceRoom:'empty-source',targetRoom:ctx.chatId,mode:'continue'});
    },prefix+'src/vendor/100log/index.js');
    const scope=()=>Object.values(getBacklog().data.characterStores)[0].chatMemoryScopes['test-room'].store;
    const state=()=>scope().chats['test-room'];
    getBacklog().data.autoMemory=true;getBacklog().data.reviewEnabled=false;getBacklog().data.autoCleanup=false;getBacklog().data.analysisInterval=1;
    scope().facts=[];state().autoMemory={cursor:0,offset:0,journal:[]};getBacklog().revision='maintenance-seed';
    async function reload(chat){
        await page.reload();await page.locator('#scene-reader-quick-button').waitFor();
        await page.evaluate(chat=>{mock.chat.splice(0,mock.chat.length,...chat);ctx.setExtensionPrompt=(key,text)=>{mock.prompts[key]=text;};},chat);
        await page.evaluate(async()=>{ctx.ConnectionManagerRequestService=(await import('/scripts/extensions/shared.js')).ConnectionManagerRequestService;await mock.emit('APP_READY');});await page.locator('#hundredlog-facts').waitFor({state:'attached'});
    }
    await reload([]);
    assert.equal(getBacklog().data.analysisInterval,10,'old low intervals migrate to ten');
    async function turn(input,output){
        await page.evaluate(async ({input,output,prefix})=>{
            mock.chat.push({name:'User',is_user:true,mes:input},{name:'Hunter',mes:output});
            await mock.emit('MESSAGE_RECEIVED',mock.chat.length-1,'normal');
            await mock.emit('GENERATION_ENDED','normal');
            const {syncMemories}=await import(prefix+'src/vendor/100log/index.js');await syncMemories();
        },{input,output,prefix});
    }
    for(let i=0;i<9;i++)await turn('A new question '+i,i===0?'Dana promised to visit the library.':'An ordinary answer '+i);
    assert.equal(await page.evaluate(()=>mock.memoryRequests?.length||0),0);
    await turn('The tenth question','An ordinary tenth answer. <Scene_Info>ignored status</Scene_Info>');
    assert.equal(await page.evaluate(()=>mock.memoryRequests.length),1,'one combined request for a small collection range');
    assert.equal(state().autoMemory.cursor,20);
    assert.ok(await page.evaluate(()=>!mock.memoryRequests[0].includes('ignored status')));
    const chat=await page.evaluate(()=>structuredClone(mock.chat));
    const signature=await page.evaluate(async ({prefix,message})=>(await import(prefix+'src/vendor/100log/memory-engine.js')).messageSignature(message),{prefix,message:chat[1]});
    scope().facts=[{id:'promise',kind:'commitment',active:true,origin:'auto',text:'Dana will visit the library.',sourceChatId:'test-room',sourceId:1,sourceText:chat[1].mes,sourceSignature:signature,knowledge:{},commitment:{status:'planned',originalText:'Dana will visit the library.',history:[]}}];
    getBacklog().revision='resolution-seed';await reload(chat);
    await page.evaluate(()=>{mock.memoryReply=prompt=>{
        const rows=JSON.parse(prompt.split('NEW_MESSAGES: ').at(-1)),source=rows.at(-1);
        return {content:JSON.stringify({operations:[{action:'complete',id:'promise',sourceId:source.id,evidence:source.text,evidenceType:'occurred',reason:'The promised visit occurred.'},{action:'add',kind:'fact',text:'Should not be added by a resolution-only pass.',sourceId:source.id,evidence:source.text,evidenceType:'occurred'}]})};
    };});
    await page.evaluate(async()=>{mock.chat.push({name:'User',is_user:true,mes:'Did she visit?'},{name:'Hunter',mes:'Dana visited the library.'});await mock.emit('MESSAGE_RECEIVED',mock.chat.length-1,'normal');});
    await page.waitForTimeout(550);
    assert.equal(await page.evaluate(()=>mock.memoryRequests?.length||0),0,'received output is not processed before generation completion');
    await page.evaluate(async prefix=>{await mock.emit('GENERATION_ENDED','normal');const {syncMemories}=await import(prefix+'src/vendor/100log/index.js');await syncMemories();},prefix);
    assert.equal(await page.evaluate(()=>mock.memoryRequests.length),1);
    assert.equal(await page.evaluate(()=>mock.memoryRequests[0].startsWith('Review these existing active memories')),true);
    assert.equal(scope().facts.length,0,'closed memories are excluded and extra additions blocked');
    assert.equal(state().autoMemory.cursor,20,'resolution does not advance collection');
    assert.equal(state().autoMemory.maintenanceV1.reviewCursor,22);
    assert.ok(state().sourceChanges.some(c=>c.after.archived==='completed'),'closure proof survives storage compaction');
    await turn('An unrelated question','An unrelated answer.');
    assert.equal(await page.evaluate(()=>mock.memoryRequests.length),1,'no resolution target means no request');
    // A failed collection upload must not advance either checkpoint.
    await page.evaluate(()=>{mock.memoryReply=prompt=>{const rows=JSON.parse(prompt.split('NEW_MESSAGES: ').at(-1)),source=rows.at(-1);return {content:JSON.stringify({operations:[{action:'add',kind:'fact',text:'A useful new memory.',sourceId:source.id,evidence:source.text,evidenceType:'occurred',importance:3}]})};};});
    let failed=false;
    await page.route('**/100log/store/write',async route=>{
        const data=route.request().postDataJSON();
        const room=Object.values(data.document.data.characterStores)[0].chatMemoryScopes['test-room'].store.chats['test-room'];
        if(!failed&&room.autoMemory.cursor>20){failed=true;await route.fulfill({status:500,json:{error:'synthetic'}});}else await route.continue();
    });
    await page.evaluate(async prefix=>{const {syncMemories}=await import(prefix+'src/vendor/100log/index.js');await syncMemories({force:true});},prefix);
    assert.equal(failed,true);assert.equal(state().autoMemory.cursor,20);assert.equal(scope().facts.length,0);
    await page.unroute('**/100log/store/write');
    await page.evaluate(async prefix=>{const {syncMemories}=await import(prefix+'src/vendor/100log/index.js');await syncMemories({force:true});},prefix);
    assert.equal(state().autoMemory.cursor,24);assert.equal(scope().facts.length,1,'retry retains one saved memory');
    assert.ok(await page.evaluate(()=>JSON.parse(mock.memoryRequests.at(-1).split('NEW_MESSAGES: ').at(-1))[0].id===20),'retry starts at the still-uncollected source');
    // The shared scene gate pauses collection without dropping a range older than 100 rows.
    store.chat.sceneIntimacy={route:'paused',phase:'active'};
    await reload(await page.evaluate(()=>structuredClone(mock.chat)));
    for(let i=0;i<60;i++)await turn('During the ongoing scene '+i,'An incidental reaction '+i);
    assert.equal(await page.evaluate(()=>mock.memoryRequests?.length||0),0,'paused scene sends no new collection requests');
    assert.equal(state().autoMemory.cursor,24);
    assert.equal(state().autoMemory.maintenanceV1.scenePaused,true);
    store.chat.sceneIntimacy={route:'normal',phase:'ended'};
    await reload(await page.evaluate(()=>structuredClone(mock.chat)));
    await turn('After the scene','They return to their earlier discussion.');
    assert.equal(state().autoMemory.cursor,146,'all deferred rows are processed in bounded batches');
    assert.equal(state().autoMemory.maintenanceV1.scenePaused,false);
    assert.ok(await page.evaluate(()=>mock.memoryRequests.some(prompt=>prompt.includes('NSFW SOURCE IDS'))),'ending collection uses the existing scene boundaries and strict lasting-impact criterion');
    assert.equal(await page.evaluate(()=>JSON.parse(mock.memoryRequests[0].split('NEW_MESSAGES: ').at(-1))[0].id),24,'the deferred range is not truncated to the recent hundred rows');
    const completedRequests=await page.evaluate(()=>mock.memoryRequests.length);
    await turn('A follow-up','An ordinary follow-up response.');
    assert.equal(await page.evaluate(()=>mock.memoryRequests.length),completedRequests,'scene-end collection is not repeated');
    await page.evaluate(async()=>{
        await mock.emit('GENERATION_AFTER_COMMANDS','normal',{},false);
        mock.chat.push({name:'User',is_user:true,mes:'An interrupted question'},{name:'Hunter',mes:'CANCELLED_PARTIAL_REPLY'});
        await mock.emit('MESSAGE_RECEIVED',mock.chat.length-1,'normal');
        await mock.emit('GENERATION_STOPPED');
    });
    await turn('A completed question after stopping','A completed replacement exchange.');
    await page.evaluate(async prefix=>{const {syncMemories}=await import(prefix+'src/vendor/100log/index.js');await syncMemories({force:true});},prefix);
    assert.ok(await page.evaluate(()=>mock.memoryRequests.every(prompt=>!prompt.includes('CANCELLED_PARTIAL_REPLY'))),'stopped partial output is excluded from later collection and context: '+JSON.stringify({excluded:state().autoMemory.maintenanceV1.excludedReplies,requests:await page.evaluate(()=>mock.memoryRequests.map(prompt=>({newRows:JSON.parse(prompt.split('NEW_MESSAGES: ').at(-1)).filter(row=>row.text.includes('CANCELLED_PARTIAL_REPLY')).map(row=>row.id),context:prompt.split('NEW_MESSAGES: ')[0].includes('CANCELLED_PARTIAL_REPLY')})))}));
    console.log('Backlog browser maintenance passed: 9/10 cadence, interval migration, tagged-source exclusion, single combined collection, per-turn resolution, no-target skip, durable closure proof, failed-save retry checkpoints, long NSFW pause/end ranges and interrupted-output exclusion.');
}
