let engine, loaded, startEngine;
export function startBacklog(getSceneConnectionSettings,getSceneState) {
    const ctx = globalThis.SillyTavern.getContext();
    const ready = (ctx.eventTypes ?? ctx.event_types)?.APP_READY;
    const start = async () => {
        if (globalThis.hundredlogGenerationInterceptor || engine) return;
        const css = document.createElement('link');
        css.rel = 'stylesheet';
        css.href = new URL('../vendor/100log/style.css', import.meta.url).href;
        document.head.append(css);
        engine = import('../vendor/100log/index.js').then(async module => {
            await module.main(getSceneConnectionSettings,getSceneState);
            loaded=module;
            document.dispatchEvent(new Event('scenelog-backlog-toggle'));
            return module;
        });
        try { await engine; }
        catch (error) {
            console.error('[씬로그] 100로그 초기화 실패', error);
            const status = document.getElementById('sr-backlog-enabled-placeholder');
            if (status) status.textContent = '내장 100로그를 시작하지 못했어요. 실리태번 파일 저장소 연결을 확인하고 새로고침해 주세요.';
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

export async function setBacklogEnabled(enabled) {
    if(!engine)await startEngine?.();
    const module=await engine;
    if(!module?.setBrowserEnabled)throw new Error('100로그를 아직 사용할 수 없습니다. 잠시 후 다시 시도해 주세요.');
    return module.setBrowserEnabled(enabled);
}
