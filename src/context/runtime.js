// Extracted from Scene Reader 0.26.2; behavior preserved.
import { recentTurnCount } from './turn-settings.js';
export function createContextRuntime(deps) {
function recentContext(pendingUserText = '') {
    const context = deps.getContext();
    const request = deps.requestInput?.read();
    if(request)pendingUserText='';
    const chat = deps.filterNonRpHistory(request?.chat || context.chat, request?.excluded || deps.record()?.nonRpOutputIndices || [], pendingUserText);
    const result=deps.buildRecentContext({ chat, pendingUserText, turnCount: recentTurnCount(deps.settings), maxChars: deps.MAX_TRANSCRIPT_CHARS, userName: context.name1, characterName: context.name2 });
    return request ? {...result,requestChat:request.chat,requestExcluded:request.excluded,sourceIndex:request.sourceIndex} : result;
}

function currentInputKey(pendingUserText = '', cycleSalt = '') {
    const request=deps.requestInput?.read();
    return deps.buildInputKey(request?.chat || deps.getContext().chat, request?'':pendingUserText, cycleSalt);
}
return {recentContext, currentInputKey};
}
