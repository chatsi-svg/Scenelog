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
    }, { html, css });
    await page.locator('#scene-reader-quick-button').click();
    await mkdir(path.join(root, 'artifacts'), { recursive: true });
    const rect = selector => page.locator(selector).evaluate(node => {
        const { x, y, width, height, bottom, right } = node.getBoundingClientRect();
        return { x, y, width, height, bottom, right };
    });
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
                assert.equal(await page.locator('#sr-settings-' + name).evaluate(node => node.scrollWidth > node.clientWidth + 2), false, name + ' must fit horizontally');
            }
            await page.locator('#sr-settings-tab-shared').click();
            const developer = await rect('.sr-developer-lock');
            const card = await rect('#sr-data-cleanup');
            assert.ok(Math.abs(developer.width - card.width) < 2, 'developer card must match other card widths');
            assert.ok(developer.height <= 42, 'collapsed developer mode must stay compact');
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
            await page.locator('[data-sr-tab="characters"]').click();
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
    console.log('UI spacing passed: both workspaces → settings, 4 widths × 2 themes, card spacing, key status, tags, circles, injection fields and checkbox alignment.');
}
