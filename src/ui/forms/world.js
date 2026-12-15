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
            const optionHtml=(world,grouped=false)=>`<option value="${deps.escapeHtml(world.id)}">${grouped?'\u00A0\u00A0':''}${deps.escapeHtml(world.display_ko?.name||world.name)}</option>`;
            const groupHtml=(label,items)=>`<optgroup label="${deps.escapeHtml(`── ${label} ──`)}">${items.map(w=>optionHtml(w,true)).join('')}</optgroup>`;
            const top=worlds.filter(w=>w.id==='current');
            const builtins=worlds.filter(w=>w.id!=='current'&&w.builtin);
            const customs=worlds.filter(w=>w.id!=='current'&&!w.builtin);
            const parts=top.map(w=>optionHtml(w,false));
            for(const group of WORLD_UI_GROUPS){
                const items=builtins.filter(w=>w.uiGroup===group);
                if(items.length)parts.push(groupHtml(group,items));
            }
            const ungrouped=builtins.filter(w=>!WORLD_UI_GROUPS.includes(w.uiGroup));
            if(ungrouped.length)parts.push(...ungrouped.map(w=>optionHtml(w,false)));
            if(customs.length)parts.push(groupHtml('사용자 세계관',customs));
            select.innerHTML=parts.join('');
            select.value=worlds.some(world=>world.id===current)?current:'current';
        }
    }
    return {worldTask,renderWorldControls};
}
