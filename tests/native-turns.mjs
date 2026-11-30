import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import {tmpdir} from 'node:os';
import {EventEmitter} from 'node:events';
import plugin from '../server-plugin/index.cjs';
import roomStorage from '../server-plugin/room-storage.cjs';
import nativeHost from '../server-plugin/native-host.cjs';
import worker from '../server-plugin/turn-worker.cjs';
import output from '../server-plugin/turn-output.cjs';
import {normalizeCharacterStore} from '../src/character/store.js';
import {createRecordBank} from '../src/character/records.js';

const serverRoot=process.env.SCENELOG_ST_TEST_ROOT;
const options={skip:!serverRoot && 'Set SCENELOG_ST_TEST_ROOT to a SillyTavern checkout with npm dependencies.'};
const eventNames=['GENERATION_STARTED','GENERATION_AFTER_COMMANDS','GENERATE_AFTER_DATA','CHAT_COMPLETION_SETTINGS_READY',
    'CHAT_COMPLETION_PROMPT_READY','CHAT_CHANGED','MESSAGE_SENT','MESSAGE_RECEIVED','MESSAGE_SWIPED','MESSAGE_EDITED','MESSAGE_DELETED',
    'GENERATION_ENDED','GENERATION_STOPPED','CHARACTER_MESSAGE_RENDERED','WORLD_INFO_ACTIVATED','GROUP_WRAPPER_STARTED','GROUP_MEMBER_DRAFTED','GROUP_WRAPPER_FINISHED'];
const encode=rows=>rows.map(row=>JSON.stringify(row)).join('\n');
const character=name=>({name,avatar:name+'.png',chat:'room',description:'A careful librarian.',personality:'Careful',scenario:'A library.',mes_example:'',
    data:{name,description:'A careful librarian.',personality:'Careful',scenario:'A library.',mes_example:'',extensions:{}}});

async function fixture(t) {
    const root=await fs.mkdtemp(path.join(tmpdir(),'scenelog-native-turn-'));
    const files=path.join(root,'files');await fs.mkdir(files);
    const settings=JSON.parse(await fs.readFile(path.join(serverRoot,'default/content/settings.json')));
    await fs.writeFile(path.join(root,'settings.json'),JSON.stringify(settings));
    settings.power_user.reasoning={add_to_prompts:false,max_additions:1,prefix:'<think>',suffix:'</think>',auto_parse:false};
    const routes=new Map();await plugin.init({get:(key,fn)=>routes.set('GET '+key,fn),post:(key,fn)=>routes.set('POST '+key,fn)});
    const user={profile:{handle:'fixture'},directories:{root,files}};
    const calls=[],hosts=[];
    let model=async()=>({choices:[{message:{role:'assistant',content:'Dana waves hello.'}}]});
    let tokenCount=()=>1;
    let jev=body=>({answers:Object.fromEntries(Object.entries(body.questions).map(([key,q])=>{
        const choice=key==='scene_status'?'ordinary':['none','no','hold','normal','ordinary','no_conflict'].find(value=>value in (q.criteria||{}))||Object.keys(q.criteria||{})[0];
        return [key,q.type==='noul'?{type:'noul',noul:0,confidence:1}:{type:'choice',choice,confidence:1}];
    }))});
    async function request(input,options={}) {
        const url=new URL(String(input),'http://fixture.invalid'),body=options.body?JSON.parse(options.body):{};
        calls.push({path:url.pathname,body});
        if(url.pathname.includes('/tokenizers/'))return Response.json({token_count:tokenCount(body),count:tokenCount(body),ids:[1]});
        if(url.pathname==='/api/stats/get')return Response.json({});
        if(url.pathname==='/api/stats/update')return Response.json({ok:true});
        if(['/api/backends/chat-completions/generate','/api/backends/text-completions/generate','/api/backends/kobold/generate','/api/novelai/generate'].includes(url.pathname)) {
            const result=await model(body);
            return result instanceof Response?result:Response.json(result);
        }
        if(url.pathname==='/api/horde/text-models')return Response.json([{name:'fixture-horde'}]);
        if(url.pathname==='/api/horde/text-workers')return Response.json([]);
        if(url.pathname==='/api/horde/generate-text')return Response.json({id:'fixture-task'});
        if(url.pathname==='/api/horde/task-status')return Response.json({done:true,generations:[{text:'Dana waves hello.',worker_name:'fixture',model:'fixture-horde'}]});
        if(url.origin==='https://api.typesafe.ai')return Response.json(await jev(body));
        const key=(options.method||'GET')+' '+url.pathname.replace('/api/plugins/scene-reader-jev','');
        const handler=routes.get(key);if(!handler)throw Error('Unexpected request '+key);
        let result;
        const response=Object.assign(new EventEmitter(),{statusCode:200,writableEnded:false,destroyed:false,
            status(code){this.statusCode=code;return this;},set(){return this;},
            json(value){result=JSON.stringify(value);this.writableEnded=true;return this;},send(value){result=value;this.writableEnded=true;return this;}});
        const headers=new Headers(options.headers);
        await handler({body,user,get:name=>headers.get(name),query:Object.fromEntries(url.searchParams),params:{}},response);
        return new Response(result,{status:response.statusCode,headers:{'Content-Type':'application/json'}});
    }
    const previousFetch=globalThis.fetch;globalThis.fetch=request;
    t.after(async()=>{globalThis.fetch=previousFetch;for(const host of hosts)await host.close();await fs.rm(root,{recursive:true,force:true});});
    const post=async(route,body={})=>{
        const response=await request('/api/plugins/scene-reader-jev/'+route,{method:'POST',body:JSON.stringify(body)});
        assert.equal(response.status,200,route+' '+await response.clone().text());return response.json();
    };
    await post('storage/key',{key:'fixture-jev'});
    await post('storage/settings',{settings:{global:{enabled:true,continuityEnabled:false}}});
    const snapshot={protocol:1,context:{characterId:0,chatId:'room',groupId:null,mainApi:'openai',name1:'User',name2:'Dana',onlineStatus:'gpt-4o'},
        characters:[character('Dana')],groups:[],extensionSettings:settings.extension_settings,powerUserSettings:settings.power_user,
        chatCompletionSettings:{...settings.oai_settings,chat_completion_source:'openai',openai_model:'gpt-4o',preset_settings_openai:'fixture',stream_openai:false},
        textCompletionSettings:settings.textgenerationwebui_settings,eventTypes:Object.fromEntries(eventNames.map(name=>[name,name])),accountStorage:{},input:'Hello Dana.',
        worldInfoSettings:{world_info:{charLore:[]},selected_world_info:[],world_info_depth:2,world_info_budget:25,world_info_include_names:true,
            world_info_min_activations:0,world_info_min_activations_depth_max:0,world_info_recursive:false,world_info_character_strategy:1,world_info_budget_cap:0,
            world_info_max_recursion_steps:0},locale:'en-US',timezone:'UTC',
        promptConfiguration:{promptOrder:{strategy:'global',dummyId:100000}}};
    const file=path.join(root,'chat.jsonl');let previousJobId=null,sequence=0;
    async function start(rows,{kind='normal',group='',action,predecessor,sourceEvents}={}) {
        if(!predecessor)await fs.writeFile(file,encode(rows));
        const input={kind,sourceEvents,snapshot:structuredClone(snapshot),action,admission:await predecessor?.admission(),source:output.projection(rows.slice(1)),jobId:'fixture-'+(++sequence),room:'fixture',previousJobId};
        const req=Object.assign(new EventEmitter(),{user,headers:{},socket:{localAddress:'127.0.0.1',localPort:18738}});
        const host=nativeHost.createNativeHost(req,{root,location:{file,avatar:group?'':'Dana.png',group},input,serverRoot,following:Boolean(predecessor),
            send:(url,options)=>request(url,options),saveChat:(rows,file)=>fs.writeFile(file,encode(rows))});
        hosts.push(host);const w=worker.createTurnWorker(host);await w.submit(root,input);previousJobId=input.jobId;
        async function finish() {
            let state;
            for(let i=0;i<1500;i++) {
                state=await w.status(root,input.room);
                if(['completed','failed','stale','cancelled'].includes(state.phase))break;
                await new Promise(resolve=>setTimeout(resolve,20));
            }
            return {state,rows:(await fs.readFile(file,'utf8')).trimEnd().split(/\r?\n/).map(line=>JSON.parse(line)),error:host.error};
        }
        return {host,input,req,finish,file};
    }
    return {snapshot,calls,post,start,setModel:value=>{model=value;},setJev:value=>{jev=value;},setTokenCount:value=>{tokenCount=value;}};
}
const initial=()=>[{chat_metadata:{integrity:'fixture'}},{name:'User',is_user:true,mes:'Hello Dana.',send_date:'fixture'}];

