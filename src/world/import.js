import {parseAdvancedWorld,advancedWorldToStored} from './advanced.js';

// Imports add a world; they never replace an existing world by matching its name.
export async function importWorldFile(deps,text) {
    const parsed = parseAdvancedWorld(text);
    const id = `advanced-${Date.now()}-${Math.random().toString(36).slice(2,7)}`;
    const previous = deps.loadCustomWorlds();
    if (!deps.saveCustomWorlds([...previous,advancedWorldToStored(parsed,id)])) throw new Error('세계관을 저장하지 못했습니다.');
    try { await deps.saveServerSettings(); }
    catch (error) { deps.saveCustomWorlds(previous); throw error; }
    return {id,name:parsed.name,count:parsed.records.length};
}
