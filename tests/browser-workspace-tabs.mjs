import assert from 'node:assert/strict';
import { readFile, mkdir } from 'node:fs/promises';
import path from 'node:path';

export async function checkWorkspaceTabs(page, setViewportSize, root) {
    const manifest = JSON.parse(await readFile(path.join(root, 'manifest.json'), 'utf8'));
    assert.equal(manifest.display_name, '씬로그');
    const drawer = page.locator('#scene-reader-extension-settings');
    const content = drawer.locator(':scope > .inline-drawer-content');
    assert.equal(await content.isVisible(), false);
    assert.equal(await drawer.evaluate(node => getComputedStyle(node).borderTopWidth), '0px');
    await drawer.locator('.inline-drawer-toggle').click();
    assert.equal(await content.isVisible(), true);
    for (const width of [320, 390, 560, 1280]) {
        await setViewportSize({ width, height: 850 });
        const row = await drawer.locator('.sr-extension-controls').evaluate(node => {
            const label = node.querySelector('label').getBoundingClientRect(), button = node.querySelector('button').getBoundingClientRect();
            return { gap: button.left - label.right, center: Math.abs(label.top + label.height / 2 - button.top - button.height / 2), overflow: node.scrollWidth > node.clientWidth };
        });
        assert.ok(row.gap >= 7 && row.gap <= 9 && row.center < 1 && !row.overflow, 'extension checkbox and open button share a centered row');
    }
    await page.locator('#sr-extension-open').click();
    assert.equal(await page.locator('#scene-reader-dialog').isVisible(), true);
    await page.locator('#sr-close').click();
    await drawer.locator('.inline-drawer-toggle').click();
    assert.equal(await content.isVisible(), false);
    await page.locator('#scene-reader-quick-button').click();
    assert.equal(await page.locator('.sr-header h2').innerText(), '씬로그');
    assert.equal(await page.locator('#scene-reader-wand').innerText(), '씬로그');
    assert.equal(await page.locator('#scene-reader-extension-settings > .inline-drawer-toggle').innerText(), '씬로그');
    assert.equal(await page.locator('#scene-reader-quick-button').getAttribute('aria-label'), '씬로그');
    assert.deepEqual(await page.locator('[data-sr-workspace]').allTextContents(), ['씬판독기', '100로그']);
    assert.equal(await page.locator('.sr-header p').count(), 0);
    assert.equal(await page.locator('#sr-scene-description').isVisible(), true);
    assert.deepEqual(await page.locator('[data-sr-tab]').allTextContents(), ['판독 결과', '전개 설정', '갈등용 진행', '인물 판정']);
    assert.equal(await page.locator('#sr-turn-summary').isVisible(), true);
    assert.ok(await page.locator('#sr-tab-results > :first-child #sr-run').isVisible());
    assert.equal(await page.locator('#sr-tab-results > section:nth-child(2) > h3').innerText(), '이번 턴 인물 판정');
    assert.ok(await page.locator('#sr-tab-results > :nth-child(2) #sr-character-turn-results').isVisible());
    const position = await page.evaluate(() => ({
        top: document.querySelector('.sr-workspace-tabs').getBoundingClientRect().bottom,
        child: document.querySelector('.sr-tabs').getBoundingClientRect().top,
    }));
    assert.ok(position.top <= position.child);
    await page.locator('[data-sr-tab="characters"]').click();
    for (const id of ['sr-profile-emotion', 'sr-emotion-now']) {
        const control = page.locator('#' + id);
        assert.ok(await control.isVisible());
        assert.ok(await control.evaluate(node => {
            const rect = node.getBoundingClientRect();
            return node.contains(document.elementFromPoint(rect.x + rect.width / 2, rect.y + rect.height / 2));
        }), id + ' must be reachable on entry');
    }
    await page.locator('[data-sr-tab="flow"]').click();
    assert.equal(await page.locator('#sr-advanced-settings-content').isVisible(), false);
    await page.locator('#sr-advanced-enabled').check();
    await page.waitForFunction(() => !document.querySelector('#sr-advanced-settings-content').hidden);
    assert.equal(await page.locator('#sr-advanced-settings-content').isVisible(), true);
    await page.locator('#sr-advanced-enabled').uncheck();
    await page.waitForFunction(() => document.querySelector('#sr-advanced-settings-content').hidden);
    await page.locator('#sr-workspace-backlog').click();
    assert.equal(await page.locator('.sr-tabs').isVisible(), false);
    assert.equal(await page.locator('#sr-scene-description').isVisible(), false);
    assert.equal(await page.locator('#sr-backlog-description').isVisible(), true);
    assert.equal(await page.locator('#sr-backlog-screen-status').isVisible(), true);
    await page.locator('#sr-workspace-backlog').press('ArrowLeft');
    assert.equal(await page.locator('#sr-tab-flow').isVisible(), true, 'last scene subtab is restored');
    await page.locator('#sr-workspace-scene').press('End');

    const [html, css] = await Promise.all([
        readFile(path.resolve(root, 'tests/fixtures/100log/settings.html'), 'utf8'),
        readFile(path.resolve(root, 'tests/fixtures/100log/style.css'), 'utf8'),
    ]);
    await page.evaluate(({ html, css }) => {
        const sheet = document.createElement('style');
        sheet.id = 'hundredlog-test-styles';
        sheet.textContent = css;
        document.head.append(sheet);
        const home = document.createElement('div');
        home.id = 'hundredlog-settings-home';
        home.hidden = true;
        home.innerHTML = html;
        const find = id => home.querySelector('#hundredlog-' + id);
        window.backlogTest = { syncs: 0, translations: 0, saves: 0, extracts:0 };
        find('sync-now').addEventListener('click', () => { backlogTest.syncs++; });
        find('extract').addEventListener('click',()=>{backlogTest.extracts++;});
        find('translation-provider').addEventListener('change', () => { backlogTest.translations++; });
        find('auto-memory').addEventListener('change', event => { backlogTest.enabled = event.target.checked; });
        find('add').addEventListener('click', () => { backlogTest.saves++; });
        find('count').textContent = '0개 규칙 사용 중';
        const empty = document.createElement('p');
        empty.className = 'hundredlog-empty';
        empty.textContent = '최근 100개 메시지에서 틀리면 안 되는 내용이 생기면 여기에 자동으로 정리해요.';
        find('facts').append(empty);
        const option = document.createElement('option');
        option.value = '';
        option.textContent = '새 사실로 추가';
        find('replaces').append(option);
        document.body.append(home);
    }, { html, css });
    await page.waitForFunction(() => document.querySelector('#hundredlog-view-memory')?.parentElement.id === 'sr-backlog-memory-slot');
    assert.equal(await page.locator('#hundredlog-facts').isVisible(), true);
    assert.equal(await page.locator('#hundredlog-review-report').count(), 1);
    assert.equal(await page.locator('#hundredlog-translation-tools').isVisible(), true);
    assert.equal(await page.locator('#hundredlog-view-settings').isVisible(), false);
    assert.equal(await page.locator('#sr-backlog-description').isVisible(), false, 'native overview supplies the backlog description');
    assert.equal(await page.locator('#hundredlog-extract').evaluate(node=>node.closest('.hundredlog-settings-block').parentElement.id),'sr-backlog-management-slot');
    await page.locator('#hundredlog-extract').click();assert.equal(await page.evaluate(()=>backlogTest.extracts),1,'moving the card retains the manual collection handler');
    assert.equal(await page.locator('#sr-backlog-screen-header, #sr-tab-backlog #hundredlog-title').count(),0,'embedded backlog has no repeated title');
    assert.equal(await page.locator('#sr-backlog-version').textContent(),`확장 버전 ${manifest.version}`);
    const typography=await page.evaluate(()=>['#sr-scene-description strong','#sr-tab-backlog .hundredlog-overview strong'].map(selector=>{const style=getComputedStyle(document.querySelector(selector));return [style.fontFamily,style.fontSize,style.fontWeight,style.lineHeight];}));
    assert.deepEqual(typography[0],typography[1],'both workspace descriptions share typography');
    assert.doesNotMatch(await page.locator('#sr-tab-backlog').innerText(), /Jev로 캐릭터/);
    assert.equal(await page.locator('.hundredlog-quick-actions').evaluate(node => getComputedStyle(node).display), 'flex');
    await page.locator('#hundredlog-sync-now').click();
    assert.equal(await page.evaluate(() => backlogTest.syncs), 1);
    await page.locator('#hundredlog-translation-provider').selectOption('google');
    assert.equal(await page.evaluate(() => backlogTest.translations), 1);
    await page.locator('.hundredlog-compose > summary').click();
    await page.locator('#hundredlog-newfact').fill('테스트 기억');
    await page.locator('#hundredlog-add').click();
    assert.equal(await page.evaluate(() => backlogTest.saves), 1);
    await page.locator('#hundredlog-newfact').fill('');
    await page.locator('.hundredlog-compose > summary').click();

    await page.locator('#sr-settings-button').click();
    assert.equal(await page.locator('#sr-tab-settings').isVisible(), true);
    assert.equal(await page.locator('#sr-scene-description').isVisible(), false);
    await page.locator('#hundredlog-auto-memory').check();
    assert.equal(await page.evaluate(() => backlogTest.enabled), true);
    await page.locator('#sr-settings-tab-backlog').click();
    assert.equal(await page.locator('#hundredlog-review-enabled').isVisible(), true);
    await page.locator('#sr-workspace-backlog').click();
    assert.equal(await page.locator('#hundredlog-facts').isVisible(), true);

    for (const width of [320, 390, 1280]) {
        await setViewportSize({ width, height: 850 });
        for (const workspace of ['scene', 'backlog']) {
            await page.locator('#sr-workspace-' + workspace).click();
            assert.equal(await page.locator('#scene-reader-dialog').evaluate(node => node.scrollWidth > node.clientWidth + 2), false);
        }
        assert.equal(await page.locator('#sr-tab-backlog').evaluate(node => node.scrollWidth > node.clientWidth + 2), false);
    }
    await mkdir(path.join(root, 'artifacts'), { recursive: true });
    await setViewportSize({ width: 1280, height: 900 });
    await page.screenshot({ path: path.join(root, 'artifacts/workspace-backlog.png') });
    await setViewportSize({ width: 390, height: 850 });
    await page.screenshot({ path: path.join(root, 'artifacts/workspace-backlog-mobile.png') });
    await setViewportSize({ width: 1280, height: 900 });
    await page.locator('#sr-workspace-scene').click();
    await page.locator('[data-sr-tab="results"]').click();
    await page.screenshot({ path: path.join(root, 'artifacts/workspace-scene.png') });
    await setViewportSize({ width: 390, height: 850 });
    await page.screenshot({ path: path.join(root, 'artifacts/workspace-scene-mobile.png') });
    await setViewportSize({ width: 1280, height: 900 });
    await page.locator('#sr-close').click();
    await page.waitForFunction(() => Boolean(document.querySelector('#hundredlog-settings-home #hundredlog-view-memory')));
    assert.equal(await page.locator('#hundredlog-title').evaluate(node => Boolean(node.closest('#hundredlog'))), true);
    assert.equal(await page.locator('#hundredlog-translation-tools').evaluate(node => Boolean(node.closest('#hundredlog'))), true);
    await page.locator('#scene-reader-quick-button').click();
    await page.locator('#sr-workspace-backlog').click();
    await page.waitForFunction(() => Boolean(document.querySelector('#sr-tab-backlog #hundredlog-sync-now')));
    await page.locator('#hundredlog-sync-now').click();
    assert.equal(await page.evaluate(() => backlogTest.syncs), 2, 'reopening preserves one original event handler');

    const legacy = await page.evaluate(async () => {
        const { createSharedStorageUi } = await import('/scripts/extensions/third-party/Scene_Reader_Hub/src/ui/shared-storage.js');
        const doc = document.implementation.createHTMLDocument('status');
        doc.body.innerHTML = '<div id="sr-shared-storage"></div><p id="sr-story-status"></p><button id="sr-room-link"></button><div id="sr-migration-row"><button id="sr-migration-button"></button></div>';
        const ui = createSharedStorageUi({
            document: doc, chatKey: () => 'room', ready: () => true, record: () => ({}), notify() {},
            service: { cancel() {}, inspect: async () => ({ status: 'legacy' }), account: { inspect: async () => ({ status: 'completed' }) } },
        });
        ui.refresh();
        await new Promise(resolve => setTimeout(resolve, 0));
        return { text: doc.getElementById('sr-story-status').textContent, hidden: doc.getElementById('sr-story-status').hidden, connect: !doc.getElementById('sr-room-link').hidden };
    });
    assert.deepEqual(legacy, { text: '', hidden: true, connect: true });
    console.log('Workspace UI passed: two top tabs, workspace descriptions, original 100LOG markup/styles, live controls, settings, restoration and mobile layout.');
}
