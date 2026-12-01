import assert from 'node:assert/strict';
import path from 'node:path';

export async function checkFontSize(page, setViewportSize, root) {
    const settings = async () => {
        await page.locator('#sr-workspace-scene').click();
        await page.locator('#sr-settings-button').click();
        await page.locator('#sr-settings-tab-shared').click();
    };
    const setSize = async value => page.locator('#sr-font-size').evaluate((node, value) => {
        node.value = String(value);
        node.dispatchEvent(new Event('input', { bubbles: true }));
    }, value);
    await page.locator('#scene-reader-quick-button').click();
    for (const theme of ['light', 'dark']) {
        await page.evaluate(theme => {
            const values = theme === 'light' ? ['#423c41', '#f6f2f4', '#bbaeb8', '#82717f'] : ['#eee', '#25252b', '#666', '#9cbfff'];
            ['BodyColor', 'BlurTintColor', 'BorderColor', 'QuoteColor'].forEach((key, i) => document.documentElement.style.setProperty('--SmartTheme' + key, values[i]));
        }, theme);
        for (const width of [320, 390, 560, 1280]) {
            await setViewportSize({ width, height: 850 });
            await settings();
            await setSize(100);
            const font = async selector => page.locator(selector).first().evaluate(node => parseFloat(getComputedStyle(node).fontSize));
            const base = await font('#sr-settings-shared h3');
            for (const value of [80, 120]) {
                await settings();
                await setSize(value);
                assert.equal(await page.locator('#sr-font-size-value').innerText(), `${value}%`);
                assert.ok(Math.abs(await font('#sr-settings-shared h3') - base * value / 100) < .1, 'text follows slider immediately');
                for (const tab of ['shared', 'scene', 'backlog']) {
                    await page.locator('#sr-settings-tab-' + tab).click();
                    assert.equal(await page.locator('#sr-settings-' + tab).evaluate(node => node.scrollWidth > node.clientWidth + 2), false, `${tab} fits at ${value}% / ${width}px`);
                }
                await page.locator('#sr-settings-tab-shared').click();
                const checkbox = await page.locator('#sr-master-enabled').evaluate(node => node.getBoundingClientRect().width);
                assert.ok(checkbox >= 12 * value / 100 - .1 && checkbox <= 14 * value / 100 + .1, 'checkbox follows text scale');
                if (width === 390 && value === 120) {
                    await page.locator('.sr-font-size-row').scrollIntoViewIfNeeded();
                    await page.screenshot({ path: path.join(root, `artifacts/ui-font-size-${theme}.png`) });
                }
                await page.locator('#sr-workspace-scene').click();
                for (const tab of ['flow', 'conflict', 'characters']) {
                    await page.locator(`[data-sr-tab="${tab}"]`).click();
                    assert.equal(await page.locator('#sr-tab-' + tab).evaluate(node => node.scrollWidth > node.clientWidth + 2), false, `${tab} fits at ${value}% / ${width}px`);
                }
                await page.locator('#sr-workspace-backlog').click();
                assert.equal(await page.locator('#sr-tab-backlog').evaluate(node => node.scrollWidth > node.clientWidth + 2), false);
            }
        }
    }
    await page.locator('#sr-close').click();
    await page.locator('#scene-reader-quick-button').click();
    await settings();
    assert.equal(await page.locator('#sr-font-size').inputValue(), '120', 'closing preserves font size');
    await page.reload();
    await page.locator('#scene-reader-quick-button').click();
    await settings();
    assert.equal(await page.locator('#sr-font-size').inputValue(), '120', 'reload restores font size');
    await page.locator('#sr-font-size').press('ArrowLeft');
    assert.equal(await page.locator('#sr-font-size-value').innerText(), '115%', 'styled slider remains keyboard operable');
    await page.locator('#sr-font-size-reset').click();
    assert.equal(await page.locator('#sr-font-size').inputValue(), '100');
    await page.reload();
    await page.locator('#scene-reader-quick-button').click();
    await settings();
    assert.equal(await page.locator('#sr-font-size').inputValue(), '100', 'reset is saved');
    await page.locator('#sr-close').click();
    console.log('Font size passed: live scaling, 2 themes × 4 widths, checkbox scale, close/reload persistence and reset.');
}
