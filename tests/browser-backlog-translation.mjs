import assert from 'node:assert/strict';
export async function checkBacklogTranslation(page,getBacklog,prefix){
    await page.evaluate(()=>mock.emit('APP_READY'));
    await page.locator('#hundredlog-facts').waitFor({state:'attached'});
    await page.evaluate(async url=>{const {connectBacklogStory}=await import(url);await connectBacklogStory({operationId:'translation',sourceRoom:'empty',targetRoom:ctx.chatId,mode:'continue'});},prefix+'src/vendor/100log/index.js');
    const scope=()=>Object.values(getBacklog().data.characterStores)[0].chatMemoryScopes['test-room'].store;
    getBacklog().data.autoMemory=true;getBacklog().data.translationProvider='google';getBacklog().data.translationProfileId='test-profile';
    scope().facts=[{id:'translation-fact',kind:'fact',active:true,pinned:true,origin:'manual',text:'A lasting memory.',sourceText:'The source sentence.',knowledge:{}}];
    scope().chats['test-room'].collectionExclusions={total:1,items:[{id:'excluded-proposal',action:'add',code:'evidence',text:'An excluded proposal.',sourceText:'An unverified quotation.',sourceChatId:'test-room',sourceId:1}]};
    getBacklog().revision='translation-seed';
    await page.reload();await page.locator('#scene-reader-quick-button').waitFor();
    await page.evaluate(()=>mock.emit('APP_READY'));await page.locator('#hundredlog-facts').waitFor({state:'attached'});
    await page.locator('#scene-reader-quick-button').click();await page.locator('#sr-workspace-backlog').click();
    const requests=[];
    await page.route('**/api/translate/google',route=>{requests.push(route.request().postDataJSON());return route.fulfill({status:200,contentType:'text/plain; charset=utf-8',body:'한국어 번역'});});
    const profilesBefore=await page.evaluate(()=>mock.profileRequestCount||0);
    await page.locator('#hundredlog-translation-provider').selectOption('google');
    await page.locator('#hundredlog-translate-all').click();
    await page.waitForFunction(()=>document.getElementById('hundredlog-translation-status').textContent.includes('2개를 한국어로 번역'));
    assert.equal(requests.length,4);assert.deepEqual(requests.map(x=>x.text),['A lasting memory.','The source sentence.','An excluded proposal.','An unverified quotation.']);
    assert.equal(await page.evaluate(()=>mock.profileRequestCount||0),profilesBefore);
    assert.equal(scope().facts[0].text,'A lasting memory.');assert.equal(scope().facts[0].translatedKo.text,'한국어 번역');
    assert.equal(scope().facts.length,1,'translating an excluded proposal does not approve it');
    const excluded=scope().chats['test-room'].collectionExclusions.items[0];
    assert.equal(excluded.text,'An excluded proposal.');assert.equal(excluded.translatedKo.text,'한국어 번역');
    assert.equal(await page.locator('.hundredlog-excluded-text').textContent(),'한국어 번역');
    assert.equal(await page.locator('#hundredlog-memory-management').evaluate(node=>node.parentElement.id),'sr-backlog-management-slot');
    assert.match(await page.locator('#hundredlog-memory-management').textContent(),/최근 하이드되지 않은 채팅을 처음부터 다시 수집해요/);
    assert.doesNotMatch(await page.locator('#hundredlog-extract').textContent(),/100/);
    await page.unroute('**/api/translate/google');
    await page.route('**/api/translate/google',route=>route.fulfill({status:500,body:'synthetic'}));
    await page.locator('#hundredlog-translate-all').click();
    await page.waitForFunction(()=>document.getElementById('hundredlog-translation-status').textContent.includes('Google 번역 오류 (500)'));
    assert.equal(await page.locator('#hundredlog-translation-status').isVisible(),true);
    assert.equal(scope().facts[0].translatedKo.text,'한국어 번역','failed retranslation preserves previously saved display text');
    assert.equal(await page.evaluate(()=>mock.profileRequestCount||0),profilesBefore,'Google failure never triggers an AI fallback');
    await page.evaluate(async()=>{
        const base=(await import('/scripts/extensions/shared.js')).ConnectionManagerRequestService;
        ctx.ConnectionManagerRequestService=class extends base{
            static async sendRequest(_id,messages){
                mock.translationRequests=(mock.translationRequests||0)+1;
                const inputs=JSON.parse(messages[0].content.split('\n\n').at(-1));
                return {content:JSON.stringify({items:inputs.map(item=>({...item,text:'AI 한국어 번역',sourceText:item.sourceText?'AI 출처 번역':''}))})};
            }
        };
    });
    await page.locator('#hundredlog-translation-provider').selectOption('profile');
    await page.locator('#hundredlog-translate-all').click();
    await page.waitForFunction(()=>document.getElementById('hundredlog-translation-status').textContent.includes('2개를 한국어로 번역'));
    assert.equal(await page.evaluate(()=>mock.translationRequests),1);
    assert.equal(scope().chats['test-room'].collectionExclusions.items[0].translatedKo.text,'AI 한국어 번역');
    assert.equal(scope().facts.length,1);
    console.log('Backlog Google translation passed: visible controls/status, host route, no AI fallback, original preservation, saved Korean display and visible error recovery.');
}
