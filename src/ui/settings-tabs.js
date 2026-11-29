export function bindSettingsTabs({ document, dialog }) {
    const tabs = [...dialog.querySelectorAll('[data-sr-settings-tab]')];
    function selectTab(target, focus = false) {
        for (const tab of tabs) {
            const selected = tab.dataset.srSettingsTab === target;
            tab.setAttribute('aria-selected', String(selected));
            tab.tabIndex = selected ? 0 : -1;
            document.getElementById(tab.getAttribute('aria-controls')).hidden = !selected;
            if (selected && focus) tab.focus();
        }
        mountBacklog();
    }
    for (const [index, tab] of tabs.entries()) {
        tab.addEventListener('click', () => selectTab(tab.dataset.srSettingsTab));
        tab.addEventListener('keydown', event => {
            let next;
            if (event.key === 'ArrowRight') next = (index + 1) % tabs.length;
            else if (event.key === 'ArrowLeft') next = (index + tabs.length - 1) % tabs.length;
            else if (event.key === 'Home') next = 0;
            else if (event.key === 'End') next = tabs.length - 1;
            else return;
            event.preventDefault();
            selectTab(tabs[next].dataset.srSettingsTab, true);
        });
    }
    dialog.querySelectorAll('[data-sr-open-feature]').forEach(button => {
        button.addEventListener('click', () => {
            dialog.querySelector(`[data-sr-tab="${button.dataset.srOpenFeature}"]`)?.click();
        });
    });

    const slot = document.getElementById('sr-backlog-settings-slot');
    const connections = document.getElementById('sr-backlog-connections-slot');
    const modelSettings = document.getElementById('sr-backlog-model-settings');
    const diagnostics = document.getElementById('sr-backlog-diagnostics-tools');
    diagnostics.classList.add('sr-backlog-surface');
    const diagnosticsPanel = document.getElementById('sr-backlog-diagnostics-panel');
    const enabled = document.getElementById('sr-backlog-enabled-slot');
    const placeholder = document.getElementById('sr-backlog-enabled-placeholder');
    const status = document.getElementById('sr-backlog-settings-status');
    const memorySlot = document.getElementById('sr-backlog-memory-slot');
    const overviewSlot = document.getElementById('sr-backlog-overview-slot');
    const translationSlot = document.getElementById('sr-backlog-translation-slot');
    const storageSlot = document.getElementById('sr-backlog-storage-slot');
    const screenHeader = document.getElementById('sr-backlog-screen-header');
    const screenStatus = document.getElementById('sr-backlog-screen-status');
    const screenDescription = document.getElementById('sr-backlog-description');
    const restore = [];
    let mounted = false;

    function move(node, target) {
        if (!node) return;
        const marker = document.createComment('100LOG settings position');
        const hidden = node.hidden;
        node.before(marker);
        target.append(node);
        restore.push(() => {
            marker.replaceWith(node);
            node.hidden = hidden;
        });
    }
    function connectionCard(title) {
        const card = document.createElement('section');
        card.className = 'sr-connection-pane';
        const heading = document.createElement('h4');
        heading.textContent = title;
        card.append(heading);
        connections.append(card);
        return card;
    }
    function syncBacklogStyles() {
        const rootSelector = /#hundredlog(?![-\w])/g;
        const rules = [];
        for (const sheet of document.styleSheets) {
            if (sheet.ownerNode?.id === 'sr-backlog-embedded-styles') continue;
            try {
                for (const rule of sheet.cssRules) {
                    rootSelector.lastIndex = 0;
                    if (rootSelector.test(rule.cssText)) rules.push(rule.cssText.replace(rootSelector, '.sr-backlog-surface'));
                }
            } catch { /* Other extensions may load stylesheets from a different origin. */ }
        }
        if (!rules.length) return;
        let style = document.getElementById('sr-backlog-embedded-styles');
        if (!style) {
            style = document.createElement('style');
            style.id = 'sr-backlog-embedded-styles';
            document.head.append(style);
        }
        const css = rules.join('\n');
        if (style.textContent !== css) style.textContent = css;
    }
    function moveFields(section, start, target) {
        if (!section || !start) return;
        const children = [...section.children];
        const index = children.indexOf(start);
        if (index < 0) return;
        for (const child of children.slice(index)) move(child, target);
    }
    function mountBacklog() {
        if (!dialog.open) return;
        if (mounted) {
            const memory = document.getElementById('hundredlog-view-memory');
            if (memory?.parentElement === memorySlot) memory.hidden = false;
            const settings = document.getElementById('hundredlog-view-settings');
            if (settings?.parentElement === slot) settings.hidden = false;
            return;
        }
        const source = document.getElementById('hundredlog-view-settings');
        if (!source || document.getElementById('hundredlog-wand-overlay')?.open) return;
        move(source, slot);
        source.hidden = false;
        mounted = true;
        syncBacklogStyles();

        const memory = document.getElementById('hundredlog-view-memory');
        if (memory) {
            move(memory, memorySlot);
            memory.hidden = false;
            screenStatus.hidden = true;
        }
        const title = document.getElementById('hundredlog-title');
        if (title) {
            move(title, screenHeader);
            screenHeader.querySelector('h3').hidden = true;
        }
        const overview = document.querySelector('#hundredlog .hundredlog-overview');
        if (overview) {
            move(overview, overviewSlot);
            screenDescription.hidden = true;
        }
        for (const id of ['hundredlog-translation-tools', 'hundredlog-storage-status', 'hundredlog-storage-retry']) {
            move(document.getElementById(id), id === 'hundredlog-translation-tools' ? translationSlot : storageSlot);
        }

        const toggle = document.getElementById('hundredlog-auto-memory')?.closest('label');
        if (toggle) {
            move(toggle, enabled);
            const text = toggle.querySelector('span');
            if (text) {
                const previous = text.textContent;
                text.textContent = '100로그 사용';
                restore.push(() => { text.textContent = previous; });
            }
            placeholder.hidden = true;
        }

        const jevLabel = source.querySelector('label[for="hundredlog-jev-provider"]');
        if (jevLabel) moveFields(jevLabel.closest('section'), jevLabel, connectionCard('JEV 검수 연결'));

        const profiles = connectionCard('연결 프로필');
        for (const node of [
            source.querySelector('label[for="hundredlog-extraction-profile"]'),
            document.getElementById('hundredlog-extraction-profile')?.closest('.hundredlog-profile-row'),
            document.getElementById('hundredlog-translation-profile-setting'),
        ]) move(node, profiles);
        if (profiles.children.length === 1) profiles.remove();

        const embeddingLabel = source.querySelector('label[for="hundredlog-embedding-provider"]');
        if (embeddingLabel) {
            const section = embeddingLabel.closest('section');
            const card = connectionCard('임베딩 연결');
            const last = section.querySelector('.hundredlog-developer-actions');
            const children = [...section.children];
            const start = children.indexOf(embeddingLabel);
            for (const child of children.slice(start)) {
                if (child === last) break;
                move(child, card);
            }
        }
        modelSettings.hidden = connections.childElementCount === 0;
        const cleanup = document.getElementById('hundredlog-cleanup-threshold');
        const collection = cleanup?.closest('.hundredlog-settings-block');
        const cleanupField = cleanup?.closest('.hundredlog-number-field');
        if (collection && cleanupField) {
            collection.classList.add('sr-backlog-collection-card');
            cleanupField.classList.add('sr-backlog-cleanup-field');
            restore.push(() => {
                collection.classList.remove('sr-backlog-collection-card');
                cleanupField.classList.remove('sr-backlog-cleanup-field');
            });
            // Move the bound buttons so standalone and bundled backlogs keep their handlers.
            for (const id of ['hundredlog-cleanup-now', 'hundredlog-cleanup-stop']) {
                move(document.getElementById(id), cleanupField);
            }
        }
        const nativeDiagnostics = source.querySelector('.hundredlog-diagnostics');
        if (nativeDiagnostics) {
            move(nativeDiagnostics, diagnostics);
            diagnosticsPanel.dataset.nativeDiagnostics = 'true';
        }
        status.hidden = true;
    }
    function restoreBacklog() {
        for (const action of restore.reverse()) action();
        restore.length = 0;
        connections.replaceChildren();
        modelSettings.hidden = true;
        delete diagnosticsPanel.dataset.nativeDiagnostics;
        placeholder.hidden = false;
        status.hidden = false;
        screenStatus.hidden = false;
        screenDescription.hidden = false;
        screenHeader.querySelector('h3').hidden = false;
        mounted = false;
    }
    const observer = new MutationObserver(mountBacklog);
    observer.observe(document.body, { childList: true, subtree: true });
    document.addEventListener('close', event => {
        if (event.target.id === 'hundredlog-wand-overlay') mountBacklog();
    }, true);
    dialog.addEventListener('close', restoreBacklog);
    dialog.addEventListener('toggle', () => {
        if (dialog.open) mountBacklog();
    });
    document.getElementById('sr-settings-button')?.addEventListener('click', mountBacklog);
    document.addEventListener('load', event => {
        if (mounted && event.target?.tagName === 'LINK') syncBacklogStyles();
    }, true);
}
