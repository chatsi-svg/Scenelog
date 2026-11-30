import {collectionText} from './collection-source.js';
import {isVisibleChatMessage} from './core.js';
export const collectionInterval=value=>Number.isSafeInteger(Number(value))&&Number(value)>=10?Number(value):10;
const eligibility=new WeakMap();
function eligible(message){
    if(!isVisibleChatMessage(message))return false;
    const prior=eligibility.get(message);if(prior?.text===message.mes)return prior.value;
    const value=!/^\s*(?:\(OOC\s*:[\s\S]*\)|\[OOC\s*:[\s\S]*\])\s*$/i.test(message.mes)&&Boolean(collectionText(message.mes).trim());
    eligibility.set(message,{text:message.mes,value});return value;
}

// A response slot belongs to the preceding user input. Group replies/continue
// and replacement swipes do not create additional user/character exchanges.
export function exchangeCount(chat,start=0,end=chat.length){
    let pending=false,count=0;
    for(let i=Math.min(start,chat.length)-1;i>=0;i--){if(!eligible(chat[i]))continue;pending=Boolean(chat[i].is_user);break;}
    for(let i=start;i<Math.min(end,chat.length);i++){
        const message=chat[i];if(!eligible(message))continue;
        if(message.is_user)pending=true;
        else if(pending){count++;pending=false;}
    }
    return count;
}
export function confirmedEnd(chat){
    let end=chat.length;
    while(end>0&&(!eligible(chat[end-1])||chat[end-1].is_user))end--;
    return end;
}
export function latestExchangeStart(chat,end=confirmedEnd(chat)){
    for(let i=end-1;i>=0;i--)if(eligible(chat[i])&&chat[i].is_user)return i;
    return end;
}
export function resolutionTargets(facts){
    return (facts||[]).filter(f=>f.active&&!f.archived&&!f.supersededBy&&!f.pinned&&f.origin!=='manual'&&(
        f.resolvable===true||['temporary','state','commitment'].includes(f.kind)||
        (f.kind==='relationship'&&f.resolvable!==false)||Object.values(f.knowledge||{}).some(v=>v==='unknown'||v==='unverified')));
}
export function memoryWork({chat,auto,facts,interval,scene={},force=false,end=confirmedEnd(chat)}){
    const paused=scene.available&&scene.route==='paused';
    const ending=scene.available&&!paused&&auto.maintenanceV1?.scenePaused;
    const start=Math.max(auto.cursor,Math.min(chat.length,auto.cadenceCursor||0));
    const count=exchangeCount(chat,start,end);
    const collect=!paused&&(force||auto.offset>0||count>=collectionInterval(interval)||Boolean(ending));
    const reviewStart=Math.min(end,auto.maintenanceV1?.reviewCursor??latestExchangeStart(chat,end));
    const targets=resolutionTargets(facts);
    return {mode:!paused&&auto.maintenanceV1?.recheck?'recheck':collect?'collect':reviewStart<end&&targets.length?'review':'none',paused,ending,count,end,reviewStart,targets};
}
