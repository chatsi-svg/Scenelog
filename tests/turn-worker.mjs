import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp, rm, readdir} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {setTimeout as sleep} from 'node:timers/promises';
import worker from '../server-plugin/turn-worker.cjs';

test('a detached turn is collected after its client leaves; same-room retries do not generate twice', async t => {
    const root = await mkdtemp(path.join(tmpdir(),'scenelog-turn-'));
    t.after(() => rm(root,{recursive:true,force:true}));
    const steps = [];
    let finish, current = 'v1';
    const host = {
        sourceIsCurrent: async ({source}) => current === source,
        prepare: async () => {steps.push('prepare');return 'prompt';},
        generate: async () => {steps.push('generate');return new Promise(resolve=>{finish=resolve;});},
        review: async (_,text) => {steps.push('review');return text+' reviewed';},
        saveReply: async (_,text) => {steps.push('save');assert.equal(text,'reply reviewed');return {index:3};},
        collect: async (_,receipt) => {steps.push('collect');assert.equal(receipt.index,3);},
    };
    const {submit,status} = worker.createTurnWorker(host);
    async function wait(check) {
        for(let i=0;i<300;i++){if(await check())return;await sleep(10);}
        assert.fail('server worker timed out');
    }
    const input = {room:'room',source:'v1',jobId:'job1'};
    assert.equal((await submit(root,input)).phase,'accepted');
    await wait(()=>finish);
    assert.equal((await submit(root,input)).phase,'generating');
    await assert.rejects(submit(root,{...input,jobId:'job2'}),{code:'TURN_ROOM_CHANGED'});
    finish('reply');
    await wait(async()=>(await status(root,'room')).phase==='completed');
    assert.deepEqual(steps,['prepare','generate','review','save','collect']);
    assert.equal((await submit(root,input)).saved,true);
    finish=null;
    await submit(root,{...input,jobId:'job2',previousJobId:'job1'});
    await wait(()=>finish);
    current='edited';finish('obsolete');
    await wait(async()=>(await status(root,'room')).phase==='stale');
    assert.equal(steps.filter(x=>x==='save').length,1);
    assert.equal((await readdir(path.join(root,'storage-v2','turns'))).length,1);
});
