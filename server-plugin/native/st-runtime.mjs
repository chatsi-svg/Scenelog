import {createRequire} from 'node:module';
import {readFile} from 'node:fs/promises';
import {randomUUID} from 'node:crypto';
import {configureSTHost} from './st-host.mjs';
import {SimpleMutex} from '../vendor/sillytavern/SimpleMutex.js';
import {StructuredCloneMap} from '../vendor/sillytavern/StructuredCloneMap.js';
import * as chevrotain from '../vendor/sillytavern/chevrotain.mjs';
import {createMediaServices} from './media.mjs';
import {createTextgenDefaults} from '../vendor/sillytavern/textgen-defaults.js';
import {createKoboldDefaults} from '../vendor/sillytavern/kobold-defaults.js';
import {createNovelDefaults} from '../vendor/sillytavern/novel-defaults.js';
import {powerDefaults} from '../vendor/sillytavern/configuration-defaults.js';

export function createEventSource() {
    const listeners=new Map();
    const eventSource={
        on(name,fn){const items=listeners.get(name)||[];items.push(fn);listeners.set(name,items);return eventSource;},
        removeListener(name,fn){listeners.set(name,(listeners.get(name)||[]).filter(item=>item!==fn));return eventSource;},
        once(name,fn){const once=async(...args)=>{eventSource.removeListener(name,once);await fn(...args);};return eventSource.on(name,once);},
        makeFirst(name,fn){eventSource.removeListener(name,fn);listeners.set(name,[fn,...listeners.get(name)||[]]);return eventSource;},
        makeLast(name,fn){eventSource.removeListener(name,fn);return eventSource.on(name,fn);},
        async emit(name,...args){for(const fn of [...listeners.get(name)||[]])await fn(...args);},
    };
    return eventSource;
}
export function createStorage(initial={}) {
    const values=new Map(Object.entries(initial));
    return {getItem:key=>values.get(key)??null,setItem:(key,value)=>values.set(key,String(value)),
        replace(entries){values.clear();for(const [key,value] of Object.entries(entries))values.set(key,value);},
        removeItem:key=>values.delete(key),getState:()=>Object.fromEntries(values)};
}
const tagged=(parts,...values)=>typeof parts==='string'?parts:parts.reduce((text,part,index)=>text+part+(values[index]??''),'');

