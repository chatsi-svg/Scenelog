import {parseAdvancedWorld,advancedWorldToStored} from './advanced.js';

// Imports add a world; they never replace an existing world by matching its name.
export async function importWorldFile(deps,text) {
    const parsed = parseAdvancedWorld(text);
    const id = `advanced-${Date.now()}-${Math.random().toString(36).slice(2,7)}`;
    const previous = deps.loadCustomWorlds();
    if (!deps.saveCustomWorlds([...previous,advancedWorldToStored(parsed,id)])) throw new Error('세계관을 저장하지 못했습니다.');
    try { await deps.saveServerSettings(); }
    catch (error) { deps.saveCustomWorlds(previous); throw error; }
    return {id,name:parsed.display_ko?.name||parsed.name,count:parsed.records.length};
}

// Deletes a user-created custom world and rolls back if server persistence fails.
export async function deleteCustomWorldFile(deps, worldId) {
    const previous = deps.loadCustomWorlds();
    const target = previous.find(world => world?.id === worldId);
    if (!target) throw new Error('삭제할 사용자 세계관을 찾지 못했습니다.');
    const next = previous.filter(world => world?.id !== worldId);
    if (!deps.saveCustomWorlds(next)) throw new Error('세계관을 삭제하지 못했습니다.');
    try { await deps.saveServerSettings(); }
    catch (error) { deps.saveCustomWorlds(previous); throw error; }
    return { id: target.id, name: target.display_ko?.name || target.name };
}
