import {compilerRequest,createRecordBank} from './records.js';
import {archiveRecordVersion} from './versions.js';

// Shared model-and-save operation. The UI supplies editor validation separately.
export async function compileStoredCharacter(deps,{kind,id,expectedHash,validate=()=>{}}) {
    if(!['character','npc','persona'].includes(kind))throw new Error('인물 종류를 확인해 주세요.');
    const entries=()=>kind==='persona'?[deps.characterStore.persona].filter(Boolean):deps.characterStore[kind==='npc'?'npcs':'characters'];
    const original=entries().find(entry=>entry.id===id);
    if(!original || (expectedHash && deps.stableFingerprint(original)!==expectedHash))throw new deps.StaleRunError();
    if(!original.source?.trim() && !original.selectedLore?.length)throw new Error('판독할 원문이 없습니다.');
    if(!deps.settings.reasonerProfileId)throw new Error('설정에서 시트 분석용 연결 프로필을 선택하세요.');
    const chatKey=deps.stateChatKey(),hash=deps.stableFingerprint(original),job=deps.jobs.begin(`sheet:${kind}:${id}`);
    const assert=()=>{job.assert();validate();if(deps.stableFingerprint(entries().find(entry=>entry.id===id))!==hash)throw new deps.StaleRunError();};
    let stage='model',saved=false,applied=false;
    try {
        await deps.loadReasonerProfiles();assert();
        const request=compilerRequest(original);
        const extraction=await deps.requestWithConnectionProfile(deps.connectionRequestService,deps.settings.reasonerProfileId,
            request.prompt,{task:'Compile the supplied sources using the system contract.'},{maxTokens:12000});
        assert();stage='validate';
        const analysisId=`${Date.now().toString(36)}${Math.random().toString(36).slice(2,7)}`;
        const recordBank=createRecordBank(extraction.result,original,analysisId);
        const sourceHash=await deps.sha256Hex(original.source);assert();
        const entry={...original,recordBank,coreEnglish:'',sourceHash,updatedAt:new Date().toISOString()};
        if(entry.profile){entry.legacyProfile=entry.profile;delete entry.profile;}
        const next=deps.normalizeCharacterStore(deps.characterStore);
        if(kind==='persona')next.persona=entry;
        else {const key=kind==='npc'?'npcs':'characters';const index=next[key].findIndex(item=>item.id===id);
            if(index>=0)next[key][index]=entry;else next[key].push(entry);}
        archiveRecordVersion(next,entry,entry.name);
        stage='save';await deps.saveCharacterStore(chatKey,next);saved=true;
        stage='apply';job.assert();deps.characterStore=next;applied=true;job.finish();
        deps.invalidatePreparedJudgment();await deps.persistChat(chatKey,deps.record(true));await deps.clearInjection({chatKey});
        return {id:entry.id,kind,recordCount:recordBank.records.length};
    }catch(error){error.compileState={stage,saved,applied};throw error;}
    finally{job.finish();}
}