test('live normal sends expose the saved input and original assembly activity before the answer finishes',options,async t=>{
    const f=await fixture(t);f.snapshot.rawInput=true;
    let release,entered,releaseCollection,enteredCollection;
    const generating=new Promise(resolve=>entered=resolve);
    const waiting=new Promise(resolve=>release=resolve);
    const collecting=new Promise(resolve=>enteredCollection=resolve),collectionWaiting=new Promise(resolve=>releaseCollection=resolve);
    t.after(()=>{release();releaseCollection();});
    f.setModel(async()=>{entered();await waiting;return {choices:[{message:{content:'Dana waves hello.'}}]};});
    const job=await f.start([{chat_metadata:{integrity:'fixture'}}]);
    await generating;
    const collect=job.host.collect;
    job.host.collect=async(...args)=>{enteredCollection();await collectionWaiting;return collect(...args);};
    const live=await worker.status(path.dirname(job.file),job.input.room);
    assert.equal(live.inputSaved,true,'saved user input is visible before generation finishes');
    assert.ok(live.report.some(item=>item.kind==='activity'&&/입력 확인|판독|주입/.test(item.text)),JSON.stringify(live.report));
    release();await collecting;
    const saved=await worker.status(path.dirname(job.file),job.input.room);
    assert.equal(saved.phase,'collecting');assert.equal(saved.saved,true);assert.ok(saved.chatRevision>=2);
    const visible=(await fs.readFile(job.file,'utf8')).trimEnd().split('\n').map(JSON.parse);
    assert.equal(visible.at(-1).mes,'Dana waves hello.','saved answer is readable before post-processing completes');
    releaseCollection();assert.equal((await job.finish()).state.phase,'completed');
});

test('a second raw input is accepted during collection, prepares its own scene and keeps both turns',options,async t=>{
    const f=await fixture(t);f.snapshot.rawInput=true;
    const entered=Promise.withResolvers(),release=Promise.withResolvers();
    const prior=await f.start([{chat_metadata:{integrity:'fixture'}}]);
    const collect=prior.host.collect;
    prior.host.collect=async(...args)=>{await collect(...args);entered.resolve();await release.promise;};
    t.after(()=>release.resolve());
    await entered.promise;
    const rows=(await fs.readFile(prior.file,'utf8')).trimEnd().split('\n').map(JSON.parse);
    f.snapshot.input='Read a second page.';
    const successor=await f.start(rows,{predecessor:prior.host});
    try {
        for(let i=0;i<200;i++){
            if(successor.host.inputSaved())break;
            await new Promise(resolve=>setTimeout(resolve,20));
        }
        assert.ok(successor.host.report().some(r=>r.kind==='activity'),'scene preparations progress before the previous collector releases its store');
        assert.equal(successor.host.inputSaved(),true,'same-room input is saved while the previous task is still open');
    }finally{release.resolve();}
    const result=await successor.finish();
    assert.equal(result.state.phase,'completed',result.error?.stack||JSON.stringify(result.state));
    assert.deepEqual(result.rows.slice(1).map(r=>r.mes),['Hello Dana.','Dana waves hello.','Read a second page.','Dana waves hello.']);
});

for(const kind of ['normal','regenerate','swipe','continue'])test('detached native '+kind+' preserves source and saves the original lifecycle result',options,async t=>{
    const f=await fixture(t),rows=initial();
    if(kind!=='normal')rows.push({name:'Dana',is_user:false,mes:'Old answer.',send_date:'old',swipe_id:0,swipes:['Old answer.'],swipe_info:[{extra:{}}],extra:{}});
    const job=await f.start(rows,{kind});job.req.emit('close');
    const result=await job.finish();
    assert.equal(result.state.phase,'completed',JSON.stringify({state:result.state,error:result.error?.stack}));
    assert.equal(result.rows.at(-1).mes,kind==='continue'?'Old answer. Dana waves hello.':'Dana waves hello.');
    assert.equal(result.rows.at(-1).extra.sceneLogTurnId,job.input.jobId);
    if(kind==='swipe'){assert.equal(result.rows.at(-1).swipe_id,1);assert.equal(result.rows.at(-1).swipes[0],'Old answer.');}
    assert.equal(f.calls.filter(call=>call.path==='/api/backends/chat-completions/generate').length,1);
});

test('group list activation runs every member in the detached job',options,async t=>{
    const f=await fixture(t);f.snapshot.context.groupId='group';f.snapshot.characters.push(character('Eli'));
    f.snapshot.groups=[{id:'group',members:['Dana.png','Eli.png'],disabled_members:[],activation_strategy:1}];
    const job=await f.start(initial(),{group:'group'}),result=await job.finish();
    assert.equal(result.state.phase,'completed',JSON.stringify({state:result.state,error:result.error?.stack}));
    assert.deepEqual(result.rows.slice(-2).map(row=>row.name),['Dana','Eli']);
    assert.equal(result.rows.at(-1).extra.gen_id,result.rows.at(-2).extra.gen_id);
});

test('pure OOC, mixed RP/OOC and the next RP turn save their original input and reply',options,async t=>{
    const f=await fixture(t);f.snapshot.rawInput=true;
    let rows=initial();
    for(const [text,skip] of [['[OOC: 지금까지 있었던 일을 정리해 줘.]',true],['책을 펼쳤다. (OOC: 짧게 답해 줘.)',false],['다음 장을 넘겼다.',false]]){
        const start=f.calls.length;
        f.snapshot.input=text;
        const job=await f.start(rows),result=await job.finish();
        assert.equal(result.state.phase,'completed',result.error?.stack||JSON.stringify(result.state));
        assert.equal(result.rows.at(-2).mes,text);assert.equal(result.rows.at(-1).mes,'Dana waves hello.');
        const calls=f.calls.slice(start);
        assert.equal(calls.some(call=>call.path.includes('systemone')),!skip);
        assert.equal(calls.filter(call=>call.path==='/api/backends/chat-completions/generate').length,1);
        rows=result.rows;
    }
});

