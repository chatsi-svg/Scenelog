const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const {pathToFileURL} = require('node:url');
const {gunzipSync} = require('node:zlib');
const {createTurnWorker,status} = require('./turn-worker.cjs');
const {createModelRequestQueue,isModelRequest} = require('./model-requests.cjs');

const hash = s => crypto.createHash('sha256').update(s).digest('hex');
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
function projection(rows) {
    return hash(JSON.stringify(rows.map(m=>[m.name,m.is_user,m.is_system,m.send_date,m.swipe_id,m.mes,m.is_hidden,m.extra?.isHidden,m.extra?.sceneLogTurnId])));
}
function engine() {
    const runtime=path.resolve('.scenelog-runtime');
    const {chromium}=require(require.resolve('playwright',{paths:[runtime,__dirname]}));
    const marker=path.join(runtime,'chromium.json');
    const executablePath=process.env.SCENELOG_CHROMIUM || (fs.existsSync(marker)?JSON.parse(fs.readFileSync(marker,'utf8')).executable:chromium.executablePath());
    if(!fs.existsSync(executablePath))throw fail('TURN_CHROMIUM_MISSING',503);
    return {chromium,executablePath};
}
function register(router,safeRoot) {
    const pending = new Map();
    const attachModelQueue = createModelRequestQueue();
    function api(route,action) {
        router.post('/turn/'+route,async(req,res)=>{
            try {const root=safeRoot(req);res.json(await action(req,root));}
            catch(err){res.status(err.status || 500).json({error:err.code?.startsWith('TURN_')?err.code:'TURN_SERVER_ERROR'});}
        });
    }
    api('capabilities',req=>{try{engine();return {available:true,user:req.user.profile.handle};}catch{return {available:false};}});
    api('status',async(req,root)=>status(root,locate(req,req.body).room));
    api('cancel',async(req,root)=>{
        const {room}=locate(req,req.body);
        const task=pending.get(root+'|'+req.body.jobId);
        if(task?.room===room)task.controller.abort();
        return status(root,room);
    });
    api('submit',async(req,root)=>{
        const {chromium,executablePath}=engine();
        const {room,file,avatar,chat,group}=locate(req,req.body);
        const {jobId,source,previousJobId,kind='normal'}=req.body;
        if (!['normal','regenerate','swipe','continue'].includes(kind))throw fail('TURN_INVALID_INPUT',400);
        if(![jobId,source].every(x=>typeof x==='string'&&/^[a-f0-9]{64}$/.test(x)))throw fail('TURN_INVALID_INPUT',400);
        const prior=await status(root,room);
        if(prior?.jobId===jobId && prior.source===source)return prior;
        if(pending.size>=4)throw fail('TURN_SERVER_BUSY',429);
        const initial=fs.readFileSync(file,'utf8');
        const [header,...messages]=initial.trimEnd().split(/\r?\n/).map(row=>JSON.parse(row));
        const lastSource=messages.at(-1);
        if(!lastSource || (kind==='normal'?!lastSource.is_user:lastSource.is_user || lastSource.is_system) || projection(messages)!==source)
            throw fail('TURN_SOURCE_CHANGED');
        let prefix=kind==='normal'?messages.length:messages.length-1;
        if(group && kind==='regenerate'){
            const generation=lastSource.extra?.gen_id;
            while(prefix>0){
                const prior=messages[prefix-1];
                if(prior.is_user || prior.is_system || (generation && prior.extra?.gen_id && prior.extra.gen_id!==generation))break;
                prefix--;
            }
        }
        const user=req.user.profile.handle, backups=req.user.directories.backups;
        const port=req.socket.localPort;
        const origin=(req.socket.encrypted?'https':'http')+'://'+(req.socket.localAddress==='::1'?'[::1]':'127.0.0.1')+':'+port;
        // Only this server's session cookies can enter the ephemeral loopback context.
        const cookies=String(req.headers.cookie || '').split(/;\s*/).map(pair=>{
            const pos=pair.indexOf('=');return {name:pair.slice(0,pos),value:pair.slice(pos+1),url:origin,httpOnly:true};
        }).filter(c=>/^session-[0-9a-f]{8}(?:\.sig)?$/.test(c.name));
        const encrypted=Boolean(req.socket.encrypted);
        let httpCredentials;
        if(/^Basic /i.test(req.headers.authorization || '')) {
            const value=Buffer.from(req.headers.authorization.slice(6),'base64').toString();
            const separator=value.indexOf(':');
            if(separator>=0) httpCredentials={origin,username:value.slice(0,separator),password:value.slice(separator+1)};
        }
        let expectedFile=initial;
        const unchanged=()=>fs.readFileSync(file,'utf8')===expectedFile;
        const slot=root+'|'+jobId;
        const existing=pending.get(slot);
        if(existing){
            if(existing.room!==room || existing.source!==source)throw fail('TURN_INPUT_CHANGED');
            return existing.acceptance;
        }
        const controller=new AbortController();
        const worker=createTurnWorker({
            sourceIsCurrent:unchanged,
            async run(input,phase,guard){
                const browser=await chromium.launch({executablePath,headless:true}).catch(error=>{pending.delete(slot);throw error;});
                const stop=()=>void browser.close().catch(()=>{});
                controller.signal.addEventListener('abort',stop,{once:true});
                if(controller.signal.aborted)stop();
                const timer=setTimeout(()=>void browser.close().catch(()=>{}),20*60*1000);
                try {
                    const ctx=await browser.newContext({serviceWorkers:'block',ignoreHTTPSErrors:encrypted,httpCredentials});
                    const forwardModel = attachModelQueue(ctx,root);
                    await ctx.addCookies(cookies);
                    await ctx.addInitScript(()=>{window.__sceneLogWorker=true;});
                    let captured, stale=false;
                    await ctx.route('**/*',async route=>{
                        const request=route.request(), url=new URL(request.url());
                        if(url.origin!==origin)return route.abort();
                        if(['/api/settings/save','/api/characters/edit','/api/groups/edit'].includes(url.pathname))return route.fulfill({json:{ok:true}});
                        if(url.pathname.startsWith('/api/plugins/scene-reader-jev/') && !unchanged()){
                            stale=true;return route.fulfill({status:409,json:{error:'source changed'}});
                        }
                        if(url.pathname==='/api/chats/save' || url.pathname==='/api/chats/group/save') {
                            if(!unchanged()){stale=true;return route.fulfill({status:409,json:{error:'source changed'}});}
                            let raw=request.postDataBuffer();
                            if(request.headers()['content-encoding']==='gzip') raw=gunzipSync(raw,{maxOutputLength:100_000_000});
                            const body=JSON.parse(raw.toString('utf8'));
                            const sameRoom=group ? url.pathname==='/api/chats/group/save' && String(body.id)===chat
                                : url.pathname==='/api/chats/save' && body.avatar_url===avatar && body.file_name===chat;
                            if(!sameRoom || !Array.isArray(body.chat))
                                return route.fulfill({status:409,json:{error:'wrong room'}});
                            captured=body.chat;
                            return route.fulfill({json:{ok:true}});
                        }
                        if(isModelRequest(url.pathname))return forwardModel(route,()=>{
                            if(!unchanged()) stale=true;
                            return !stale && !controller.signal.aborted;
                        });
                        return route.continue();
                    });
                    const page=await ctx.newPage();
                    await phase('preparing');
                    await page.goto(origin,{waitUntil:'domcontentloaded'});
                    await page.waitForFunction(()=>window.sceneLogWorkerApi?.appReady===true,null,{timeout:90000});
                    await page.evaluate(async ({avatar,chat,group,user,source})=>{
                        const st=SillyTavern.getContext();
                        const identity=await fetch('/api/plugins/scene-reader-jev/turn/capabilities',{method:'POST',headers:st.getRequestHeaders(),body:'{}'});
                        if((await identity.json()).user!==user)throw Error('Wrong server session');
                        if(group) {
                            if(String(st.groupId)!==group)await (await import('/scripts/group-chats.js')).openGroupById(group);
                            if(SillyTavern.getContext().chatId!==chat)await SillyTavern.getContext().openGroupChat(group,chat);
                        }
                        else {
                        const id=st.characters.findIndex(c=>c.avatar===avatar);
                        if(id<0)throw Error('Missing character');
                        if(String(st.characterId)!==String(id)||st.groupId)await st.selectCharacterById(id,{switchMenu:false});
                        if(SillyTavern.getContext().chatId!==chat)await SillyTavern.getContext().openCharacterChat(chat);
                        }
                        if(window.sceneLogWorkerApi.source()!==source)throw Error('Stale server input');
                        await window.sceneLogWorkerApi.ready();
                    },{avatar,chat,group,user,source});
                    await page.evaluate(()=>{
                        const st=SillyTavern.getContext();
                        if(st.onlineStatus==='no_connection') {
                            const button=st.mainApi==='openai'?document.getElementById('api_button_openai'):
                                [...document.querySelectorAll('.api_button')].find(el=>el.offsetParent);
                            button?.click();
                        }
                    });
                    await page.waitForFunction(()=>SillyTavern.getContext().onlineStatus!=='no_connection',null,{timeout:30000});
                    await guard();
                    await phase('generating');
                    await page.evaluate(async ({kind,group})=>{
                        const st=SillyTavern.getContext();
                        if(kind==='swipe')await st.swipe.right();
                        else if(kind==='regenerate' && group)await (await import('/scripts/group-chats.js')).regenerateGroup();
                        else await st.generate(kind,{automatic_trigger:true});
                        await st.saveChat();
                    },{kind,group});
                    await phase('reviewing');
                    await page.evaluate(async()=>{await SillyTavern.getContext().saveChat();});
                    const replies=captured?.slice(prefix+1);
                    if(stale || !replies?.length || (!group && replies.length!==1) ||
                        projection(captured.slice(1,prefix+1))!==projection(messages.slice(0,prefix)) || replies.some(m=>m.is_user || m.is_system || !m.mes?.trim()))
                        throw fail('TURN_OUTPUT_NOT_CONFIRMED');
                    if(kind==='swipe' && (replies[0].swipe_id??0)<=(lastSource.swipe_id??0))throw fail('TURN_OUTPUT_NOT_CONFIRMED');
                    if(kind==='continue' && replies[0].mes===lastSource.mes)throw fail('TURN_OUTPUT_NOT_CONFIRMED');
                    if(header.chat_metadata?.integrity!==captured[0].chat_metadata?.integrity)throw fail('TURN_SOURCE_CHANGED');
                    for(const reply of replies)reply.extra={...reply.extra,sceneLogTurnId:jobId};
                    const {trySaveChat}=await import(pathToFileURL(path.resolve('src/endpoints/chats.js')).href);
                    await phase('saving');
                    // 1.19.1 writes synchronously before yielding when the caller already checked integrity.
                    if(controller.signal.aborted)throw fail('TURN_CANCELLED');
                    if(!unchanged())throw fail('TURN_SOURCE_CHANGED');
                    await trySaveChat(captured,file,true,user,group?chat:avatar.slice(0,-4),backups);
                    expectedFile=fs.readFileSync(file,'utf8');
                    const last=JSON.parse(expectedFile.trimEnd().split('\n').at(-1));
                    if(last.extra?.sceneLogTurnId!==jobId)throw fail('TURN_SAVE_NOT_CONFIRMED');
                    await phase('collecting');
                    await page.evaluate(()=>window.sceneLogWorkerApi.settle());
                } catch(error) {
                    if(controller.signal.aborted)throw fail('TURN_CANCELLED');
                    if(!unchanged())throw fail('TURN_SOURCE_CHANGED');
                    throw error;
                } finally {clearTimeout(timer);controller.signal.removeEventListener('abort',stop);try{await browser.close();}finally{pending.delete(slot);}}
            }
        });
        const acceptance=worker.submit(root,{room,jobId,previousJobId,source});
        pending.set(slot,{room,source,controller,acceptance});
        try{return await acceptance;}
        catch(err){pending.delete(slot);throw err;}
    });
}
module.exports={register};
