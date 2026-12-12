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
            select.innerHTML=worlds.map(world=>`<option value="${deps.escapeHtml(world.id)}">${deps.escapeHtml(world.name)}</option>`).join('');
            select.value=worlds.some(world=>world.id===current)?current:'current';
        }
    }
    return {worldTask,renderWorldControls};
}