test('presentation-only resaves during judgment and after the output commit keep the turn alive',options,async t=>{
    const f=await fixture(t),judging=Promise.withResolvers(),release=Promise.withResolvers();
    t.after(()=>release.resolve());
    f.setJev(async body=>{
        judging.resolve();await release.promise;
        return {answers:Object.fromEntries(Object.entries(body.questions).map(([key,q])=>{
            const choices=q.criteria||{},choice=key==='scene_status'?'ordinary':['none','no','hold','normal','ordinary'].find(k=>k in choices)||Object.keys(choices)[0];
            return [key,q.type==='noul'?{type:'noul',noul:0,confidence:1}:{type:'choice',choice,confidence:1}];
        }))};
    });
    const job=await f.start(initial());
    async function resave(afterOutput){
        const rows=(await fs.readFile(job.file,'utf8')).trimEnd().split('\n').map(JSON.parse);
        const message=rows.at(-1);
        rows[0].chat_metadata.display={nested:{color:afterOutput?'green':'blue'},opened:true};
        message.extra={...message.extra,token_count:afterOutput?19:7};
        rows[rows.length-1]=Object.fromEntries(Object.entries(message).reverse());
        await fs.writeFile(job.file+'.tmp',rows.map(row=>JSON.stringify(row)).join('\r\n')+'\r\n');
        await fs.rename(job.file+'.tmp',job.file);
    }
    const collect=job.host.collect;
    job.host.collect=async(...args)=>{await resave(true);return collect(...args);};
    await judging.promise;
    await resave(false);release.resolve();
    const result=await job.finish();
    assert.equal(result.state.phase,'completed',result.error?.stack);
    assert.equal(result.rows[0].chat_metadata.display.nested.color,'green');
    assert.equal(result.rows.at(-2).extra.token_count,7);
    assert.equal(result.rows.at(-1).extra.token_count,19);
    assert.equal(result.rows.at(-1).mes,'Dana waves hello.');
});

test('source edits and cancellation stop detached work without overwriting the chat',options,async t=>{
    for(const cancel of [false,true]) {
        const f=await fixture(t);let unblock,entered;
        const waiting=new Promise(resolve=>{entered=resolve;});
        f.setModel(async()=>{entered();await new Promise(resolve=>{unblock=resolve;});return {choices:[{message:{content:'late'}}]};});
        const job=await f.start(initial());await waiting;
        const edited=[...initial(),{name:'User',is_user:true,mes:'Edited while generating.'}];
        if(cancel)job.host.cancel();else await fs.writeFile(job.file,encode(edited));
        unblock();const result=await job.finish();
        assert.equal(result.state.phase,cancel?'cancelled':'stale');
        assert.equal(result.state.saved,false);
        assert.deepEqual(result.rows,cancel?initial():edited);
    }
});

test('100LOG shares the scene key, rewrites a conflict and collects through the native current-model service',options,async t=>{
    const f=await fixture(t);
    const first=await (await f.start(initial())).finish();assert.equal(first.state.phase,'completed');
    const document=await f.post('100log/store/read');
    const owner=Object.values(document.data.characterStores)[0];
    owner.facts.push({id:'manual-fact',text:'Dana owns a red notebook.',kind:'state',active:true,origin:'manual',knowledge:{}});
    document.data.autoMemory=true;document.data.reviewEnabled=true;document.data.autoCleanup=false;document.data.analysisInterval=1;
    const expected=document.revision;document.revision='enable-native-memory';
    await f.post('100log/store/write',{expected,document});
    let conflicts=0,rewrites=0,collections=0;
    f.setJev(body=>({answers:Object.fromEntries(Object.entries(body.questions).map(([key,q])=>{
        const criteria=q.criteria||{};
        const choice=key==='scene_status'?'ordinary':('contradiction' in criteria ? (conflicts++===0?'contradiction':'no_conflict'):
            ['none','no','hold','normal','ordinary'].find(value=>value in criteria)||Object.keys(criteria)[0]);
        return [key,q.type==='noul'?{type:'noul',noul:0,confidence:1}:{type:'choice',choice,confidence:1}];
    }))}));
    const corrected='Dana opens her red notebook and promises to visit the library on Friday.';
    f.setModel(async body=>{
        const prompt=body.messages.map(message=>message.content).join('\n');
        let content='Dana opens her blue notebook.';
        if(prompt.includes('Revise the following unpublished')){rewrites++;content=corrected;}
        else if(prompt.includes('NEW_MESSAGES')) {
            collections++;
            content=JSON.stringify({operations:[{action:'add',kind:'commitment',progress:'planned',
                text:'Dana promises to visit the library on Friday.',sourceId:3,evidence:corrected,
                evidenceType:'explicit_statement',confidence:1,knowledge:{},reason:'Direct statement.'}]});
        }
        return {choices:[{message:{role:'assistant',content}}]};
    });
    const rows=[...first.rows,{name:'User',is_user:true,mes:'Show me the notebook and tell me your plans.',send_date:'second-user'}];
    f.snapshot.input=rows.at(-1).mes;
    const job=await f.start(rows),result=await job.finish();
    assert.equal(result.state.phase,'completed',JSON.stringify({state:result.state,error:result.error?.stack}));
    assert.equal(result.rows.at(-1).mes,corrected);
    assert.equal(rewrites,1);assert.ok(collections>0);
    const saved=await f.post('100log/store/read');
    const facts=Object.values(saved.data.characterStores).flatMap(owner=>owner.facts);
    assert.ok(facts.some(fact=>fact.text==='Dana promises to visit the library on Friday.'),JSON.stringify(saved.data));
    assert.ok(f.calls.some(call=>call.path==='/api/backends/chat-completions/generate' && JSON.stringify(call.body.messages).includes('Dana owns a red notebook.')));
});

test('a real pending 100LOG model call retains its store when a second raw input arrives',options,async t=>{
    const f=await fixture(t);
    const seed=await (await f.start(initial())).finish();
    const doc=await f.post('100log/store/read'),expected=doc.revision;
    Object.assign(doc.data,{autoMemory:true,reviewEnabled:false,analysisInterval:1,autoCleanup:false});
    doc.revision='collection-overlap';await f.post('100log/store/write',{expected,document:doc});
    const entered=Promise.withResolvers(),release=Promise.withResolvers();
    t.after(()=>release.resolve());
    let collections=0;
    f.setModel(async body=>{
        const collecting=body.messages.some(message=>String(message.content).includes('NEW_MESSAGES'));
        if(collecting && ++collections===1){entered.resolve();await release.promise;}
        const fact={action:'add',kind:'commitment',progress:'planned',text:'Dana promises to visit the library on Friday.',
            sourceId:3,evidence:'Dana promises to visit the library on Friday.',evidenceType:'explicit_statement',confidence:1,knowledge:{},reason:'Direct statement.'};
        const content=collecting?JSON.stringify({operations:collections===1?[fact]:[]}):fact.text;
        return {choices:[{message:{role:'assistant',content}}]};
    });
    f.snapshot.rawInput=true;f.snapshot.input='Visit the library.';
    const first=await f.start(seed.rows);
    await Promise.race([entered.promise,first.finish().then(()=>{throw Error('Collection never started');})]);
    const rows=(await fs.readFile(first.file,'utf8')).trimEnd().split('\n').map(JSON.parse);
    f.snapshot.input='What happens next?';
    const second=await f.start(rows,{predecessor:first.host});
    try{
        for(let i=0;i<250&&!second.host.report().some(r=>r.kind==='activity');i++)await new Promise(resolve=>setTimeout(resolve,20));
        assert.ok(second.host.report().some(r=>r.kind==='activity'),'next scene starts while the collector holds the model slot');
    }finally{release.resolve();}
    const result=await second.finish();
    assert.equal(result.state.phase,'completed',result.error?.stack);
    assert.equal(result.rows.filter(row=>row.mes==='Dana promises to visit the library on Friday.').length,2);
    const stored=await f.post('100log/store/read');
    const facts=Object.values(stored.data.characterStores).flatMap(owner=>owner.facts);
    assert.equal(facts.filter(fact=>fact.text==='Dana promises to visit the library on Friday.').length,1);
});

