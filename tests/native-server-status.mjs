import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {sha256Fallback} from '../src/shared/security.js';
import {HUB_VERSION} from '../src/version.js';

const source=(await readFile(new URL('../src/adapters/server-turn.js',import.meta.url),'utf8'))
    .replace(/^import .*\r?\n/gm,'').replace('export const turnSource','const turnSource')
    .replace('export function createServerTurns','function createServerTurns')
    .replace("import('/script.js')",'Promise.resolve(frontend)');
const load=new Function('sha256Fallback','captureServerSnapshot','bindServerInput','fetch','document','frontend','HUB_VERSION',source+'\nreturn createServerTurns;');
function fixture({caps={available:false,protocol:1,engine:'node',reason:'TURN_NODE_22_REQUIRED'},networkError=false,bindingError=false,health,bindingWait}={}) {
    const listeners={},notices=[],requests=[],indicator={},stop={addEventListener(){}};
    const document={getElementById:id=>id==='sr-turn-execution-status'?indicator:id==='sr-turn-stop'?stop:null,
        addEventListener(name,callback){(listeners[name]??=[]).push(callback);},querySelector:()=>null};
    const context={chatId:'room',characterId:0,characters:[{avatar:'Dana.png'}],chat:[],chatMetadata:{},extensionSettings:{},accountStorage:{getState:()=>({})},
        shouldSendOnEnter:()=>true,eventTypes:{CHAT_CHANGED:'chat'},eventSource:{on(){},makeLast(){}},getRequestHeaders:()=>({})};
    let bound=0;
    const frontend={setSendButtonState(){},activateSendButtons(){},deactivateSendButtons(){}};
    const fetch=async(url,options)=>{requests.push({url,options});if(networkError)throw Error('Offline');return Response.json(url.endsWith('capabilities')?caps:url.endsWith('/check')?health:null);};
    const bind=async()=>{bound++;await bindingWait;if(bindingError)throw Error('Host module unavailable');};
    const create=load(sha256Fallback,async()=>({}),bind,fetch,document,frontend,HUB_VERSION);
    const turns=create({context:()=>context,enabled:()=>true,notice:text=>notices.push(text)});
    const send=(selectorMatch='#send_but')=>{const event={target:{closest:selector=>selector.includes(selectorMatch)?{id:selectorMatch.slice(1)}:null},stopped:false,preventDefault(){},stopImmediatePropagation(){this.stopped=true;}};for(const callback of listeners.click||[])callback(event);return event;};
    return {turns,context,indicator,notices,requests,send,get bound(){return bound;}};
}
test('an unavailable native server explains its requirement on the first send instead of remaining silent',async()=>{
    const f=fixture();await f.turns.init();assert.equal(f.turns.enabled,false);assert.equal(f.bound,0);
    assert.equal(f.send().stopped,true);assert.equal(f.notices.length,1);assert.match(f.notices[0],/Node.js 22/);assert.match(f.notices[0],/접수되지 않았/);
    assert.match(f.indicator.textContent,/Node.js 22/);assert.ok(f.requests[0].options.signal instanceof AbortSignal);
});
test('a legacy server plugin reports an update requirement rather than accepting native ownership',async()=>{
    const f=fixture({caps:{available:true,protocol:1,engine:'chromium'}});await f.turns.init();f.send();
    assert.equal(f.turns.enabled,false);assert.equal(f.bound,0);assert.match(f.notices[0],/최신 버전/);
});
test('a failed capability request remains visible on send',async()=>{
    const f=fixture({networkError:true});await f.turns.init();f.send();
    assert.match(f.notices[0],/서버 연결/);assert.equal(f.turns.enabled,false);
});
test('a native input binding failure announces the failure and releases native ownership',async()=>{
    const f=fixture({caps:{available:true,protocol:1,engine:'node',compactSnapshot:2,pluginVersion:HUB_VERSION},bindingError:true});
    await assert.rejects(f.turns.init(),/Host module unavailable/);
    assert.equal(f.turns.enabled,false);assert.match(f.notices[0],/초기화하지 못/);assert.match(f.indicator.textContent,/준비 안 됨/);
});
test('a successful explicit check enables compact native input once and emits no normal generation toast',async()=>{
    const health={available:true,protocol:1,engine:'node',compactSnapshot:2,pluginVersion:HUB_VERSION,checks:{server:true,runtime:true,storage:true}};
    const f=fixture({caps:health,health});
    assert.equal((await f.turns.verify()).available,true);assert.equal((await f.turns.verify()).available,true);
    assert.equal(f.bound,1);assert.equal(f.notices.length,0);assert.equal(f.turns.enabled,true);
});
test('explicit server checking reports browser binding failure without presenting a false success',async()=>{
    const health={available:true,protocol:1,engine:'node',compactSnapshot:2,pluginVersion:HUB_VERSION,checks:{server:true,runtime:true,storage:true}};
    const f=fixture({caps:health,health,bindingError:true});
    const result=await f.turns.verify();assert.equal(result.available,false);assert.equal(result.reason,'TURN_INPUT_BINDING_FAILED');
    assert.equal(result.checks.runtime,true);
});
test('an outdated plugin blocks browser fallback, reports both versions and never submits a turn',async()=>{
    const f=fixture({caps:{available:true,protocol:1,engine:'node',compactSnapshot:2,pluginVersion:'1.1.0'}});
    await f.turns.init();assert.equal(f.send().stopped,true);assert.match(f.notices[0],/1.1.0/);assert.match(f.notices[0],new RegExp(HUB_VERSION.replaceAll('.','\\.')));
    f.context.chat.push({is_user:true,mes:'Keep this input'});let aborted=false;
    assert.equal(await f.turns.handoff('normal',()=>{aborted=true;}),true);assert.equal(aborted,true);
    assert.ok(f.requests.every(request=>!request.url.endsWith('/submit')));assert.equal(f.bound,0);
});
test('server check rejects a plugin version mismatch even when worker and storage checks passed',async()=>{
    const health={available:true,protocol:1,engine:'node',compactSnapshot:2,pluginVersion:'1.1.0',checks:{server:true,runtime:true,storage:true}};
    const f=fixture({health});const result=await f.turns.verify();
    assert.equal(result.available,false);assert.equal(result.reason,'TURN_PLUGIN_VERSION_MISMATCH');assert.equal(result.extensionVersion,HUB_VERSION);
});
test('startup and manual server checking share one pending input initialization',async()=>{
    let release;const bindingWait=new Promise(resolve=>release=resolve);
    const health={available:true,protocol:1,engine:'node',compactSnapshot:2,pluginVersion:HUB_VERSION,checks:{server:true,runtime:true,storage:true}};
    const f=fixture({caps:health,health,bindingWait});const initializing=f.turns.init(),checking=f.turns.verify();
    await new Promise(resolve=>setImmediate(resolve));assert.equal(f.bound,1);release();await Promise.all([initializing,checking]);
    assert.equal(f.bound,1);
});
test('an unavailable server still permits browsing stored swipes while blocking a new generated swipe',async()=>{
    const f=fixture();await f.turns.init();assert.equal(f.send('.swipe_right').stopped,false);
    f.context.chat.push({is_user:false,mes:'Old reply',swipes:['Old reply','Stored alternative'],swipe_id:0});
    let aborted=false;assert.equal(await f.turns.handoff('swipe',()=>{aborted=true;}),true);assert.equal(aborted,true);
    assert.ok(f.requests.every(request=>!request.url.endsWith('/submit')));
});
