import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp, rm, readdir} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {setTimeout as sleep} from 'node:timers/promises';
import worker from '../server-plugin/turn-worker.cjs';

test('input checkpoints are visible while preparation is still awaiting a model',async t=>{
    const root=await mkdtemp(path.join(tmpdir(),'scenelog-live-checkpoint-'));
    t.after(()=>rm(root,{recursive:true,force:true}));
    let release,entered,inputSaved=false,revision=0;
    const preparing=new Promise(resolve=>entered=resolve),waiting=new Promise(resolve=>release=resolve);
    t.after(()=>release());
    const w=worker.createTurnWorker({sourceIsCurrent:async()=>true,inputSaved:()=>inputSaved,chatRevision:()=>revision,
        prepare:async()=>{entered();await waiting;},generate:async()=>{},review:async()=>{},saveReply:async()=>{},collect:async()=>{}});
    await w.submit(root,{room:'room',source:'source',jobId:'checkpoint',kind:'normal'});await preparing;
    inputSaved=true;revision=1;
    const live=await w.status(root,'room');
    assert.equal(live.phase,'preparing');assert.equal(live.inputSaved,true);assert.equal(live.chatRevision,1);
    release();for(let i=0;i<100&&(await w.status(root,'room')).phase!=='completed';i++)await sleep(10);
    assert.equal((await w.status(root,'room')).chatRevision,1);
});

