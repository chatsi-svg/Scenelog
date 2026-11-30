import {runBundledBacklog} from '../ui/bundled-backlog.js';
// SillyTavern awaits this named manifest interceptor before prompt assembly.
export function installGenerationInterceptor({window,prepareFallback,ready,integrateBacklog}) {
    window.SceneReaderHubBeforeGenerate = async (_chat,_contextSize,_abort,type) => {
        await ready();
        const result = await prepareFallback(type);
        const route=(!type || ['normal','swipe','regenerate','regen','retry','continue'].includes(type)) && integrateBacklog?.();
        const memory=await runBundledBacklog(_chat, _contextSize, _abort, type, Boolean(route));
        if(route)await route(memory||'');
        return result;
    };
}
