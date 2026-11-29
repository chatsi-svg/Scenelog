import {sha256Fallback} from '../shared/security.js';

const base = '/api/plugins/scene-reader-jev/turn/';
const remote = () => globalThis.__sceneLogWorker === true;
const project = chat => chat.map(m => [m.name,m.is_user,m.is_system,m.send_date,m.swipe_id,m.mes,m.is_hidden,m.extra?.isHidden,m.extra?.sceneLogTurnId]);
export const turnSource = chat => sha256Fallback(JSON.stringify(project(chat)));

export function createServerTurns({context,enabled,notice}) {
    let available = false, active = '', timer, busy = false, watching;
    const room = ctx => ({avatar:ctx.groupId ? '' : ctx.characters[ctx.characterId]?.avatar || '',
        group:String(ctx.groupId || ''), chat:String(ctx.chatId || '')});
    async function post(route,body) {
        const response = await fetch(base+route,{method:'POST',headers:context().getRequestHeaders(),body:JSON.stringify(body)});
        if (!response.ok) throw new Error((await response.json().catch(()=>({}))).error || '서버 작업 조회 실패');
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
                if (!state || (jobId && state.jobId !== jobId)) {active='';showStop(null);return;}
                if (['completed','failed','stale','cancelled','interrupted'].includes(state.phase)) {
                    active='';showStop(null);
                    if (!restoring || turnSource(context().chat) === state.source) {
                        if (state.saved || state.phase === 'completed') await context().reloadCurrentChat();
                        notice(state.phase === 'completed' ? '서버 답변과 후처리를 완료했어요.' : '서버 작업을 마치지 못했어요 · '+(state.error || state.phase));
                    }
                    return;
                }
                showStop(target,state.jobId);
                restoring=false;
            } catch { /* The server owns the accepted turn while the client reconnects. */ }
            if (active === observer) timer=setTimeout(poll,1500);
        };
        await poll();
    }
    async function init() {
        if(remote()) return;
        try {available=(await post('capabilities',{})).available===true;} catch {available=false;}
        const indicator=document.getElementById('sr-turn-execution-status');
        if(indicator)indicator.textContent=available?'서버 실행 준비됨 · 전송 접수 후 화면을 닫을 수 있어요.':'현재 화면에서 실행 중 · 서버 실행은 플러그인의 install-worker.cjs로 준비하세요.';
        if (!available) return;
        const ctx=context();
        const restore=()=>{clearTimeout(timer);active='';showStop(null);const target=room(context());if(target.chat)void follow(target,null,true);};
        ctx.eventSource.on(ctx.eventTypes.CHAT_CHANGED,restore);
        document.getElementById('sr-turn-stop')?.addEventListener('click',()=>{
            if(watching)void post('cancel',watching).catch(error=>notice(error.message));
        });
        restore();
        const native=await import('/script.js');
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
    const handles = (type,data={},dry=false) => available && !remote() && enabled() && !dry && !data.quiet_prompt &&
        !data.automatic_trigger && (!type || type==='normal') && Boolean(context().chatId);
    async function handoff(type,abort) {
        const ctx=context();
        if (!handles(type) || !ctx.chat.at(-1)?.is_user) return false;
        abort(true);
        return submit(ctx,'normal');
    }
    async function submit(ctx,kind) {
        if (busy) return true;
        busy=true;
        const target=room(ctx), source=turnSource(ctx.chat);
        // The saved user message (including its date and room) identifies a normal send across tabs.
        let jobId=sha256Fallback(JSON.stringify([target,source,kind]));
        try {
            const previous=await post('status',target);
            if(previous?.source===source && ['failed','stale','cancelled'].includes(previous.phase))jobId=sha256Fallback(jobId+previous.jobId);
            const state=await post('submit',{...target,kind,source,jobId,previousJobId:previous?.jobId ?? null});
            notice('서버가 전송을 접수했어요.');
            void follow(target,state.jobId);
        } catch (error) {
            notice('서버 전송을 확인하지 못했어요 · '+error.message);
            void follow(target,jobId,true);
        } finally {busy=false;}
        return true;
    }
    return {init,handles,handoff};
}
