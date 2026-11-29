const STORAGE_KEY = 'sceneReader.fontSize.v1';

export function bindFontSize({ dialog, window }) {
    const slider = dialog.querySelector('#sr-font-size');
    const output = dialog.querySelector('#sr-font-size-value');
    let storage;
    const normalize = value => {
        const number = Number(value);
        return value === null || value === '' || !Number.isFinite(number) ? 100 : Math.min(120, Math.max(80, Math.round(number / 5) * 5));
    };
    function apply(value, save = false) {
        const percent = normalize(value), zoom = percent / 100;
        dialog.dataset.largeText = String(percent > 100);
        dialog.style.setProperty('--sr-font-zoom', String(zoom));
        dialog.style.setProperty('--sr-text-scale', String(.9 * zoom));
        dialog.style.setProperty('--sr-text-min', `${10 * zoom}px`);
        slider.value = String(percent);
        slider.setAttribute('aria-valuetext', `${percent}%`);
        output.textContent = `${percent}%`;
        if (save) {
            try { storage?.setItem(STORAGE_KEY, String(percent)); } catch { /* Keep live sizing usable if storage is blocked. */ }
        }
    }
    let saved = null;
    try { storage = window.localStorage; saved = storage.getItem(STORAGE_KEY); } catch { /* Start at the default when storage is unavailable. */ }
    apply(saved);
    slider.addEventListener('input', () => apply(slider.value, true));
    dialog.querySelector('#sr-font-size-reset').addEventListener('click', () => apply(100, true));
}
