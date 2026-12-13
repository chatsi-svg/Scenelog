import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import {createHash} from 'node:crypto';
import {createRequire} from 'node:module';
const require=createRequire(import.meta.url),{install,duplicatePlugins,findRoot}=require('../downloads/update-scene-reader-plugin.cjs');
const oldCode="module.exports={init(){},info:{id:'scene-reader-jev',name:'old',description:'old'}};";
const currentCode="module.exports={init(){},info:{id:'scene-reader-jev',name:'new',description:'new'}};";
const files={'package.json':Buffer.from(JSON.stringify({name:'scenelog-server-plugin',version:'1.1.11',main:'index.cjs'})),'index.cjs':Buffer.from(currentCode)};
const manifest={name:'scenelog-server-plugin',version:'1.1.11',files:Object.entries(files).map(([path,data])=>({path,bytes:data.length,sha256:createHash('sha256').update(data).digest('hex')}))};
async function fixture(t){
    const root=await fs.mkdtemp(path.join(os.tmpdir(),'plugin-shadow-'));t.after(()=>fs.rm(root,{recursive:true,force:true}));
    await fs.writeFile(path.join(root,'package.json'),'{"name":"sillytavern"}');await fs.writeFile(path.join(root,'server.js'),'');
    await fs.mkdir(path.join(root,'plugins'));await fs.mkdir(path.join(root,'data'));await fs.writeFile(path.join(root,'data','private'),'PRIVATE_RECORD');
    async function add(name,{packageName='scene-reader-jev-plugin',main='index.cjs',code=oldCode}={}){
        const dir=path.join(root,'plugins',name);await fs.mkdir(dir);await fs.writeFile(path.join(dir,'package.json'),JSON.stringify({name:packageName,version:'0.10.8',main}));await fs.writeFile(path.join(dir,main),code);return dir;
    }
    await add('scene-reader-jev',{packageName:'scenelog-server-plugin',code:currentCode});
    const shadow=await add('aaa-old-reader');
    return {root,shadow,add,run:extra=>install({root,manifest,getFile:async name=>files[name],...extra})};
}
test('a known older package can precede the current package; repair backs it up outside the loader directory',async t=>{
    const f=await fixture(t);await f.add('unrelated',{packageName:'other-plugin',code:oldCode});
    const before=await duplicatePlugins(path.join(f.root,'plugins'),path.join(f.root,'plugins','scene-reader-jev'));assert.deepEqual(before,[f.shadow]);
    const result=await f.run();assert.equal(result.relocated.length,1);assert.equal(result.runtimeVerified,false);
    assert.equal(await fs.readFile(path.join(result.relocated[0].to,'index.cjs'),'utf8'),oldCode);
    assert.deepEqual((await fs.readdir(path.join(f.root,'plugins'))).sort(),['scene-reader-jev','unrelated']);
    assert.equal(await fs.readFile(path.join(f.root,'data','private'),'utf8'),'PRIVATE_RECORD');
    assert.equal((await f.run()).relocated.length,0,'repair is idempotent');
});
test('failed downloads never move or remove duplicates or the current plugin',async t=>{
    const f=await fixture(t);await assert.rejects(f.run({getFile:async()=>Buffer.from('bad')}),/verification/);
    assert.equal(await fs.readFile(path.join(f.shadow,'index.cjs'),'utf8'),oldCode);
});
test('failed installation restores both the target and every relocated duplicate',async t=>{
    const f=await fixture(t);await f.add('bbb-old-reader');
    await assert.rejects(f.run({move:async(from,to)=>{if(path.basename(from).startsWith('prepared-'))throw Error('simulated rename failure');await fs.rename(from,to);}}),/simulated rename failure/);
    assert.deepEqual((await fs.readdir(path.join(f.root,'plugins'))).sort(),['aaa-old-reader','bbb-old-reader','scene-reader-jev']);
    assert.equal(await fs.readFile(path.join(f.shadow,'index.cjs'),'utf8'),oldCode);
    assert.equal(await fs.readFile(path.join(f.root,'plugins','scene-reader-jev','index.cjs'),'utf8'),currentCode);
});
test('a separate plugin ID, comments and an unused fallback entry do not cause relocation',async t=>{
    const f=await fixture(t);
    await f.add('different-id',{code:oldCode.replace("id:'scene-reader-jev'","id:'other-id'")});
    await f.add('comment-only',{code:'/* '+oldCode+' */\nmodule.exports={};'});
    const fallback=await f.add('unused-fallback',{main:'main.cjs',code:oldCode.replace("id:'scene-reader-jev'","id:'other-id'")});
    await fs.writeFile(path.join(fallback,'index.cjs'),oldCode);
    assert.equal((await f.run()).relocated.length,1);
    for(const name of ['different-id','comment-only','unused-fallback'])await fs.stat(path.join(f.root,'plugins',name));
});
test('wrong working directory stops instead of silently choosing another installation in the home directory',async t=>{
    const f=await fixture(t),prior=process.cwd();process.chdir(path.join(f.root,'data'));
    try{await assert.rejects(findRoot(),/folder not found/);assert.equal((await findRoot(f.root)).toLowerCase(),f.root.toLowerCase());}finally{process.chdir(prior);}
});
