import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {createSettledSource} from '../server-plugin/settled-source.cjs';
import {failureInfo} from '../server-plugin/turn-diagnostics.cjs';
import {createNativeHost,closeAll} from '../server-plugin/native-host.cjs';
import {projection} from '../server-plugin/turn-output.cjs';
import {createServerRequest} from '../server-plugin/server-request.cjs';

test('only incomplete file reads retry, while actual source changes fail immediately',async()=>{
    let calls=0;
    const recover=createSettledSource({current:()=>++calls===3,mismatch:()=>({field:'chat.fileFormat'}),delayMs:1});
    assert.equal(await recover(),true);assert.equal(calls,3);
    calls=0;const edit=createSettledSource({current:()=>{calls++;return false;},mismatch:()=>({field:'mes'}),delayMs:1});
    assert.equal(await edit(),false);assert.equal(calls,1);
    calls=0;const corrupt=createSettledSource({current:()=>{calls++;return false;},mismatch:()=>({field:'chat.fileFormat'}),delayMs:1});
    assert.equal(await corrupt(),false);assert.equal(calls,4);
});

test('native file watcher tolerates a short incomplete save and still rejects actual edits',async t=>{
    const root=await fs.mkdtemp(path.join(os.tmpdir(),'scenelog-settled-')),file=path.join(root,'chat.jsonl');
    const rows=[{chat_metadata:{integrity:'fixture'}},{name:'Character',is_user:false,mes:'Original reply.'}];
    const encode=value=>value.map(row=>JSON.stringify(row)).join('\n');await fs.writeFile(file,encode(rows));
    const host=createNativeHost({user:{profile:{handle:'fixture'},directories:{root}},headers:{},socket:{localPort:18738,localAddress:'127.0.0.1'}},
        {root,location:{file,avatar:'Character.png'},input:{kind:'normal',source:projection(rows.slice(1)),jobId:'fixture',snapshot:{}},saveChat:async()=>{assert.fail('Must not write');}});
    t.after(async()=>{await host.close();closeAll();await fs.rm(root,{recursive:true,force:true});});
    await fs.writeFile(file,'');
    const restoring=(async()=>{await new Promise(resolve=>setTimeout(resolve,5));rows[0].chat_metadata.display={open:true};await fs.writeFile(file+'.tmp',encode(rows));await fs.rename(file+'.tmp',file);})();
    assert.equal(await host.sourceIsCurrent(),true);await restoring;assert.equal(host.signal.aborted,false);
    rows[1].mes='Actual source edit.';await fs.writeFile(file+'.tmp',encode(rows));await fs.rename(file+'.tmp',file);
    assert.equal(await host.sourceIsCurrent(),false);
});

test('asynchronous source confirmation blocks requests and cancellation still wins',async()=>{
    let release,calls=0;const gate=new Promise(resolve=>{release=resolve;}),controller=new AbortController();
    const api=createServerRequest({socket:{localPort:18738},headers:{}},{owner:'fixture',signal:controller.signal,current:async()=>{await gate;return true;},send:async()=>{calls++;return Response.json({ok:true});}});
    const pending=api('/api/backends/chat-completions/generate');controller.abort();release();await assert.rejects(pending);assert.equal(calls,0);
});

test('server failures contain safe stage/code information, never messages, paths or credentials',()=>{
    const info=failureInfo({code:'PROFILE_TIMEOUT',message:'PRIVATE_BODY',stack:'PRIVATE_PATH',headers:{authorization:'PRIVATE_KEY'},httpStatus:504,mismatch:{field:'mes',index:1,expectedHash:'a'.repeat(16),actualHash:'b'.repeat(16)}},
        {jobId:'PRIVATE_JOB_LABEL',phase:'collecting',check:'collection.current',saved:true,code:'TURN_STAGE_FAILED'});
    assert.equal(info.sourceCode,'PROFILE_TIMEOUT');assert.equal(info.failedPhase,'collecting');assert.equal(info.saved,true);assert.equal(info.httpStatus,504);
    assert.equal(info.field,'mes');assert.match(info.jobId,/^[a-f0-9]+$/);assert.ok(!JSON.stringify(info).includes('PRIVATE_'));
});
