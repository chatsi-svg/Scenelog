import {backlogTurnEnabled,setBacklogEnabled} from './bundled-backlog.js';

export function renderUsageToggle(document,sceneEnabled) {
    const button=document.getElementById('sr-extension-enabled');
    if(!button)return;
    const backlogEnabled=backlogTurnEnabled();
    button.checked=Boolean(sceneEnabled&&backlogEnabled);
    button.indeterminate=Boolean(sceneEnabled)!==backlogEnabled;
}

export function bindUsageToggle(deps) {
    const button=deps.document.getElementById('sr-extension-enabled');
    if(!button)return;
    deps.document.addEventListener('scenelog-backlog-toggle',()=>renderUsageToggle(deps.document,deps.settings.enabled));
    button.addEventListener('change',()=>{
        const enabled=button.checked;
        button.disabled=true;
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
                button.disabled=false;
                deps.setFormValues();
            }
        })(),'씬로그 사용 설정을 저장하지 못했습니다.');
    });
}
