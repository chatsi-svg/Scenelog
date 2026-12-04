import {runBundledBacklog} from '../ui/bundled-backlog.js';
// SillyTavern awaits this named manifest interceptor before prompt assembly.
export function installGenerationInterceptor({window,prepareFallback,ready,integrateBacklog,requestInput,enabled=()=>true}) {
    window.SceneReaderHubBeforeGenerate = async (_chat,_contextSize,_abort,type) => {
        await ready();
        const result = await (requestInput && enabled() ? requestInput.use(_chat,type,()=>prepareFallback(type)) : prepareFallback(type));
        const route=(!type || ['normal','swipe','regenerate','regen','retry','continue'].includes(type)) && integrateBacklog?.();
        const memory=await runBundledBacklog(_chat, _contextSize, _abort, type, Boolean(route));
        if(route)await route(memory||'');
        return result;
    };
}
