import {collectionText} from './collection-source.js';
import {shortSignature} from './retention.js';
export const RECHECK_LIMIT=3;
export const PENDING_LIMIT=32;
const sourceBudget=3000;
const key=entry=>JSON.stringify([entry.sourceChatId,entry.sourceId,entry.sourceSignature,entry.text]);
export function pendingEvidenceKey(entry,chat){
    const normalize=text=>String(text||'').replace(/[“”„]/g,'"').replace(/[‘’]/g,"'").replace(/\s+/g,' ').trim();
    return shortSignature(JSON.stringify([normalize(entry.text),normalize(collectionText(chat[entry.sourceId]?.mes))]));
}
export function pendingReviewReceipts(previous,entries,completed,chat){
    const ids=new Set(completed.map(row=>row.id));
    return [...new Set([...previous,...entries.filter(row=>ids.has(row.id)).map(row=>pendingEvidenceKey(row,chat))])].slice(-64);
}
export function pendingRechecks(entries,chat,room,signature,{manual=false,excludedRanges=[],excludedReplies=[]}={}) {
    let size=0;
    const chosen=[];
    for(const entry of entries||[]){
        if(chosen.length>=RECHECK_LIMIT)break;
        if(entry.sourceChatId!==room||entry.savedId||(!manual&&entry.attempted))continue;
        const message=chat[entry.sourceId];
        if(!message||message.is_hidden||message.hidden||message.is_system||signature(message)!==entry.sourceSignature
            ||excludedReplies.some(row=>row.id===entry.sourceId&&row.signature===entry.sourceSignature))continue;
        const text=collectionText(message.mes,excludedRanges);
        if(!text||text.length>1800||size+text.length>sourceBudget)continue;
        size+=text.length;
        chosen.push({entryId:entry.id,text:entry.text,kind:entry.kind,source:{id:entry.sourceId,text,signature:entry.sourceSignature}});
    }
    return chosen;
}
export function mergePending(existing,incoming,completed,chat,room,signature,receipts=[],facts=[]){
    const established=new Set(facts.filter(fact=>fact.active&&!fact.archived&&!fact.supersededBy).map(fact=>fact.text));
    const byKey=new Map();
    for(const entry of [...existing,...incoming]){
        if(entry.sourceChatId!==room||signature(chat[entry.sourceId])!==entry.sourceSignature||established.has(entry.text))continue;
        const identity=key(entry),prior=byKey.get(identity);
        if(!prior)byKey.set(identity,{...structuredClone(entry),attempted:Boolean(entry.attempted||receipts.includes(pendingEvidenceKey(entry,chat)))});
    }
    const done=new Map(completed.map(row=>[row.id,row]));
    return [...byKey.values()].flatMap(entry=>{
        const result=done.get(entry.id);
        if(result?.accepted)return [];
        if(result)entry.attempted=true;
        return [entry];
    }).sort((a,b)=>Number(a.attempted)-Number(b.attempted)).slice(0,PENDING_LIMIT);
}