test('continuity keeps two results and the final request switches between scene, empty and backlog',options,async t=>{
    const f=await fixture(t),prompts=[];
    f.snapshot.extensionSettings.connectionManager={profiles:[{id:'reader',api:'openai',model:'summary',name:'Reader'}]};
    await f.post('storage/settings',{settings:{global:{enabled:true,continuityEnabled:false,reasonerProfileId:'reader'}}});
    let turn=0;
    f.setModel(async body=>{
        const summary=body.model==='summary';
        if(!summary)prompts.push(body.messages.map(m=>m.content).join('\n'));
        const content=summary?JSON.stringify({current_situation:'Scene marker '+turn,remaining_effects:''}):'Dana opens the next book.';
        return {choices:[{message:{role:'assistant',content}}]};
    });
    let rows=initial();
    for(turn=1;turn<=4;turn++){
        if(turn>1)rows=[...rows,{name:'User',is_user:true,mes:'Read page '+turn,send_date:'input-'+turn}];
        if(turn>=3){
            const doc=await f.post('100log/store/read'),expected=doc.revision;
            doc.data.autoMemory=true;doc.data.reviewEnabled=false;doc.data.analysisInterval=99;doc.revision='test-memory-'+turn;
            if(turn===4)Object.values(doc.data.characterStores)[0].facts.push({id:'route',text:'The librarian wears amber glasses.',active:true,kind:'fact',origin:'manual',knowledge:{}});
            await f.post('100log/store/write',{expected,document:doc});
        }
        f.snapshot.input=rows.at(-1).mes;
        const result=await (await f.start(rows)).finish();
        assert.equal(result.state.phase,'completed',result.error?.stack);rows=result.rows;
    }
    assert.match(prompts[1],/Scene marker 1/);
    assert.doesNotMatch(prompts[2],/Scene marker|SCENELOG_CONTINUITY_SLOT/);
    assert.doesNotMatch(prompts[3],/Scene marker|SCENELOG_CONTINUITY_SLOT/);
    assert.equal(prompts[3].split('The librarian wears amber glasses.').length,2);
    const saved=await f.post('storage/bootstrap',{chatKey:'character-avatar:Dana.png|chat:room',storageProtocol:2});
    assert.equal(saved.chat.continuity.context.current_situation,'Scene marker 4');
    assert.equal(saved.chat.continuity.previousContext.current_situation,'Scene marker 3');
});

test('native streaming uses the upstream SSE parser and retains reasoning',options,async t=>{
    const f=await fixture(t);f.snapshot.chatCompletionSettings.stream_openai=true;f.snapshot.chatCompletionSettings.show_thoughts=true;
    f.snapshot.chatCompletionSettings.chat_completion_source='deepseek';f.snapshot.chatCompletionSettings.deepseek_model='deepseek-chat';
    f.setModel(async()=>new Response([
        'data: '+JSON.stringify({choices:[{index:0,delta:{reasoning_content:'A careful thought.',content:'Dana '}}]}),
        'data: '+JSON.stringify({choices:[{index:0,delta:{content:'waves hello.'}}]}),
        'data: [DONE]',
    ].join('\n\n')+'\n\n',{headers:{'Content-Type':'text/event-stream'}}));
    const result=await (await f.start(initial())).finish();
    assert.equal(result.state.phase,'completed',JSON.stringify({state:result.state,error:result.error?.stack}));
    assert.equal(result.rows.at(-1).mes,'Dana waves hello.');
    assert.equal(result.rows.at(-1).extra.reasoning,'A careful thought.');
});

test('a live SSE chunk is visible before the provider finishes and is never written as a draft',options,async t=>{
    const f=await fixture(t);f.snapshot.chatCompletionSettings.stream_openai=true;
    let stream;
    const encode=text=>new TextEncoder().encode(text);
    f.setModel(async()=>new Response(new ReadableStream({start(controller){
        stream=controller;
        controller.enqueue(encode('data: '+JSON.stringify({choices:[{index:0,delta:{content:'First word'}}]})+'\n\n'));
    }}),{headers:{'content-type':'text/event-stream'}}));
    const job=await f.start(initial());
    try{
        for(let i=0;i<150&&!job.host.preview();i++)await new Promise(resolve=>setTimeout(resolve,30));
        assert.equal(job.host.preview()?.text,'First word');
        assert.deepEqual((await fs.readFile(job.file,'utf8')).split('\n').map(JSON.parse),initial());
    }finally{if(stream){stream.enqueue(encode('data: [DONE]\n\n'));stream.close();}}
    const result=await job.finish();
    assert.equal(result.rows.at(-1).mes,'First word');assert.equal(job.host.preview(),undefined);
});

test('a pending 100LOG review keeps streaming text off the screen and disk until approval',options,async t=>{
    const f=await fixture(t),first=await (await f.start(initial())).finish();
    const memory=await f.post('100log/store/read'),expected=memory.revision;
    Object.values(memory.data.characterStores)[0].facts.push({id:'fact',text:'Dana uses a red notebook.',kind:'state',active:true,origin:'manual',knowledge:{}});
    Object.assign(memory.data,{autoMemory:true,reviewEnabled:true,analysisInterval:99});
    memory.revision='masked-stream';await f.post('100log/store/write',{expected,document:memory});
    f.snapshot.chatCompletionSettings.stream_openai=true;
    f.snapshot.input='Show the notebook.';
    const rows=[...first.rows,{name:'User',is_user:true,mes:f.snapshot.input,send_date:'next'}];
    const started=Promise.withResolvers(),end=new TextEncoder();
    f.setModel(async body=>body.stream!==true?{choices:[{message:{role:'assistant',content:'Dana uses a red notebook.'}}]}:new Response(new ReadableStream({start(controller){
        controller.enqueue(end.encode('data: '+JSON.stringify({choices:[{index:0,delta:{content:'Dana uses a red notebook.'}}]})+'\n\n'));
        started.resolve(controller);
    }}),{headers:{'content-type':'text/event-stream'}}));
    const job=await f.start(rows),stream=await started.promise;
    try {
        await new Promise(resolve=>setTimeout(resolve,160));
        assert.equal(job.host.preview(),undefined);
        assert.deepEqual((await fs.readFile(job.file,'utf8')).split('\n').map(JSON.parse),rows);
    }finally{stream.enqueue(end.encode('data: [DONE]\n\n'));stream.close();}
    const result=await job.finish();
    assert.equal(result.state.phase,'completed',result.error?.stack);
    assert.equal(result.rows.at(-1).mes,'Dana uses a red notebook.');
});

