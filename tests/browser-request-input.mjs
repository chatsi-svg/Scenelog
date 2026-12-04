import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';

export async function checkRequestInput(page,requests) {
    const manifest=JSON.parse(await readFile(new URL('../manifest.json',import.meta.url),'utf8'));
    assert.ok(manifest.loading_order>1000,'ST runs the reader after sseukssak 1.1.2 (order 1000)');
    const judges=()=>requests.filter(r=>r.url.endsWith('/systemone'));
    // The chat-copy mutation is the public sseukssak 1.1.2 interceptor contract.
    // No saved chat write and no second direct model injection.
    await page.evaluate(()=>{
        mock.chat.push({is_user:true,name:'User',mes:'I open the library door.'},{is_user:false,name:'Hunter',mes:'Hunter follows me inside.'});
        mock.sseukssak=(chat,suffix)=>{
            const index=chat.findLastIndex(message=>message.is_user);
            if(index<0)chat.push({is_user:true,is_system:false,name:ctx.name1,mes:suffix});
            else chat[index]={...chat[index],mes:chat[index].mes+'\n\n'+suffix};
        };
        mock.requestInputTurn=async(suffix,type='normal')=>{
            await mock.emit('GENERATION_AFTER_COMMANDS',type,{},false);
            const copy=mock.chat.map((m,index)=>({...m,index}));
            if(suffix)mock.sseukssak(copy,suffix);
            mock.lastCopy=copy;
            await window.SceneReaderHubBeforeGenerate(copy,100000,()=>{throw Error('unexpected abort')},type);
        };
    });
    const original=await page.evaluate(()=>structuredClone(mock.chat));
    const before=judges().length;
    await page.evaluate(()=>mock.requestInputTurn('[(OOC: Keep the silver library key relevant.)]'));
    assert.equal(judges().length,before+2);
    assert.match(judges().at(-1).body.state.meta_guidance.current,/silver library key/);
    assert.doesNotMatch(judges().at(-1).body.state.recent_roleplay,/silver library key/);
    await page.evaluate(async()=>{
        await window.SceneReaderHubBeforeGenerate(mock.lastCopy,100000,()=>{},'normal');
        mock.outboundChat=mock.lastCopy;
        await mock.outbound();
        delete mock.outboundChat;
    });
    assert.equal(judges().length,before+2,'one scene check and one decision, even with repeated callbacks');
    const receipt=await page.evaluate(()=>window.SceneReaderHub.diagnostics());
    assert.ok(receipt.events.some(e=>e.code==='PROMPT_OBSERVED'&&e.phase==='request'&&e.scene==='confirmed'));
    assert.deepEqual(await page.evaluate(()=>mock.chat),original);
    // Once mode ends; the next request has no temporary instruction.
    await page.evaluate(()=>mock.emit('GENERATION_ENDED'));
    await page.evaluate(()=>mock.requestInputTurn());
    assert.equal(judges().length,before+4);assert.equal(judges().at(-1).body.state.meta_guidance.current,'');
    // Continuous mode is supplied anew, not accumulated into the original.
    for(let i=0;i<2;i++){
        await page.evaluate(()=>mock.emit('GENERATION_ENDED'));
        await page.evaluate(()=>mock.requestInputTurn('[(OOC: Keep the silver library key relevant.)]'));
    }
    assert.equal(judges().length,before+6,'same continuous input reuses its judgment');
    assert.deepEqual(await page.evaluate(()=>mock.chat),original);
    await page.evaluate(()=>mock.emit('GENERATION_STOPPED'));
    console.log('Request input browser passed: sseukssak copy/OOC, one-shot/continuous, no duplicate calls, actual transmitted injection, cancellation and original chat preserved.');
}
