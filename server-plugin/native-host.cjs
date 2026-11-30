const fs=require('node:fs');
const path=require('node:path');
const {fork}=require('node:child_process');
const {pathToFileURL}=require('node:url');
const {createServerRequest}=require('./server-request.cjs');
const {projection,saveTurnOutput}=require('./turn-output.cjs');
const {commitUserSettings}=require('./user-settings.cjs');
const children=new Set();
const fail=code=>Object.assign(new Error(code),{code});

function createNativeHost(req,{root,location,input,saveChat,send,serverRoot=process.cwd()}) {
    let expected=fs.readFileSync(location.file,'utf8'),child,sequence=0,closed=false,committing=false;
    const rows=expected.trimEnd().split(/\r?\n/).map(line=>JSON.parse(line));
    const controller=new AbortController(),pending=new Map(),requests=new Map(),reports=[];
    let lastError,actionResult,settingsChanges,inputSaved=false,outputSaved=false,reportSequence=0,chatRevision=0;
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
    function current(){try{return !closed && (committing || fs.readFileSync(location.file,'utf8')===expected);}catch{return false;}}
    const request=createServerRequest(req,{owner:root,signal:controller.signal,current,...(send?{send}:{})});
    function abort(code){if(!controller.signal.aborted)controller.abort(fail(code));for(const item of pending.values())item.reject(controller.signal.reason);}
    const watcher=fs.watch(path.dirname(location.file),(_event,file)=>{
        if(file && String(file)!==path.basename(location.file))return;
        if(!current())abort('TURN_SOURCE_CHANGED');
    });
    function launch() {
        const tz=input.snapshot?.timezone;
        if(tz && (typeof tz!=='string'||tz.length>120||! /^[A-Za-z_+\-/0-9]+$/.test(tz)))throw fail('TURN_CONFIG_INVALID');
        child=fork(path.join(__dirname,'native','child.mjs'),[],{cwd:serverRoot,windowsHide:true,serialization:'advanced',
            env:{...process.env,...(tz?{TZ:tz}:{})},stdio:['ignore','ignore','ignore','ipc']});
        children.add(child);
        child.on('error',error=>{lastError=error;abort('TURN_NATIVE_START_FAILED');});
        child.on('exit',()=>{children.delete(child);if(!closed)abort('TURN_NATIVE_EXITED');});
        child.on('message',async message=>{
            if(message.type==='result') {
                const item=pending.get(message.id);if(!item)return;
                pending.delete(message.id);
                if(message.error){const error=Object.assign(new Error(message.error.message),{code:message.error.code});
                    if(message.error.stack)error.stack=message.error.stack;
                    lastError=error;item.reject(error);}
                else item.resolve(message.value);
            } else if(message.type==='checkpoint') {
                try {
                    const captured=message.captured,original=expected.trimEnd().split(/\r?\n/).map(line=>JSON.parse(line));
                    if(message.kind==='output') {
                        const write=await writer();controller.signal.throwIfAborted();
                        if(!current())throw fail('TURN_SOURCE_CHANGED');
                        committing=true;
                        try {
                            expected=await saveTurnOutput({file:location.file,expectedFile:expected,captured,kind:message.generationKind,group:location.group,
                                prefix,jobId:input.jobId,user:req.user.profile.handle,character:location.avatar||location.group,
                                backups:req.user.directories.backups,signal:controller.signal},write);
                            outputSaved=true;chatRevision++;prefix=captured.length-1-(['continue','swipe'].includes(message.nextKind)?1:0);
                            applySettings(message.settingsChanges);
                        }finally{committing=false;}
                        if(child.connected)child.send({type:'response',id:message.id,value:{saved:true}});
                        return;
                    }
                    if(!input.snapshot.rawInput || inputSaved || !current() || captured.length!==original.length+1
                        || projection(captured.slice(1,-1))!==projection(original.slice(1))
                        || !(captured.at(-1).is_user||captured.at(-1).is_system)
                        || captured[0].chat_metadata?.integrity!==original[0].chat_metadata?.integrity)throw fail('TURN_INPUT_NOT_CONFIRMED');
                    const write=await writer();controller.signal.throwIfAborted();
                    if(!current())throw fail('TURN_SOURCE_CHANGED');
                    committing=true;
                    try {
                        await write(captured,location.file,true,req.user.profile.handle,location.avatar||location.group,req.user.directories.backups);
                        expected=fs.readFileSync(location.file,'utf8');prefix=captured.length-1;inputSaved=true;chatRevision++;
                        applySettings(message.settingsChanges);
                    }finally{committing=false;}
                    if(child.connected)child.send({type:'response',id:message.id,value:{inputSaved:true}});
                }catch(error){lastError=error;if(child.connected)child.send({type:'response',id:message.id,error:{code:error.code,message:error.message}});}
            } else if(message.type==='report') {
                // Only the same authenticated user can read their room's latest report.
                const value=JSON.parse(JSON.stringify(message.report));
                value.sequence=++reportSequence;
                if(JSON.stringify(value).length<(value.kind==='diagnostics'?250000:12000)){reports.push(value);if(reports.length>40)reports.shift();}
            } else if(message.type==='request-cancel')requests.get(message.id)?.abort();
            else if(message.type==='request') {
                const operation=new AbortController();requests.set(message.id,operation);
                try {
                    const response=await request(message.input,{...message.options,signal:operation.signal});
                    const body=Buffer.from(await response.arrayBuffer());
                    if(child.connected)child.send({type:'response',id:message.id,value:{status:response.status,headers:[...response.headers],body}});
                }catch(error) {
                    if(child.connected)child.send({type:'response',id:message.id,error:{code:error.code,message:error.message}});
                }finally{requests.delete(message.id);}
            }
        });
        controller.signal.addEventListener('abort',()=>child.kill(),{once:true});
    }
    async function command(method,args) {
        controller.signal.throwIfAborted();
        if(!child)launch();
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
    return {
        sourceIsCurrent:async()=>current(),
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
                    if(projection(captured.slice(1))!==input.source || fs.readFileSync(location.file,'utf8')!==expected)throw fail('TURN_SOURCE_CHANGED');
                    await (await writer())(captured,location.file,true,req.user.profile.handle,location.avatar||location.group,req.user.directories.backups);
                    expected=fs.readFileSync(location.file,'utf8');
                    outputSaved=true;chatRevision++;
                    return {saved:true};
                }
                expected=await saveTurnOutput({file:location.file,expectedFile:expected,captured,kind,group:location.group,prefix,
                    jobId:input.jobId,user:req.user.profile.handle,character:location.avatar||location.group,
                    backups:req.user.directories.backups,signal:controller.signal,stale:!current()},await writer());
                outputSaved=true;chatRevision++;
            }finally{committing=false;}
            if(!current())throw fail('TURN_SOURCE_CHANGED');
            return {saved:true};
        },
        async collect() {
            const result=await command('collect',{jobId:input.jobId}),captured=result.captured;
            if(!current())throw fail('TURN_SOURCE_CHANGED');
            const savedRows=expected.trimEnd().split(/\r?\n/).map(line=>JSON.parse(line));
            if(captured[0].chat_metadata?.integrity!==savedRows[0].chat_metadata?.integrity
                || projection(captured.slice(1))!==projection(savedRows.slice(1)))throw fail('TURN_SOURCE_CHANGED');
            committing=true;
            try {
                if(fs.readFileSync(location.file,'utf8')!==expected)throw fail('TURN_SOURCE_CHANGED');
                await (await writer())(captured,location.file,true,req.user.profile.handle,location.avatar||location.group,req.user.directories.backups);
                expected=fs.readFileSync(location.file,'utf8');chatRevision++;
                applySettings(result.settingsChanges);
            }finally{committing=false;}
        },
        report:()=>reports,
        result:()=>actionResult,
        settingsChanges:()=>settingsChanges,
        inputSaved:()=>inputSaved,
        outputSaved:()=>outputSaved,
        chatRevision:()=>chatRevision,
        resolveError:error=>controller.signal.aborted?controller.signal.reason:error,
        cancel:()=>abort('TURN_CANCELLED'),
        async close(){closed=true;watcher.close();for(const item of requests.values())item.abort();if(child){children.delete(child);child.kill();}},
        get error(){return lastError;},
    };
}
function closeAll(){for(const child of children)child.kill();children.clear();}
module.exports={createNativeHost,closeAll};
