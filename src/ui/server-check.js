import {notifySceneReaderToast} from './toasts.js';

const reasons={
    TURN_NODE_22_REQUIRED:'서버에 Node.js 22 이상이 필요해요.',
    TURN_SERVER_DEPENDENCIES_UNAVAILABLE:'실리태번 실행 폴더와 서버 의존성을 확인해 주세요.',
    TURN_WORKER_CHECK_FAILED:'서버 실행기를 시작하지 못했어요. 플러그인 업데이트와 실리태번 실행 환경을 확인해 주세요.',
    TURN_STORAGE_CHECK_FAILED:'서버 저장소를 읽고 쓰지 못했어요. 저장 폴더 권한과 남은 용량을 확인해 주세요.',
    TURN_CHECK_NOT_SUPPORTED:'서버 플러그인을 최신 버전으로 업데이트하고 실리태번을 재시작해 주세요.',
    TURN_INPUT_BINDING_FAILED:'화면의 서버 전송 연결을 초기화하지 못했어요. 새로고침해 주세요.',
    TURN_PLUGIN_VERSION_MISMATCH:'확장과 서버 플러그인의 버전이 맞지 않아요. 서버 플러그인을 업데이트하고 실리태번을 재시작해 주세요.',
};
export function serverCheckMessage(result) {
    const checks=result?.checks||{};
    const ok=result?.available===true&&typeof result.extensionVersion==='string'&&result.extensionVersion===result.pluginVersion&&
        checks.server===true&&checks.runtime===true&&checks.storage===true;
    const versions=`확장 ${result?.extensionVersion||'확인 불가'} · 서버 플러그인 ${result?.pluginVersion||'버전 확인 불가'}`;
    const detail=`${versions} / 서버 응답 ${checks.server?'정상':'확인 실패'} · 실행기 ${checks.runtime?'정상':'확인 안 됨'} · 저장소 ${checks.storage?'읽기·쓰기 정상':'확인 안 됨'}`;
    return {ok,message:ok?detail+' · 실제 모델·API 키 연결은 별도 확인이에요.':
        (reasons[result?.reason]||'서버 연결 확인에 실패했어요. 서버와 플러그인 상태를 확인해 주세요.')+' '+detail};
}
export function bindServerCheck({document,window,getServerExecution=()=>globalThis.SceneLogServerExecution,
    notify=(level,message)=>notifySceneReaderToast(window,level,message,'씬로그 서버 확인')}) {
    const button=document.getElementById('sr-server-check');if(!button)return;
    button.addEventListener('click',async()=>{
        if(button.disabled)return;
        const original=button.innerHTML;button.disabled=true;button.setAttribute('aria-busy','true');button.textContent='확인 중…';
        try{
            const service=getServerExecution();
            if(typeof service?.verify!=='function')throw new Error('확장을 새로고침한 뒤 다시 확인해 주세요.');
            const result=await service.verify(),status=serverCheckMessage(result);
            button.dataset.state=status.ok?'ready':'error';
            const at=result.checkedAt?new Date(result.checkedAt).toLocaleTimeString():new Date().toLocaleTimeString();
            button.title=`${at} 확인 · ${status.message}`;
            notify(status.ok?'success':'warning',status.message);
        }catch(error){button.dataset.state='error';button.title=error.message;notify('error',error.message);}
        finally{button.innerHTML=original;button.disabled=false;button.removeAttribute('aria-busy');}
    });
}
