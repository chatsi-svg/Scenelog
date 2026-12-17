import { currentRecords, recordBankIsCurrent } from '../character/records.js';
import {bankIdentity} from './bank-identity.js';
import {bankPages} from '../storage/character-pages.js';
import {resolveEmbeddingWorld} from '../world/embedding-source.js';
import {worldEmbeddingBankId} from '../world/shared-library.js';

// Maintenance touches derived indexes only. Source records and judgments stay intact.
export function createEmbeddingMaintenance(deps) {
    let active = null;
    function banks(worldBankId) {
        const store = deps.characterStore;
        const entries = [...(store.characters || []), ...(store.npcs || []), ...(store.persona ? [store.persona] : [])];
        const result = entries.filter(recordBankIsCurrent).map(entry => ({
            kind:'character', entryId:entry.id, bankId:entry.recordBank?.pagedRecords?.bankId||bankIdentity('character',`${deps.stateChatKey()}:${entry.id}`,currentRecords(entry),Boolean(deps.shared?.())), items:currentRecords(entry),...(entry.recordBank?.pagedRecords?{pagedBank:entry.recordBank}:{}),
        }));
        const world = deps.selectedWorld();
        if (world?.advanced?.records?.length) result.push({kind:'world',bankId:worldBankId||bankIdentity('world',world.id,world.advanced.records,Boolean(deps.shared?.())),items:world.advanced.records});
        return result.filter(bank => bank.items.length||bank.pagedBank?.pagedRecords?.count);
    }
    const revision = worldBankId => JSON.stringify([deps.selectedWorld()?.id, deps.vectorRetrieval.config(), banks(worldBankId).map(bank=>bank.pagedBank ? {kind:bank.kind,bankId:bank.bankId,paged:bank.pagedBank.pagedRecords,analysisId:bank.pagedBank.analysisId} : bank)]);
    const isBusy = () => Boolean(active?.valid());
    async function rebuild({forceRebuild=false,entryIds=null,background=false} = {}) {
        if (active) throw new Error('임베딩 생성이 진행 중입니다. 완료 후 다시 시도하세요.');
        const started=Date.now(),selected=deps.selectedWorld(),selectedId=deps.selectedWorldId?.()??selected?.id;
        const configKey=JSON.stringify(deps.vectorRetrieval.config());
        if(!background)deps.invalidateReasonerJobs();
        const job = deps.jobs.begin('embedding-rebuild');
        active = job;
        let snapshot,worldBankId,targets=[],phase='preflight';
        let completed = 0, reusedCount = 0, generatedCount = 0;
        const diagnostic={worldSelected:Boolean(selected&&selected.id===selectedId),worldStub:Boolean(selected?.worldStub),worldLoadStatus:'not_requested',worldRecordCount:selected?.advanced?.records?.length||0,
            characterRecordCount:banks().filter(bank=>bank.kind==='character').reduce((sum,bank)=>sum+(bank.pagedBank?.pagedRecords?.count||bank.items.length),0),targetRecordCount:0};
        const validate = () => { job.assert(); if (deps.selectedWorld()?.id!==selectedId || JSON.stringify(deps.vectorRetrieval.config())!==configKey || snapshot && revision(worldBankId)!==snapshot) { job.controller.abort(); job.assert(); } };
        try {
            if(!entryIds){
                phase='world_load';
                if(selected?.id!==selectedId)throw Object.assign(new Error('선택한 세계관을 찾지 못했습니다. 세계관 목록을 다시 불러와 주세요.'),{code:'EMBEDDING_WORLD_SELECTION_MISSING'});
                const loaded=await resolveEmbeddingWorld(selected,{signal:job.controller.signal,load:deps.loadWorld});
                Object.assign(diagnostic,loaded);delete diagnostic.world;
                validate();
                const world=deps.selectedWorld();
                if(world?.worldStub)throw Object.assign(new Error('선택한 세계관 원본이 아직 준비되지 않았습니다. 다시 불러온 뒤 임베딩해 주세요.'),{code:'EMBEDDING_WORLD_SOURCE_UNAVAILABLE'});
                diagnostic.worldRecordCount=world?.advanced?.records?.length||0;
                if(diagnostic.worldRecordCount){
                    phase='world_index';
                    worldBankId=await (deps.worldBankId||worldEmbeddingBankId)(world,deps.vectorRetrieval.config(),Boolean(deps.shared?.()),{signal:job.controller.signal});
                    validate();
                }
            }
            phase='preflight';
            targets=structuredClone(banks(worldBankId).filter(bank=>!entryIds||entryIds.includes(bank.entryId)));
            diagnostic.characterRecordCount=targets.filter(bank=>bank.kind==='character').reduce((sum,bank)=>sum+(bank.pagedBank?.pagedRecords?.count||bank.items.length),0);
            diagnostic.targetRecordCount=targets.reduce((sum,bank)=>sum+(bank.pagedBank?.pagedRecords?.count||bank.items.length),0);
            if(diagnostic.characterRecordCount && deps.chatReadyKey!==deps.stateChatKey())throw Object.assign(new Error('현재 채팅의 인물 저장 정보를 먼저 불러와 주세요.'),{code:'EMBEDDING_ROOM_NOT_READY'});
            if(!targets.length)throw Object.assign(new Error('선택한 세계관과 현재 채팅에 임베딩할 기록이 없습니다.'),{code:'EMBEDDING_NO_TARGETS'});
            snapshot=revision(worldBankId);
            job.assert();
            deps.noteDiagnostic('embedding_rebuild',{module:'src/retrieval/maintenance.js',status:'started',phase,bankCount:targets.length,...diagnostic});
            phase='index_sync';
            if(!background)await deps.clearInjection({chatKey:job.identity,owns:job.owns});
            validate();
            deps.vectorRetrieval.clear();
            for (const bank of targets) {
                validate();
                const result = bank.pagedBank
                    ?await deps.vectorRetrieval.rebuildPaged({kind:bank.kind,bankId:bank.bankId,count:bank.pagedBank.pagedRecords.count,pages:bankPages(bank.pagedBank,{signal:job.controller.signal}),forceRebuild,signal:job.controller.signal,validate})
                    :await deps.vectorRetrieval.rebuild({...bank,forceRebuild,background,signal:job.controller.signal,validate});
                validate();
                if (result.status !== 'rebuilt') throw Object.assign(new Error(result.error || '임베딩을 완료하지 못했습니다.'),{code:result.code || 'EMBEDDING_REBUILD_FAILED'});
                completed++;
                reusedCount+=result.reusedCount || 0;
                generatedCount+=result.generatedCount || 0;
            }
            deps.noteDiagnostic('embedding_rebuild',{module:'src/retrieval/maintenance.js',status:'succeeded',durationMs:Date.now()-started,phase,...diagnostic,bankCount:completed,reusedCount,generatedCount,forceRebuild});
            return {bankCount:completed,recordCount:targets.reduce((sum,bank)=>sum+(bank.pagedBank?.pagedRecords?.count||bank.items.length),0),reusedCount,generatedCount};
        } catch(error) {
            deps.noteDiagnostic('embedding_rebuild',{module:'src/retrieval/maintenance.js',status:error.code==='EMBEDDING_NO_TARGETS'?'skipped':job.valid()?'failed':'cancelled',durationMs:Date.now()-started,phase,...diagnostic,worldLoadStatus:phase==='world_load'?'failed':diagnostic.worldLoadStatus,code:error.code||'EMBEDDING_REBUILD_FAILED',causeCode:error.causeCode||'',completedCount:completed,errorKind:error.code || error.name});
            throw error;
        } finally { job.finish(); if (active === job) active = null; }
    }
    async function prepareApplied(entryIds) {
        if(active||!entryIds?.length)return;
        try {
        const targets=banks().filter(bank=>entryIds.includes(bank.entryId));
        if(!targets.length)return;
        // Explicit file application may prepare one small batch in the background.
        // Large libraries are prepared when actually searched, not on startup.
        if(targets.some(bank=>bank.pagedBank)||targets.reduce((n,bank)=>n+bank.items.length,0)>20||JSON.stringify(targets.map(bank=>bank.items)).length>16000){
            deps.noteDiagnostic('retrieval_request',{module:'src/retrieval/maintenance.js',phase:'index_sync',status:'deferred',code:'EMBEDDING_PREPARE_ON_SEARCH'});
            return;
        }
        await rebuild({entryIds,background:true});
        } catch(error) {
            // This optional task must never turn a successful file save into a failure.
            deps.noteDiagnostic('retrieval_request',{module:'src/retrieval/maintenance.js',phase:'index_sync',status:error.name==='AbortError'?'cancelled':'failed',code:error.code||'EMBEDDING_REBUILD_FAILED'});
        }
    }
    // 현재 채팅방에서 보유 중인 세계관·인물 파일만 대상으로 실제 임베딩 완료 개수를 조회한다.
    async function inspectStatus({ signal } = {}) {
        const results = [];
        const selected = deps.selectedWorld();
        if (selected?.id) {
            try {
                await resolveEmbeddingWorld(selected, { signal, load: deps.loadWorld });
                const world = deps.selectedWorld();
                const worldRecords = world?.advanced?.records || [];
                if (worldRecords.length) {
                    const worldBankId = await (deps.worldBankId || worldEmbeddingBankId)(world, deps.vectorRetrieval.config(), Boolean(deps.shared?.()), { signal });
                    const counts = await deps.vectorRetrieval.countSaved({ kind: 'world', bankId: worldBankId, items: worldRecords, signal });
                    results.push({ kind: 'world', name: world.name || world.id, ...counts });
                }
            } catch (error) {
                results.push({ kind: 'world', name: selected.name || selected.id, totalCount: selected?.advanced?.records?.length || 0, savedCount: 0, complete: false, error: error?.message || '확인 실패' });
            }
        }
        const store = deps.characterStore || {};
        const entries = [
            ...(store.characters || []).map(entry => ({ entry, roleKind: 'character' })),
            ...(store.persona ? [{ entry: store.persona, roleKind: 'persona' }] : []),
            ...(store.npcs || []).map(entry => ({ entry, roleKind: 'npc' })),
        ];
        for (const { entry, roleKind } of entries) {
            if (!recordBankIsCurrent(entry)) continue;
            const items = currentRecords(entry);
            const pagedCount = entry.recordBank?.pagedRecords?.count || 0;
            const totalCount = pagedCount || items.length;
            if (!totalCount) continue;
            const bankId = entry.recordBank?.pagedRecords?.bankId || bankIdentity('character', `${deps.stateChatKey()}:${entry.id}`, items, Boolean(deps.shared?.()));
            try {
                const counts = await deps.vectorRetrieval.countSaved({ kind: 'character', bankId, items: pagedCount ? [] : items, count: pagedCount, signal });
                results.push({ kind: entry.kind || roleKind, name: entry.name || entry.id, ...counts });
            } catch (error) {
                results.push({ kind: entry.kind || roleKind, name: entry.name || entry.id, totalCount, savedCount: 0, complete: false, error: error?.message || '확인 실패' });
            }
        }
        return results;
    }
    return {rebuild,prepareApplied,inspectStatus,isBusy,cancel:()=>active?.controller.abort(new DOMException("Cancelled", "AbortError"))};
}