test('a detached turn is collected after its client leaves; same-room retries do not generate twice', async t => {
    const root = await mkdtemp(path.join(tmpdir(),'scenelog-turn-'));
    t.after(() => rm(root,{recursive:true,force:true}));
    const steps = [];
    let finish, current = 'v1',reports=[];
    const host = {
        report:()=>reports,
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
    reports=[{kind:'toast',sequence:1,message:'Currently generating'}];
    assert.equal((await status(root,'room')).report[0].message,'Currently generating','live reports are visible while the model phase is still waiting');
    assert.equal((await submit(root,input)).phase,'generating');
    await assert.rejects(submit(root,{...input,jobId:'job2'}),{code:'TURN_ROOM_CHANGED'});
    finish('reply');
    await wait(async()=>(await status(root,'room')).phase==='completed');
    assert.deepEqual(steps,['prepare','generate','review','save','collect']);
    assert.equal((await submit(root,input)).saved,true);
    const timings=(await status(root,'room')).timings;
    assert.deepEqual(timings.map(item=>item.stage),['accepted','preparing','generating','reviewing','saving','collecting']);
    assert.ok(timings.every(item=>Number.isInteger(item.durationMs)&&item.durationMs>=0));
    finish=null;
    await submit(root,{...input,jobId:'job2',previousJobId:'job1'});
    await wait(()=>finish);
    current='edited';finish('obsolete');
    await wait(async()=>(await status(root,'room')).phase==='stale');
    assert.equal(steps.filter(x=>x==='save').length,1);
    assert.equal((await readdir(path.join(root,'storage-v2','turns'))).length,1);
});
import {writeFile} from 'node:fs/promises';
import output from '../server-plugin/turn-output.cjs';

test('a stopped server job requires an explicit retry id and can be resumed by a new accepted job',async t=>{
    const root=await mkdtemp(path.join(tmpdir(),'scenelog-interrupted-'));t.after(()=>rm(root,{recursive:true,force:true}));
    const {atomic,id}=await import('../server-plugin/storage/paths.cjs').then(module=>module.default);
    await atomic(root,path.join(root,'storage-v2','turns',id('room')+'.json'),JSON.stringify({jobId:'prior',source:'source',phase:'generating',saved:false}));
    let generated=0;
    const w=worker.createTurnWorker({sourceIsCurrent:async()=>true,prepare:async()=>{},generate:async()=>{generated++;},review:async()=>{},saveReply:async()=>{},collect:async()=>{}});
    assert.equal((await w.status(root,'room')).phase,'interrupted');
    assert.equal((await w.submit(root,{room:'room',jobId:'prior',source:'source'})).phase,'interrupted');
    assert.equal(generated,0);
    await assert.rejects(w.submit(root,{room:'room',jobId:'retry',source:'source'}),{code:'TURN_ROOM_CHANGED'});
    assert.equal((await w.submit(root,{room:'room',jobId:'retry',source:'source',previousJobId:'prior'})).phase,'accepted');
    for(let i=0;i<100&&(await w.status(root,'room')).phase!=='completed';i++)await sleep(10);
    assert.equal((await w.status(root,'room')).phase,'completed');assert.equal(generated,1);
});

test('room commit keeps prior replies intact and rejects edits made during generation', async t => {
    const root = await mkdtemp(path.join(tmpdir(), 'scenelog-output-'));
    t.after(() => rm(root,{recursive:true,force:true}));
    const header = {chat_metadata:{integrity:'one'}}, user = {name:'User', is_user:true, mes:'Hi'};
    const assistant = {name:'A', is_user:false, mes:'Hello', swipe_id:0};
    const encode = rows => rows.map(row => JSON.stringify(row)).join('\n');
    const file = path.join(root,'chat.jsonl');
    const save = (rows,file) => writeFile(file,encode(rows));
    const base = {file, user:'user', character:'A', jobId:'job', signal:new AbortController().signal};
    for (const kind of ['normal','continue','swipe','regenerate']) {
        const rows = kind === 'normal' ? [header,user] : [header,user,assistant];
        const expectedFile = encode(rows);
        await writeFile(file,expectedFile);
        const next = {...assistant, mes:'Hello again', swipe_id:kind==='swipe'?1:0};
        const args = {...base, kind, prefix:1, expectedFile, captured:[header,user,next]};
        const saved = await output.saveTurnOutput(args,save);
        assert.equal(JSON.parse(saved.split('\n').at(-1)).extra.sceneLogTurnId, 'job');
        assert.equal(next.extra, undefined);
        await assert.rejects(output.saveTurnOutput(args,save), {code:'TURN_SOURCE_CHANGED'});
    }
});

test('the next input is accepted while a saved answer is collecting and runs once after the shared write',async t=>{
    const root=await mkdtemp(path.join(tmpdir(),'scenelog-next-input-'));
    const prior=Promise.withResolvers(),entered=Promise.withResolvers(),finished=Promise.withResolvers();
    t.after(()=>rm(root,{recursive:true,force:true}));
    const steps=[];
    const engine={sourceIsCurrent:async()=>true,prepare:async()=>{},generate:async()=>{},review:async()=>{},saveReply:async()=>{},outputSaved:()=>true};
    const first=worker.createTurnWorker({...engine,collect:async()=>{entered.resolve();await prior.promise;steps.push('prior saved');}});
    const second=worker.createTurnWorker({...engine,prepare:async()=>steps.push('next prepared'),collect:async()=>{},close:async()=>finished.resolve()});
    const base={room:'room',kind:'normal',snapshot:{rawInput:true}};
    await first.submit(root,{...base,source:'one',jobId:'first'});
    await entered.promise;
    const input={...base,source:'two',jobId:'next',previousJobId:'first'};
    try{
        assert.equal((await second.submit(root,input)).phase,'accepted');
        assert.equal((await second.submit(root,input)).jobId,'next');
    }finally{prior.resolve();}
    await finished.promise;
    assert.deepEqual(steps,['prior saved','next prepared']);
    assert.equal((await second.status(root,'room')).jobId,'next');
});

test('metadata changes from the worker and disk merge by field, including deletions and nested conflicts',async t=>{
    const {checkedRows}=await import('../server-plugin/chat-file.cjs');
    const {writeFile}=await import('node:fs/promises');
    const root=await mkdtemp(path.join(tmpdir(),'scenelog-header-'));t.after(()=>rm(root,{recursive:true,force:true}));
    const file=path.join(root,'chat.jsonl');
    const base={chat_metadata:{integrity:'room',display:{color:'red',layout:0},removed:1,keep:1}};
    const next={chat_metadata:{integrity:'room',display:{color:'green',layout:1},removed:2,worker:true}};
    const latest={chat_metadata:{integrity:'room',display:{color:'blue',layout:0},keep:1,external:[1]}};
    await writeFile(file,JSON.stringify(latest));
    const [merged]=checkedRows(file,JSON.stringify(base),[next]);
    assert.deepEqual(JSON.parse(JSON.stringify(merged)),{chat_metadata:{integrity:'room',display:{color:'blue',layout:1},external:[1],worker:true}});
});
