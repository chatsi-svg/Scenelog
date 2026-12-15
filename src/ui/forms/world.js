import {WORLD_UI_GROUPS} from '../../world/phase1-worlds.js';

export function createWorldForm(deps) {
    async function worldTask(action) {
        if (deps.worldBusy) return;
        deps.worldBusy = true;
        const controls = ['sr-world-advanced-copy','sr-world-advanced-file'].map(id=>deps.document.getElementById(id)).filter(Boolean);
        controls.forEach(control=>{control.disabled=true;});
        try { return await action(); }
        catch (error) {
            const status=deps.document.getElementById('sr-world-advanced-status');
            if(status)status.textContent=`처리 실패 · ${error.message}`;
            throw error;
        } finally { deps.worldBusy=false; controls.forEach(control=>{control.disabled=false;}); }
    }
    function renderWorldControls() {
        const worlds=deps.availableWorlds(),current=deps.preferences().selectedWorldId;
        const select=deps.document.getElementById('sr-world-profile');
        if(select){
            const optionHtml=world=>`<option value="${deps.escapeHtml(world.id)}">${deps.escapeHtml(world.display_ko?.name||world.name)}</option>`;
            const top=worlds.filter(w=>w.id==='current');
            const builtins=worlds.filter(w=>w.id!=='current'&&w.builtin);
            const customs=worlds.filter(w=>w.id!=='current'&&!w.builtin);
            const parts=top.map(optionHtml);
            for(const group of WORLD_UI_GROUPS){
                const items=builtins.filter(w=>w.uiGroup===group);
                if(items.length)parts.push(`<optgroup label="${deps.escapeHtml(group)}">${items.map(optionHtml).join('')}</optgroup>`);
            }
            const ungrouped=builtins.filter(w=>!WORLD_UI_GROUPS.includes(w.uiGroup));
            if(ungrouped.length)parts.push(...ungrouped.map(optionHtml));
            if(customs.length)parts.push(`<optgroup label="사용자 세계관">${customs.map(optionHtml).join('')}</optgroup>`);
            select.innerHTML=parts.join('');
            select.value=worlds.some(world=>world.id===current)?current:'current';
        }
    }
    return {worldTask,renderWorldControls};
}