test('original connection profiles finish continuity and Vault auditing before the detached job completes',options,async t=>{
    const f=await fixture(t);
    f.snapshot.extensionSettings.disabledExtensions=[];
    f.snapshot.extensionSettings.connectionManager={profiles:[{id:'fixture-profile',name:'Fixture',api:'openai',model:'fixture-model','secret-id':'fixture-secret-id'}]};
    f.snapshot.extensionSettings['knowledge-vault']={version:1,enabled:true};f.snapshot.vaultEnabled=true;
    await f.post('storage/settings',{settings:{global:{enabled:true,continuityEnabled:true,reasonerProfileId:'fixture-profile'}}});
    let auxiliary=0;
    f.setModel(async body=>{
        let content='Dana waves hello.';
        if(body.model==='fixture-model') {
            auxiliary++;
            assert.equal(body.secret_id,'fixture-secret-id');
            content=JSON.stringify({current_situation:'Dana greets the user in the library.',remaining_effects:'',
                vault_results:[{card_id:'private-card',status:'no_change',learners:[]}]});
        }
        return {choices:[{message:{role:'assistant',content}}]};
    });
    f.setJev(body=>({answers:Object.fromEntries(Object.entries(body.questions).map(([key,q])=>{
        const choice=key.startsWith('vault_')?'mixed_or_uncertain':key==='scene_status'?'ordinary':
            ['none','no','hold','normal','ordinary'].find(value=>value in (q.criteria||{}))||Object.keys(q.criteria||{})[0];
        return [key,q.type==='noul'?{type:'noul',noul:0,confidence:1}:{type:'choice',choice,confidence:1}];
    }))}));
    const rows=initial();rows[0].chat_metadata.knowledgeVaultV1={version:1,cards:[{id:'world-card',title:'Hours',text:'The library closes at nine.',
        knownBy:[],truthScope:'world',route:'world',enabled:true,public:true},
        {id:'private-card',title:'Spare key',text:'Dana keeps a spare key in a sealed envelope.',knownBy:['Dana'],truthScope:'private',route:'character',enabled:true,public:false}],actors:[],auditReceipts:[]};
    const result=await (await f.start(rows)).finish();
    assert.equal(result.state.phase,'completed',JSON.stringify({state:result.state,error:result.error?.stack}));
    assert.ok(auxiliary>0,JSON.stringify(result.state.report));
    const saved=await f.post('storage/bootstrap',{chatKey:'character-avatar:Dana.png|chat:room',storageProtocol:2});
    assert.equal(saved.chat.continuity.context.current_situation,'Dana greets the user in the library.');
    assert.ok(result.rows[0].chat_metadata.knowledgeVaultV1.auditReceipts.length>0,JSON.stringify({vault:result.state.report.find(report=>report.kind==='diagnostics')?.vault,aux:saved.chat.auxiliaryStateV1}));
    assert.ok(f.calls.some(call=>call.path==='/api/backends/chat-completions/generate' && JSON.stringify(call.body.messages).includes('The library closes at nine.')));
});

test('native macros persist local/global variables while preserving concurrent unrelated UI settings',options,async t=>{
    const f=await fixture(t);f.snapshot.powerUserSettings.experimental_macro_engine=true;
    f.snapshot.chatCompletionSettings.prompts.find(prompt=>prompt.identifier==='main').content+=' {{setvar::roomFlag::ready}}{{setglobalvar::nativeFlag::saved}}';
    let settingsFile;
    f.setModel(async()=>{
        const current=JSON.parse(await fs.readFile(settingsFile));current.otherContributorUi={keep:true};
        await fs.writeFile(settingsFile,JSON.stringify(current));
        return {choices:[{message:{role:'assistant',content:'Dana waves hello.'}}]};
    });
    const job=await f.start(initial());settingsFile=path.join(path.dirname(job.file),'settings.json');
    const result=await job.finish();
    assert.equal(result.state.phase,'completed',JSON.stringify({state:result.state,error:result.error?.stack}));
    assert.equal(result.rows[0].chat_metadata.variables.roomFlag,'ready');
    const saved=JSON.parse(await fs.readFile(settingsFile));
    assert.equal(saved.extension_settings.variables.global.nativeFlag,'saved',JSON.stringify({changes:result.state.settingsChanges,vars:saved.extension_settings.variables}));
    assert.deepEqual(saved.otherContributorUi,{keep:true});
    assert.ok(!JSON.stringify(result.state.report).includes('fixture-jev'));
});

test('manual judgment is accepted as a detached server action without adding a reply',options,async t=>{
    const f=await fixture(t),rows=initial();
    const result=await (await f.start(rows,{kind:'action',action:{name:'scene.judge',args:{force:true,pendingUserText:''}}})).finish();
    assert.equal(result.state.phase,'completed',JSON.stringify({state:result.state,error:result.error?.stack}));
    assert.deepEqual(result.rows.slice(1),rows.slice(1));
    assert.equal(result.state.actionName,'scene.judge');
    assert.ok(!f.calls.some(call=>call.path.includes('/execute/scene-')));
    assert.equal(f.calls.filter(call=>call.path==='/api/backends/chat-completions/generate').length,0);
});

test('raw input is built and checkpointed on the server; input/card/preset macros run once in order',options,async t=>{
    const f=await fixture(t);f.snapshot.rawInput=true;f.snapshot.powerUserSettings.experimental_macro_engine=true;
    f.snapshot.input='{{incglobalvar::counter}} Hello Dana.';
    f.snapshot.characters[0].description='Card step {{incglobalvar::counter}}';
    f.snapshot.characters[0].data.description=f.snapshot.characters[0].description;
    f.snapshot.chatCompletionSettings.prompts.find(prompt=>prompt.identifier==='main').content='Preset step {{incglobalvar::counter}}';
    let modelPrompt;
    f.setModel(async body=>{modelPrompt=body.messages;return {choices:[{message:{role:'assistant',content:'Dana waves hello.'}}]};});
    const rows=[{chat_metadata:{integrity:'fixture'}},{name:'Dana',is_user:false,mes:'Welcome.',send_date:'greeting'}];
    const job=await f.start(rows),result=await job.finish();
    assert.equal(result.state.phase,'completed',JSON.stringify({state:result.state,error:result.error?.stack}));
    assert.equal(result.state.inputSaved,true);
    assert.equal(result.rows.at(-2).mes,'1 Hello Dana.');
    assert.ok(JSON.stringify(modelPrompt).includes('Card step 2'),JSON.stringify(modelPrompt));
    assert.ok(JSON.stringify(modelPrompt).includes('Preset step 3'),JSON.stringify(modelPrompt));
    const settings=JSON.parse(await fs.readFile(path.join(path.dirname(job.file),'settings.json')));
    assert.equal(Number(settings.extension_settings.variables.global.counter),3);
});

test('a failed main model preserves the server-accepted raw user message',options,async t=>{
    const f=await fixture(t);f.snapshot.rawInput=true;f.snapshot.input='Keep this input even if the provider fails.';
    f.setModel(async()=>Response.json({error:{message:'fixture provider failed'}},{status:502}));
    const rows=[{chat_metadata:{integrity:'fixture'}},{name:'Dana',is_user:false,mes:'Welcome.',send_date:'greeting'}];
    const result=await (await f.start(rows)).finish();
    assert.equal(result.state.phase,'failed');assert.equal(result.state.inputSaved,true);assert.equal(result.state.saved,false);
    assert.equal(result.rows.at(-1).mes,f.snapshot.input);assert.equal(result.rows.at(-1).is_user,true);
});

test('a later group member failure keeps the already reviewed first member reply',options,async t=>{
    const f=await fixture(t);f.snapshot.context.groupId='group';f.snapshot.characters.push(character('Eli'));
    f.snapshot.groups=[{id:'group',members:['Dana.png','Eli.png'],disabled_members:[],activation_strategy:1}];
    let count=0;f.setModel(async()=>++count===1?{choices:[{message:{content:'Dana waves hello.'}}]}:Response.json({error:{message:'fixture failure'}},{status:502}));
    const result=await (await f.start(initial(),{group:'group'})).finish();
    assert.equal(result.state.phase,'failed');assert.equal(result.state.saved,true);
    assert.equal(result.rows.at(-1).name,'Dana');assert.equal(result.rows.at(-1).mes,'Dana waves hello.');
});

test('configured automatic swipe completes server-side and retains the rejected alternative',options,async t=>{
    const f=await fixture(t);Object.assign(f.snapshot.powerUserSettings,{auto_swipe:true,auto_swipe_minimum_length:20,auto_swipe_blacklist:[],auto_swipe_blacklist_threshold:0});
    let count=0;f.setModel(async()=>({choices:[{message:{content:++count===1?'Bad.':'A sufficiently long approved response.'}}]}));
    const result=await (await f.start(initial())).finish();
    assert.equal(result.state.phase,'completed',JSON.stringify({error:result.error?.stack,state:result.state.phase}));
    assert.equal(count,2);assert.deepEqual(result.rows.at(-1).swipes,['Bad.','A sufficiently long approved response.']);
    assert.equal(result.rows.at(-1).swipe_id,1);
});

