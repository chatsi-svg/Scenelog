export const CHARACTER_SELECTION_MODES = Object.freeze({strict:'엄격',balanced:'균형',rich:'풍부'});
export const normalizeCharacterSelection = value => Object.hasOwn(CHARACTER_SELECTION_MODES,value) ? value : 'balanced';
export function characterSelectionBudget(mode, fallbackChars, sourceVisibleToMain = true) {
    if (!mode || !Object.hasOwn(CHARACTER_SELECTION_MODES, mode)) return fallbackChars;
    if (sourceVisibleToMain === false) return mode === 'strict' ? Math.min(fallbackChars, 800) : fallbackChars;
    const cap = { strict: 500, balanced: 900, rich: 1600 }[mode];
    return Number.isFinite(cap) ? Math.min(fallbackChars, cap) : fallbackChars;
}
export function characterSelectionPolicy(value) {
    return {
        strict: 'Selection scope: select ONLY records strictly necessary to govern this person\'s immediate response, choice, or interpretation right now. Because the full character sheet is already present in the prompt, omit background context, indirect mood, and optional texture.',
        balanced: 'Selection scope: include direct grounds and indirect records that concretely shape feelings, relationships or expression in this interaction. Subtle and ordinary reactions count; avoid duplicating minor sheet details.',
        rich: 'Selection scope: also allow fitting humor, interests, habits and expression that can give this interaction individuality. Select useful distinctions, not several versions of the same point; no quota or random additions.',
    }[normalizeCharacterSelection(value)];
}
