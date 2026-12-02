import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';

const bundleUrl=new URL('../src/ui/bundled-backlog.js',import.meta.url);
const bundleSource=await readFile(bundleUrl,'utf8');
const tabsSource=await readFile(new URL('../src/ui/settings-tabs.js',import.meta.url),'utf8');
const asModule=source=>'data:text/javascript;base64,'+Buffer.from(source).toString('base64');
const tick=()=>new Promise(resolve=>setImmediate(resolve));
class Element extends EventTarget {
    textContent='준비 대기'; hidden=false; open=false;
    classList={add(){}};
    querySelectorAll(){return [];}
}
globalThis.MutationObserver=class {observe(){}};
const originalError=console.error;
try {
    console.error=()=>{};
    for(const scenario of ['ready','standalone','storage-failure','import-failure','late-ui','timeout']) {
        const nodes=new Map();
        const doc=new EventTarget();
        Object.assign(doc,{head:{append(){}},body:{},createElement:()=>new Element(),getElementById:id=>nodes.get(id)});
        globalThis.document=doc;
        const listeners=new Map();
        globalThis.SillyTavern={getContext:()=>({getRequestHeaders:()=>({}),eventTypes:{APP_READY:'ready'},eventSource:{on:(key,fn)=>listeners.set(key,fn)}})};
        globalThis.hundredlogGenerationInterceptor=scenario==='standalone'?()=>{}:undefined;
        let loads=0,starts=0,probes=0;
        globalThis.fetch=async()=>{probes++;return new Response('{}',{headers:{'content-type':'application/json'}});};
        globalThis.loadTestBacklog=async()=>{
            loads++;
            if(scenario==='import-failure')throw new TypeError('PRIVATE_URL_AND_KEY');
            return {main:async()=>{
                starts++;
                if(scenario==='timeout')throw Object.assign(new Error('PRIVATE_RESPONSE'),{code:'REQUEST_TIMEOUT'});
                if(['storage-failure','late-ui'].includes(scenario))throw Object.assign(new Error('PRIVATE_RESPONSE'),{storageCode:'read_failed',status:404,serverCode:'BACKLOG_INVALID_FILE'});
            },browserTurnEnabled:()=>true};
        };
        // Substitute only the engine import. Execute the production startup and UI code.
        const url=asModule(bundleSource.replace("import('../vendor/100log/index.js')",'globalThis.loadTestBacklog()')
            .replace("'../vendor/100log/file-storage.js'",JSON.stringify(new URL('../src/vendor/100log/file-storage.js',import.meta.url).href))
            .replace("'../debug/backlog-server.js'",JSON.stringify(new URL('../src/debug/backlog-server.js',import.meta.url).href))
            .replaceAll('import.meta.url',JSON.stringify(bundleUrl.href))+`\n// ${scenario}`);
        const bundle=await import(url);
        const tabs=await import(asModule(tabsSource.replace("'./bundled-backlog.js'",JSON.stringify(url))));
        function bindUi(){
            for(const id of ['sr-backlog-diagnostics-tools','sr-backlog-settings-status','sr-backlog-screen-status'])nodes.set(id,new Element());
            tabs.bindSettingsTabs({document:doc,dialog:new Element()});
        }
        if(scenario!=='late-ui')bindUi();
        bundle.startBacklog(()=>({}));
        assert.equal(bundle.backlogStartupReport().status,'waiting');
        listeners.get('ready')();await tick();
        if(scenario==='late-ui')bindUi();
        const report=bundle.backlogStartupReport();
        assert.doesNotMatch(JSON.stringify(report),/PRIVATE/);
        const expectedProbes=['storage-failure','late-ui'].includes(scenario)?5:0;
        assert.equal(probes,expectedProbes);
        if(expectedProbes){
            assert.equal(report.serverCheck.status,'complete');
            report.serverCheck.status='changed';
            assert.equal(bundle.backlogStartupReport().serverCheck.status,'complete');
            listeners.get('ready')();await tick();assert.equal(probes,5,'never repeat probes on duplicate ready');
        }else assert.equal(report.serverCheck,undefined);
        if(scenario==='ready'){
            assert.equal(report.status,'ready');assert.equal(bundle.backlogTurnEnabled(),true);
            listeners.get('ready')();await tick();assert.equal(starts,1,'ready events never initialize twice');
        } else {
            assert.equal(report.status,scenario==='standalone'?'standalone':'failed');
            for(const id of ['sr-backlog-settings-status','sr-backlog-screen-status']){
                assert.equal(nodes.get(id).textContent,bundle.backlogStartupMessage());
                assert.equal(nodes.get(id).hidden,false);
                assert.doesNotMatch(nodes.get(id).textContent,/PRIVATE/);
            }
            if(scenario==='standalone')assert.equal(loads,0);
            else if(scenario==='import-failure')assert.equal(report.stage,'import');
            else if(scenario==='timeout'){
                assert.equal(report.errorCode,'REQUEST_TIMEOUT');assert.match(bundle.backlogStartupMessage(),/응답 시간 초과/);
            }
            else {
                assert.equal(report.storageCode,'read_failed');assert.equal(report.httpStatus,404);
                assert.equal(report.serverCode,'BACKLOG_INVALID_FILE');
                assert.match(bundle.backlogStartupMessage(),/HTTP 404/);
            }
        }
    }

    // Exercise the actual engine with a failing store, before any settings UI exists.
    globalThis.document={getElementById:()=>null};
    const ctx={extensionSettings:{},getRequestHeaders:()=>({}),accountStorage:{getItem:()=>null},chat:[],chatId:'test',eventTypes:{},eventSource:{on(){}}};
    globalThis.SillyTavern={getContext:()=>ctx};
    globalThis.fetch=async()=>new Response(JSON.stringify({code:'BACKLOG_INVALID_FILE',error:'PRIVATE_BODY'}),{status:404});
    globalThis.dispatchEvent=()=>{};
    globalThis.toastr={error(){}};
    delete globalThis.SceneLogHundredlogDiagnostics;
    const engine=await import('../src/vendor/100log/index.js');
    await assert.rejects(engine.main(()=>({})),error=>error.storageCode==='read_failed'&&error.status===404);
    const report=globalThis.SceneLogHundredlogDiagnostics.report();
    assert.match(report,/404/);
    assert.match(report,/기억 파일 읽기 실패/);
    assert.match(report,/초기화/);
    assert.match(report,/BACKLOG_INVALID_FILE/);
    assert.doesNotMatch(report,/PRIVATE_BODY/);
    console.log('Backlog startup passed: normal, standalone, import failure, storage failure, late UI and pre-UI diagnostics.');
} finally {console.error=originalError;}
