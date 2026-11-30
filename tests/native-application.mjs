import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,mkdir,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {EventEmitter} from 'node:events';
import plugin from '../server-plugin/index.cjs';
import stages from '../server-plugin/execution.cjs';

test('the packaged SceneLog application runs its original lifecycle and storage in Node', async t => {
    const root=await mkdtemp(path.join(tmpdir(),'scenelog-native-app-'));
    t.after(()=>rm(root,{recursive:true,force:true}));
    const files=path.join(root,'files');
    await mkdir(files);
    const routes=new Map();
    await plugin.init({get:(key,fn)=>routes.set('GET '+key,fn),post:(key,fn)=>routes.set('POST '+key,fn)});
    const user={profile:{handle:'fixture'},directories:{root,files}};
    const requests=[];
    async function request(input,options={}) {
        const url=new URL(String(input),'http://fixture.invalid');
        if(url.origin==='https://api.typesafe.ai') {
            const body=JSON.parse(options.body);
            requests.push(body);
            return Response.json({answers:Object.fromEntries(Object.entries(body.questions).map(([key,q])=>{
                const criteria=q.criteria || {};
                const choice=key==='scene_status'?'ordinary':['none','no','hold','normal','ordinary'].find(value=>value in criteria)||Object.keys(criteria)[0];
                return [key,q.type==='noul'?{type:'noul',noul:0,confidence:1}:{type:'choice',choice,confidence:1}];
            }))});
        }
        const key=(options.method || 'GET')+' '+url.pathname.replace('/api/plugins/scene-reader-jev','');
        const handler=routes.get(key);
        if(!handler)throw new Error('Unexpected request '+key);
        let output;
        const res=Object.assign(new EventEmitter(),{
            statusCode:200,writableEnded:false,destroyed:false,
            status(code){this.statusCode=code;return this;},
            set(){return this;},
            json(value){output=JSON.stringify(value);this.writableEnded=true;return this;},
            send(value){output=value;this.writableEnded=true;return this;},
        });
        const headers=new Headers(options.headers);
        const req={body:options.body?JSON.parse(options.body):{},user,
            get:name=>headers.get(name),query:Object.fromEntries(url.searchParams),params:{}};
        await handler(req,res);
        return new Response(output,{status:res.statusCode,headers:{'Content-Type':'application/json'}});
    }
    const previousFetch=globalThis.fetch;
    const previousStorage=globalThis.localStorage;
    const previousHub=globalThis.SceneReaderHub;
    t.after(()=>{globalThis.fetch=previousFetch;globalThis.localStorage=previousStorage;globalThis.SceneReaderHub=previousHub;});
    globalThis.fetch=request;
    await request('/api/plugins/scene-reader-jev/storage/key',{method:'POST',body:JSON.stringify({key:'fixture-jev'})});
    await request('/api/plugins/scene-reader-jev/storage/settings',{method:'POST',body:JSON.stringify({settings:{global:{enabled:true,continuityEnabled:false}}})});
    const listeners=new Map();
    const eventTypes=Object.fromEntries(['GENERATION_AFTER_COMMANDS','GENERATION_STARTED','GENERATE_AFTER_DATA','CHAT_COMPLETION_SETTINGS_READY','CHAT_CHANGED','MESSAGE_SENT','MESSAGE_RECEIVED','MESSAGE_SWIPED','MESSAGE_EDITED','MESSAGE_DELETED','GENERATION_ENDED','GENERATION_STOPPED'].map(name=>[name,name]));
    const eventSource={
        on(name,fn){const list=listeners.get(name)||[];list.push(fn);listeners.set(name,list);},
        makeFirst(name,fn){const list=listeners.get(name)||[];listeners.set(name,[fn,...list.filter(item=>item!==fn)]);},
        async emit(name,...args){for(const fn of [...(listeners.get(name)||[])])await fn(...args);},
    };
    const values=new Map();
    const storage={getItem:key=>values.get(key)??null,setItem:(key,value)=>values.set(key,String(value)),removeItem:key=>values.delete(key)};
    globalThis.localStorage=storage;
    const prompts={};
    const settings={preset_settings_openai:'fixture',prompts:[],prompt_order:[]};
    const manager={serviceSettings:settings,activeCharacter:{id:100000},
        getPromptOrderForCharacter:()=>[],preparePrompt:prompt=>({...prompt})};
    const ctx={
        characterId:0,chatId:'room',groupId:null,mainApi:'openai',name1:'User',name2:'Dana',
        chat:[{name:'User',is_user:true,mes:'I open the office door and greet Dana.',send_date:'fixture-user'}],
        characters:[{name:'Dana',avatar:'Dana.png',chat:'room',data:{extensions:{}}}],groups:[],
        chatMetadata:{},extensionSettings:{disabledExtensions:[],connectionManager:{profiles:[]}},
        eventTypes,eventSource,accountStorage:storage,chatCompletionSettings:settings,promptManager:manager,
        getRequestHeaders:()=>({'Content-Type':'application/json'}),saveSettingsDebounced(){},saveMetadata:async()=>{},
        setExtensionPrompt:async(key,value,position,depth,scan,role)=>{prompts[key]={value,position,depth,scan,role};},
        macros:{category:{MISC:'misc'},register(){}},
        ConnectionManagerRequestService:{getSupportedProfiles:()=>[]},
    };
    const {configureNativeEnvironment}=await import('../server-plugin/runtime/native/environment.js');
    configureNativeEnvironment({
        context:ctx,fetch:(...args)=>globalThis.fetch(...args),window:globalThis,
        document:{getElementById:id=>id==='send_textarea'?{value:''}:null,querySelector:()=>null,querySelectorAll:()=>[]},
        SillyTavern:{getContext:()=>ctx},localStorage:storage,
    });
    const app=await import('../server-plugin/runtime/app/bootstrap.js');
    const backlog=await import('../server-plugin/runtime/vendor/100log/index.js');
    const reports=[];
    const scene=await app.createServerRuntime({
        context:ctx,openai:{oai_settings:settings,promptManager:manager},
        worldInfo:{world_info:{charLore:[]},loadWorldInfo:async()=>({entries:{}})},
        backlog,backlogHost:{context:ctx,request:(...args)=>globalThis.fetch(...args),executeStage:stages.executeStage},
        report:value=>reports.push(value),
    });
    await eventSource.emit(eventTypes.GENERATION_AFTER_COMMANDS,'normal',{},false);
    let aborted=false;
    await scene.beforeGenerate([],8192,()=>{aborted=true;},'normal');
    await scene.settle();
    assert.equal(aborted,false);
    assert.equal(scene.cycle.mode,'rp',JSON.stringify(reports));
    assert.ok(scene.record.lastJudgment,JSON.stringify(reports));
    assert.ok(requests.length>0);
    assert.ok(Object.values(prompts).some(prompt=>prompt.value));
    assert.equal(typeof globalThis.document,'undefined');
});
