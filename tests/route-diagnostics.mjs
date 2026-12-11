import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import {EventEmitter} from 'node:events';
import {createRequire} from 'node:module';
const require=createRequire(import.meta.url),{createDiagnostics,FILES,ROUTES}=require('../server-plugin/route-diagnostics.cjs');
function router(){const r={stack:[],use(fn){this.middleware=fn;}};for(const method of ['get','post'])r[method]=(url,fn)=>r.stack.push({route:{path:url,methods:{[method]:true}},fn});return r;}
function request(probe='a'.repeat(24),owner='PRIVATE_USER'){return {method:'POST',path:'/turn/capabilities',query:{scenelog_probe:probe,scenelog_diagnostics:probe},user:{profile:{handle:owner}}};}
test('actual plugin registers all required routes and reports only critical code fingerprints',async()=>{
    const plugin=require('../server-plugin/index.cjs'),r=router();await plugin.init(r);
    const health=r.stack.find(layer=>layer.route.path==='/health');let value;
    await health.fn(request(),{set(){},json(body){value=body;}});
    assert.equal(value.diagnostics.loadedVersion,'1.1.12');assert.equal(value.diagnostics.releaseMatchesLoaded,true);
    assert.equal(value.diagnostics.diskMatchesLoaded,true);
    assert.ok(Object.values(value.diagnostics.routes).every(v=>v===true));
    assert.doesNotMatch(JSON.stringify(value),/PRIVATE|directories|\/workspace|token|password/);
});
test('process snapshots detect changed on-disk code, partial installation and duplicate candidates without executing siblings',async t=>{
    const parent=await fs.mkdtemp(path.join(os.tmpdir(),'scenelog-diagnostics-')),root=path.join(parent,'plugin');await fs.mkdir(root);
    t.after(()=>fs.rm(parent,{recursive:true,force:true}));
    for(const file of [...FILES,'diagnostic-build.json'])await fs.copyFile(new URL('../server-plugin/'+file,import.meta.url),path.join(root,file));
    const d=createDiagnostics(root),r=router();d.attach(r);
    assert.equal(d.report(request()).releaseMatchesLoaded,true);
    await fs.appendFile(path.join(root,'index.cjs'),'\n// modified after load');await fs.unlink(path.join(root,'100log-connections.cjs'));
    await fs.mkdir(path.join(parent,'PRIVATE_OTHER'));await fs.writeFile(path.join(parent,'PRIVATE_OTHER','package.json'),JSON.stringify({name:'scene-reader-jev-plugin'}));
    await fs.writeFile(path.join(parent,'PRIVATE_OTHER','index.cjs'),'throw Error("must not execute")');
    const value=d.report(request());assert.equal(value.diskMatchesLoaded,false);assert.equal(value.releaseMatchesLoaded,true);
    assert.equal(value.files['100log-connections.cjs'].present,false);assert.equal(value.duplicateCandidates,1);
    const newProcess=createDiagnostics(root).report(request());assert.equal(newProcess.releaseMatchesLoaded,false);
    assert.doesNotMatch(JSON.stringify(value),/PRIVATE|must not execute|\/tmp/);
});
test('server arrivals and completed status are isolated by user and probe, with no request data retained',()=>{
    const d=createDiagnostics(),r=router();d.attach(r);
    for(const [method,url] of Object.values(ROUTES))r[method](url,()=>{});
    const req=request(),res=new EventEmitter();res.statusCode=200;res.setHeader=()=>{};
    d.middleware(req,res,()=>{});assert.equal(d.report(req).observed.runtime.finished,false);
    res.emit('finish');assert.deepEqual(d.report(req).observed.runtime,{reached:true,finished:true,httpStatus:200});
    assert.deepEqual(d.report(request('b'.repeat(24))).observed,{});assert.deepEqual(d.report(request('a'.repeat(24),'OTHER_USER')).observed,{});
    assert.doesNotMatch(JSON.stringify(d.report(req)),/PRIVATE|OTHER_USER/);
});
