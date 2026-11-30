const fs = require('node:fs');
const path = require('node:path');
const {createHash}=require('node:crypto');
const {status,createTurnWorker} = require('./turn-worker.cjs');
const {createNativeHost,prepareNextChild}=require('./native-host.cjs');
const {serverDirectory,capabilities}=require('./native-config.cjs');
const {resolveTurnConfiguration}=require('./turn-configuration.cjs');
const {failureInfo}=require('./turn-diagnostics.cjs');
const active=new Map();

const fail = (code,status=409) => Object.assign(new Error(code),{code,status});
function segment(s) {
    if(typeof s !== 'string' || !s || s.length>240 || /[\\/\x00-\x1f:]/.test(s) || s==='.' || s==='..') throw fail('TURN_INVALID_ROOM',400);
    return s;
}
function locate(req,input) {
    const chat=segment(input.chat), group=input.group?segment(input.group):'';
    const avatar=group?'':segment(input.avatar);
    if(!group && !avatar.endsWith('.png')) throw fail('TURN_INVALID_ROOM',400);
    const dirs=req.user.directories;
    const directory=fs.realpathSync(group?dirs.groupChats:dirs.chats);
    const file=group?path.join(directory,chat+'.jsonl'):path.join(directory,segment(avatar.slice(0,-4)),chat+'.jsonl');
    if(group) {
        const groupFile=path.join(fs.realpathSync(dirs.groups),group+'.json');
        if(fs.realpathSync(groupFile)!==groupFile || !JSON.parse(fs.readFileSync(groupFile,'utf8')).chats?.includes(chat))
            throw fail('TURN_INVALID_ROOM',400);
    }
    if(fs.realpathSync(file)!==file) throw fail('TURN_INVALID_ROOM',400);
    return {room:JSON.stringify([group,avatar,chat]),file,chat,avatar,group};
}
function register(router,safeRoot) {
    function api(route, action) {
        router.post('/turn/' + route, async (req,res) => {
            try { const root=safeRoot(req); res.json(await action(req,root)); }
            catch(error) {
                const diagnostic=failureInfo(error,{jobId:req.body?.jobId,phase:'request',check:'route.'+route,code:error.code?.startsWith('TURN_')?error.code:'TURN_SERVER_ERROR'});
                console.warn('[Scenelog]',JSON.stringify(diagnostic));
                res.status(error.status || 500).json({error:error.code?.startsWith('TURN_') ? error.code : 'TURN_SERVER_ERROR',diagnostic,
                ...(error.code==='TURN_INPUT_TOO_LARGE'?{sizes:error.sizes,exceeded:error.exceeded}:{})}); }
        });
    }
    function warm(req,caps){
        const tz=req.body?.warmTimezone;
        if(caps.available && typeof tz==='string' && tz.length<=120 && /^[A-Za-z_+\-/0-9]+$/.test(tz))prepareNextChild(serverDirectory(),tz);
    }
    api('capabilities', req => {
        const caps=capabilities();warm(req,caps);
        return {...caps,user:req.user.profile.handle};
    });
    api('check', (_req,root) => require('./native-health.cjs').checkNativeServer(root));
    api('status', async(req,root) => {
        const location=locate(req,req.body);
        if(!req.body.warmTimezone)return status(root,location.room,req.body);
        warm(req,capabilities());
        const state=await status(root,location.room,req.body);
        if(state && !['completed','cancelled','stale','failed','interrupted'].includes(state.phase))return state;
        const rows=(await fs.promises.readFile(location.file,'utf8')).trimEnd().split(/\r?\n/).map(line=>JSON.parse(line));
        const target={avatar:location.avatar,group:location.group,chat:location.chat};
        const savedChatStamp=require('./open-chat.cjs').stamp(target,rows);
        return {...state,savedChatStamp};
    });
    api('view',async(req,root)=>{
        const location=locate(req,req.body),state=await status(root,location.room);
        if(!state||state.jobId!==req.body.jobId)throw fail('TURN_ROOM_CHANGED');
        const contents=await fs.promises.readFile(location.file,'utf8');
        const [header,...messages]=contents.trimEnd().split(/\r?\n/).map(line=>JSON.parse(line));
        const {prefixLength,prefixHash}=req.body;
        let startIndex=0;
        if(Number.isSafeInteger(prefixLength) && prefixLength>0 && prefixLength<=messages.length && /^[a-f0-9]{64}$/.test(prefixHash)){
            const hash=createHash('sha256').update(JSON.stringify(messages.slice(0,prefixLength))).digest('hex');
            if(hash===prefixHash)startIndex=prefixLength;
        }
        return {jobId:state.jobId,chatRevision:state.chatRevision,metadata:header.chat_metadata||{},startIndex,messages:messages.slice(startIndex)};
    });
    api('cancel', (req,root) => {
        const location=locate(req,req.body),key=JSON.stringify([root,location.room]);
        const job=active.get(key);
        if(job && job.input.jobId===req.body.jobId)job.host?.cancel();
        return status(root,location.room);
    });
    api('submit', async (req,root) => {
        const input={...req.body},location=locate(req,input);
        delete input.admission;delete input.following;
        if(!['normal','regenerate','swipe','continue','action'].includes(input.kind))throw fail('TURN_INVALID_KIND',400);
        if(input.sourceEvents!==undefined && (!Array.isArray(input.sourceEvents)||input.sourceEvents.some(e=>
            !e||!['MESSAGE_EDITED','MESSAGE_DELETED','MESSAGE_SWIPED'].includes(e.name)||!Number.isSafeInteger(e.index)||e.index<0)))throw fail('TURN_INVALID_ACTION',400);
        if(input.kind==='action' && !['scene.judge','scene.emotion','scene.sourceMutation','scene.embeddings','scene.compileCharacter','scene.saveWorld','backlog.sync','backlog.translate'].includes(input.action?.name))throw fail('TURN_INVALID_ACTION',400);
        if(!input.snapshot || ![1,2].includes(input.snapshot.protocol))throw fail('TURN_CONFIG_REQUIRED',400);
        const {mediaData,...configuration}=input.snapshot;
        const sizes={configuration:JSON.stringify(configuration).length,media:JSON.stringify(mediaData||{}).length};
        const exceeded=Object.keys(sizes).filter(key=>sizes[key]>(key==='configuration'?20_000_000:134_000_000));
        if(exceeded.length)throw Object.assign(fail('TURN_INPUT_TOO_LARGE',413),{sizes,exceeded});
        if(!['openai','textgenerationwebui','kobold','koboldhorde','novel'].includes(input.snapshot.context?.mainApi))throw fail('TURN_API_NOT_SUPPORTED',400);
        const key=JSON.stringify([root,location.room]),prior=active.get(key);
        if(prior?.input.jobId===input.jobId){
            if(prior.input.source!==input.source)throw fail('TURN_ROOM_CHANGED');
            if(!prior.host)throw fail('TURN_CONFIG_LOADING');
            return status(root,location.room);
        }
        if(prior && !(input.kind==='normal' && input.snapshot.rawInput && prior.host?.outputSaved() && input.previousJobId===prior.input.jobId))
            throw fail('TURN_ROOM_CHANGED');
        const caps=capabilities();if(!caps.available)throw fail(caps.reason,503);
        const reservation={input,host:null};
        active.set(key,reservation);
        try {
            if(input.snapshot.protocol===2) {
                try {input.snapshot=await resolveTurnConfiguration(req,root,location,input.snapshot);}
                catch(error) {if(error.code?.startsWith('TURN_'))throw error;throw fail('TURN_CONFIG_READ_FAILED',422);}
            }
            if(prior)input.admission=await prior.host.admission();
            const host=createNativeHost(req,{root,location,input,serverRoot:serverDirectory(),following:Boolean(prior)});
            reservation.host=host;
            const close=host.close;
            host.close=async()=>{await close();if(active.get(key)===reservation)active.delete(key);};
            try {
                const result=await createTurnWorker(host).submit(root,{...input,room:location.room});
                if(result.phase!=='accepted')await host.close();
                return result;
            }catch(error){await host.close();throw error;}
        } finally {
            if(!reservation.host && active.get(key)===reservation)active.delete(key);
            if(prior && !active.has(key) && !prior.host.closed)active.set(key,prior);
        }
    });
}
module.exports={register};
