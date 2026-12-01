import {backlogTurnEnabled,setBacklogEnabled} from './bundled-backlog.js';
const usageButtons=document=>['sr-extension-enabled','sr-master-enabled'].map(id=>document.getElementById(id)).filter(Boolean);

export function renderUsageToggle(document,sceneEnabled) {
    const backlogEnabled=backlogTurnEnabled();
    for(const button of usageButtons(document)){
    // Existing partial configurations remain switchable off with one click.
    button.checked=Boolean(sceneEnabled||backlogEnabled);
    button.indeterminate=false;
    }
}

export function bindUsageToggle(deps) {
    const buttons=usageButtons(deps.document);
    if(!buttons.length)return;
    deps.document.addEventListener('scenelog-backlog-toggle',()=>renderUsageToggle(deps.document,deps.settings.enabled));
    for(const button of buttons){
    button.addEventListener('change',()=>{
        const enabled=button.checked;
        buttons.forEach(item=>item.disabled=true);
        // Apply the existing flags before waiting for storage; off means off now.
        const sceneSave=deps.saveGlobal('enabled',enabled);
        if(!enabled)deps.invalidateReasonerJobs();
        const backlogSave=setBacklogEnabled(enabled);
        const cleanup=!enabled?deps.clearInjection():Promise.resolve();
        deps.runUiTask((async()=>{
            try {
                const results=await Promise.allSettled([sceneSave,backlogSave,cleanup]);
                const failure=results.find(item=>item.status==='rejected');
                if(failure){
                    if(!enabled)deps.settings.enabled=false;
                    throw failure.reason;
                }
                deps.updateStatus(enabled?'씬로그 켜짐 · 다음 생성부터 실행':'씬로그 꺼짐 · 판독·검색·수집·주입 중단');
            } finally {
                buttons.forEach(item=>item.disabled=false);
                deps.setFormValues();
            }
        })(),'씬로그 사용 설정을 저장하지 못했습니다.');
    });
    }
}
