export const CHARACTER_SELECTION_MODES = Object.freeze({strict:'엄격',balanced:'균형',rich:'풍부'});
export const normalizeCharacterSelection = value => Object.hasOwn(CHARACTER_SELECTION_MODES,value) ? value : 'balanced';
export function characterSelectionPolicy(value) {
    return {
        strict: 'Selection scope: prioritize records that directly shape the present response, choice or interpretation. Implicit narrative evidence counts; explicit trait words or dramatic events are unnecessary. Omit optional texture.',
        balanced: 'Selection scope: include direct grounds and indirect records that concretely shape feelings, relationships or expression in this interaction. Subtle and ordinary reactions count; explicit trait words are unnecessary.',
        rich: 'Selection scope: also allow fitting humor, interests, habits and expression that can give this interaction individuality. Select useful distinctions, not several versions of the same point; no quota or random additions.',
    }[normalizeCharacterSelection(value)];
}
