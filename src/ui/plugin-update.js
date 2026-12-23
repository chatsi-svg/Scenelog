import {HUB_VERSION} from '../version.js';

const BASE='/api/plugins/scene-reader-jev';
const wait=ms=>new Promise(resolve=>setTimeout(resolve,ms));
const HELP='https://github.com/chatsi-svg/Scenelog#%EC%84%9C%EB%B2%84-%ED%94%8C%EB%9F%AC%EA%B7%B8%EC%9D%B8';

export function bindPluginUpdate(deps){
    const button=deps.document.getElementById('sr-plugin-update-button');
    const panel=deps.document.getElementById('sr-plugin-update-progress');
    const extVersion=deps.document.getElementById('sr-extension-version');
    const pluginVersion=deps.document.getElementById('sr-plugin-version');
    if(extVersion)extVersion.textContent=`v${HUB_VERSION}`;
    if(!button||!panel)return;
    const show=(message,help=false)=>{
        panel.hidden=false;panel.replaceChildren();
        const line=deps.document.createElement('p');line.textContent=message;panel.append(line);
        if(help){const link=deps.document.createElement('a');link.href=HELP;link.target='_blank';link.rel='noopener noreferrer';link.textContent='최초 설치 방법 보기';panel.append(link);}
    };
    const request=async(route,method='GET')=>{
        const response=await deps.fetch(BASE+route,{method,headers:{...deps.getRequestHeaders(),Accept:'application/json',...(method==='POST'?{'Content-Type':'application/json'}:{})},...(method==='POST'?{body:'{}'}:{})});
        const data=await response.json().catch(()=>null);
        if(!response.ok)throw Object.assign(new Error('request'),{status:response.status,code:data?.code});
        return data;
    };
    const refreshVersions=async()=>{
        if(!pluginVersion)return;
        try{
            const health=await request('/health');
            const ver=String(health?.pluginVersion||health?.version||'').trim();
            pluginVersion.textContent=ver?`v${ver}`:'미확인';
        }catch{
            pluginVersion.textContent='미연결';
        }
    };
    void refreshVersions();
    deps.document.getElementById('sr-settings-button')?.addEventListener('click',()=>void refreshVersions());
    deps.document.getElementById('sr-settings-tab-shared')?.addEventListener('click',()=>void refreshVersions());
    button.addEventListener('click',async()=>{
        button.disabled=true;show('플러그인 업데이트를 시작합니다…');
        try{
            await request('/plugin-update/start','POST');
            for(let attempt=0;attempt<120&&panel.isConnected;attempt++){
                const state=await request('/plugin-update/status');
                const restartText = state.platform === 'win32'
                    ? '설치 완료 · Windows 환경에서는 자동 재시작이 어려우니 실리태번 서버 창을 닫고 수동으로 다시 시작(Start.bat 등)해 주세요.'
                    : '설치 완료 · 서버를 수동으로 다시 시작해 주세요.';
                const labels={starting:'업데이트 준비 중…',downloading:'최신 플러그인 받는 중…',verifying:'파일 검증·교체 중…',restarting:'설치 완료 · 서버를 다시 시작하는 중…',restart_required:restartText,current:'이미 최신 플러그인입니다.',failed:'업데이트 실패 · 기존 플러그인을 유지했습니다.'};
                show(labels[state.stage]||'상태 확인 중…');
                // 이미 최신 버전이면 불필요한 페이지 새로고침 없이 안내만 유지
                if(state.stage==='current'){button.disabled=false;return;}
                if(state.stage==='failed'||state.stage==='restart_required'){button.disabled=false;return;}
                if(state.stage==='restarting'){
                    for(let probe=0;probe<45&&panel.isConnected;probe++){
                        await wait(2000);
                        try{
                            const health=await request('/health');
                            if(health.pluginVersion===state.targetVersion){show('새 플러그인이 실행되었습니다. 화면을 새로고침합니다…');await wait(700);deps.window.location.reload();return;}
                        }catch{/* Restart is in progress. */}
                    }
                    show('자동 재시작을 확인하지 못했습니다. 서버를 수동으로 다시 시작해 주세요.');button.disabled=false;return;
                }
                await wait(1000);
            }
            show('업데이트 상태 확인 시간이 초과되었습니다. 서버 상태를 확인해 주세요.');
        }catch(error){
            show(error.status===404?'서버 플러그인이 아직 없거나 업데이트 기능이 없는 이전 버전입니다. 최초 설치는 서버에서 한 번 진행해 주세요.':error.code==='ADMIN_REQUIRED'?'관리자 계정에서만 플러그인을 업데이트할 수 있습니다.':'업데이트 요청에 실패했습니다. 기존 플러그인 상태를 확인해 주세요.',error.status===404);
        }finally{button.disabled=false;}
    });
}
