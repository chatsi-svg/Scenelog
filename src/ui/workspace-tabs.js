export function bindWorkspaceTabs({ document, dialog }) {
    const tabs = [...dialog.querySelectorAll('[data-sr-workspace]')];
    const workspaceNav = dialog.querySelector('.sr-workspace-tabs');
    const sceneMenu = dialog.querySelector('.sr-tabs');
    const scenePanel = document.getElementById('sr-workspace-scene-panel');
    const sceneDescription = document.getElementById('sr-scene-description');
    const settingsButton = document.getElementById('sr-settings-button');
    let sceneTab = 'results';
    let currentWorkspace = 'scene';
    function selectWorkspace(target, focus = false) {
        currentWorkspace = target;
        const backlog = target === 'backlog';
        if (workspaceNav) workspaceNav.hidden = false;
        sceneMenu.hidden = backlog;
        scenePanel.hidden = backlog;
        sceneDescription.hidden = backlog;
        settingsButton?.classList.remove('active');
        settingsButton?.setAttribute('aria-pressed', 'false');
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
    settingsButton?.addEventListener('click', () => {
        if (workspaceNav) workspaceNav.hidden = true;
        sceneMenu.hidden = true;
        sceneDescription.hidden = true;
        // Settings is a sibling of the scene workspace; release its flex height.
        scenePanel.hidden = true;
        settingsButton.classList.add('active');
        settingsButton.setAttribute('aria-pressed', 'true');
    });
    // 설정 화면 상단 복귀 버튼 클릭 시 직전 실행 탭(씬판독기/100로그)으로 복귀
    document.getElementById('sr-settings-back')?.addEventListener('click', () => {
        selectWorkspace(currentWorkspace, true);
    });
}
