import {sha256Fallback} from '../shared/security.js';
import {captureServerSnapshot} from './server-snapshot.js';
import {bindServerInput} from './server-input.js';

const base = '/api/plugins/scene-reader-jev/turn/';
const project = chat => chat.map(m => [m.name,m.is_user,m.is_system,m.send_date,m.swipe_id,m.mes,m.is_hidden,m.extra?.isHidden,m.extra?.sceneLogTurnId]);
export const turnSource = chat => sha256Fallback(JSON.stringify(project(chat)));

export function createServerTurns({context,enabled,notice,flush=async()=>{},refresh=async()=>{},progress=()=>{},executionState=()=>({}),accepted=()=>{}}) {
    let available = false, active = '', timer, busy = false, watching;
    let input='',generationOptions={},groupDelegated=false,frontend,progressKey='';
    let mutationTimer,mutationRoom='',mutations=[];
    let macroSeed,savedSettingsStamp;
    function settingsStamp() {
        const ctx=context();
        const extensions=ctx.extensionSettings;
        return sha256Fallback(JSON.stringify([
            ctx.powerUserSettings,ctx.chatCompletionSettings,ctx.textCompletionSettings,
            ctx.accountStorage.getState(),extensions.sceneReader,extensions.hundredlog,extensions.memorybean,
            extensions['knowledge-vault'],extensions.variables,extensions.note,extensions.cfg,
            extensions.regex,extensions.disabledExtensions,extensions.connectionManager,
        ]));
    }
    function lock(value){if(!frontend)return;frontend.setSendButtonState(value);value?frontend.deactivateSendButtons():frontend.activateSendButtons();}
    const room = ctx => ({avatar:ctx.groupId ? '' : ctx.characters[ctx.characterId]?.avatar || '',
        group:String(ctx.groupId || ''), chat:String(ctx.chatId || '')});
    async function post(route,body) {
        const response = await fetch(base+route,{method:'POST',headers:context().getRequestHeaders(),body:JSON.stringify(body)});
        if (!response.ok) {
            const failure=await response.json().catch(()=>({}));
            const labels={configuration:'설정',media:'미디어'};
            const sizes=failure.exceeded?.map(key=>labels[key]+' '+failure.sizes[key].toLocaleString()+'자');
            throw new Error((failure.error || '서버 작업 조회 실패')+(sizes?.length?' · '+sizes.join(', '):''));
        }
        return response.json();
    }
    function showStop(target,jobId) {
        watching=target?{...target,jobId}:null;
        const button=document.getElementById('sr-turn-stop');
        if(button)button.hidden=!watching;
    }
    async function follow(target, jobId, restoring=false) {
        clearTimeout(timer);
        const token = JSON.stringify(target);
        const observer=Symbol();
        active=observer;
        const poll = async () => {
            if (active !== observer || JSON.stringify(room(context())) !== token) return;
            try {
                const state = await post('status',target);
                if (active !== observer || JSON.stringify(room(context())) !== token) return;
                if (!state || (jobId && state.jobId !== jobId)) {active='';showStop(null);lock(false);return;}
                const nextProgress=JSON.stringify([state.jobId,state.phase,state.report?.at(-1)]);
                if(progressKey!==nextProgress){progressKey=nextProgress;progress(state);}
                if (['completed','failed','stale','cancelled','interrupted'].includes(state.phase)) {
                    active='';showStop(null);lock(false);
                    if (!restoring || turnSource(context().chat) === state.source) {
                        if (state.saved || state.inputSaved || state.phase === 'completed') {await refresh(state);await context().reloadCurrentChat();}
                        notice(state.phase === 'completed' ? '서버 답변과 후처리를 완료했어요.' : '서버 작업을 마치지 못했어요 · '+(state.error || state.phase));
                    }
                    return;
                }
                showStop(target,state.jobId);lock(true);
                restoring=false;
            } catch { /* The server owns the accepted turn while the client reconnects. */ }
            if (active === observer) timer=setTimeout(poll,1500);
        };
        await poll();
    }
    async function init() {
        await check();
        const indicator=document.getElementById('sr-turn-execution-status');
        if(indicator)indicator.textContent=available?'서버 실행 준비됨 · 전송 접수 후 화면을 닫을 수 있어요.':'서버 실행 준비 안 됨 · 플러그인 업데이트와 Node.js 22 이상을 확인해 주세요.';
        if (!available) return;
        const ctx=context();
        if(ctx.eventTypes.GROUP_WRAPPER_FINISHED)ctx.eventSource.on(ctx.eventTypes.GROUP_WRAPPER_FINISHED,()=>{groupDelegated=false;});
        const restore=()=>{clearTimeout(timer);active='';showStop(null);lock(false);const target=room(context());if(target.chat)void follow(target,null,true);};
        ctx.eventSource.on(ctx.eventTypes.CHAT_CHANGED,restore);
        document.getElementById('sr-turn-stop')?.addEventListener('click',()=>{
            if(watching)void post('cancel',watching).catch(error=>notice(error.message));
        });
        const native=await import('/script.js');
        frontend=native;
        savedSettingsStamp=settingsStamp();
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
            watching:()=>Boolean(watching),lock,notice});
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
    }
    const handles = (type,data={},dry=false) => available && enabled() && !dry && !data.quiet_prompt &&
        (!type || ['normal','regenerate','swipe','continue'].includes(type)) && Boolean(context().chatId);
    async function handoff(type,abort) {
        const ctx=context();
        if (!handles(type) || !ctx.chat.length) return false;
        abort(true);
        if(ctx.groupId && groupDelegated)return true;
        if(ctx.groupId)groupDelegated=true;
        // ST has already removed the regenerated reply at its interceptor boundary.
        // The server app retains the generation type while the file commit appends.
        return submit(ctx,type==='swipe'||type==='continue'?type:'normal',undefined,{macroSeed,preparedKind:type||'normal'});
    }
    async function submit(ctx,kind,action,boundary={}) {
        if (busy) {if(action)throw new Error('서버 전송을 준비 중이에요.');return {accepted:false};}
        busy=true;
        if(kind!=='action'){clearTimeout(mutationTimer);mutations=[];}
        const target=room(ctx), source=turnSource(ctx.chat);
        // The saved user message (including its date and room) identifies a normal send across tabs.
        let jobId;
        try {
            await flush();
            await ctx.saveChat?.();
            if (frontend?.saveSettings && settingsStamp()!==savedSettingsStamp) await frontend.saveSettings();
            if(JSON.stringify(room(context()))!==JSON.stringify(target))throw new Error('TURN_ROOM_CHANGED');
            const snapshot=await captureServerSnapshot(ctx,{input:action?document.getElementById('send_textarea')?.value||'':kind==='normal'?input:'',generationOptions,...boundary});
            snapshot.executionState=executionState();
            jobId=sha256Fallback(JSON.stringify([target,source,kind,action||null,snapshot.input,snapshot.pendingAttachments,action?crypto.randomUUID():'']));
            const previous=await post('status',target);
            if(previous?.source===source && ['failed','stale','cancelled','interrupted'].includes(previous.phase))jobId=sha256Fallback(jobId+previous.jobId);
            const state=await post('submit',{...target,kind,action,source,jobId,snapshot,previousJobId:previous?.jobId ?? null});
            notice(action?'서버가 작업을 접수했어요.':'서버가 전송을 접수했어요.');
            showStop(target,state.jobId);lock(true);accepted(kind);
            void follow(target,state.jobId);
            if(!action)return {accepted:true};
            if(action) {
                busy=false;
                while(JSON.stringify(room(context()))===JSON.stringify(target)) {
                    const result=await post('status',target);
                    if(result?.jobId!==state.jobId)throw new Error('서버 작업이 변경됐어요.');
                    if(result.phase==='completed')return result.result;
                    if(['failed','stale','cancelled','interrupted'].includes(result.phase))throw new Error(result.error||result.phase);
                    await new Promise(resolve=>setTimeout(resolve,1000));
                }
                return {accepted:true};
            }
        } catch (error) {
            notice('서버 전송을 확인하지 못했어요 · '+error.message);
            if(jobId)void follow(target,jobId,true);else lock(false);
            if(action)throw error;
        } finally {busy=false;}
        return {accepted:false};
    }
    async function check(){try{const caps=await post('capabilities',{});available=caps.available===true&&caps.protocol===1&&caps.engine==='node'&&caps.compactSnapshot===2;}catch{available=false;}return available;}
    function sourceChanged(name,index) {
        if(!available||!enabled()||frontend?.is_send_press||!Number.isInteger(Number(index)))return;
        const key=JSON.stringify(room(context()));
        if(mutationRoom!==key){mutations=[];mutationRoom=key;}
        mutations.push({name,index:Number(index)});clearTimeout(mutationTimer);
        const run=async()=>{
            if(key!==JSON.stringify(room(context())))return;
            if(busy||watching){mutationTimer=setTimeout(run,900);return;}
            const events=mutations.splice(0);
            if(events.length)await submit(context(),'action',{name:'scene.sourceMutation',args:{events}}).catch(()=>{});
        };
        mutationTimer=setTimeout(run,900);
    }
    async function diagnostics(){
        if(!available||!context().chatId)return null;
        const state=await post('status',room(context()));
        return state?{engine:'node',phase:state.phase,saved:state.saved,error:state.error,
            report:(state.report||[]).filter(report=>['failure','diagnostics'].includes(report.kind))}:null;
    }
    return {init,check,handles,handoff,diagnostics,sourceChanged,action:(name,args)=>submit(context(),'action',{name,args}),get enabled(){return available&&enabled();},
        observeStart(_type,options={},dry=false){if(dry)return;input=document.getElementById('send_textarea')?.value||'';
            const {signal,...rest}=options;generationOptions=rest;}};
}
