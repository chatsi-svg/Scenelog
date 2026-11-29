import { checkFontSize } from './browser-font-size.mjs';
import assert from 'node:assert/strict';
import { readFile, mkdir } from 'node:fs/promises';
import path from 'node:path';

export async function checkUiSpacing(page, setViewportSize, root) {
    const html = await readFile(path.join(root, 'src/vendor/100log/settings.html'), 'utf8');
    const css = await readFile(path.join(root, 'src/vendor/100log/style.css'), 'utf8');
    await page.evaluate(({ html, css }) => {
        const style = document.createElement('style');
        style.textContent = css;
        document.head.append(style);
        const home = document.createElement('div');
        home.hidden = true;
        home.innerHTML = html;
        home.querySelector('#hundredlog-collection-ranges').innerHTML = '<div class="hundredlog-range-row"><code>&lt;Info_panel&gt;</code><code>&lt;/Info_panel&gt;</code><button class="menu_button">삭제</button></div>';
        document.body.append(home);
        localStorage.setItem('scene-reader-owner-unlocked-v1', 'yes');
        window.cleanupClicks = 0;
        home.querySelector('#hundredlog-cleanup-now').addEventListener('click', () => window.cleanupClicks++);
    }, { html, css });
    await page.locator('#scene-reader-quick-button').click();
    await mkdir(path.join(root, 'artifacts'), { recursive: true });
    const rect = selector => page.locator(selector).evaluate(node => {
        const { x, y, width, height, bottom, right } = node.getBoundingClientRect();
        return { x, y, width, height, bottom, right };
    });
    const checkCheckboxSizes = async () => {
        const boxes = await page.locator('#scene-reader-dialog input[type="checkbox"]:visible').evaluateAll(nodes => nodes.map(node => {
            const box = node.getBoundingClientRect();
            const label = node.closest('label') || node.parentElement;
            return { width: box.width, height: box.height, font: parseFloat(getComputedStyle(label).fontSize) };
        }));
        assert.ok(boxes.length > 0);
        for (const box of boxes) {
            assert.ok(box.width >= 12 && box.width <= 14 && Math.abs(box.width - box.height) < 1, 'checkbox stays small and square');
            assert.ok(box.width <= box.font + 2, 'checkbox follows label text size');
        }
    };
    for (const theme of ['light', 'dark']) {
        await page.evaluate(theme => {
            const values = theme === 'light'
                ? ['#423c41', '#f6f2f4', '#bbaeb8', '#82717f']
                : ['#eee', '#25252b', '#666', '#9cbfff'];
            ['BodyColor', 'BlurTintColor', 'BorderColor', 'QuoteColor'].forEach((key, i) => document.documentElement.style.setProperty('--SmartTheme' + key, values[i]));
        }, theme);
        for (const width of [320, 390, 560, 1280]) {
            await setViewportSize({ width, height: 850 });
            for (const workspace of ['scene', 'backlog']) {
                await page.locator('#sr-workspace-' + workspace).click();
                await page.locator('#sr-settings-button').click();
                assert.equal(await page.locator('#sr-workspace-scene-panel').isVisible(), false, 'settings must release the empty scene workspace');
                const main = await rect('.sr-main'), settings = await rect('#sr-tab-settings');
                const notices = await page.locator('.sr-main > :not(#sr-tab-settings):not(#sr-tab-backlog):not(#sr-workspace-scene-panel)').evaluateAll(nodes => nodes.reduce((height, node) => { const style = getComputedStyle(node); return height + node.getBoundingClientRect().height + (style.display === 'none' ? 0 : (parseFloat(style.marginTop) || 0) + (parseFloat(style.marginBottom) || 0)); }, 0));
                assert.ok(settings.y - main.y - notices < 2, 'settings must start immediately after visible status notices');
                assert.ok(settings.height > main.height - notices - 2, 'settings must use the available height');
            }
            for (const name of ['shared', 'scene', 'backlog']) {
                await page.locator('#sr-settings-tab-' + name).click();
                await checkCheckboxSizes();
                assert.equal(await page.locator('#sr-settings-' + name).evaluate(node => node.scrollWidth > node.clientWidth + 2), false, name + ' must fit horizontally');
            }
            await page.locator('#sr-settings-tab-shared').click();
            const developer = await rect('.sr-developer-lock');
            const card = await rect('#sr-data-cleanup');
            assert.ok(Math.abs(developer.width - card.width) < 2, 'developer card must match other card widths');
            assert.ok(developer.height <= 42, 'collapsed developer mode must stay compact');
            assert.equal(await page.locator('.sr-developer-lock > summary').evaluate(node => getComputedStyle(node).textAlign), 'left');
            await page.locator('.sr-developer-lock').evaluate(node => { node.open = true; });
            assert.equal(await page.locator('#sr-owner-status').isVisible(), false, 'unlocked status takes no space');
            for (const expanded of [false, true]) {
                await page.locator('#sr-hub-trace-panel, #sr-backlog-diagnostics-panel').evaluateAll((nodes, open) => nodes.forEach(node => { node.open = open; }), expanded);
                const trace = await rect('#sr-hub-trace-panel'), backlog = await rect('#sr-backlog-diagnostics-panel');
                assert.ok(Math.abs(trace.x - backlog.x) < 1 && Math.abs(trace.width - backlog.width) < 1, 'developer panels align when closed and open');
                assert.ok(backlog.y - trace.bottom >= 7, 'developer panels have a visible gap');
                if (!expanded) assert.ok(trace.height <= 40 && backlog.height <= 40, 'diagnostic headings use compact borders');
                else {
                    const log = await rect('#sr-hub-run-trace'), native = await rect('#hundredlog-diagnostics-log');
                    assert.ok(Math.abs(log.width - native.width) < 1 && log.height === native.height, 'both log boxes share dimensions');
                    assert.equal(await page.locator('.sr-developer-lock').evaluate(node => node.scrollWidth > node.clientWidth + 1), false);
                    if (width === 390) await page.locator('.sr-developer-lock').screenshot({ path: path.join(root, `artifacts/ui-diagnostics-${theme}.png`) });
                }
            }
            await page.locator('.sr-developer-lock').evaluate(node => { node.open = false; });
            assert.equal(await page.locator('#sr-enabled + span').evaluate(node => getComputedStyle(node).fontWeight), '400');
            await page.locator('#sr-room-link').evaluate(node => { node.hidden = false; });
            const room = await rect('#sr-room-link');
            const story = await rect('#sr-shared-storage .sr-action-row button:last-child');
            assert.ok(Math.abs(room.y - story.y) < 1 && story.x > room.right, 'room and story actions share a row');
            assert.equal(await page.locator('#sr-scene-model-settings > h3').innerText(), '씬판독기 모델-키 설정');
            assert.equal(await page.locator('#sr-backlog-model-settings > h3').innerText(), '100로그 모델-키 설정');
            assert.deepEqual(await page.locator('#sr-backlog-connections-slot > .sr-connection-pane > h4').allTextContents(), ['JEV 검수 연결', '연결 프로필', '임베딩 연결']);
            assert.equal(await page.locator('#scene-reader-dialog').evaluate(node => node.textContent.includes('백로그')), false);
            const connectionGaps = await page.locator('#sr-backlog-connections-slot .sr-connection-pane').evaluateAll(cards => cards.flatMap(card => {
                const label = card.querySelector(':scope > .hundredlog-label');
                return label ? [label.getBoundingClientRect().top - card.querySelector('h4').getBoundingClientRect().bottom] : [];
            }));
            assert.ok(connectionGaps.length >= 2 && connectionGaps.every(gap => gap <= 9), 'backlog service labels stay close to headings: ' + connectionGaps.join(','));
            if (width === 390) await page.locator('#sr-backlog-model-settings').screenshot({ path: path.join(root, `artifacts/ui-100log-models-${theme}.png`) });
            await page.locator('#sr-settings-tab-scene').click();
            await page.locator('#sr-injection-placement').evaluate(node => { node.open = true; });
            const placementGaps = await page.locator('#sr-injection-placement > label').evaluateAll(labels => labels.map(label => label.nextElementSibling.getBoundingClientRect().top - label.getBoundingClientRect().bottom));
            assert.ok(placementGaps.every(gap => gap >= 4 && gap <= 7), 'placement labels have consistent field spacing');
            if (width === 390) await page.locator('#sr-injection-placement').screenshot({ path: path.join(root, `artifacts/ui-placement-${theme}.png`) });
            await page.locator('#sr-settings-tab-backlog').click();
            const cleanup = await rect('#hundredlog-cleanup-threshold'), cleanButton = await rect('#hundredlog-cleanup-now');
            assert.ok(Math.abs(cleanup.y + cleanup.height/2 - cleanButton.y - cleanButton.height/2) < 2, 'clean now sits beside the threshold');
            for (const id of ['hundredlog-analysis-interval', 'hundredlog-memory-limit']) {
                const number = await rect('#' + id);
                assert.ok(Math.abs(number.width - cleanup.width) < 1 && number.height === cleanup.height, 'collection number inputs share dimensions');
            }
            const unit = await rect('.sr-backlog-cleanup-field > span');
            assert.ok(cleanButton.x - unit.right >= 11, 'cleanup action is separated from the unit');
            const rowGaps = await page.locator('.sr-backlog-collection-card').evaluate(node => {
                const rows = [...node.children].filter(child => child.getBoundingClientRect().height > 0).map(child => child.getBoundingClientRect());
                return rows.slice(1).map((row, i) => row.top - rows[i].bottom);
            });
            assert.ok(rowGaps.every(gap => Math.abs(gap - 8) < 1), 'collection rows have equal spacing: ' + rowGaps.join(','));
            if (width === 390) await page.locator('.sr-backlog-collection-card').screenshot({ path: path.join(root, `artifacts/ui-collection-${theme}.png`) });
            await page.locator('#sr-settings-tab-shared').click();

            const title = await rect('#sr-data-cleanup > h3');
            const help = await rect('#sr-data-cleanup > details');
            assert.ok(help.y - title.bottom <= 8, 'cleanup help must sit below its heading');
            for (const id of ['sr-copy-debug', 'sr-settings-button', 'sr-close']) {
                const button = await rect('#' + id);
                assert.ok(Math.abs(button.width - button.height) < 1, id + ' must be circular');
            }
            await page.locator('#sr-retrieval-provider').selectOption('palm');
            const key = await rect('#sr-retrieval-key'), status = await rect('#sr-retrieval-key-status');
            assert.ok(status.y >= key.bottom && status.y - key.bottom <= 10, 'key status belongs immediately below the input');
            await page.locator('#sr-settings-tab-backlog').click();
            const padding = await page.locator('.hundredlog-range-row code').first().evaluate(node => ({ x: parseFloat(getComputedStyle(node).paddingLeft), y: parseFloat(getComputedStyle(node).paddingTop) }));
            assert.ok(padding.x >= 8 && padding.y >= 6, 'saved tags need breathing room');
            await page.locator('#sr-workspace-scene').click();
            await page.locator('[data-sr-tab="conflict"]').click();
            const owner = await rect('#sr-owner-card'), heading = await rect('#sr-owner-card > summary');
            assert.ok(Math.abs(owner.height - developer.height) < 1, 'both developer cards have the same collapsed height');
            assert.ok(Math.abs(owner.y + owner.height / 2 - heading.y - heading.height / 2) < 1, 'developer heading is vertically centered');
            assert.equal(await page.locator('#sr-owner-card > summary').evaluate(node => getComputedStyle(node).textAlign), 'left');
            await page.locator('#sr-owner-card > summary').click();
            assert.equal(await page.locator('.sr-owner-body').isVisible(), true, 'compact developer card still expands');
            await page.locator('#sr-owner-card > summary').click();
            if (width === 390) {
                await page.locator('#sr-owner-card').scrollIntoViewIfNeeded();
                await page.screenshot({ path: path.join(root, `artifacts/ui-conflict-developer-${theme}.png`) });
            }
            await page.locator('[data-sr-tab="flow"]').click();
            await checkCheckboxSizes();
            const mode = await rect('#sr-spontaneous-mode');
            const chanceLabels = ['sr-advanced-style', 'sr-appearance-chance'];
            for (const id of chanceLabels) {
                const label = await rect(`label[for="${id}"]`), field = await rect('#' + id);
                assert.ok(Math.abs(label.y - mode.bottom - 10) < 1, 'probability row has 10px separation from previous select');
                assert.ok(Math.abs(field.y - label.bottom - 5) < 1, 'probability label has 5px space before select');
            }
            for (const id of ['sr-relationship-pace', 'sr-resolution-pace']) {
                const label = await rect(`label[for="${id}"]`), field = await rect('#' + id);
                assert.ok(Math.abs(field.y - label.bottom - 5) < 1, 'paired flow fields share label spacing');
            }
            if (width === 390) {
                await page.locator('.sr-opportunity-controls').scrollIntoViewIfNeeded();
                await page.screenshot({ path: path.join(root, `artifacts/ui-probability-${theme}.png`) });
            }
            await page.locator('[data-sr-tab="characters"]').click();
            await checkCheckboxSizes();
            const summary = await rect('.sr-injection-settings > summary');
            const label = await rect('label[for="sr-character-volume"]');
            assert.ok(label.y - summary.bottom <= 9, 'injection fields must start close to the summary');
            const select = await rect('#sr-character-volume');
            const npc = await rect('label[for="sr-npc-record-limit"]');
            assert.ok(select.y - label.bottom >= 4, 'label needs space before its field');
            assert.ok(npc.y - select.bottom >= 6, 'NPC settings need separation from the previous field');
            const checkbox = await rect('#sr-user-impersonation');
            const text = await rect('#sr-user-impersonation + span');
            assert.ok(text.x - checkbox.right >= 4 && text.x - checkbox.right <= 8, 'checkbox label must remain adjacent');
            await page.locator('#sr-workspace-backlog').click();
            assert.equal(await page.locator('#sr-workspace-scene-panel').isVisible(), false);
            assert.equal(await page.locator('#sr-tab-backlog').evaluate(node => node.scrollWidth > node.clientWidth + 2), false);
            const overview = await page.locator('#sr-tab-backlog .hundredlog-overview').evaluate(node => getComputedStyle(node).borderRadius);
            assert.equal(overview, '9px', 'backlog uses the reader card shape');
            if (width === 390) {
                await page.screenshot({ path: path.join(root, `artifacts/ui-backlog-${theme}.png`) });
                await page.locator('#sr-settings-button').click();
                await page.locator('#sr-settings-tab-shared').click();
                await page.locator('#sr-tab-settings').evaluate(node => { node.scrollTop = 0; });
                await page.screenshot({ path: path.join(root, `artifacts/ui-settings-${theme}.png`) });
                await page.locator('.sr-developer-lock').screenshot({ path: path.join(root, `artifacts/ui-developer-${theme}.png`) });
                await page.locator('#sr-workspace-scene').click();
                await page.locator('[data-sr-tab="characters"]').click();
                await page.locator('.sr-injection-settings').screenshot({ path: path.join(root, `artifacts/ui-injection-${theme}.png`) });
            }
        }
    }
    await page.locator('#sr-settings-button').click();
    await page.locator('#sr-settings-tab-backlog').click();
    await page.locator('#hundredlog-cleanup-now').click();
    assert.equal(await page.evaluate(() => cleanupClicks), 1, 'moving the cleanup button preserves its handler');
    await page.locator('#sr-close').click();
    await page.waitForFunction(() => document.getElementById('hundredlog-cleanup-now')?.parentElement.classList.contains('hundredlog-actions'));
    assert.equal(await page.locator('#hundredlog-cleanup-now').evaluate(node => node.parentElement.className), 'hundredlog-actions', 'closing restores the original button location');
    await checkFontSize(page, setViewportSize, root);
    console.log('UI spacing passed: both workspaces → settings, 4 widths × 2 themes, card spacing, key status, tags, circles, injection fields and checkbox alignment.');
}
