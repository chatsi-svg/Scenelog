import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {sha256Fallback,sha256Hex} from '../src/shared/security.js';
import {HUB_VERSION} from '../src/version.js';
import {applyServerChatView,createTurnPreview} from '../src/adapters/server-chat.js';
import {createServerProgress} from '../src/ui/server-progress.js';

const source=(await readFile(new URL('../src/adapters/server-turn.js',import.meta.url),'utf8'))
    .replace(/^import .*\r?\n/gm,'').replace('export const turnSource','const turnSource')
    .replace('export function createServerTurns','function createServerTurns')
    .replace("import('/script.js')",'Promise.resolve(hostFrontend)')
    .replace(/import\('\/scripts\/[^']+'\)/g,'Promise.resolve({})');
const load=new Function('sha256Hex','sha256Fallback','captureServerSnapshot','bindServerInput','fetch','document','hostFrontend','HUB_VERSION','applyServerChatView','createTurnPreview','setTimeout','clearTimeout',source+'\nreturn createServerTurns;');
function fixture({caps={available:false,protocol:1,engine:'node',reason:'TURN_NODE_22_REQUIRED'},networkError=false,bindingError=false,health,bindingWait,viewWait,snapshotWait,saveWait,snapshotFail=false,onSnapshot=()=>{},progress=()=>{}}={}) {
    const listeners={},notices=[],requests=[],indicator={},stop={addEventListener(){}},events={},timers=new Map(),errors=[];
    let state=null,acceptedState,reloads=0,timerSequence=0;const delays=[];
    const document={getElementById:id=>id==='sr-turn-execution-status'?indicator:id==='sr-turn-stop'?stop:null,
        addEventListener(name,callback){(listeners[name]??=[]).push(callback);},querySelector:()=>null};
    let settingsSaves=0,chatSaves=0,rawSubmit;
    const context={saveChat:async()=>{chatSaves++;await saveWait;},chatId:'room',characterId:0,characters:[{avatar:'Dana.png'}],chat:[],chatMetadata:{},extensionSettings:{},accountStorage:{getState:()=>({})},
        shouldSendOnEnter:()=>true,eventTypes:{CHAT_CHANGED:'chat',SETTINGS_UPDATED:'settings'},eventSource:{on(name,fn){(events[name]??=[]).push(fn);},makeLast(){},async emit(name){for(const fn of events[name]||[])await fn();}},getRequestHeaders:()=>({}),
        async reloadCurrentChat(){reloads++;await context.eventSource.emit('chat');}};
    let bound=0;
    const drawn=[],locks=[],judgeStates=[];let judgments=0;
    const frontend={saveSettings:async()=>{settingsSaves++;await context.eventSource.emit('settings');},updateChatMetadata(value){context.chatMetadata=value;},redisplayChat(){drawn.push(context.chat.map(m=>m.mes));},setSendButtonState(value){locks.push(value);},activateSendButtons(){},deactivateSendButtons(){}};
    const fetch=async(url,options)=>{requests.push({url,options});if(networkError)throw Error('Offline');
        if(url.endsWith('/submit'))state=acceptedState;
        if(url.endsWith('/view'))await viewWait;
        if(url.endsWith('/view'))return Response.json({jobId:state.jobId,chatRevision:state.chatRevision,metadata:{},messages:[{is_user:true,mes:'Saved input'},...(state.saved?[{is_user:false,mes:'Saved reply'}]:[])]});
        return Response.json(url.endsWith('capabilities')?caps:url.endsWith('/check')?health:state);};
    const bind=async hooks=>{rawSubmit=hooks.submit;bound++;await bindingWait;if(bindingError)throw Error('Host module unavailable');};
    const create=load(sha256Hex,sha256Fallback,async()=>{onSnapshot();await snapshotWait;if(snapshotFail)throw Error('Synthetic snapshot failure');return {};},bind,fetch,document,frontend,HUB_VERSION,applyServerChatView,createTurnPreview,
        (fn,ms)=>{delays.push(ms);const id=++timerSequence;timers.set(id,fn);return id;},id=>timers.delete(id));
    const turns=create({context:()=>context,enabled:()=>true,notice:text=>notices.push(text),progress,judgeBusy:value=>judgeStates.push(value),refreshJudgment:async()=>{judgments++;},reportError:error=>errors.push(error)});
    const send=(selectorMatch='#send_but')=>{const event={target:{closest:selector=>selector.includes(selectorMatch)?{id:selectorMatch.slice(1)}:null},stopped:false,preventDefault(){},stopImmediatePropagation(){this.stopped=true;}};for(const callback of listeners.click||[])callback(event);return event;};
    return {turns,context,indicator,notices,requests,send,sendRaw:()=>rawSubmit(context,'normal',undefined,{rawInput:true}),
        get settingsSaves(){return settingsSaves;},get chatSaves(){return chatSaves;},errors,drawn,locks,judgeStates,delays,get judgments(){return judgments;},
        set state(value){state=value;},set acceptedState(value){acceptedState=value;},get reloads(){return reloads;},get pending(){return timers.size;},
        async poll(){const scheduled=[...timers.values()];timers.clear();for(const fn of scheduled)await fn();await new Promise(resolve=>setImmediate(resolve));},get bound(){return bound;}};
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

test('accepted input and assembly progress render while the server works, and reload never repeats a completion',async()=>{
    const rendered=[],progress=createServerProgress({status:()=>{},activity:(text)=>rendered.push(text),toast:()=>{}});
    const caps={available:true,protocol:1,engine:'node',compactSnapshot:2,pluginVersion:HUB_VERSION};
    const f=fixture({caps,progress});await f.turns.init();await new Promise(resolve=>setImmediate(resolve));
    f.context.chat.push({name:'User',is_user:true,mes:'Hello'});
    f.acceptedState={jobId:'live',kind:'normal',source:sha256Fallback(JSON.stringify(f.context.chat.map(m=>[m.name,m.is_user,m.is_system,m.send_date,m.swipe_id,m.mes,m.is_hidden,m.extra?.isHidden,m.extra?.sceneLogTurnId]))),phase:'preparing',chatRevision:0,
        report:[{kind:'activity',sequence:1,text:'입력 확인 중…',reset:true}]};
    await f.turns.handoff('normal',()=>{});await new Promise(resolve=>setImmediate(resolve));
    assert.ok(rendered.includes('입력 확인 중…'));
    const working={jobId:'live',kind:'normal',phase:'preparing',inputSaved:true,chatRevision:1,report:[{kind:'activity',sequence:2,text:'판독 완료 · 필요한 주입문을 조립하고 있습니다…'}]};
    f.state=working;await f.poll();assert.deepEqual(f.drawn,[['Saved input']]);assert.equal(f.reloads,0);assert.equal(f.pending,1);
    assert.ok(rendered.some(text=>text.includes('주입문')));assert.equal(f.notices.length,0);
    f.state={...working,phase:'collecting',saved:true,chatRevision:2};await f.poll();
    assert.deepEqual(f.drawn.at(-1),['Saved input','Saved reply']);assert.equal(f.reloads,0);assert.equal(f.pending,1);
    assert.equal(f.notices.filter(text=>text.includes('완료')).length,0);
    f.state={...working,phase:'completed',saved:true,chatRevision:3};await f.poll();
    assert.equal(f.reloads,0);assert.equal(f.pending,0);assert.equal(f.notices.filter(text=>text.includes('완료')).length,0);
    for(let i=0;i<5;i++)await f.context.eventSource.emit('chat');
    await new Promise(resolve=>setImmediate(resolve));
    assert.equal(f.reloads,0);assert.equal(f.notices.filter(text=>text.includes('완료')).length,0);assert.equal(f.pending,0);
});

test('manual judgment refreshes results without composer lock, chat reload or send notifications',async()=>{
    const f=fixture({caps:{available:true,protocol:1,engine:'node',compactSnapshot:2,pluginVersion:HUB_VERSION}});
    await f.turns.init();await new Promise(resolve=>setImmediate(resolve));
    f.context.chat.push({is_user:true,mes:'Read this turn'});
    const source=sha256Fallback(JSON.stringify(f.context.chat.map(m=>[m.name,m.is_user,m.is_system,m.send_date,m.swipe_id,m.mes,m.is_hidden,m.extra?.isHidden,m.extra?.sceneLogTurnId])));
    f.acceptedState={jobId:'manual',kind:'action',actionName:'scene.judge',source,phase:'preparing',report:[]};
    const action=f.turns.action('scene.judge',{});await new Promise(resolve=>setImmediate(resolve));
    f.state={jobId:'manual',kind:'action',actionName:'scene.judge',source,phase:'completed',saved:true,chatRevision:2,result:{judged:true}};
    await f.poll();assert.deepEqual(await action,{judged:true});await new Promise(resolve=>setImmediate(resolve));
    assert.equal(f.judgments,1);assert.deepEqual(f.judgeStates,[true,false]);assert.deepEqual(f.locks,[]);assert.equal(f.reloads,0);assert.equal(f.pending,0);assert.deepEqual(f.notices,[]);
    await f.context.eventSource.emit('chat');await new Promise(resolve=>setImmediate(resolve));
    assert.equal(f.judgments,1);assert.deepEqual(f.judgeStates,[true,false]);assert.deepEqual(f.locks,[]);assert.equal(f.reloads,0);assert.deepEqual(f.notices,[]);
});

test('a progress renderer error is diagnosed and retried without losing the accepted server job',async()=>{
    let attempts=0;
    const f=fixture({caps:{available:true,protocol:1,engine:'node',compactSnapshot:2,pluginVersion:HUB_VERSION},
        progress:()=>{if(++attempts===1)throw new Error('Display failed');}});
    await f.turns.init();await new Promise(resolve=>setImmediate(resolve));f.context.chat.push({is_user:true,mes:'Hi'});
    f.acceptedState={jobId:'retry-progress',phase:'generating',report:[]};
    await f.turns.handoff('normal',()=>{});await new Promise(resolve=>setImmediate(resolve));
    assert.equal(f.errors.length,1);assert.equal(f.pending,1);
    await f.poll();assert.equal(attempts,2);assert.equal(f.pending,1);
    f.state={jobId:'retry-progress',phase:'cancelled'};await f.poll();assert.equal(f.pending,0);
});

test('judgment notices advance while the input chat view is still downloading',async()=>{
    const gate=Promise.withResolvers(),seen=[];
    const f=fixture({caps:{available:true,protocol:1,engine:'node',compactSnapshot:2,pluginVersion:HUB_VERSION},
        viewWait:gate.promise,progress:state=>seen.push(state.report?.at(-1)?.text)});
    await f.turns.init();await new Promise(resolve=>setImmediate(resolve));
    f.context.chat.push({is_user:true,mes:'Hello'});
    f.acceptedState={jobId:'delay',phase:'preparing',chatRevision:1,report:[{sequence:1,text:'시작'}]};
    await f.turns.handoff('normal',()=>{});await new Promise(resolve=>setImmediate(resolve));
    try{
        f.state={jobId:'delay',phase:'preparing',chatRevision:1,report:[{sequence:2,text:'판독 완료'}]};
        await f.poll();
        assert.ok(seen.includes('판독 완료'));assert.equal(f.drawn.length,0);
        assert.equal(f.requests.filter(r=>r.url.endsWith('/view')).length,1);
    }finally{gate.resolve();}
    await new Promise(resolve=>setImmediate(resolve));
    assert.equal(f.drawn.length,1);
});

test('repeated sends reuse confirmed saves and flush any changed settings or chat metadata',async()=>{
    const f=fixture({caps:{available:true,protocol:1,engine:'node',compactSnapshot:2,pluginVersion:HUB_VERSION}});
    await f.turns.init();await new Promise(resolve=>setImmediate(resolve));
    async function send(jobId){
        f.acceptedState={jobId,phase:'completed',kind:'normal',saved:true,chatRevision:2};
        const priorLocks=f.locks.length;
        assert.equal((await f.sendRaw()).accepted,true,JSON.stringify(f.notices));
        for(let attempt=0;attempt<100;attempt++){
            if(f.locks.length>priorLocks && f.locks.at(-1)===false)return;
            await new Promise(resolve=>setTimeout(resolve,1));
        }
        assert.fail('Terminal view did not finish: '+JSON.stringify(f.notices));
    }
    await send('first');
    assert.equal(f.settingsSaves,1);assert.equal(f.chatSaves,1);
    await send('second');
    assert.equal(f.settingsSaves,1);assert.equal(f.chatSaves,1);
    f.context.extensionSettings.variables={global:{counter:2}};
    f.context.chatMetadata.note='unsaved';
    await send('third');
    assert.equal(f.settingsSaves,2);assert.equal(f.chatSaves,2);
});

test('returning to a saved failed collection preserves its diagnostic and never submits another generation',async()=>{
    const f=fixture({caps:{available:true,protocol:1,engine:'node',compactSnapshot:2,pluginVersion:HUB_VERSION}});
    const jobId='a'.repeat(64);
    const failure={kind:'turn-failure',jobId,failedPhase:'collecting',check:'collection.current',field:'mes',saved:true};
    f.state={jobId,kind:'normal',phase:'stale',failedPhase:'collecting',saved:true,error:'TURN_SOURCE_CHANGED',report:[failure]};
    await f.turns.init();await new Promise(resolve=>setImmediate(resolve));
    await f.context.eventSource.emit('chat');await new Promise(resolve=>setImmediate(resolve));
    const diagnostic=await f.turns.diagnostics();
    assert.equal(diagnostic.jobId,jobId);assert.equal(diagnostic.failedPhase,'collecting');assert.equal(diagnostic.saved,true);
    assert.deepEqual(diagnostic.report,[failure]);assert.equal(f.requests.filter(r=>r.url.endsWith('/submit')).length,0);
});


test('snapshot preparation overlaps saves but acceptance waits for every operation',async()=>{
    let releaseSave,releaseSnapshot,snapshotStarted=false;
    const saveWait=new Promise(resolve=>{releaseSave=resolve;}),snapshotWait=new Promise(resolve=>{releaseSnapshot=resolve;});
    const f=fixture({caps:{available:true,protocol:1,engine:'node',compactSnapshot:2,pluginVersion:HUB_VERSION},saveWait,snapshotWait,onSnapshot:()=>{snapshotStarted=true;}});
    await f.turns.init();await new Promise(resolve=>setImmediate(resolve));
    f.acceptedState={jobId:'overlap',phase:'completed',saved:true,kind:'normal'};
    const pending=f.sendRaw();await new Promise(resolve=>setImmediate(resolve));
    assert.equal(f.chatSaves,1);assert.equal(snapshotStarted,true,'snapshot begins before the chat save resolves');
    assert.equal(f.requests.filter(request=>request.url.endsWith('/submit')).length,0);
    releaseSnapshot();await new Promise(resolve=>setImmediate(resolve));
    assert.equal(f.requests.filter(request=>request.url.endsWith('/submit')).length,0,'snapshot alone cannot accept');
    releaseSave();assert.equal((await pending).accepted,true);
    const diagnostic=await f.turns.diagnostics();
    assert.deepEqual(diagnostic.preparation.stages.map(item=>item.stage).sort(),['flush_and_status','chat_save','settings_save','snapshot','accept'].sort());
    assert.ok(diagnostic.preparation.stages.every(item=>Number.isInteger(item.durationMs)&&item.durationMs>=0));
});

test('source changes batch briefly and keep their original event order',async()=>{
    const f=fixture({caps:{available:true,protocol:1,engine:'node',compactSnapshot:2,pluginVersion:HUB_VERSION}});
    await f.turns.init();await new Promise(resolve=>setImmediate(resolve));
    f.acceptedState={jobId:'mutation',kind:'action',actionName:'scene.sourceMutation',phase:'completed',saved:true};
    f.turns.sourceChanged('MESSAGE_DELETED',3);f.turns.sourceChanged('MESSAGE_SWIPED',2);
    assert.deepEqual(f.delays.slice(-2),[120,120]);
    await f.poll();
    const submissions=f.requests.filter(request=>request.url.endsWith('/submit'));
    assert.equal(submissions.length,1);
    assert.deepEqual(JSON.parse(submissions[0].options.body).action.args.events,[{name:'MESSAGE_DELETED',index:3},{name:'MESSAGE_SWIPED',index:2}]);
});


test('failed snapshot does not release send ownership while a save is still running',async()=>{
    let releaseSave,settled=false;
    const saveWait=new Promise(resolve=>{releaseSave=resolve;});
    const f=fixture({caps:{available:true,protocol:1,engine:'node',compactSnapshot:2,pluginVersion:HUB_VERSION},saveWait,snapshotFail:true});
    await f.turns.init();await new Promise(resolve=>setImmediate(resolve));
    const pending=f.sendRaw().then(value=>{settled=true;return value;});
    await new Promise(resolve=>setImmediate(resolve));assert.equal(settled,false);assert.equal(f.chatSaves,1);
    assert.equal(f.requests.filter(request=>request.url.endsWith('/submit')).length,0);
    releaseSave();assert.equal((await pending).accepted,false);
    const diagnostic=await f.turns.diagnostics();
    assert.equal(diagnostic.preparation.failedStage,'saves_and_snapshot');
    assert.equal(diagnostic.preparation.stage,'failed');
    assert.equal(f.notices.filter(message=>message.includes('Synthetic snapshot failure')).length,1);
    assert.equal(f.requests.filter(request=>request.url.endsWith('/submit')).length,0);
});
