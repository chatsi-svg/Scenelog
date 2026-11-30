const fs=require('node:fs');
const {isDeepStrictEqual}=require('node:util');
const {difference,checkedRows,safeJob}=require('./chat-file.cjs');
const {createSettledSource}=require('./settled-source.cjs');
const {failureInfo}=require('./turn-diagnostics.cjs');
const path=require('node:path');
const {fork}=require('node:child_process');
const {pathToFileURL}=require('node:url');
const {createServerRequest}=require('./server-request.cjs');
const {projection,saveTurnOutput}=require('./turn-output.cjs');
const {commitUserSettings}=require('./user-settings.cjs');
const children=new Set();
const roomStorage=require('./room-storage.cjs');
let idle,parked,sequence=0;
function discardRoom(){
    if(!parked)return;
    const room=parked;parked=null;room.detach();room.child.kill();
}
function roomSignature(snapshot){
    const {rawInput,input,pendingAttachments,generationOptions,extensionPrompts,executionState,firstDisplayedMessage,accountStorage,characters,...config}=snapshot;
    config.characters=characters?.map(({date_last_chat,chat_size,...card})=>card);
    // The preset resolver reads folders concurrently. Their completion order has no semantic meaning.
    for(const key of ['presets','presetNames'])if(config[key])config[key]=Object.fromEntries(Object.entries(config[key]).sort(([a],[b])=>a.localeCompare(b)));
    if(config.extensionSettings){
        const {sceneReader,...other}=config.extensionSettings;
        config.extensionSettings=other;
    }
    const canonical=JSON.stringify(config);
    return require('node:crypto').createHash('sha256').update(canonical).digest('hex');
}

function discardIdle(){
    if(!idle)return;
    clearTimeout(idle.timer);
    idle.child.kill();
    idle=undefined;
}

function startChild(serverRoot,tz,warm=false){
    return fork(path.join(__dirname,'native','child.mjs'),warm?['--preload']:[],{
        cwd:serverRoot,windowsHide:true,serialization:'advanced',
        env:{...process.env,...(tz?{TZ:tz}:{})},stdio:['ignore','ignore','ignore','ipc'],
    });
}

// A spare has never received a turn, room, session headers or account settings.
// Completed single-character rooms can also retain their initialized runtime.
function prepareNextChild(serverRoot,tz){
    if(idle || parked || children.size)return;
    let child;
    try{child=startChild(serverRoot,tz,true);}catch{return;}
    const forget=()=>{if(idle?.child===child){clearTimeout(idle.timer);idle=undefined;}};
    child.once('error',forget);
    child.once('exit',forget);
    idle={child,serverRoot,tz,timer:setTimeout(discardIdle,120000)};
    idle.timer.unref();
    child.unref();
    child.channel?.unref();
}
function takeChild(serverRoot,tz){
    if(idle && idle.serverRoot===serverRoot && idle.tz===tz && idle.child.connected){
        const {child,timer}=idle;
        clearTimeout(timer);idle=undefined;
        child.ref();child.channel?.ref();
        return child;
    }
    discardIdle();
    return startChild(serverRoot,tz);
}
const fail=code=>Object.assign(new Error(code),{code});

