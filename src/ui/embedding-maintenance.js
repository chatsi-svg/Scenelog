import { notifySceneReaderToast } from './toasts.js';

export function renderEmbeddingProgress(document,{kind,phase,totalCount,reusedCount,generatedCount,missingCount}) {
    if(phase!=='syncing')return;
    const node=document.getElementById('sr-embedding-progress');
    if(node)node.textContent=`${kind==='world'?'세계관':'인물'} · 전체 ${totalCount}개 · 기존 ${reusedCount}개 재사용 · ${Number.isInteger(missingCount)?`생성 필요 ${missingCount}`:`생성 ${generatedCount}`}개`;
}
export function renderRetrievalProgress({document,updateActivity},progress) {
    renderEmbeddingProgress(document,progress);
    const {kind,phase,count,error}=progress,label=kind==='world'?'세계관':'인물';
    const message=phase==='checking'?`${label} 검색 데이터 확인 중…`
        :phase==='indexing'?`${label} 누락·갱신 기록 ${count}개 벡터화 중…`
        :phase==='querying'?`${label} 관련 기록 검색 중…`
        :phase==='prepare_failed'?`${label} 필요한 임베딩 준비 실패 · 판독 중단 (${error})`
        :phase==='fallback'?`${label} 임베딩 검색 실패 · 글자 검색으로 진행 (${error})`:'';
    if(message)updateActivity(message);
}

function renderStatusList(document, items = [], errorText = '') {
    const box = document.getElementById('sr-embedding-status-list');
    if (!box) return;
    box.hidden = false;
    box.replaceChildren();
    if (errorText) {
        const p = document.createElement('p');
        p.className = 'sr-empty-small';
        p.textContent = errorText;
        box.append(p);
        return;
    }
    if (!items.length) {
        const p = document.createElement('p');
        p.className = 'sr-empty-small';
        p.textContent = '현재 채팅에 임베딩할 세계관이나 인물 기록이 없습니다.';
        box.append(p);
        return;
    }
    const kindLabels = { world: '세계관', character: '캐릭터', persona: '페르소나', npc: 'NPC' };
    for (const item of items) {
        const row = document.createElement('div');
        row.className = `sr-embedding-status-row${item.complete ? ' is-complete' : ''}`;
        const left = document.createElement('span');
        left.className = 'sr-embedding-status-name';
        const badge = document.createElement('small');
        badge.className = 'sr-embedding-status-kind';
        badge.textContent = kindLabels[item.kind] || '자료';
        const name = document.createElement('strong');
        name.textContent = item.name || '이름 없음';
        left.append(badge, name);
        const right = document.createElement('span');
        right.className = 'sr-embedding-status-count';
        right.textContent = item.error
            ? '확인 실패'
            : item.complete
                ? `완료 (${item.savedCount} / ${item.totalCount}개)`
                : item.savedCount > 0
                    ? `일부 (${item.savedCount} / ${item.totalCount}개)`
                    : `미완료 (0 / ${item.totalCount}개)`;
        row.append(left, right);
        box.append(row);
    }
}

export function bindEmbeddingMaintenance(deps) {
    const el=id=>deps.document.getElementById(id);
    const button=el('sr-embedding-rebuild'),full=el('sr-embedding-full-rebuild'),cancel=el('sr-embedding-cancel'),check=el('sr-embedding-status-check');
    const refreshStatus=async()=>{
        if(!deps.embeddingMaintenance?.inspectStatus)return;
        if(check){check.disabled=true;check.setAttribute('aria-busy','true');}
        try {
            const items=await deps.embeddingMaintenance.inspectStatus();
            renderStatusList(deps.document,items);
        } catch(error) {
            renderStatusList(deps.document,[],error?.message||'임베딩 현황을 확인하지 못했습니다.');
        } finally {
            if(check){check.disabled=false;check.removeAttribute('aria-busy');}
        }
    };
    const run=async forceRebuild=>{
        if(button?.disabled || full?.disabled)return;
        if(forceRebuild && !deps.window.confirm('현재 채팅의 인물·선택 세계관 임베딩을 전부 다시 계산합니다. 정상 기록도 처리하며 시간과 API 사용량이 늘어납니다. 진행할까요?'))return;
        for(const target of [button,full])if(target){target.disabled=true;target.setAttribute('aria-busy','true');}
        if(cancel)cancel.hidden=false;
        const label=button?.querySelector('span');
        if(label)label.textContent='임베딩\n확인 중…';
        try {
            const result=await deps.embeddingMaintenance.rebuild({forceRebuild});
            const message=`임베딩 확인 완료 · 기존 ${result.reusedCount}개 재사용 · 생성 ${result.generatedCount}개`;
            if(el('sr-embedding-progress'))el('sr-embedding-progress').textContent=message;
            if(deps.updateActivity)deps.updateActivity(message+' · 판독을 실행해 주세요.',{done:true});
            else notifySceneReaderToast(deps.window,'success',message+' · 판독을 실행해 주세요.','씬판독기');
            if(el('sr-embedding-status-list')?.hidden===false)await refreshStatus();
        } catch(error) {
            if(error?.code==='EMBEDDING_NO_TARGETS'){
                const message='임베딩할 인물·세계관 기록이 없습니다.';
                if(el('sr-embedding-progress'))el('sr-embedding-progress').textContent=message;
                if(deps.updateActivity)deps.updateActivity(message,{done:true});
                else notifySceneReaderToast(deps.window,'info',message,'씬판독기');
                return;
            }
            if(!['AbortError','StaleRunError'].includes(error?.name)){
                deps.updateActivity?.('임베딩 작업 실패 · 저장된 원본은 유지했습니다. 전체 진단 로그를 확인해 주세요.',{error:true});
                throw error;
            }
            if(el('sr-embedding-progress'))el('sr-embedding-progress').textContent='임베딩 작업 중단 · 재시도하면 완료된 기록을 재사용합니다.';
            if(deps.updateActivity)deps.updateActivity('임베딩 작업을 중단했습니다.',{done:true});
            else notifySceneReaderToast(deps.window,'info','임베딩 작업을 중단했습니다.','씬판독기');
        } finally {
            for(const target of [button,full])if(target){target.disabled=false;target.removeAttribute('aria-busy');}
            if(cancel)cancel.hidden=true;
            if(label)label.textContent='임베딩\n재시도';
        }
    };
    button?.addEventListener('click',()=>deps.runUiTask(run(false),'임베딩 재시도를 완료하지 못했습니다.'));
    full?.addEventListener('click',()=>deps.runUiTask(run(true),'전체 임베딩을 완료하지 못했습니다.'));
    cancel?.addEventListener('click',()=>deps.embeddingMaintenance.cancel());
    check?.addEventListener('click',()=>deps.runUiTask(refreshStatus(),'임베딩 현황을 확인하지 못했습니다.'));
}