test('configured automatic continuation reaches its target on the server',options,async t=>{
    const f=await fixture(t);f.snapshot.powerUserSettings.auto_continue={enabled:true,allow_chat_completions:true,target_length:20};
    f.setTokenCount(body=>Math.ceil(JSON.stringify(body).length/4));
    let count=0;f.setModel(async()=>({choices:[{message:{content:++count===1?'First reply.':' This continuation is long enough to finish the configured response.'}}]}));
    const result=await (await f.start(initial())).finish();
    assert.equal(result.state.phase,'completed',JSON.stringify({error:result.error?.stack,state:result.state.phase}));
    assert.equal(count,2);assert.ok(result.rows.at(-1).mes.startsWith('First reply.'));
    assert.ok(result.rows.at(-1).mes.includes('long enough'));
});

test('raw user image attachments reach the original main-model media prompt',options,async t=>{
    const f=await fixture(t);f.snapshot.rawInput=true;f.snapshot.input='Describe this image.';
    f.snapshot.chatCompletionSettings.media_inlining=true;
    const image='data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+a8X8AAAAASUVORK5CYII=';
    f.snapshot.pendingAttachments={media:[{url:image,type:'image',source:'upload',title:'fixture.png'}],media_index:0};
    const rows=[{chat_metadata:{integrity:'fixture'}},{name:'Dana',is_user:false,mes:'Welcome.',send_date:'greeting'}];
    const result=await (await f.start(rows)).finish();
    assert.equal(result.state.phase,'completed',JSON.stringify({error:result.error?.stack,state:result.state.phase}));
    assert.equal(result.rows.at(-2).extra.media[0].url,image);
    assert.ok(f.calls.some(call=>call.path==='/api/backends/chat-completions/generate'&&JSON.stringify(call.body.messages).includes('image_url')));
});

for(const api of ['textgenerationwebui','kobold','novel','koboldhorde'])test('native '+api+' uses the original text prompt assembly and request payload',options,async t=>{
    const f=await fixture(t);f.snapshot.context.mainApi=api;f.snapshot.maxContext=4096;f.snapshot.amountGen=256;
    f.snapshot.textCompletionSettings={type:'generic',generic_model:'fixture-text',server_urls:{generic:'http://fixture.invalid'},streaming:false};
    f.snapshot.kaiSettings={preset_settings:'gui',api_server:'http://fixture.invalid',streaming_kobold:false};
    f.snapshot.naiSettings={model_novel:'kayra-v1',streaming_novel:false};
    f.snapshot.hordeSettings={models:['fixture-horde'],trusted_workers_only:false};
    f.setModel(async()=>api==='novel'?{output:'Dana waves hello.'}:api==='textgenerationwebui'?{choices:[{text:'Dana waves hello.'}]}:{results:[{text:'Dana waves hello.'}]});
    const result=await (await f.start(initial())).finish();
    assert.equal(result.state.phase,'completed',JSON.stringify({error:result.error?.stack,state:result.state.phase}));
    assert.equal(result.rows.at(-1).mes,'Dana waves hello.');
    const request=f.calls.find(call=>['/api/backends/text-completions/generate','/api/backends/kobold/generate','/api/novelai/generate','/api/horde/generate-text'].includes(call.path));
    assert.ok(JSON.stringify(request.body).includes('Hello Dana.'));
});

const compiledPerson={entity_type:'character',entity_name:'Dana',records:[{type:'core',target:'self',when:['always'],
    rule:'Speaks carefully in the library.',modality:'habit',basis:'explicit',source_ids:['S001'],knowledge_domain:'none',knowledge_state:'none'}]};
async function storePerson(f,{compiled=true}={}) {
    const person={id:'dana',kind:'character',name:'Dana',source:'Dana speaks carefully in the library.',selectedLore:[],sourceVisibleToMain:true};
    if(compiled)person.recordBank=createRecordBank(compiledPerson,person,'fixture');
    await f.post('storage/characters',{chatKey:'character-avatar:Dana.png|chat:room',value:normalizeCharacterStore({enabled:true,characters:[person]})});
    f.snapshot.extensionSettings.connectionManager={profiles:[{id:'fixture-profile',name:'Fixture',api:'openai',model:'fixture-model'}]};
    await f.post('storage/settings',{settings:{global:{enabled:true,continuityEnabled:false,reasonerProfileId:'fixture-profile'}}});
}

test('native manual sheet compilation saves the same validated record bank and version',options,async t=>{
    const f=await fixture(t);await storePerson(f,{compiled:false});
    f.setModel(async()=>({choices:[{message:{content:JSON.stringify(compiledPerson)}}]}));
    const result=await (await f.start(initial(),{kind:'action',action:{name:'scene.compileCharacter',args:{kind:'character',id:'dana'}}})).finish();
    assert.equal(result.state.phase,'completed',JSON.stringify({phase:result.state.phase,error:result.error?.stack}));
    const saved=await f.post('storage/bootstrap',{chatKey:'character-avatar:Dana.png|chat:room',storageProtocol:2});
    assert.equal(saved.characters.characters[0].recordBank.records[0].rule,compiledPerson.records[0].rule);
    assert.ok(saved.characters.recordGroups[0].versions.length>0);assert.equal(result.state.result.recordCount,1);
});

test('native manual world description uses the original connection and persists the world',options,async t=>{
    const f=await fixture(t);await storePerson(f);
    f.setModel(async()=>({choices:[{message:{content:JSON.stringify({short_description:'A library where books remember their readers.'})}}]}));
    const result=await (await f.start(initial(),{kind:'action',action:{name:'scene.saveWorld',args:{id:'custom-fixture',name:'Library',prompt:'Books remember their readers.',hint:'',franchise:false}}})).finish();
    assert.equal(result.state.phase,'completed',JSON.stringify({phase:result.state.phase,error:result.error?.stack}));
    const saved=await f.post('storage/bootstrap',{chatKey:'character-avatar:Dana.png|chat:room',storageProtocol:2});
    assert.ok(saved.settings.worlds.some(world=>world.id==='custom-fixture'&&world.hint==='A library where books remember their readers.'));
});

test('native manual emotion collection awaits its profile and persists the completed state',options,async t=>{
    const f=await fixture(t);await storePerson(f);
    f.setModel(async()=>({choices:[{message:{content:JSON.stringify({states:[{code:'C0',participation:'present',a:0,c:75,anger:0,joy:20,fear:0,sadness:0,shame:0,interest:30}]})}}]}));
    const rows=[...initial(),{name:'Dana',is_user:false,mes:'Dana smiles at the visitor.',send_date:'old'}];
    const result=await (await f.start(rows,{kind:'action',action:{name:'scene.emotion'}})).finish();
    assert.equal(result.state.phase,'completed',JSON.stringify({phase:result.state.phase,error:result.error?.stack}));
    const saved=await f.post('storage/bootstrap',{chatKey:'character-avatar:Dana.png|chat:room',storageProtocol:2});
    assert.equal(saved.chat.characterStateEvents.at(-1).states[0].values.joy,20);
    assert.ok(result.state.report.some(report=>report.kind==='toast'&&Number.isInteger(report.sequence)&&report.title==='씬판독기'),
        'original emotion notifications cross the native worker boundary for the browser toast renderer');
});

