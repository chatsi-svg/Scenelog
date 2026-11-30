import assert from 'node:assert/strict';
import {EventEmitter} from 'node:events';
import {mkdtemp, mkdir, rm, writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import path from 'node:path';
import plugin from '../server-plugin/index.cjs';
import {jevConnection,sendStoredJev} from '../src/adapters/jev-connection.js';

const root=await mkdtemp(path.join(tmpdir(),'scenelog-shared-keys-'));
const routes=new Map();
const originalFetch=globalThis.fetch;
const keys={jevKey:'scene-official',nanoJevKey:'scene-subscription',nanoDecisionsKey:'obsolete'};
const upstream=[];
async function request(route,body) {
    const res=Object.assign(new EventEmitter(),{
        statusCode:200,status(code){this.statusCode=code;return this;},set(){return this;},
        json(value){this.body=value;},send(value){this.body=JSON.parse(value);},
    });
    await routes.get(route)({body,user:{directories:{root}},get:()=>undefined},res);
    return Response.json(res.body,{status:res.statusCode});
}
try {
    await mkdir(path.join(root,'scene-reader'));
    const save=()=>writeFile(path.join(root,'scene-reader','secrets.json'),JSON.stringify(keys));
    await save();
    await plugin.init({get(){},post:(route,fn)=>routes.set(route,fn)});
    globalThis.fetch=async (url,init)=>{
        const body=init.body && JSON.parse(init.body);
        if(url.startsWith('/api/plugins/scene-reader-jev/')){
            assert.equal(Object.keys(init.headers).some(key=>/authorization|jev-key|nanogpt-key/i.test(key)),false);
            return request(url.slice('/api/plugins/scene-reader-jev'.length),body);
        }
        upstream.push(init.headers.Authorization);
        assert.ok(!url.endsWith('/usage'),'shared Jev key is used directly without subscription lookup');
        const answers={q:{type:'noul',noul:1}};
        return Response.json(url.includes('nano-gpt.com')?{choices:[{message:{content:JSON.stringify({answers})}}]}:{answers});
    };
    for(const [provider,expected] of [['typesafe',keys.jevKey],['nanogpt',keys.nanoJevKey]]) {
        const connection=jevConnection({jevConnection:provider});
        const result=await sendStoredJev(connection,'test',{q:{type:'noul',instructions:'test'}},{});
        assert.equal((await result.json()).answers.q.noul,1);
        assert.ok(upstream.length && upstream.every(token=>token==='Bearer '+expected));
        assert.equal(upstream.length,1);
        upstream.length=0;
    }
    delete keys.nanoJevKey;
    await save();
    const {providers}=await (await request('/100log/connections/status',{})).json();
    assert.equal(providers.nanogpt.saved,false);
    assert.equal(providers.typesafe.saved,true);
    const result=await sendStoredJev(jevConnection({jevConnection:'nanogpt'}),'test',{q:{type:'noul'}},{});
    assert.equal(result.status,401);
    assert.equal(upstream.length,0);
    assert.equal(routes.has('/100log/connections/import'),false);
    assert.equal(routes.has('/100log/connections/embeddings'),false);
    console.log('Backlog uses the selected scene server key directly, without subscription lookup, and preserves key deletion.');
} finally {
    globalThis.fetch=originalFetch;
    await rm(root,{recursive:true,force:true});
}
