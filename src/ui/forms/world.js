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
        const customListEl=deps.document.getElementById('sr-world-custom-list');
        if(customListEl){
            const customs=worlds.filter(w=>w.id!=='current'&&!w.builtin);
            if(!customs.length){
                customListEl.innerHTML='<p class="sr-help sr-world-custom-empty">등록된 사용자 세계관이 없습니다.</p>';
            } else {
                customListEl.innerHTML=customs.map(world=>{
                    const name=world.display_ko?.name||world.name;
                    const count=world.advanced?.records?.length||0;
                    const meta=world.worldStub?(world.advancedStub?'고급 세계관':'사용자 세계관'):(count>0?`기록 ${count}개`:'고정 규칙');
                    return `<div class="sr-world-custom-item"><div class="sr-world-custom-info"><strong class="sr-world-custom-name">${deps.escapeHtml(name)}</strong><span class="sr-world-custom-meta">${deps.escapeHtml(meta)}</span></div><button type="button" class="menu_button sr-world-delete-btn" data-world-id="${deps.escapeHtml(world.id)}" data-world-name="${deps.escapeHtml(name)}" aria-label="${deps.escapeHtml(name)} 삭제">삭제</button></div>`;
                }).join('');
            }
        }
    }
    return {worldTask,renderWorldControls};
}
