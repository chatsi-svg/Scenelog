import assert from 'node:assert/strict';
export async function checkStorageConflict(page,requests){
    const judgeCount=()=>requests.filter(request=>request.url.endsWith('/systemone')).length;
    const prepare=async text=>{
        await page.locator('#send_textarea').fill(text);
        await page.evaluate(()=>mock.emit('GENERATION_AFTER_COMMANDS','normal',{},false));
    };
    await prepare('I ask Hunter about the unopened letter.');
    const original=await page.evaluate(()=>window.SceneReaderHub.diagnostics());
    assert.equal(original.state.status,'prepared');
    await page.evaluate(()=>mock.emit('GENERATION_ENDED'));
    const before=judgeCount();let failedWrites=0;
    await page.route('**/storage/transaction',route=>{
        failedWrites++;
        return route.fulfill({status:409,json:{ok:false,code:'STORAGE_CONFLICT',error:'Synthetic conflict'}});
    });
    await prepare('I ask Hunter about a different letter.');
    assert.equal(failedWrites,1);assert.equal(judgeCount(),before+2,'failed storage does not repeat model inference');
    await page.evaluate(async()=>{
        for(let i=0;i<2;i++)await window.SceneReaderHubBeforeGenerate(mock.chat,100000,()=>{throw Error('unexpected host abort');},'normal');
        await mock.outbound();
    });
    const failed=await page.evaluate(()=>window.SceneReaderHub.diagnostics());
    assert.equal(failedWrites,1);assert.equal(judgeCount(),before+2);
    assert.ok(failed.events.some(event=>event.code==='INTERCEPTOR_PREPARATION_SKIPPED'));
    assert.ok(!failed.events.some(event=>event.cycleId===failed.state.cycleId&&event.code==='INTERCEPTOR_PREPARATION_REUSED'));
    assert.equal(await page.evaluate(()=>mock.prompts['scene-reader-router']||''),'','old scene/person/emotion injection is cleared');
    await page.unroute('**/storage/transaction');
    await page.evaluate(()=>mock.emit('GENERATION_ENDED'));
    await prepare('I ask Hunter about a different letter.');
    await page.evaluate(async()=>{
        await window.SceneReaderHubBeforeGenerate(mock.chat,100000,()=>{throw Error('unexpected host abort');},'normal');
        await mock.outbound();
    });
    const recovered=await page.evaluate(()=>window.SceneReaderHub.diagnostics());
    assert.equal(recovered.state.status,'prepared');
    assert.equal(judgeCount(),before+4,'the next user generation can run normally without a page reload');
    assert.ok(recovered.events.some(event=>event.cycleId===recovered.state.cycleId&&event.code==='PROMPT_OBSERVED'&&event.phase==='request'&&event.scene==='confirmed'));
    console.log('Storage conflict browser passed: failure clears injection, repeated interceptors do not rerun inference, next generation recovers and actual request inclusion is confirmed.');
}
