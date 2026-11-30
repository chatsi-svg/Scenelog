import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import health from '../server-plugin/native-health.cjs';
const caps={available:true,protocol:1,engine:'node',compactSnapshot:2};
test('server check verifies storage readback, removes its probe and preserves existing data',async t=>{
    const root=await fs.mkdtemp(path.join(os.tmpdir(),'scenelog-health-'));
    t.after(()=>fs.rm(root,{recursive:true,force:true}));
    await fs.writeFile(path.join(root,'keep.json'),'existing user data');
    let probes=0;
    const result=await health.checkNativeServer(root,{readCapabilities:()=>caps,resolveRoot:()=>'/fixture',probe:async()=>{probes++;}});
    assert.equal(result.available,true);assert.deepEqual(result.checks,{server:true,runtime:true,storage:true});assert.equal(probes,1);
    assert.deepEqual(await fs.readdir(path.join(root,'storage-v2')),[]);
    assert.equal(await fs.readFile(path.join(root,'keep.json'),'utf8'),'existing user data');
});
test('worker failure cannot report success or start a storage write',async()=>{
    const result=await health.checkNativeServer('/not-used',{readCapabilities:()=>caps,resolveRoot:()=>'/fixture',probe:async()=>{throw Error('Unavailable');}});
    assert.equal(result.available,false);assert.equal(result.reason,'TURN_WORKER_CHECK_FAILED');assert.equal(result.checks.storage,false);
});
test('missing runtime requirements do not start a worker',async()=>{
    const result=await health.checkNativeServer('/not-used',{readCapabilities:()=>({...caps,available:false,reason:'TURN_NODE_22_REQUIRED'}),probe:()=>{throw Error('Must not be called');}});
    assert.equal(result.available,false);assert.equal(result.reason,'TURN_NODE_22_REQUIRED');
});
test('an unusable storage path is reported independently of a working runtime',async t=>{
    const root=await fs.mkdtemp(path.join(os.tmpdir(),'scenelog-health-'));t.after(()=>fs.rm(root,{recursive:true,force:true}));
    await fs.writeFile(path.join(root,'storage-v2'),'a file blocks this directory');
    const result=await health.checkNativeServer(root,{readCapabilities:()=>caps,resolveRoot:()=>'/fixture',probe:async()=>{}});
    assert.equal(result.available,false);assert.equal(result.reason,'TURN_STORAGE_CHECK_FAILED');assert.equal(result.checks.runtime,true);
});
