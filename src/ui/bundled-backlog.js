import {storageServerCode} from '../vendor/100log/file-storage.js';
import {checkBacklogServer} from '../debug/backlog-server.js';

let engine, loaded, startEngine;
let serverCheck;
let startup = {status:'waiting',stage:'app_ready',httpStatus:null,storageCode:null,serverCode:null,errorCode:null,errorType:null};
const storageCodes = new Set(['read_failed','write_failed','verify_failed','conflict','invalid_file','missing_file','not_ready']);
const errorTypes = new Set(['Error','TypeError','SyntaxError','ReferenceError','RangeError','TimeoutError','AbortError','SecurityError','QuotaExceededError']);
export const backlogStartupReport = () => ({...startup,...(serverCheck?{serverCheck:structuredClone(serverCheck)}:{})});
function updateStartup(status, stage, error) {
    const http = Number(error?.status ?? error?.statusCode);
    // Retain classification only, never an error message, URL, response body or key.
    startup = {status,stage,httpStatus:Number.isInteger(http)&&http>=400&&http<=599?http:null,
        storageCode:storageCodes.has(error?.storageCode)?error.storageCode:null,
        serverCode:storageServerCode(error?.serverCode),errorCode:error?.code==='REQUEST_TIMEOUT'?'REQUEST_TIMEOUT':null,
        errorType:error?errorTypes.has(error.name)?error.name:'Error':null,
        ...(error?.storageEvidence?{request:structuredClone(error.storageEvidence)}:{})};
    document.dispatchEvent(new Event('scenelog-backlog-status'));
}
export function backlogStartupMessage() {
    if(startup.status==='standalone')return '별도 100LOG가 실행 중이라 내장 100로그를 시작하지 않았어요. 별도 확장을 끄거나 삭제한 뒤 이 페이지를 새로고침해 주세요.';
    if(startup.status!=='failed')return '';
    const detail=[startup.storageCode,startup.serverCode,startup.errorCode==='REQUEST_TIMEOUT'?'응답 시간 초과':null,startup.httpStatus?`HTTP ${startup.httpStatus}`:null,startup.errorType].filter(Boolean).join(' · ');
    const step={import:'파일 불러오기',storage:'저장소 준비',screen:'화면 파일 불러오기',bindings:'화면 초기화',save:'초기 설정 저장'}[startup.stage]||'초기화';
    return `내장 100로그 ${step}에 실패했어요${detail?` (${detail})`:''}. 상단 복사 버튼으로 전체 진단 로그를 확인해 주세요.`;
}
export function startBacklog(getSceneConnectionSettings,getSceneState) {
    const ctx = globalThis.SillyTavern.getContext();
    const ready = (ctx.eventTypes ?? ctx.event_types)?.APP_READY;
    const start = async () => {
        if (engine) return;
        if (globalThis.hundredlogGenerationInterceptor) {updateStartup('standalone','guard');return;}
        updateStartup('loading','import');
        const css = document.createElement('link');
        css.rel = 'stylesheet';
        css.href = new URL('../vendor/100log/style.css', import.meta.url).href;
        document.head.append(css);
        engine = import('../vendor/100log/index.js').then(async module => {
            updateStartup('loading','initialize');
            await module.main(getSceneConnectionSettings,getSceneState,stage=>updateStartup('loading',stage));
            loaded=module;
            updateStartup('ready','complete');
            document.dispatchEvent(new Event('scenelog-backlog-toggle'));
            return module;
        });
        try { await engine; }
        catch (error) {
            console.error('[씬로그] 100로그 초기화 실패', error);
            updateStartup('failed',startup.stage,error);
            if(startup.stage==='storage'||error?.storageCode){
                serverCheck={status:'checking'};
                void checkBacklogServer({headers:()=>ctx.getRequestHeaders()}).then(result=>{
                    serverCheck=result;
                    document.dispatchEvent(new Event('scenelog-backlog-status'));
                }).catch(()=>{serverCheck={status:'failed',error:'diagnostic_failed'};document.dispatchEvent(new Event('scenelog-backlog-status'));});
            }
        }
    };
    startEngine=start;
    if (ready) ctx.eventSource.on(ready, () => { void start(); });
    else void start();
}
export async function runBundledBacklog(...args) {
    const module = await engine;
    if (module) return module.beforeGenerate(...args);
}

export const backlogTurnEnabled=()=>Boolean(loaded?.browserTurnEnabled());
export const backlogPreview=()=>loaded?.browserMemoryPreview?.()||{text:'',phase:'loading'};

export async function withBacklogRoomDeletion(task){
    const module=engine?await engine:null;
    return module?.withRoomDeletion ? module.withRoomDeletion(task) : task();
}

export async function setBacklogEnabled(enabled) {
    if(!engine)await startEngine?.();
    const module=await engine;
    if(!module?.setBrowserEnabled)throw new Error('100로그를 아직 사용할 수 없습니다. 잠시 후 다시 시도해 주세요.');
    return module.setBrowserEnabled(enabled);
}
