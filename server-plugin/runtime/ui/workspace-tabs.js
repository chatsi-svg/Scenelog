export function bindWorkspaceTabs({ document, dialog }) {
    const tabs = [...dialog.querySelectorAll('[data-sr-workspace]')];
    const sceneMenu = dialog.querySelector('.sr-tabs');
    const scenePanel = document.getElementById('sr-workspace-scene-panel');
    const sceneDescription = document.getElementById('sr-scene-description');
    let sceneTab = 'results';
    function selectWorkspace(target, focus = false) {
        const backlog = target === 'backlog';
        sceneMenu.hidden = backlog;
        scenePanel.hidden = backlog;
        sceneDescription.hidden = backlog;
        for (const tab of tabs) {
            const selected = tab.dataset.srWorkspace === target;
            tab.setAttribute('aria-selected', String(selected));
            tab.tabIndex = selected ? 0 : -1;
            if (selected && focus) tab.focus();
        }
        for (const panel of dialog.querySelectorAll('.sr-tab-panel')) {
            panel.classList.toggle('active', panel.id === (backlog ? 'sr-tab-backlog' : `sr-tab-${sceneTab}`));
        }
        for (const button of dialog.querySelectorAll('[data-sr-tab]')) {
            button.classList.toggle('active', button.dataset.srTab === sceneTab);
        }
    }
    for (const [index, tab] of tabs.entries()) {
        tab.addEventListener('click', () => selectWorkspace(tab.dataset.srWorkspace));
        tab.addEventListener('keydown', event => {
            let next;
            if (event.key === 'ArrowRight' || event.key === 'ArrowLeft') next = (index + 1) % tabs.length;
            else if (event.key === 'Home') next = 0;
            else if (event.key === 'End') next = tabs.length - 1;
            else return;
            event.preventDefault();
            selectWorkspace(tabs[next].dataset.srWorkspace, true);
        });
    }
    dialog.querySelectorAll('[data-sr-tab]').forEach(button => {
        button.addEventListener('click', () => {
            sceneTab = button.dataset.srTab;
            selectWorkspace('scene');
        });
    });
    document.getElementById('sr-settings-button')?.addEventListener('click', () => {
        sceneDescription.hidden = true;
        // Settings is a sibling of the scene workspace; release its flex height.
        scenePanel.hidden = true;
    });
}
