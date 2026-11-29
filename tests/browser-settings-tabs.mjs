import assert from 'node:assert/strict';
import { mkdir } from 'node:fs/promises';
import path from 'node:path';

export async function checkSettingsTabs(page, store, setViewportSize, root) {
    await page.locator('#scene-reader-quick-button').click();
    await page.locator('#sr-settings-button').click();
    assert.deepEqual(await page.locator('[data-sr-settings-tab]').allTextContents(), [
        '통합관리설정', '씬판독기설정', '100로그설정',
    ]);
    assert.equal(await page.locator('#sr-enabled').isVisible(), true);
    assert.equal(await page.locator('#sr-jev-connection').isVisible(), true);
    assert.equal(await page.locator('#sr-auto').isVisible(), false);
    await page.locator('#sr-enabled').uncheck();
    await page.waitForFunction(() => document.querySelector('#sr-run').disabled);
    assert.equal(await page.locator('#sr-run').isDisabled(), true);
    await page.locator('#sr-enabled').check();
    await page.waitForFunction(() => !document.querySelector('#sr-run').disabled);
    assert.equal(await page.locator('#sr-settings-show-icon, #sr-extension-icon').count(), 0);
    assert.equal(await page.locator('#scene-reader-quick-button').isVisible(), true);

    await page.locator('#sr-settings-tab-scene').click();
    assert.equal(await page.locator('#sr-auto').isVisible(), true);
    assert.equal(await page.locator('#sr-jev-connection').isVisible(), false);
    await page.locator('#sr-auto').uncheck();
    await page.waitForFunction(() => !document.querySelector('#sr-auto').checked);
    await page.locator('#sr-auto').check();
    await page.locator('#sr-settings-tab-scene').press('ArrowRight');
    assert.equal(await page.locator('#sr-settings-tab-backlog').getAttribute('aria-selected'), 'true');
    assert.equal(await page.locator('#sr-backlog-settings-status').isVisible(), true);

    // An independently loaded extension contributes its bound controls after Scene Reader opens.
    await page.evaluate(() => {
        const source = document.createElement('div');
        source.id = 'hundredlog-test-home';
        source.hidden = true;
        source.innerHTML = `
            <label><input id="hundredlog-auto-memory" type="checkbox"><span>사용</span></label>
            <div id="hundredlog-view-settings" hidden>
                <section>
                    <label for="hundredlog-extraction-profile">정리용 프로필</label>
                    <div class="hundredlog-profile-row"><select id="hundredlog-extraction-profile"><option>기존 프로필</option></select></div>
                    <div id="hundredlog-translation-profile-setting">번역 프로필</div>
                    <label><input id="hundredlog-test-collect" type="checkbox">기억 수집</label>
                </section>
                <section><label><input id="hundredlog-review-enabled" type="checkbox">답변 검수</label>
                    <label for="hundredlog-jev-provider">JEV 서비스</label>
                    <select id="hundredlog-jev-provider"><option>TypeSafe</option></select>
                </section>
                <section class="hundredlog-diagnostics">100로그 오류 원본</section>
            </div>`;
        source.querySelector('#hundredlog-auto-memory').addEventListener('change', event => {
            window.mockBacklogEnabled = event.target.checked;
        });
        source.querySelector('#hundredlog-test-collect').addEventListener('change', event => {
            window.mockBacklogCollect = event.target.checked;
        });
        document.body.append(source);
    });
    await page.waitForFunction(() => document.querySelector('#hundredlog-view-settings')?.parentElement.id === 'sr-backlog-settings-slot');
    assert.equal(await page.locator('#hundredlog-test-collect').isVisible(), true);
    await page.locator('#hundredlog-test-collect').check();
    assert.equal(await page.evaluate(() => mockBacklogCollect), true);
    assert.equal(await page.locator('#hundredlog-extraction-profile').isVisible(), false);
    await page.locator('#sr-settings-tab-shared').click();
    assert.equal(await page.locator('#hundredlog-extraction-profile').isVisible(), true);
    await page.locator('#hundredlog-auto-memory').check();
    assert.equal(await page.evaluate(() => mockBacklogEnabled), true);
    assert.equal(await page.locator('#hundredlog-review-enabled').isVisible(), false);
    assert.equal(await page.locator('#sr-backlog-enabled-placeholder').isVisible(), false);

    for (const width of [320, 390, 1280]) {
        await setViewportSize({ width, height: 850 });
        for (const name of ['shared', 'scene', 'backlog']) {
            await page.locator(`#sr-settings-tab-${name}`).click();
            assert.equal(await page.locator('#scene-reader-dialog').evaluate(node => node.scrollWidth > node.clientWidth + 2), false);
            assert.equal(await page.locator(`#sr-settings-${name}`).evaluate(node => node.scrollWidth > node.clientWidth + 2), false);
        }
    }
    await page.locator('#sr-close').click();
    await page.waitForFunction(() => document.querySelector('#hundredlog-view-settings')?.parentElement.id === 'hundredlog-test-home');
    assert.equal(await page.locator('#hundredlog-view-settings').getAttribute('hidden'), '');
    assert.equal(await page.locator('#hundredlog-extraction-profile').evaluate(node => Boolean(node.closest('#hundredlog-view-settings'))), true);
    assert.equal(await page.locator('#hundredlog-auto-memory').isChecked(), true);
    await page.locator('#hundredlog-test-home').evaluate(node => node.remove());
    store.settings.global.showChatIcon = false;
    await page.reload();
    await page.locator('#scene-reader-quick-button').waitFor();
    assert.equal(await page.locator('#scene-reader-quick-button').isVisible(), true, 'legacy icon setting no longer hides the entry');
    await page.locator('#scene-reader-quick-button').click();
    await page.locator('#sr-settings-button').click();
    await page.locator('#sr-settings-tab-shared').click();
    await page.locator('#sr-settings-tab-shared').press('End');
    assert.equal(await page.locator('#sr-settings-tab-backlog').getAttribute('aria-selected'), 'true');
    await page.locator('#sr-settings-tab-backlog').press('Home');
    await setViewportSize({ width: 1280, height: 900 });
    await mkdir(path.join(root, 'artifacts'), { recursive: true });
    await page.screenshot({ path: path.join(root, 'artifacts/settings-shared.png') });
    await page.locator('#sr-settings-tab-scene').click();
    await page.screenshot({ path: path.join(root, 'artifacts/settings-scene.png') });
    assert.equal(store.settings.global.enabled, true);
    assert.equal(store.settings.global.autoJudge, true);
    console.log('Settings tabs passed: saved controls, keyboard navigation, late 100LOG mounting, original event handlers, restoration and mobile layout.');
}
