import {sha256Fallback,sha256Hex} from '../shared/security.js';
import {captureServerSnapshot} from './server-snapshot.js';
import {bindServerInput} from './server-input.js';
import {HUB_VERSION} from '../version.js';
import {applyServerChatView,createTurnPreview} from './server-chat.js';

const base = '/api/plugins/scene-reader-jev/turn/';
const project = chat => chat.map(m => [m.name,m.is_user,m.is_system,m.send_date,m.swipe_id??0,m.mes,m.is_hidden,m.extra?.isHidden,m.extra?.sceneLogTurnId]);
export const turnSource = chat => sha256Fallback(JSON.stringify(project(chat)));

export function createServerTurns({context,enabled,notice,flush=async()=>{},refresh=async()=>{},progress=()=>{},judgeBusy=()=>{},refreshJudgment=async()=>{},syncSettings=()=>{},reportError=()=>{},executionState=()=>({}),accepted=()=>{}}) {
    let available = false, active = '', timer, busy = false, watching;
    let input='',generationOptions={},groupDelegated=false,frontend,progressKey='';
    let mutationTimer,waitingMutation,lastPreparation,lastRequestFailure;
    const mutationDelayMs=120;
    function resumeMutations(){
        if(busy||watching||!waitingMutation)return;
        const run=waitingMutation;waitingMutation=undefined;
        queueMicrotask(run);
    }
    const roomMutations=new Map();
    let openingStamp,macroSeed,savedSettingsStamp,savedChatStamp,providerSettings=()=>[];
    const preview=createTurnPreview(typeof document==='undefined'?null:document);
    let finishAction;
    let inputBound=false,initializing,lastCheck,unavailableReason='서버 플러그인 연결을 확인하지 못했어요.',fallbackNoticeBound=false;
    const terminal=new Set(['completed','failed','stale','cancelled','interrupted']);
    function settingsStamp() {
        const ctx=context();
        const extensions=ctx.extensionSettings;
        return JSON.stringify([
            ctx.powerUserSettings,ctx.chatCompletionSettings,ctx.textCompletionSettings,...providerSettings(),
            ctx.accountStorage.getState(),extensions.sceneReader,extensions.hundredlog,extensions.memorybean,
            extensions['knowledge-vault'],extensions.variables,extensions.note,extensions.cfg,
            extensions.regex,extensions.disabledExtensions,extensions.connectionManager,
        ]);
    }
    let sendLocked=false;
    function lock(value){if(!frontend||sendLocked===value)return;sendLocked=value;frontend.setSendButtonState(value);value?frontend.deactivateSendButtons():frontend.activateSendButtons();}
    const room = ctx => ({avatar:ctx.groupId ? '' : ctx.characters[ctx.characterId]?.avatar || '',
        group:String(ctx.groupId || ''), chat:String(ctx.chatId || '')});
    async function post(route,body) {
        try{
        const response = await fetch(base+route,{method:'POST',headers:context().getRequestHeaders(),body:JSON.stringify(body),
            signal:AbortSignal.timeout(route==='capabilities'?10000:30000)});
        if (!response.ok) {
            const failure=await response.json().catch(()=>({}));
            const labels={configuration:'설정',media:'미디어'};
            const sizes=failure.exceeded?.map(key=>labels[key]+' '+failure.sizes[key].toLocaleString()+'자');
            throw Object.assign(new Error((failure.error || '서버 작업 조회 실패')+(sizes?.length?' · '+sizes.join(', '):'')),{httpStatus:response.status,code:failure.error,diagnostic:failure.diagnostic});
        }
        return await response.json();
        }catch(error){
            const detail=error.diagnostic||{};
            const safeCode=value=>typeof value==='string'&&/^[A-Z][A-Z0-9_]{0,79}$/.test(value)?value:undefined;
            lastRequestFailure={route,code:safeCode(error.code)||(error.name==='TimeoutError'?'TURN_REQUEST_TIMEOUT':'TURN_REQUEST_FAILED'),
                ...(Number.isInteger(error.httpStatus)?{httpStatus:error.httpStatus}:{}),
                ...(typeof detail.check==='string'&&/^[a-zA-Z0-9_.]{1,80}$/.test(detail.check)?{check:detail.check}:{}),
                ...(safeCode(detail.sourceCode)?{sourceCode:detail.sourceCode}:{}),
                ...(typeof detail.field==='string'&&/^[a-zA-Z0-9_.]{1,80}$/.test(detail.field)?{field:detail.field}:{})};
            throw error;
        }
    }
    function showStop(target,jobId,judging=false) {
        if(Boolean(watching?.judging)!==judging)judgeBusy(judging);
        if(!target){preview.clear();finishAction?.();finishAction=undefined;}
        watching=target?{...target,jobId,judging}:null;
        if(!watching)resumeMutations();
        const button=document.getElementById('sr-turn-stop');
        if(button)button.hidden=!watching;
    }
    async function follow(target, jobId, restoring=false) {
        clearTimeout(timer);
        const token = JSON.stringify(target);
        const observer=Symbol();
        active=observer;
        let displayedRevision=0,displayError='',after,pendingView,latest;
        const current=()=>active===observer&&JSON.stringify(room(context()))===token;
        async function syncChat(state){
            const chat=context().chat;
            const prefixLength=Math.max(0,chat.length-1);
            // Verify every field, including swipe data and attachments, before keeping the local prefix.
            const prefix=JSON.stringify(chat.slice(0,prefixLength));
            const tail=JSON.stringify(chat.slice(prefixLength));
            const prefixHash=prefixLength?await sha256Hex(prefix):undefined;
            if(!current())return;
            const view=await post('view',{...target,jobId:state.jobId,prefixLength,prefixHash});
            if(!current())return;
            const local=context().chat;
            if(JSON.stringify(local.slice(prefixLength))!==tail || JSON.stringify(local.slice(0,prefixLength))!==prefix)
                throw new Error('TURN_LOCAL_CHAT_CHANGED');
            if(view.startIndex && view.startIndex!==prefixLength)throw new Error('TURN_CHAT_VIEW_INVALID');
            preview.clear();
            const messages=view.startIndex ? [...local.slice(0,view.startIndex),...view.messages] : view.messages;
            const stamp=sha256Hex(JSON.stringify([target,view.metadata,messages]));
            await applyServerChatView(context(),frontend,view);
            if(current())savedChatStamp=stamp;
            displayedRevision=view.chatRevision;
        }
        function syncLatest(){
            if(!pendingView)pendingView=(async()=>{
                while(current() && Number(latest.chatRevision)>displayedRevision)await syncChat(latest);
            })().finally(()=>{pendingView=undefined;});
            return pendingView;
        }
        function allowFollowing(){
            if(!current() || !watching)return;
            watching.collecting=latest.phase==='collecting' && latest.saved && latest.kind!=='action' &&
                displayedRevision>=Number(latest.chatRevision);
            if(!watching.judging)lock(!watching.collecting);
        }
        function displayFailure(error){
            if(!current() || displayError===error.message)return;
            displayError=error.message;reportError(error);
            notice('서버 진행 표시를 갱신하지 못했어요. 서버 작업은 계속 실행 중이에요.');
        }
        const poll = async () => {
            if (!current()) return;
            let state;
            try{state=await post('status',{...target,jobId:jobId||watching?.jobId,after,
                warmTimezone:restoring && !jobId && enabled()?Intl.DateTimeFormat().resolvedOptions().timeZone:undefined});}
            catch{if(current())timer=setTimeout(poll,1500);return;}
            if(!current())return;
            try {
                if(restoring && !jobId && state?.savedChatStamp)openingStamp=savedChatStamp=state.savedChatStamp;
                if (!state?.jobId || (jobId && state.jobId !== jobId)) {active='';showStop(null);lock(false);return;}
                latest=state;
                syncSettings(state);
                const judging=state.actionName==='scene.judge';
                const nextProgress=JSON.stringify([state.jobId,state.phase,state.report?.at(-1)?.sequence]);
                if(progressKey!==nextProgress){progress({...state,restoring,silent:restoring&&terminal.has(state.phase)});progressKey=nextProgress;}
                if (terminal.has(state.phase)) {
                    // Reopening a completed room already restored its saved chat.
                    if(!restoring){
                        if(judging){if(state.saved)await refreshJudgment();}
                        else if (state.saved || state.inputSaved || state.phase === 'completed'){
                            await syncLatest();
                            if(!current())return;
                            await refresh(state);
                        }
                        if(!current())return;
                        if(state.phase!=='completed'){
                            const message=state.saved && state.failedPhase==='collecting' && state.kind!=='action'
                                ?'답변은 저장됐어요. 후처리를 마치지 못했어요':'서버 작업을 마치지 못했어요';
                            notice(message+' · '+(state.error || state.phase));
                        }
                    }
                    if(!current())return;
                    finishAction?.(state);
                    active='';showStop(null);lock(false);
                    return;
                }
                showStop(target,state.jobId,judging);
                allowFollowing();
                if(!judging && Number(state.chatRevision)>displayedRevision){
                    // Observe progress while ST redraws the chat. Only one view fetch owns the DOM.
                    if(!pendingView)void syncLatest().then(()=>{
                        if(!current() || terminal.has(latest.phase))return;
                        allowFollowing();
                        if(latest.preview)preview.show(latest.preview);
                    }).catch(displayFailure);
                }
                after=state.revision;
                if(state.preview && !pendingView)preview.show(state.preview);
                restoring=false;
                displayError='';
            } catch(error) {
                // A UI exception is not a lost server connection. Keep observing
                // the server and retry the unrendered update, with one diagnostic.
                displayFailure(error);
            }
            if (current()) timer=setTimeout(poll,Number.isInteger(after)&&!displayError?0:1500);
        };
        await poll();
    }
    function init(){if(!initializing)initializing=initialize().finally(()=>{initializing=null;});return initializing;}
    async function initialize() {
        await check();
        if(!fallbackNoticeBound){
            fallbackNoticeBound=true;
            const warn=event=>{if(!available&&enabled()){
                event.preventDefault();event.stopImmediatePropagation();notice('서버에 접수되지 않았어요 · '+unavailableReason+' 입력은 그대로 유지했어요.');
            }};
            document.addEventListener('click',event=>{
                const button=event.target?.closest?.('#send_but,#option_regenerate,#option_continue,#mes_continue');
                if(button&&!(button.id==='send_but'&&String(document.getElementById('send_textarea')?.value||'').trimStart().startsWith('/')))warn(event);
            },true);
            document.addEventListener('keydown',event=>{
                if(event.target?.id==='send_textarea'&&event.key==='Enter'&&!event.isComposing&&!event.shiftKey&&!event.ctrlKey&&!event.altKey&&
                    !String(event.target.value||'').trimStart().startsWith('/')&&context().shouldSendOnEnter?.()!==false)warn(event);
            },true);
        }
        const indicator=document.getElementById('sr-turn-execution-status');
        if(indicator)indicator.textContent=available?'서버 실행 준비됨 · 전송 접수 후 화면을 닫을 수 있어요.':'서버 실행 준비 안 됨 · '+unavailableReason;
        if (!available) return;
        if(inputBound)return;
        try{
        const ctx=context();
        if(ctx.eventTypes.GROUP_WRAPPER_FINISHED)ctx.eventSource.on(ctx.eventTypes.GROUP_WRAPPER_FINISHED,()=>{groupDelegated=false;});
        const restore=()=>{const target=room(context());openingStamp=savedChatStamp=undefined;progressKey='';
            if(watching)progress({silent:true});
            clearTimeout(timer);active='';showStop(null);lock(false);if(target.chat)void follow(target,null,true);};
        ctx.eventSource.on(ctx.eventTypes.CHAT_CHANGED,restore);
        document.getElementById('sr-turn-stop')?.addEventListener('click',()=>{
            if(watching)void post('cancel',watching).catch(error=>notice(error.message));
        });
        const [native,kobold,novel,horde,openai]=await Promise.all([
            import('/script.js'),import('/scripts/kai-settings.js'),import('/scripts/nai-settings.js'),
            import('/scripts/horde.js'),import('/scripts/openai.js'),
        ]);
        providerSettings=()=>[kobold.kai_settings,novel.nai_settings,horde.horde_settings,openai.proxies];
        frontend=native;
        // Establish a confirmed baseline on the first save, including pending UI edits.
        if(ctx.eventTypes.SETTINGS_UPDATED)ctx.eventSource.on(ctx.eventTypes.SETTINGS_UPDATED,()=>{
            savedSettingsStamp=settingsStamp();
        });
        const seed=()=>{const current=context();macroSeed=structuredClone({
            variables:current.chatMetadata.variables,global:current.extensionSettings.variables?.global||{},accountStorage:current.accountStorage.getState(),
        });};
        ctx.eventSource.on(ctx.eventTypes.GENERATION_AFTER_COMMANDS,(type,data,dry)=>{if(handles(type,data,dry))seed();});
        // Legacy callers that enter ST Generate directly have already built the
        // user message. Rebase card macros after that input, before card assembly.
        if(ctx.eventTypes.MESSAGE_SENT){ctx.eventSource.on(ctx.eventTypes.MESSAGE_SENT,seed);ctx.eventSource.makeLast?.(ctx.eventTypes.MESSAGE_SENT,seed);}
        await bindServerInput({context,enabled:()=>available&&enabled(),submit,
            cancel:async()=>{if(watching)await post('cancel',watching).catch(error=>notice(error.message));},
            watching:()=>Boolean(watching&&!watching.collecting),lock,notice});
        restore();
        document.addEventListener('click',event=>{
            if(!available || !enabled() || native.is_send_press || !context().chatId ||
                document.querySelector('.last_mes .edit_textarea'))return;
            const button=event.target?.closest?.('#option_regenerate,#option_continue,#mes_continue,.last_mes .swipe_right');
            if(!button)return;
            const ctx=context(),last=ctx.chat.at(-1);
            if(!last || last.is_user || last.is_system || !last.mes || document.querySelector('#send_textarea')?.value?.trim())return;
            const kind=button.matches('.swipe_right')?'swipe':button.id==='option_regenerate'?'regenerate':'continue';
            if(kind==='swipe' && (!ctx.swipe?.isAllowed?.() || (last.swipe_id??0)<(last.swipes?.length??1)-1 ||
                native.getOverswipeBehavior(ctx.chat.length-1,last)!=='regenerate'))return;
            event.preventDefault();event.stopImmediatePropagation();
            void submit(ctx,kind);
        },true);
        inputBound=true;
        }catch(error){
            available=false;unavailableReason='입력 연결을 초기화하지 못했어요. 새로고침 후에도 계속되면 진단 로그를 확인해 주세요.';
            if(indicator)indicator.textContent='서버 실행 준비 안 됨 · '+unavailableReason;
            notice(unavailableReason);throw error;
        }
    }
    const handles = (type,data={},dry=false) => enabled() && !dry && !data.quiet_prompt &&
        (!type || ['normal','regenerate','swipe','continue'].includes(type)) && Boolean(context().chatId);
    async function handoff(type,abort) {
        const ctx=context();
        if (!handles(type) || !ctx.chat.length) return false;
        abort(true);
        if(!available){notice('서버에 접수되지 않았어요 · '+unavailableReason);return true;}
        if(ctx.groupId && groupDelegated)return true;
        if(ctx.groupId)groupDelegated=true;
        // ST has already removed the regenerated reply at its interceptor boundary.
        // The server app retains the generation type while the file commit appends.
        return submit(ctx,type==='swipe'||type==='continue'?type:'normal',undefined,{macroSeed,preparedKind:type||'normal'});
    }
    async function submit(ctx,kind,action,boundary={}) {
        const following=watching?.collecting && kind==='normal' && boundary.rawInput;
        if(watching&&!following){if(action)throw new Error('현재 서버 작업이 끝난 뒤 실행해 주세요.');return {accepted:false};}
        if (busy) {if(action)throw new Error('서버 전송을 준비 중이에요.');return {accepted:false};}
        busy=true;

        const target=room(ctx), source=turnSource(ctx.chat);
        const roomKey=JSON.stringify(target);
        const sourceEvents=action?[]:[...(roomMutations.get(roomKey)||[])];
        // The saved user message (including its date and room) identifies a normal send across tabs.
        let jobId;
        const started=performance.now();
        const preparation={kind:action?'action':kind,stages:[],stage:'flush_and_status',durationMs:0};
        lastPreparation=preparation;
        const measured=async(stage,task)=>{const begin=performance.now();try{return await task();}finally{preparation.stages.push({stage,durationMs:Math.round(performance.now()-begin)});}};
        try {
            const [previous]=await measured('flush_and_status',()=>Promise.all([post('status',target),flush()]));
            if(JSON.stringify(room(context()))!==roomKey)throw new Error('TURN_ROOM_CHANGED');
            let openDefaults;
            const saveRoom=async()=>{
                if(following && !sourceEvents.length)return;
                const lastSaved=await savedChatStamp;
                const local=lastSaved && await sha256Hex(JSON.stringify([target,ctx.chatMetadata,ctx.chat]));
                if(lastSaved && lastSaved===local)return;
                if(lastSaved && lastSaved===openingStamp && !target.group && !sourceEvents.length && boundary.rawInput && boundary.input?.trim()){
                    const swipes=[];
                    for(let i=0;i<ctx.chat.length && swipes.length<=4096;i++){
                        const row=ctx.chat[i];
                        if(!row.is_user && row.swipe_id===0 && row.swipes?.length===1)swipes.push(i);
                    }
                    const note=Object.fromEntries(Object.entries(ctx.chatMetadata||{}).filter(([key])=>
                        ['note_prompt','note_interval','note_position','note_depth','note_role'].includes(key)));
                    if(swipes.length<=4096 && JSON.stringify(note).length<=32768){
                        openDefaults={base:lastSaved,target:local,note,swipes};return;
                    }
                }
                await ctx.saveChat?.();
            };
            // Snapshot capture reads the current page. It does not depend on the
            // server save response, so media/import preparation can overlap saves.
            // Still await EVERY operation before failing or accepting a job.
            preparation.stage='saves_and_snapshot';
            const prepared=await Promise.allSettled([
                measured('chat_save',saveRoom),
                measured('settings_save',async()=>{if(frontend?.saveSettings && settingsStamp()!==savedSettingsStamp)await frontend.saveSettings();}),
                measured('snapshot',()=>captureServerSnapshot(ctx,{input:action?document.getElementById('send_textarea')?.value||'':kind==='normal'?input:'',generationOptions,...boundary})),
            ]);
            const failure=prepared.find(item=>item.status==='rejected');
            if(failure)throw failure.reason;
            const snapshot=prepared[2].value;
            if(JSON.stringify(room(context()))!==JSON.stringify(target))throw new Error('TURN_ROOM_CHANGED');
            snapshot.executionState=executionState();
            jobId=sha256Fallback(JSON.stringify([target,source,kind,sourceEvents,action||null,snapshot.input,snapshot.pendingAttachments,action?crypto.randomUUID():'']));
            if(previous?.source===source && ['failed','stale','cancelled','interrupted'].includes(previous.phase))jobId=sha256Fallback(jobId+previous.jobId);
            const payload={...target,kind,action,sourceEvents,source,jobId,snapshot,previousJobId:previous?.jobId ?? null};
            let state;
            preparation.stage='accept';
            try{state=await measured('accept',()=>post('submit',{...payload,openDefaults}));}
            catch(error){
                if(!openDefaults || error.message!=='TURN_CHAT_SAVE_REQUIRED')throw error;
                if(JSON.stringify(room(context()))!==roomKey || await sha256Hex(JSON.stringify([target,ctx.chatMetadata,ctx.chat]))!==openDefaults.target)throw new Error('TURN_SOURCE_CHANGED');
                await ctx.saveChat?.();
                if(JSON.stringify(room(context()))!==roomKey)throw new Error('TURN_ROOM_CHANGED');
                state=await post('submit',payload);
            }
            preparation.stage='accepted';preparation.durationMs=Math.round(performance.now()-started);
            openingStamp=undefined;
            const delivered=action?.name==='scene.sourceMutation'?action.args.events:sourceEvents;
            if(delivered.length){
                const sent=new Set(delivered),pending=(roomMutations.get(roomKey)||[]).filter(event=>!sent.has(event));
                if(pending.length)roomMutations.set(roomKey,pending);
                else roomMutations.delete(roomKey);
            }
            const judging=action?.name==='scene.judge';
            showStop(target,state.jobId,judging);if(!judging)lock(true);accepted(kind);
            if(!action && boundary.rawInput && snapshot.input)preview.show({text:snapshot.input,name:ctx.name1,user:true});
            const finished=action?new Promise(resolve=>{finishAction=resolve;}):null;
            void follow(target,state.jobId);
            if(!action)return {accepted:true};
            busy=false;
            const result=await finished;
            if(!result)return {accepted:true};
            if(result.phase==='completed')return result.result;
            throw new Error(result.error||result.phase);
        } catch (error) {
            notice('서버 전송을 확인하지 못했어요 · '+error.message);
            if(jobId)void follow(target,jobId,true);else lock(false);
            if(action)throw error;
        } finally {if(preparation.stage!=='accepted'){preparation.durationMs=Math.round(performance.now()-started);preparation.failedStage=preparation.stage;preparation.stage='failed';}busy=false;resumeMutations();}
        return {accepted:false};
    }
    async function check(){
        try{
            const caps=await post('capabilities',{warmTimezone:Intl.DateTimeFormat().resolvedOptions().timeZone});available=caps.available===true&&caps.protocol===1&&caps.engine==='node'&&caps.compactSnapshot===2&&caps.pluginVersion===HUB_VERSION;
            if(!available)unavailableReason=caps.reason==='TURN_NODE_22_REQUIRED'?'서버의 Node.js 22 이상이 필요해요.':
                caps.reason==='TURN_SERVER_DEPENDENCIES_UNAVAILABLE'?'실리태번 실행 폴더와 서버 의존성을 확인해 주세요.':
                `화면 확장 ${HUB_VERSION} · 서버 플러그인 ${caps.pluginVersion||'버전 확인 불가'}. 씬로그 서버 플러그인을 최신 버전으로 업데이트하고 실리태번을 재시작해 주세요.`;
        }catch{available=false;unavailableReason='씬로그 서버 플러그인의 활성화·업데이트와 서버 연결을 확인해 주세요.';}
        return available;
    }
    async function verify(){
        try{
            const result=await post('check',{});
            const versionMatch=result.pluginVersion===HUB_VERSION;
            const ready=result.available===true&&result.protocol===1&&result.engine==='node'&&result.compactSnapshot===2&&versionMatch&&
                result.checks?.runtime===true&&result.checks?.storage===true;
            available=ready;
            lastCheck={...result,available:ready,extensionVersion:HUB_VERSION,
                ...(!versionMatch?{reason:'TURN_PLUGIN_VERSION_MISMATCH'}:{})};
            if(ready&&!inputBound){
                try{await init();if(!available)lastCheck={...lastCheck,available:false,reason:'TURN_INPUT_BINDING_FAILED'};}
                catch{lastCheck={...lastCheck,available:false,reason:'TURN_INPUT_BINDING_FAILED'};}
            }
        }catch(error){
            let caps;try{caps=await post('capabilities',{});}catch{}
            lastCheck={available:false,extensionVersion:HUB_VERSION,pluginVersion:caps?.pluginVersion,
                checkedAt:new Date().toISOString(),reason:error.httpStatus===404?'TURN_CHECK_NOT_SUPPORTED':'TURN_CHECK_FAILED',
                checks:{server:Boolean(error.httpStatus),runtime:false,storage:false}};
        }
        return lastCheck;
    }
    function sourceChanged(name,index) {
        if(!available||!enabled()||!Number.isInteger(Number(index)))return;
        if(watching?.judging)void post('cancel',watching).catch(error=>notice(error.message));
        else if(frontend?.is_send_press)return;
        const key=JSON.stringify(room(context()));
        if(!roomMutations.has(key))roomMutations.set(key,[]);
        roomMutations.get(key).push({name,index:Number(index)});clearTimeout(mutationTimer);waitingMutation=undefined;
        const run=async()=>{
            if(key!==JSON.stringify(room(context())))return;
            if(busy||watching){waitingMutation=run;return;}
            const events=[...(roomMutations.get(key)||[])];
            if(events.length)await submit(context(),'action',{name:'scene.sourceMutation',args:{events}}).catch(()=>{});
        };
        mutationTimer=setTimeout(run,mutationDelayMs);
    }
    async function diagnostics(){
        if(!available||!context().chatId)return lastPreparation||lastCheck?{...(lastPreparation?{preparation:lastPreparation}:{}),...(lastRequestFailure?{requestFailure:lastRequestFailure}:{}),...(lastCheck?{health:lastCheck}:{})}:null;
        let state;try{state=await post('status',room(context()));}catch{return {engine:'node',requestFailure:lastRequestFailure,preparation:lastPreparation};}
        return state?{engine:'node',jobId:state.report?.findLast(r=>r.kind==='turn-failure')?.jobId||(/^[a-f0-9]{64}$/.test(state.jobId)?state.jobId:undefined),phase:state.phase,failedPhase:state.failedPhase,saved:state.saved,error:state.error,timings:state.timings,
            preparation:lastPreparation,requestFailure:lastRequestFailure,report:(state.report||[]).filter(report=>['failure','diagnostics','turn-failure','turn-timing'].includes(report.kind)),...(lastCheck?{health:lastCheck}:{})}:lastPreparation||lastCheck?{...(lastPreparation?{preparation:lastPreparation}:{}),...(lastRequestFailure?{requestFailure:lastRequestFailure}:{}),...(lastCheck?{health:lastCheck}:{})}:null;
    }
    return {init,check,verify,handles,handoff,diagnostics,sourceChanged,action:(name,args)=>submit(context(),'action',{name,args}),get enabled(){return available&&enabled();},
        observeStart(_type,options={},dry=false){if(dry)return;input=document.getElementById('send_textarea')?.value||'';
            const {signal,...rest}=options;generationOptions=rest;}};
}
