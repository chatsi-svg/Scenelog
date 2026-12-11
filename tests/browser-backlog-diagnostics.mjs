import assert from 'node:assert/strict';
import http from 'node:http';
import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import {createRequire} from 'node:module';
const require=createRequire(import.meta.url);
const plugin=require('../server-plugin/index.cjs');
const root=path.resolve(import.meta.dirname,'..'),directory=await fs.mkdtemp(path.join(os.tmpdir(),'diagnostic-browser-'));
const routes=[],middleware=[],calls=[];
const router={stack:routes,use(prefix,fn){middleware.push(typeof prefix==='function'?{prefix:'',fn:prefix}:{prefix,fn});}};
for(const method of ['get','post'])router[method]=(url,fn)=>routes.push({route:{path:url,methods:{[method]:true}},fn});
await plugin.init(router);
let upstream404=false;
const server=http.createServer(async(req,res)=>{
    try{
        const url=new URL(req.url,'http://localhost');
        if(url.pathname==='/'){res.setHeader('content-type','text/html');res.end('<!doctype html><title>Diagnostics test</title><body>Fixture</body>');return;}
        if(url.pathname.startsWith('/src/')){
            const file=path.resolve(root,'.'+url.pathname);assert.ok(file.startsWith(root+path.sep));
            res.setHeader('content-type','text/javascript');res.end(await fs.readFile(file));return;
        }
        const prefix='/api/plugins/scene-reader-jev';
        req.path=url.pathname.slice(prefix.length);req.query=Object.fromEntries(url.searchParams);req.body={};
        req.user={profile:{handle:'PRIVATE_USER'},directories:{root:directory,files:path.join(directory,'files')}};
        req.get=name=>req.headers[name.toLowerCase()];
        calls.push([req.method,req.path]);
        if(upstream404&&req.path!=='/health'){res.statusCode=404;res.setHeader('content-type','text/html');res.end('<html>PRIVATE_PROXY</html>');return;}
        res.set=(name,value)=>{res.setHeader(name,value);return res;};res.status=code=>{res.statusCode=code;return res;};
        res.json=value=>{res.setHeader('content-type','application/json');res.end(JSON.stringify(value));};
        for(const layer of middleware){
            if(layer.prefix&&req.path!==layer.prefix&&!req.path.startsWith(layer.prefix+'/'))continue;
            const originalPath=req.path;req.path=req.path.slice(layer.prefix.length)||'/';
            layer.fn(req,res,()=>{});req.path=originalPath;
        }
        const route=routes.find(r=>r.route.path===req.path&&r.route.methods[req.method.toLowerCase()]);
        if(req.method==='OPTIONS'&&routes.some(r=>r.route.path===req.path)){res.end('POST');return;}
        if(!route){res.statusCode=404;res.setHeader('content-type','text/html');res.end('<pre>Cannot POST '+url.pathname+'</pre>');return;}
        await route.fn(req,res);
    }catch(error){res.statusCode=500;res.end(JSON.stringify({code:'FIXTURE_ERROR'}));console.error(error);}
});
await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
let browser;
try{
    if(process.env.SCENELOG_DIAGNOSTIC_HTTP_ONLY==='1'){
        const {checkBacklogServer}=await import('../src/debug/backlog-server.js');
        const result=await checkBacklogServer({request:(url,options)=>fetch('http://127.0.0.1:'+server.address().port+url,options),createIsolated:()=>null});
        assert.equal(result.plugin.server.loadedVersion,'1.1.11');assert.equal(result.plugin.server.observed.runtime.httpStatus,200);
        assert.ok(Object.values(result.plugin.server.routes).every(Boolean));
        assert.equal(result.backlog.httpStatus,200);assert.equal(result.storage.httpStatus,200);
        assert.ok(calls.every(([method,url])=>url!=='/100log/store/read'||method==='OPTIONS'));
        console.log('Diagnostics HTTP fixture passed: actual plugin middleware, health report and arrival records.');
    }else{
    const {chromium}=require('playwright');
    browser=await chromium.launch({headless:true,args:['--no-sandbox']});
    const page=await browser.newPage();const errors=[];page.on('pageerror',e=>errors.push(e.message));
    await page.goto('http://127.0.0.1:'+server.address().port);
    const check=()=>page.evaluate(async()=>{const {checkBacklogServer}=await import('/src/debug/backlog-server.js');return checkBacklogServer({headers:()=>({'Content-Type':'application/json'})});});
    const normal=await check();assert.equal(normal.plugin.server.loadedVersion,'1.1.11');
    assert.ok(Object.values(normal.plugin.server.routes).every(Boolean));
    assert.equal(normal.isolated.plugin.server.instance,normal.plugin.server.instance);
    assert.equal(normal.plugin.server.observed.runtime.httpStatus,200);assert.equal(normal.isolated.runtime.httpStatus,200);
    assert.equal(await page.locator('iframe').count(),0);
    await page.evaluate(()=>{window.originalFetch=window.fetch;window.fetch=(url,o)=>String(url).includes('/turn/capabilities')?Promise.resolve(new Response('<pre>Cannot POST /api/plugins/scene-reader-jev/turn/capabilities</pre>',{status:404,headers:{'content-type':'text/html'}})):window.originalFetch(url,o);});
    const wrapped=await check();assert.ok(wrapped.assessment.findings.includes('runtime:page_transport_differs'));
    assert.equal(wrapped.plugin.server.observed.runtime,undefined);assert.equal(wrapped.isolated.plugin.server.observed.runtime.httpStatus,200);
    await page.evaluate(()=>{window.fetch=window.originalFetch;});upstream404=true;
    const blocked=await check();assert.equal(blocked.runtime.httpStatus,404);assert.equal(blocked.isolated.runtime.httpStatus,404);
    assert.equal(blocked.plugin.server.routes.runtime,true);assert.equal(blocked.plugin.server.observed.runtime,undefined);
    assert.equal(blocked.assessment.rootCause,'not_confirmed');
    assert.doesNotMatch(JSON.stringify([normal,wrapped,blocked]),/PRIVATE|127\.0\.0\.1|\/tmp/);
    assert.ok(calls.every(([method,url])=>url!=='/100log/store/read'||method==='OPTIONS'));
    assert.ok(!calls.some(([,url])=>/write|start|warm|generate/.test(url)));
    assert.equal(await page.locator('iframe').count(),0);assert.deepEqual(errors,[]);
    // Status diagnostics do not create or migrate the 100LOG store.
    await assert.rejects(fs.stat(path.join(directory,'scene-reader','backlog')),{code:'ENOENT'});
    console.log('Browser diagnostics passed: real HTTP, isolated realm, wrapped fetch, upstream 404, server arrivals, privacy and no memory migration.');
    }
}finally{await browser?.close();await plugin.exit();await new Promise(resolve=>server.close(resolve));await fs.rm(directory,{recursive:true,force:true});}
