import {runBundledBacklog} from '../ui/bundled-backlog.js';
// SillyTavern awaits this named manifest interceptor before prompt assembly.
export function installGenerationInterceptor({window,prepareFallback,ready,serverTurns}) {
    window.SceneReaderHubBeforeGenerate = async (_chat,_contextSize,_abort,type) => {
        await ready();
        if (await serverTurns?.handoff(type,_abort)) return;
        const result = await prepareFallback(type);
        await runBundledBacklog(_chat, _contextSize, _abort, type);
        return result;
    };
}