function createNativeHost(req,{root,location,input,saveChat,send,serverRoot=process.cwd(),following=false}) {
    let expected=fs.readFileSync(location.file,'utf8'),child,closed=false,committing=false;
    let rows=expected.trimEnd().split(/\r?\n/).map(line=>JSON.parse(line));
    let workerHeader=structuredClone(rows[0]),lastMismatch,metadataDiverged=false;
    function guardRows(file,base,next,prefix){
        const nextHeader=next[0];
        const result=checkedRows(file,base,next,prefix,workerHeader);
        workerHeader=nextHeader;
        metadataDiverged=!isDeepStrictEqual(result[0].chat_metadata,nextHeader.chat_metadata);
        return result;
    }
    if(input.openDefaults){
        if(following||location.group||input.kind!=='normal'||!input.snapshot?.rawInput||!input.snapshot.input?.trim()||input.sourceEvents?.length)throw fail('TURN_CHAT_SAVE_REQUIRED');
        require('./open-chat.cjs').applyDefaults({avatar:location.avatar,group:'',chat:location.chat},rows,input.openDefaults);
    }
    const controller=new AbortController(),pending=new Map(),requests=new Map(),reports=[];
    let lastError,actionResult,settingsChanges,inputSaved=false,outputSaved=false,reportSequence=0,chatRevision=0;
    let preview,transferred,transferReady=false,collected=false,detach;
    const sourceMutation=input.kind==='action'&&input.action?.name==='scene.sourceMutation'&&Array.isArray(input.action.args?.events)&&input.action.args.events.length>0;
    const roomTurn=(input.kind==='normal' && input.snapshot?.rawInput)||input.kind==='swipe'||sourceMutation;
    const reusable=roomTurn && !location.group && !input.snapshot.preparedKind && !input.snapshot.macroSeed && !input.sourceEvents?.length;
    const signature=reusable?roomSignature(input.snapshot):null;
    const matches=room=>reusable && room && room.root===root && room.file===location.file && room.serverRoot===serverRoot &&
        room.signature===signature && (room.contents===expected||sourceMutation) && room.child.connected;
    function descriptor(){return {root,file:location.file,serverRoot,signature,contents:expected,child};}
    const sceneDone=Promise.withResolvers();
    let backlogBarrier=Promise.resolve();
    const appliedSettings=new Map();
    let prefix=input.kind==='normal'||input.kind==='action'?rows.length-1:rows.length-2;
    if(location.group && input.kind==='regenerate') {
        prefix=rows.length-1;
        const generationId=rows.at(-1)?.extra?.gen_id;
        while(prefix>0){const last=rows[prefix],id=last.extra?.gen_id;
            if(last.is_user||last.is_system||(generationId&&id&&generationId!==id))break;
            prefix--;}
    }
    if(prefix<0 || projection(rows.slice(1))!==input.source)throw fail('TURN_SOURCE_CHANGED');
    let checkedFile,checkedContents;
    function current(force=false,check='native.current') {
        if(transferred)return transferred();
        if(closed || committing)return !closed;
        try {
            const file=fs.statSync(location.file,{bigint:true});
            if(!force && checkedContents===expected && checkedFile &&
                file.dev===checkedFile.dev && file.ino===checkedFile.ino && file.size===checkedFile.size &&
                file.ctimeNs===checkedFile.ctimeNs && file.mtimeNs===checkedFile.mtimeNs)return true;
            const mismatch=difference(expected,fs.readFileSync(location.file,'utf8'));
            if(mismatch){lastMismatch={check,mismatch};return false;}
            checkedContents=expected;
            checkedFile=file;
            lastMismatch=undefined;
            return true;
        }catch{lastMismatch={check,mismatch:{field:'chat.fileRead'}};return false;}
    }
    const settledCurrent=createSettledSource({current,mismatch:()=>lastMismatch?.mismatch,signal:controller.signal});
    const request=createServerRequest(req,{owner:root,signal:controller.signal,current:()=>settledCurrent(false,'request.current'),...(send?{send}:{})});
    function abort(code){if(!controller.signal.aborted)controller.abort(fail(code));for(const item of pending.values())item.reject(controller.signal.reason);}
    let watchCheck;
    const watcher=fs.watch(path.dirname(location.file),(_event,file)=>{
        if(file && String(file)!==path.basename(location.file))return;
        if(following||closed||watchCheck)return;
        watchCheck=settledCurrent(true,'watcher.current').then(valid=>{if(!valid&&!closed&&!following)abort('TURN_SOURCE_CHANGED');})
            .catch(()=>{}).finally(()=>{watchCheck=null;});
    });
    function launch() {
        const tz=input.snapshot?.timezone;
        if(tz && (typeof tz!=='string'||tz.length>120||! /^[A-Za-z_+\-/0-9]+$/.test(tz)))throw fail('TURN_CONFIG_INVALID');
        if(!child && !input.openDefaults && matches(parked)){
            const room=parked;parked=null;
            room.detach();child=room.child;child.ref();child.channel?.ref();
        }else if(parked)discardRoom();
        child??=takeChild(serverRoot,tz);
        child.roomStorage??=roomStorage.track(root,child);
        children.add(child);
        const onError=error=>{lastError=error;abort('TURN_NATIVE_START_FAILED');};
        const onExit=()=>{children.delete(child);if(!closed)abort('TURN_NATIVE_EXITED');};
        const onMessage=async message=>{
            if(transferred && message.type!=='result' && message.type!=='request-cancel')return;
            if(message.type==='result') {
                const item=pending.get(message.id);if(!item)return;
                pending.delete(message.id);
                if(message.error){const error=Object.assign(new Error(message.error.message),{code:message.error.code});
                    if(message.error.stack)error.stack=message.error.stack;
                    lastError=error;item.reject(error);}
                else item.resolve(message.value);
            } else if(message.type==='checkpoint') {
                try {
                    if(message.kind==='scene-settled'){
                        await commitCollection(message);
                        if(child.connected)child.send({type:'response',id:message.id,value:{saved:true}});
                        transferReady=true;sceneDone.resolve();return;
                    }
                    if(message.kind==='backlog-ready'){
                        await backlogBarrier;
                        controller.signal.throwIfAborted();
                        // A changed conversation invalidates this preparation.
                        if(!current(false,'backlog.current'))throw fail('TURN_SOURCE_CHANGED');
                        following=false;
                        if(child.connected)child.send({type:'response',id:message.id,value:{ready:true}});
                        return;
                    }
                    const captured=message.captured,original=expected.trimEnd().split(/\r?\n/).map(line=>JSON.parse(line));
                    if(message.kind==='output') {
                        const write=await writer();controller.signal.throwIfAborted();
                        if(!current(false,'output.current'))throw fail('TURN_SOURCE_CHANGED');
                        committing=true;
                        try {
                            expected=await saveTurnOutput({guardRows,file:location.file,expectedFile:expected,captured,kind:message.generationKind,group:location.group,
                                prefix,jobId:input.jobId,user:req.user.profile.handle,character:location.avatar||location.group,
                                backups:req.user.directories.backups,signal:controller.signal},write);
                            outputSaved=true;preview=undefined;chatRevision++;host.onChange?.();prefix=captured.length-1-(['continue','swipe'].includes(message.nextKind)?1:0);
                            applySettings(message.settingsChanges);
                        }finally{committing=false;}
                        if(child.connected)child.send({type:'response',id:message.id,value:{saved:true}});
                        return;
                    }
                    if(!input.snapshot.rawInput || inputSaved || !current() || captured.length!==original.length+1
                        || projection(captured.slice(1,-1))!==projection(input.openDefaults?rows.slice(1):original.slice(1))
                        || !(captured.at(-1).is_user||captured.at(-1).is_system)
                        || captured[0].chat_metadata?.integrity!==original[0].chat_metadata?.integrity)throw fail('TURN_INPUT_NOT_CONFIRMED');
                    const write=await writer();controller.signal.throwIfAborted();
                    if(!current(false,'input.current'))throw fail('TURN_SOURCE_CHANGED');
                    committing=true;
                    try {
                        await write(guardRows(location.file,expected,captured),location.file,true,req.user.profile.handle,location.avatar||location.group,req.user.directories.backups);
                        expected=fs.readFileSync(location.file,'utf8');prefix=captured.length-1;inputSaved=true;chatRevision++;host.onChange?.();
                        applySettings(message.settingsChanges);
                    }finally{committing=false;}
                    if(child.connected)child.send({type:'response',id:message.id,value:{inputSaved:true}});
                }catch(error){lastError=error;if(child.connected)child.send({type:'response',id:message.id,error:{code:error.code,message:error.message}});}
            } else if(message.type==='report') {
                // Only the same authenticated user can read their room's latest report.
                if(message.report.kind==='scene-settled'){sceneDone.resolve();return;}
                if(message.report.kind==='stream'){
                    preview={text:message.report.text,name:message.report.name,index:message.report.index};
                    host.onChange?.();return;
                }
                const value=JSON.parse(JSON.stringify(message.report));
                value.sequence=++reportSequence;
                if(JSON.stringify(value).length<(value.kind==='diagnostics'?250000:12000)){reports.push(value);if(reports.length>40)reports.shift();host.onChange?.();}
            } else if(message.type==='request-cancel')requests.get(message.id)?.abort();
            else if(message.type==='request') {
                const operation=new AbortController();requests.set(message.id,operation);
                try {
                    const headers=new Headers(message.options.headers);
                    if(typeof message.input==='string' && message.input.startsWith('/api/plugins/scene-reader-jev/storage/'))headers.set(roomStorage.header,child.roomStorage.token);
                    const response=await request(message.input,{...message.options,headers,signal:operation.signal},async events=>{
                        const sendPart=part=>new Promise((resolve,reject)=>child.send({id:message.id,...part},error=>error?reject(error):resolve()));
                        await sendPart({type:'stream-start',status:events.status,headers:[...events.headers]});
                        let bytes=0;
                        for await(const chunk of events.body){
                            bytes+=chunk.byteLength;
                            if(bytes>100_000_000)throw fail('TURN_RESPONSE_TOO_LARGE');
                            await sendPart({type:'stream-chunk',chunk});
                        }
                        await sendPart({type:'stream-end'});
                    });
                    if(!response)return;
                    const body=Buffer.from(await response.arrayBuffer());
                    if(child.connected)child.send({type:'response',id:message.id,value:{status:response.status,headers:[...response.headers],body}});
                }catch(error) {
                    if(child.connected)child.send({type:'response',id:message.id,error:{code:error.code,message:error.message}});
                }finally{requests.delete(message.id);operation.forwarded?.delete(message.id);}
            }
        };
        const kill=()=>child.kill();
        child.on('message',onMessage);child.on('error',onError);child.on('exit',onExit);
        controller.signal.addEventListener('abort',kill,{once:true});
        detach=()=>{child.off('message',onMessage);child.off('error',onError);child.off('exit',onExit);controller.signal.removeEventListener('abort',kill);};
        attached=true;
    }
    let attached=false;
    async function command(method,args) {
        controller.signal.throwIfAborted();
        if(!attached)launch();
        if(method==='prepare')args.refreshRoom=roomStorage.needsRefresh(child.roomStorage);
        const id=++sequence;
        const {promise,resolve,reject}=Promise.withResolvers();pending.set(id,{resolve,reject});
        child.send({type:'command',id,method,args});
        return promise;
    }
    async function writer() {
        return saveChat||(await import(pathToFileURL(path.join(serverRoot,'src/endpoints/chats.js')).href)).trySaveChat;
    }
    function applySettings(changes) {
        const adapted=(changes||[]).map(group=>({kind:group.kind,entries:group.entries.map(entry=>{
            const prior=appliedSettings.get(group.kind+':'+entry.key);
            return prior?{...entry,beforeExists:!prior.remove,before:prior.value}:entry;
        })}));
        commitUserSettings(req.user.directories,adapted,{serverRoot});
        for(const group of changes||[])for(const entry of group.entries) {
            const key=group.kind+':'+entry.key,prior=appliedSettings.get(key);
            appliedSettings.set(key,prior?{...prior,value:entry.value,remove:entry.remove}:entry);
        }
        settingsChanges=['variables','accountStorage'].map(kind=>({kind,entries:[...appliedSettings].filter(([key])=>key.startsWith(kind+':')).map(([,entry])=>entry)}));
    }
    async function commitCollection(result){
        const captured=result.captured;
        if(!current(false,'collection.current'))throw fail('TURN_SOURCE_CHANGED');
        const savedRows=expected.trimEnd().split(/\r?\n/).map(line=>JSON.parse(line));
        if(captured[0].chat_metadata?.integrity!==savedRows[0].chat_metadata?.integrity
            || projection(captured.slice(1))!==projection(savedRows.slice(1)))throw Object.assign(fail('TURN_SOURCE_CHANGED'),{check:'collection.projection',mismatch:difference(expected,captured.map(r=>JSON.stringify(r)).join('\n'))});
        if(JSON.stringify(savedRows)===JSON.stringify(captured)){applySettings(result.settingsChanges);return;}
        const write=await writer();controller.signal.throwIfAborted();
        committing=true;
        try {
            await write(guardRows(location.file,expected,captured),location.file,true,req.user.profile.handle,location.avatar||location.group,req.user.directories.backups);
            expected=fs.readFileSync(location.file,'utf8');chatRevision++;host.onChange?.();
            applySettings(result.settingsChanges);
        }finally{committing=false;}
    }
    const host = {
        signal:controller.signal,
        get closed(){return closed;},
        admission:()=>closed?null:command('admission',{}).catch(()=>null),
        sceneSettled:sceneDone.promise,
        takeRoom(accept,nextCurrent,newRequests){
            if(metadataDiverged||!reusable||!transferReady||transferred||closed||lastError||controller.signal.aborted||committing||!current(true)||!accept(descriptor()))return;
            watcher.close();transferred=nextCurrent;
            for(const [id,operation] of requests){
                newRequests.set(id,operation);
                operation.forwarded=newRequests;
            }
            for(const item of pending.values())item.resolve({handedOff:true});
            pending.clear();detach();
            return child;
        },
        rebaseAfterCollection(previousTask,previousHost){
            input.following=Boolean(previousTask);
            backlogBarrier=previousTask||Promise.resolve();
            if(!following)return;
            controller.signal.throwIfAborted();
            const contents=fs.readFileSync(location.file,'utf8'),latest=contents.trimEnd().split(/\r?\n/).map(line=>JSON.parse(line));
            const actual=projection(latest.slice(1));
            if(actual!==input.source)throw Object.assign(fail('TURN_SOURCE_CHANGED'),{check:'rebase.projection',mismatch:{field:'messageProjection',expectedHash:safeJob(input.source),actualHash:actual}});
            rows=latest;workerHeader=structuredClone(latest[0]);expected=contents;following=Boolean(previousTask);
            child=previousHost?.takeRoom?.(matches,current,requests);
            if(child){following=false;input.following=false;}
        },
        sourceIsCurrent:async()=>!controller.signal.aborted && await settledCurrent(false,'worker.current'),
        prepare:()=>command('prepare',{input,rows,serverRoot}),
        generate:()=>input.kind==='action'?command('action',input.action):command('generate'),
        review:(_input,draft)=>{
            if(input.kind!=='action')return command('review');
            actionResult=draft.result;
            return draft.captured;
        },
        async saveReply(_input,reply) {
            const captured=reply.captured||reply,kind=reply.kind||input.kind;
            committing=true;
            try {
                if(input.kind==='action') {
                    const actual=projection(captured.slice(1));
                    if(actual!==input.source)throw Object.assign(fail('TURN_SOURCE_CHANGED'),{check:'action.projection',mismatch:{field:'messageProjection',expectedHash:safeJob(input.source),actualHash:actual}});
                    const before=expected.trimEnd().split(/\r?\n/).map(line=>JSON.parse(line));
                    if(JSON.stringify(captured)!==JSON.stringify(before)){
                        const write=await writer();controller.signal.throwIfAborted();
                        await write(guardRows(location.file,expected,captured),location.file,true,req.user.profile.handle,location.avatar||location.group,req.user.directories.backups);
                        expected=fs.readFileSync(location.file,'utf8');chatRevision++;host.onChange?.();
                    }
                    outputSaved=true;
                    return {saved:true};
                }
                expected=await saveTurnOutput({guardRows,file:location.file,expectedFile:expected,captured,kind,group:location.group,prefix,
                    jobId:input.jobId,user:req.user.profile.handle,character:location.avatar||location.group,
                    backups:req.user.directories.backups,signal:controller.signal,stale:!current()},await writer());
                outputSaved=true;preview=undefined;chatRevision++;host.onChange?.();
            }finally{committing=false;}
            if(!current(false,'saved.current'))throw fail('TURN_SOURCE_CHANGED');
            return {saved:true};
        },
        async collect() {
            const result=await command('collect',{jobId:input.jobId});
            if(result.handedOff||transferred)return;
            transferReady=false;
            await commitCollection(result);
            collected=true;transferReady=true;
        },
        preview:()=>preview,
        recordFailure(error,phase,code){
            const evidence=lastMismatch||error;
            const info={...failureInfo({...error,mismatch:evidence.mismatch},{jobId:input.jobId,phase,saved:outputSaved,code,check:evidence.check||'worker.'+phase}),sequence:++reportSequence};
            reports.push(info);
            console.warn('[Scenelog]',JSON.stringify(info));
        },
        report:()=>reports,
        result:()=>actionResult,
        settingsChanges:()=>settingsChanges,
        inputSaved:()=>inputSaved,
        outputSaved:()=>outputSaved,
        chatRevision:()=>chatRevision,
        resolveError:error=>controller.signal.aborted?controller.signal.reason:error,
        cancel:()=>abort('TURN_CANCELLED'),
        async close(){
            if(closed)return;
            closed=true;
            if(transferred)return;
            for(const item of pending.values())item.reject(fail('TURN_NATIVE_CLOSED'));
            pending.clear();
            sceneDone.resolve();
            watcher.close();
            for(const item of requests.values())item.abort();
            if(child){
                const wasActive=children.delete(child);
                if(wasActive && !metadataDiverged && reusable && collected && !lastError && !controller.signal.aborted){
                    discardRoom();detach();
                    const room=descriptor(),forget=()=>{if(parked===room)discardRoom();};
                    child.once('message',forget);child.once('error',forget);child.once('exit',forget);
                    room.detach=()=>{child.off('message',forget);child.off('error',forget);child.off('exit',forget);};
                    parked=room;
                    child.unref();child.channel?.unref();return;
                }
                child.kill();
                if(wasActive && outputSaved && !controller.signal.aborted)prepareNextChild(serverRoot,input.snapshot?.timezone);
            }
        },
        get error(){return lastError;},
    };
    return host;
}
function closeAll(){discardRoom();discardIdle();for(const child of children)child.kill();children.clear();}
module.exports={createNativeHost,prepareNextChild,closeAll};
