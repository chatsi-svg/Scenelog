import { META_CLOSE, META_OPEN, activeWorldReference, fixedSceneSettings } from './assemble.js';
import { resolveSharedMacros } from '../decision/legacy-prompts.js';

export function buildPausedInjection({settings,privatePrompt='',referenceLines=[],activeWorldName='',activeWorldId=''}={}) {
    const blocks=[activeWorldReference(activeWorldName,activeWorldId),fixedSceneSettings(settings,privatePrompt)].filter(Boolean);
    for(const line of referenceLines)if(String(line).trim())blocks.push(String(line).trim());
    const { cleaned, sharedBlock } = resolveSharedMacros(blocks);
    const body = sharedBlock ? [...cleaned, sharedBlock] : cleaned;
    return `${META_OPEN}\n\n${body.join('\n\n')}\n\n${META_CLOSE}\n)`;
}