test('a legacy direct-Generate handoff rebases card macros after the already-built input',options,async t=>{
    const f=await fixture(t);f.snapshot.powerUserSettings.experimental_macro_engine=true;
    f.snapshot.extensionSettings.variables={global:{counter:2}};
    f.snapshot.macroSeed={variables:{},global:{counter:1},accountStorage:{}};
    f.snapshot.characters[0].description='Card step {{incglobalvar::counter}}';
    f.snapshot.chatCompletionSettings.prompts.find(prompt=>prompt.identifier==='main').content='Preset step {{incglobalvar::counter}}';
    let prompt;f.setModel(async body=>{prompt=JSON.stringify(body.messages);return {choices:[{message:{content:'Dana waves hello.'}}]};});
    const job=await f.start(initial());
    const settingsFile=path.join(path.dirname(job.file),'settings.json'),settings=JSON.parse(await fs.readFile(settingsFile));
    settings.extension_settings.variables={global:{counter:2}};await fs.writeFile(settingsFile,JSON.stringify(settings));
    const result=await job.finish();assert.equal(result.state.phase,'completed',JSON.stringify({error:result.error?.stack}));
    assert.ok(prompt.includes('Card step 2'));assert.ok(prompt.includes('Preset step 3'));
    assert.equal(Number(JSON.parse(await fs.readFile(settingsFile)).extension_settings.variables.global.counter),3);
});

test('normal, consecutive new swipes and the next normal send preserve the selected alternate',options,async t=>{
    const f=await fixture(t);f.snapshot.rawInput=true;
    let n=0;f.setModel(async()=>({choices:[{message:{role:'assistant',content:'Alternate '+(++n)}}]}));
    let result=await (await f.start([{chat_metadata:{integrity:'fixture'}}])).finish();
    f.snapshot.rawInput=false;f.snapshot.input='';
    for(let index=1;index<=2;index++){
        result=await (await f.start(result.rows,{kind:'swipe'})).finish();
        assert.equal(result.state.phase,'completed',result.error?.stack);
        assert.equal(result.rows.length,3);
        assert.equal(result.rows.at(-1).swipe_id,index);
        assert.equal(result.rows.at(-1).swipes.length,index+1);
        assert.equal(result.rows.at(-1).mes,'Alternate '+(index+1));
    }
    f.snapshot.rawInput=true;f.snapshot.input='Continue from the third alternative.';
    result=await (await f.start(result.rows)).finish();
    assert.equal(result.state.phase,'completed',result.error?.stack);
    assert.equal(result.rows.length,5);
    assert.equal(result.rows.at(-3).mes,'Alternate 3');
    assert.equal(result.rows.at(-1).mes,'Alternate 4');
});

test('selecting a saved swipe and deleting it reconcile without a new RP reply',options,async t=>{
    const f=await fixture(t);
    let result=await (await f.start(initial())).finish();
    assert.equal(result.state.phase,'completed');
    const reply=result.rows.at(-1);
    reply.swipes=[reply.mes,'A saved alternative.'];reply.swipe_id=1;reply.mes=reply.swipes[1];
    for(const name of ['MESSAGE_SWIPED','MESSAGE_DELETED']){
        if(name==='MESSAGE_DELETED')result.rows.pop();
        result=await (await f.start(result.rows,{kind:'action',action:{name:'scene.sourceMutation',args:{events:[{name,index:1}]}}})).finish();
        assert.equal(result.state.phase,'completed',result.error?.stack);
        assert.equal(result.state.result.reconciled,true);
        if(name==='MESSAGE_SWIPED')assert.equal(result.rows.at(-1).mes,'A saved alternative.');
        else assert.equal(result.rows.length,2);
    }
    assert.equal(f.calls.filter(c=>c.path==='/api/backends/chat-completions/generate').length,1);
});

test('an idle source edit reconciles both engines in a detached action without generating another answer',options,async t=>{
    const f=await fixture(t),first=await (await f.start(initial())).finish();
    first.rows.at(-1).mes='Edited answer.';
    const result=await (await f.start(first.rows,{kind:'action',action:{name:'scene.sourceMutation',args:{events:[{name:'MESSAGE_EDITED',index:1}]}}})).finish();
    assert.equal(result.state.phase,'completed',JSON.stringify({error:result.error?.stack}));
    assert.equal(result.rows.at(-1).mes,'Edited answer.');assert.equal(result.state.result.reconciled,true);
    assert.equal(f.calls.filter(call=>call.path==='/api/backends/chat-completions/generate').length,1);
});

test('an edit sent with the next raw input reaches the provider with current card and preset settings',options,async t=>{
    const f=await fixture(t);f.snapshot.rawInput=true;
    const first=await (await f.start([{chat_metadata:{integrity:'fixture'}}])).finish();
    assert.equal(first.state.phase,'completed');
    first.rows.at(-1).mes='Edited reply about a violin.';
    const card=f.snapshot.characters[0];
    card.description=card.data.description='Keeper of the green violin.';
    f.snapshot.chatCompletionSettings.openai_model='updated-model';
    f.snapshot.input='Play the violin.';
    const result=await (await f.start(first.rows,{sourceEvents:[{name:'MESSAGE_EDITED',index:1}]})).finish();
    assert.equal(result.state.phase,'completed',result.error?.stack);
    assert.equal(result.rows.at(-3).mes,'Edited reply about a violin.');
    const payload=f.calls.filter(c=>c.path==='/api/backends/chat-completions/generate').at(-1).body;
    assert.equal(payload.model,'updated-model');
    for(const text of ['Edited reply about a violin.','Keeper of the green violin.','Play the violin.'])assert.ok(JSON.stringify(payload.messages).includes(text),text);
});

test('editing just the active card or just the model preset refreshes an otherwise reusable room',options,async t=>{
    const f=await fixture(t);f.snapshot.rawInput=true;
    let result=await (await f.start([{chat_metadata:{integrity:'fixture'}}])).finish();
    assert.equal(result.state.phase,'completed');
    const card=f.snapshot.characters[0];
    card.description=card.data.description='A violin maker on the island.';
    for(const input of ['Check the card.','Check the model.']){
        f.snapshot.input=input;
        if(input==='Check the model.')f.snapshot.chatCompletionSettings.openai_model='room-test-model';
        result=await (await f.start(result.rows)).finish();
        assert.equal(result.state.phase,'completed',result.error?.stack);
        const payload=f.calls.filter(c=>c.path==='/api/backends/chat-completions/generate').at(-1).body;
        assert.ok(JSON.stringify(payload.messages).includes(card.description));
        assert.equal(payload.model,f.snapshot.chatCompletionSettings.openai_model);
    }
});

test('native main-output emotions are stripped from the reply and committed with the original person identity',options,async t=>{
    const f=await fixture(t);await storePerson(f);
    f.setJev(body=>({answers:Object.fromEntries(Object.entries(body.questions).map(([key,q])=>{
        const choice=key==='character_0_presence'?'active':key==='scene_status'?'ordinary':['none','no','hold','normal','ordinary'].find(value=>value in(q.criteria||{}))||Object.keys(q.criteria||{})[0];
        return [key,q.type==='noul'?{type:'noul',noul:0.9,confidence:1}:{type:'choice',choice,confidence:1}];
    }))}));
    f.setModel(async()=>({choices:[{message:{content:'Dana smiles at the visitor.\n[[SR_STATE]]\nC0|a0|c75|anger0|joy20|fear0|sadness0|shame0|interest30\n[[/SR_STATE]]'}}]}));
    const result=await (await f.start(initial())).finish();
    assert.equal(result.state.phase,'completed',JSON.stringify({error:result.error?.stack}));
    assert.equal(result.rows.at(-1).mes,'Dana smiles at the visitor.');
    const saved=await f.post('storage/bootstrap',{chatKey:'character-avatar:Dana.png|chat:room',storageProtocol:2});
    assert.equal(saved.chat.characterStateEvents.at(-1).states[0].id,'dana');
    assert.equal(saved.chat.characterStateEvents.at(-1).states[0].values.joy,20);
});