// Only serialized UI input values are read here. There is no DOM or page execution.
function inputData(snapshot,report,request) {
    const values={send_textarea:snapshot.input||'',extension_floating_prompt:snapshot.authorNote||''};
    const document={
        hidden:true,visibilityState:'hidden',hasFocus:()=>false,
        getElementById:id=>id==='dynatemp_block_ooba'?{dataset:{tgType:snapshot.dynamicTemperatureTypes||''}}:
            id in values?{get value(){return values[id];},set value(value){values[id]=value;}}:null,
        querySelector:selector=>selector==='#send_textarea'?document.getElementById('send_textarea'):
            selector==='#chat .mes'?{getAttribute:key=>key==='mesid'?String(snapshot.firstDisplayedMessage??0):null}:null,
        querySelectorAll:()=>[],
    };
    const jQuery=selector=>({
        val(value){const key=String(selector).replace(/^#/,'');if(arguments.length){values[key]=value;return this;}return values[key];},
        text(){return this;},prop(){return undefined;},length:0,
    });
    jQuery.ajax=options=>{
        if(options.async===false)throw new Error('Synchronous HTTP is unavailable in the native runtime');
        const promise=request(options.url,{method:options.type||'GET',
            headers:{'Content-Type':options.contentType||'application/json'},body:options.data})
            .then(async response=>{if(!response.ok)throw new Error('HTTP '+response.status);return options.dataType==='json'?response.json():response.text();})
            .then(async value=>{await options.success?.(value);return value;},async error=>{report({type:'http-error',message:error.message});await options.error?.(error);throw error;});
        promise.catch(()=>{});
        return promise;
    };
    return {document,jQuery,values};
}

export async function createSTRuntime({snapshot,context,request,report,serverRoot=process.cwd()}) {
    context.extensionSettings.variables??={global:{}};
    context.extensionSettings.variables.global??={};
    for(const [key,value] of Object.entries(powerDefaults))context.powerUserSettings[key]??=structuredClone(value);
    context.textCompletionSettings={...createTextgenDefaults({}).textgenerationwebui_settings,...context.textCompletionSettings};
    const koboldDefaults=createKoboldDefaults({});
    snapshot.kaiSettings={...koboldDefaults.kai_settings,...snapshot.kaiSettings};
    snapshot.kaiFlags={...koboldDefaults.kai_flags,...snapshot.kaiFlags};
    snapshot.naiSettings={...createNovelDefaults({}).nai_settings,...snapshot.naiSettings};
    const require=createRequire(serverRoot+'/package.json');
    const moment=require('moment');
    if(snapshot.locale)moment.locale(snapshot.locale);
    const runtime={}, implementations={}, pending=new Set();
    const upstreamRequest=request;
    request=(...args)=>{
        const task=upstreamRequest(...args);pending.add(task);
        void task.finally(()=>pending.delete(task)).catch(()=>{});return task;
    };
    const data=inputData(snapshot,report,request);
    const host={...snapshot,...data,context,
        moment,seedrandom:require('seedrandom'),droll:require('droll'),Handlebars:require('handlebars'),
        SimpleMutex,StructuredCloneMap,chevrotain,t:tagged,fetch:request,
        window:globalThis,navigator:{language:snapshot.locale||'en-US'},
        getContext:()=>context,getCurrentLocale:()=>snapshot.locale||'en-US',
        getCurrentChatId:()=>context.chatId,getRequestHeaders:()=>({'Content-Type':'application/json'}),
        eventSource:context.eventSource,event_types:context.eventTypes,
        accountStorage:context.accountStorage,sessionStorage:createStorage(),localStorage:createStorage(snapshot.localStorage),
        characters:context.characters,chat:context.chat,chat_metadata:context.chatMetadata,
        extension_settings:context.extensionSettings,extension_prompts:context.extensionPrompts,
        power_user:context.powerUserSettings,oai_settings:context.chatCompletionSettings,
        textgen_settings:context.textCompletionSettings,textgenerationwebui_settings:context.textCompletionSettings,
        main_api:context.mainApi,name1:context.name1,name2:context.name2,this_chid:context.characterId,
        selected_group:context.groupId,groups:context.groups,online_status:context.onlineStatus,
        saveMetadataDebounced:context.saveMetadata,saveSettingsDebounced:context.saveSettingsDebounced,
        max_context:snapshot.maxContext,amount_gen:snapshot.amountGen,
        model_list:snapshot.modelList||[],openRouterModels:snapshot.openRouterModels||[],
        proxies:snapshot.proxies||[],kai_settings:snapshot.kaiSettings||{},kai_flags:snapshot.kaiFlags||{},
        nai_settings:snapshot.naiSettings||{},
        worldInfoSettings:snapshot.worldInfoSettings||{},
        promptConfiguration:snapshot.promptConfiguration,activeCharacter:snapshot.activeCharacter,
        ephemeralStoppingStrings:snapshot.ephemeralStoppingStrings||[],presets:snapshot.presets||{},novelData:snapshot.novelData,
        hordeSettings:snapshot.hordeSettings||{},hordeModels:[],
        textgenerationwebui_banned_in_macros:snapshot.bannedInMacros||[],BIAS_CACHE:new Map(),
        uuidv4:randomUUID,isMobile:()=>Boolean(snapshot.mobile),
        findExtension:name=>(snapshot.extensions||[]).find(extension=>extension.name===name),
        countOccurrences:(text,search)=>String(text).split(search).length-1,isOdd:value=>value%2!==0,
        isDataURL:value=>/^data:/i.test(value),
        getPresetManager:api=>({apiId:api||context.mainApi,getPresetList:()=>snapshot.presets?.[api||context.mainApi]||{presets:[],preset_names:[],settings:{}},
            getSelectedPresetName:()=>snapshot.presetNames?.[api||context.mainApi],
            getCompletionPresetByName(name){
                const data=snapshot.presets?.[api||context.mainApi];
                const index=Array.isArray(data?.preset_names)?data.preset_names.indexOf(name):data?.preset_names?.[name];
                return data?.presets?.[index];
            },
            readPresetExtensionField({name,path}){
                const selected=this.getSelectedPresetName(),preset=name||selected;
                const source=selected===preset?this.getPresetList().settings:this.getCompletionPresetByName(preset);
                return path?require('lodash').get(source?.extensions||{},path,null):source?.extensions||{};
            }}),
        ToolManager:{RECURSE_LIMIT:5,isToolCallingSupported:()=>false,isToolCallingEnabled:()=>false,canPerformToolCalls:()=>false,parseToolCalls(){}},
        generationStarted:new Date(),groupGenerationId:Date.now(),addOneMessage(){},setInContextMessages(){},
        isSendPress:false,abortController:new AbortController(),
        saveChatConditional:(...args)=>context.saveChat(...args),userAvatar:snapshot.userAvatar||'',
        populateFileAttachment:async message=>{message.extra={...message.extra,...structuredClone(snapshot.pendingAttachments||{})};},
        setGenerationProgress:value=>report({type:'progress',value}),
        getThumbnailUrl:(type,file)=>'/thumbnail?type='+encodeURIComponent(type)+'&file='+encodeURIComponent(file),
        onboardingExperimentalMacroEngine:async()=>report({type:'macro-notice'}),
        toastr:Object.fromEntries(['error','warning','info','success'].map(level=>[level,(message,title,options={})=>report({kind:'toast',level,message:String(message??''),title:String(title??'씬로그'),
            options:{timeOut:options.timeOut,extendedTimeOut:options.extendedTimeOut,sceneState:options.sceneState}})])),
        POPUP_RESULT:{AFFIRMATIVE:1},Popup:{show:{confirm:async()=>{throw new Error('Interactive confirmation required');}}},
        resultCheckStatus:()=>{},setOnlineStatus:()=>{},saveLogprobsForActiveMessage:()=>{},
        DOMPurify:{sanitize:value=>String(value)},
    };
    host.SillyTavern={getContext:()=>context};
    const factories=JSON.parse(await readFile(new URL('../vendor/sillytavern/factories.json',import.meta.url),'utf8'));
    // Callbacks captured by upstream class constructors keep a stable delegate.
    for(const {roots} of factories)for(const name of roots)if(!(name in host))host[name]=(...args)=>{
        if(typeof implementations[name]!=='function')throw new Error('Native service unavailable: '+name);
        return implementations[name](...args);
    };
    const instances=[];
    const first=['constants.js','utils.js','personas.js','system-messages.js','secret-types.js','openai.js'];
    const ordered=[...first.map(file=>factories.find(spec=>spec.file===file)),...factories.filter(spec=>!first.includes(spec.file))];
    // Loading the factory modules is independent. Binding them to ST must stay in upstream order.
    const modules=await Promise.all(ordered.map(spec=>import(new URL('../vendor/sillytavern/'+spec.file,import.meta.url))));
    for(const [index,spec] of ordered.entries()){
        const module=modules[index];
        const instance=module[spec.factory](host);
        runtime[spec.file.replace('.js','')]=instance;
        instances.push(instance);
        for(const name of spec.roots){implementations[name]=instance[name];host[name]=instance[name];}
    }
    Object.assign(host,createMediaServices({snapshot,serverRoot,calculateThumbnailSize:host.calculateThumbnailSize}));
    configureSTHost(host);
    const macroSystem=await import('../vendor/sillytavern/macros/macro-system.js');
    const macroHost=await import('../vendor/sillytavern/macros/host.js');
    host.macroSystem=macroSystem;
    host.MacroEnvBuilder=macroSystem.macros.envBuilder;
    host.MacroEngine=macroSystem.macros.engine;
    context.macros=macroSystem.macros;
    context.variables=Object.fromEntries(['local','global'].map(scope=>{
        const label=scope==='local'?'Local':'Global';
        return [scope,Object.fromEntries(Object.entries({get:'get',set:'set',del:'delete',add:'add',inc:'increment',dec:'decrement',has:'exists'})
            .map(([method,prefix])=>[method,host[prefix+label+'Variable']]))];
    }));
    context.ConnectionManagerRequestService=host.ConnectionManagerRequestService;
    context.ChatCompletionService=host.ChatCompletionService;
    context.TextCompletionService=host.TextCompletionService;
    context.promptManager=host.promptManager;
    context.setExtensionPrompt=host.setExtensionPrompt;
    context.getChatCompletionModel=host.getChatCompletionModel;
    context.getPresetManager=host.getPresetManager;
    context.generateRaw=host.generateRaw;
    context.CONNECT_API_MAP=host.CONNECT_API_MAP;
    host.NOTE_MODULE_NAME=host.MODULE_NAME;
    const processStats=host.statMesProcess;
    host.statMesProcess=(...args)=>{const task=processStats(...args);pending.add(task);task.finally(()=>pending.delete(task)).catch(()=>{});return task;};
    function syncContext(){
        Object.assign(host,{name1:context.name1,name2:context.name2,this_chid:context.characterId,
            main_api:context.mainApi,selected_group:context.groupId,chat_metadata:context.chatMetadata});
        for(const instance of instances)for(const key of Object.keys(instance))
            if(key!=='syncContext' && typeof instance[key]!=='function')host[key]=instance[key];
        for(const instance of instances)instance.syncContext();
        macroHost.syncMacroHost();
    }
    syncContext();
    if(context.mainApi==='koboldhorde'){host.hordeModels=await host.getModels(false);syncContext();}
    macroSystem.initRegisterMacros();
    host.Handlebars.registerHelper('trim',function(options){return options.fn(this).trim();});
    return {host,runtime,syncContext,input:data.values,async settle(){while(pending.size)await Promise.all([...pending]);}};
}
