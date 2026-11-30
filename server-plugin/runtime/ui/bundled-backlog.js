let engine, loaded;
export function startBacklog(getSceneConnectionSettings) {
    const ctx = globalThis.SillyTavern.getContext();
    const ready = (ctx.eventTypes ?? ctx.event_types)?.APP_READY;
    const start = async () => {
        if (globalThis.hundredlogGenerationInterceptor || engine) return;
        const css = document.createElement('link');
        css.rel = 'stylesheet';
        css.href = new URL('../vendor/100log/style.css', import.meta.url).href;
        document.head.append(css);
        engine = import('../vendor/100log/index.js').then(async module => {
            await module.main(getSceneConnectionSettings);
            loaded=module;
            return module;
        });
        try { await engine; }
        catch (error) {
            console.error('[씬로그] 100로그 초기화 실패', error);
            const status = document.getElementById('sr-backlog-enabled-placeholder');
            if (status) status.textContent = '내장 100로그를 시작하지 못했어요. 실리태번 파일 저장소 연결을 확인하고 새로고침해 주세요.';
        }
    };
    if (ready) ctx.eventSource.on(ready, () => { void start(); });
    else void start();
}
export async function runBundledBacklog(...args) {
    const module = await engine;
    if (module) return module.beforeGenerate(...args);
}

export async function flushBacklogStorage(){await (await engine)?.flushPendingStorage?.();}

export async function settleBundledBacklog() {
    const module=await engine;
    if(module) await module.settleServerTurn();
}

export const backlogTurnEnabled=()=>Boolean(loaded?.serverTurnEnabled());
export async function refreshBundledBacklog(){await (await engine)?.refreshAfterServerTurn?.();}

export function registerBacklogRuntime(runtime) {
    if (engine || !runtime || typeof runtime.beforeGenerate !== 'function' || typeof runtime.settleServerTurn !== 'function')
        throw new Error('100LOG runtime cannot be registered.');
    loaded = runtime;
    engine = Promise.resolve(runtime);
}