test('native 100LOG manual translation saves Korean display text and preserves its English memory',options,async t=>{
    const f=await fixture(t),first=await (await f.start(initial())).finish();await storePerson(f);
    const document=await f.post('100log/store/read'),owner=Object.values(document.data.characterStores)[0];
    owner.facts.push({id:'translate-fact',text:'Dana owns a red notebook.',kind:'state',active:true,origin:'manual',knowledge:{}});
    document.data.translationProvider='profile';document.data.translationProfileId='fixture-profile';
    const expected=document.revision;document.revision='translation-fixture';await f.post('100log/store/write',{expected,document});
    f.setModel(async()=>({choices:[{message:{content:JSON.stringify({items:[{id:'0',text:'다나는 빨간 공책을 가지고 있다.',sourceText:''}]})}}]}));
    const result=await (await f.start(first.rows,{kind:'action',action:{name:'backlog.translate',args:'all'}})).finish();
    assert.equal(result.state.phase,'completed',JSON.stringify({error:result.error?.stack}));
    const saved=await f.post('100log/store/read'),fact=Object.values(saved.data.characterStores).flatMap(owner=>owner.facts).find(fact=>fact.id==='translate-fact');
    assert.equal(fact.text,'Dana owns a red notebook.');assert.equal(fact.translatedKo.text,'다나는 빨간 공책을 가지고 있다.');
});

for(const type of ['regenerate','swipe','continue'])test('legacy interceptor preserves the already prepared '+type+' boundary',options,async t=>{
    const f=await fixture(t);f.snapshot.preparedKind=type;
    const rows=initial();
    if(type!=='regenerate')rows.push({name:'Dana',is_user:false,mes:'Old answer.',send_date:'old',swipe_id:type==='swipe'?1:0,
        swipes:['Old answer.'],swipe_info:[{extra:{}}],extra:{}});
    const result=await (await f.start(rows,{kind:type==='regenerate'?'normal':type})).finish();
    assert.equal(result.state.phase,'completed',JSON.stringify({error:result.error?.stack}));
    assert.equal(result.rows.at(-1).mes,type==='continue'?'Old answer. Dana waves hello.':'Dana waves hello.');
    if(type==='swipe')assert.deepEqual(result.rows.at(-1).swipes,['Old answer.','Dana waves hello.']);
});

test('later turns keep the same reply and avoid recounting unchanged history',options,async t=>{
    const f=await fixture(t);
    const rows=[{chat_metadata:{integrity:'fixture'}}];
    for(let i=0;i<61;i++)rows.push({name:i%2?'Dana':'User',is_user:i%2===0,mes:'Library message '+i,send_date:String(i)});
    const first=await (await f.start(rows)).finish();
    assert.equal(first.state.phase,'completed',first.error?.stack);
    const counts=calls=>calls.filter(call=>call.path==='/api/tokenizers/openai/count').length;
    const firstCounts=counts(f.calls),boundary=f.calls.length;
    const next=[...first.rows,{name:'User',is_user:true,mes:'Another question',send_date:'next'}];
    const second=await (await f.start(next)).finish();
    assert.equal(second.state.phase,'completed',second.error?.stack);
    assert.equal(second.rows.at(-1).mes,first.rows.at(-1).mes);
    assert.ok(firstCounts>=50);
    assert.ok(counts(f.calls.slice(boundary))<firstCounts/2);
});

test('room storage reuse observes UI edits and ignores its own saves',()=>{
    const store=roomStorage,child=new EventEmitter();
    const room=store.track('account',child);
    let middleware;store.observe({use:(_path,fn)=>{middleware=fn;}},req=>req.root);
    function call(path,token,root='account'){
        const res=new EventEmitter();middleware({path,root,method:'POST',get:()=>token},res,()=>{});return res;
    }
    assert.equal(store.needsRefresh(room),true);
    call('/bootstrap');
    assert.equal(store.needsRefresh(room),false);
    call('/settings',room.token).emit('finish');
    call('/settings',undefined,'other').emit('finish');
    assert.equal(store.needsRefresh(room),false);
    const write=call('/settings');
    assert.equal(store.needsRefresh(room),true);
    write.emit('finish');assert.equal(store.needsRefresh(room),true);
    assert.equal(store.needsRefresh(room),false);
    child.emit('exit');
});

for(const [field,change] of [
    ['mes',rows=>{rows.at(-1).mes='edited by user';}],
    ['messageCount',rows=>rows.pop()],
    ['swipe_id',rows=>{rows.at(-1).swipe_id=1;}],
    ['chat_metadata.integrity',rows=>{rows[0].chat_metadata.integrity='replacement';}],
])test('after output, collection preserves the external edit and records '+field,options,async t=>{
    const f=await fixture(t),job=await f.start(initial());
    const collect=job.host.collect;
    let external;
    job.host.collect=async(...args)=>{
        const rows=(await fs.readFile(job.file,'utf8')).trimEnd().split(/\r?\n/).map(JSON.parse);
        change(rows);external=encode(rows);
        await fs.writeFile(job.file+'.tmp',external);
        await fs.rename(job.file+'.tmp',job.file);
        return collect(...args);
    };
    const {state}=await job.finish();
    assert.equal(state.phase,'stale');assert.equal(state.saved,true);assert.equal(state.failedPhase,'collecting');
    const report=state.report.find(r=>r.kind==='turn-failure');
    assert.equal(report.field,field);assert.ok(report.jobId&&report.check&&report.expectedHash&&report.actualHash);
    assert.ok(!JSON.stringify(report).includes('edited by user'));
    assert.equal(await fs.readFile(job.file,'utf8'),external);
    assert.equal(f.calls.filter(c=>c.path==='/api/backends/chat-completions/generate').length,1);
});


test('idle edit/delete/stored-swipe reconciliation reuses a completed room without regenerating',options,async t=>{
    const f=await fixture(t);f.snapshot.rawInput=true;
    let result=await (await f.start([{chat_metadata:{integrity:'fixture'}}])).finish();
    assert.equal(result.state.phase,'completed',result.error?.stack);
    for(const type of ['MESSAGE_EDITED','MESSAGE_SWIPED','MESSAGE_DELETED']){
        const rows=structuredClone(result.rows),index=rows.length-2;
        if(type==='MESSAGE_EDITED')rows.at(-1).mes='Edited reply, retained source.';
        if(type==='MESSAGE_SWIPED'){const last=rows.at(-1);last.swipes=[last.mes,'Stored alternative.'];last.swipe_id=1;last.mes=last.swipes[1];}
        if(type==='MESSAGE_DELETED')rows.pop();
        result=await (await f.start(rows,{kind:'action',action:{name:'scene.sourceMutation',args:{events:[{name:type,index}]}}})).finish();
        assert.equal(result.state.phase,'completed',result.error?.stack);
        assert.equal(result.state.result.reconciled,true);
        assert.ok(result.state.report.some(item=>item.kind==='turn-timing'&&item.stage==='runtime_resume'),type+' must reuse the existing room runtime');
        assert.equal(f.calls.filter(call=>call.path==='/api/backends/chat-completions/generate').length,1,'source cleanup does not generate again');
        assert.deepEqual(result.rows.slice(1).map(m=>m.mes),rows.slice(1).map(m=>m.mes));
    }
    f.snapshot.input='Next actual turn.';
    const next=await (await f.start(result.rows)).finish();
    assert.equal(next.state.phase,'completed',next.error?.stack);
    assert.equal(f.calls.filter(call=>call.path==='/api/backends/chat-completions/generate').length,2);
    assert.ok(next.rows.some(message=>message.mes==='Next actual turn.'));
});
