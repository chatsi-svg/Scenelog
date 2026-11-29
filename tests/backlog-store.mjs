import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import store from '../server-plugin/100log-store.cjs';
test('migration preserves source and writes replace only the modified character', async t=>{
    const base=await fs.mkdtemp(path.join(os.tmpdir(),'scenelog-backlog-'));
    t.after(()=>fs.rm(base,{recursive:true,force:true}));
    const files=path.join(base,'files'), root=path.join(base,'scene-reader');
    await fs.mkdir(files);
    const original={format:'100LOG',schema:1,revision:'original',data:{characterStores:{a:{facts:[{text:'약속'}]},b:{facts:[]}},unknownFutureField:42}};
    const legacy=path.join(files,'100log-data-v1.json');
    await fs.writeFile(legacy,JSON.stringify(original));
    const routes=new Map();
    store.registerBacklogStore({post:(url,fn)=>routes.set(url,fn)},{safeRoot:()=>root,storageHandler:fn=>fn});
    const request=(name,body)=>routes.get('/100log/store/'+name)({body,user:{directories:{root:base,files}}},{json:value=>value});
    assert.equal(JSON.stringify(await request('read')),JSON.stringify(original));
    const dir=path.join(root,'backlog','characters');
    const originalFiles=await fs.readdir(dir);
    assert.equal(originalFiles.length,2);
    let expected=original.revision;
    for(let i=0;i<50;i++){
        const document={...original,revision:String(i),data:{...original.data,characterStores:{...original.data.characterStores,a:{lastActivity:String(i)}}}};
        await request('write',{expected,document});expected=document.revision;
    }
    await assert.rejects(request('write',{expected:'stale',document:original}),{status:409});
    const finalFiles=await fs.readdir(dir);
    assert.equal(finalFiles.length,2);
    assert.equal(originalFiles.filter(f=>finalFiles.includes(f)).length,1);
    assert.equal((await request('read')).data.characterStores.a.lastActivity,'49');
    assert.deepEqual(JSON.parse(await fs.readFile(legacy)),original);
    const usage=await request('usage');
    assert.equal(usage.characters.length,2);
    assert.equal(usage.bytes,usage.settingsBytes+usage.characters.reduce((n,c)=>n+c.bytes,0));
});
