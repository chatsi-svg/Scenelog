import {isMessageHidden} from './visibility.js';
import {StaleRunError} from '../lifecycle/jobs.js';

const supported = new Set(['normal','swipe','regenerate','regen','retry','continue']);
const kind = value => String(value || 'normal');

// A request-local read view. Never replace ST's chat or write temporary messages
// to it. Original indices keep hidden/OOC-output exclusions attached to sources.
export function projectRequestChat(request, original, excluded = []) {
    const sourceIndices = new WeakMap();
    const used = new Set(), omitted = new Set(excluded), byText = new Map(), byDate = new Map(), byObject = new Map();
    // ST's interceptor index is relative to coreChat, after system messages were
    // filtered. It is not an index into the persisted chat array.
    const nativeIndices=original.flatMap((message,index)=>!message?.is_system || Array.isArray(message?.extra?.tool_invocations)?[index]:[]);
    const roleKey = message => message?.is_user ? 'U:' : 'C:';
    original.forEach((message,index)=>{
        const key=roleKey(message)+String(message?.mes || '');
        if(!byText.has(key))byText.set(key,[]);
        byText.get(key).push(index);
        if(message?.send_date)byDate.set(roleKey(message)+message.send_date,index);
        byObject.set(message,index);
    });
    const sameRole = (a,b) => Boolean(a?.is_user) === Boolean(b?.is_user);
    const chat = request.map(message => {
        let index=byObject.get(message) ?? -1;
        if(index < 0 && message?.send_date)index=byDate.get(roleKey(message)+message.send_date) ?? -1;
        if(index < 0)index=(byText.get(roleKey(message)+String(message?.mes || ''))||[]).find(i=>!used.has(i)) ?? -1;
        const nativeIndex=Number.isInteger(message?.index)?nativeIndices[message.index]:undefined;
        if(index < 0 && nativeIndex!==undefined && !used.has(nativeIndex) && sameRole(message,original[nativeIndex]))index=nativeIndex;
        if(index < 0)index=original.findIndex((source,i)=>!used.has(i) && sameRole(message,source)
            && String(source?.mes || '') && String(message?.mes || '').startsWith(String(source.mes)+'\n\n'));
        if(index >= 0)used.add(index);
        const hidden = isMessageHidden(message) || (index >= 0 && isMessageHidden(original[index]));
        const source=original[index];
        const projected=source && source.mes===message.mes && source.name===message.name
            && Boolean(source.extra?.ooc_chat)===Boolean(message.extra?.ooc_chat) && hidden===isMessageHidden(source)
            ? source : {...message,extra:{...message?.extra},...(hidden?{is_hidden:true}:{})};
        sourceIndices.set(projected,index);
        return {message:projected,excluded:index >= 0 && omitted.has(index)};
    });
    return {chat:chat.map(row=>row.message),excluded:chat.flatMap((row,index)=>row.excluded?[index]:[]),sourceIndex:message=>sourceIndices.get(message) ?? -1};
}

export function createRequestInput({getContext,getIdentity,getExcluded=()=>[]}) {
    let active = null, deferred = null;
    function clear() { active = null; deferred = null; }
    function defer(type,data={},dryRun=false) {
        clear();
        if(!dryRun && supported.has(kind(type)))
            deferred = {type:kind(type),identity:getIdentity(),data:{...data}};
    }
    function generationData(type) {
        return deferred?.identity === getIdentity() && deferred.type === kind(type) ? deferred.data : {};
    }
    function read() {
        if(!active)return null;
        const original = getContext().chat || [];
        if(active.identity !== getIdentity() || original.length !== active.source.length
            || active.source.some((row,i)=>row.mes !== original[i]?.mes || row.hidden !== isMessageHidden(original[i])))
            throw new StaleRunError();
        return active.view;
    }
    async function use(chat,type,task) {
        if(!Array.isArray(chat) || !supported.has(kind(type)))return task();
        const original=getContext().chat || [];
        const scope={identity:getIdentity(),source:original.map(message=>({mes:message?.mes,hidden:isMessageHidden(message)})),
            view:projectRequestChat(chat,original,getExcluded())};
        active=scope;
        try { return await task(); }
        finally { if(active === scope)active=null; }
    }
    return {clear,defer,generationData,read,use};
}
