export const WORLD_SELECTION_MODES = Object.freeze({strict:'엄격',balanced:'균형',rich:'풍부'});
export const normalizeWorldSelection = value => Object.hasOwn(WORLD_SELECTION_MODES,value) ? value : 'balanced';

export function worldSelectionPolicy(value) {
    const mode = normalizeWorldSelection(value);
    const instruction = {
        strict: 'Select only rules directly needed to determine the current action, interpretation, access or consequence. Omit optional setting texture.',
        balanced: 'Select directly relevant rules and indirect rules that concretely shape the present interaction, expectations or reactions. Omit background with no identifiable use here.',
        rich: 'Also allow indirectly relevant customs, ordinary life and world details that can naturally enrich present reactions or choices. Do not fill a quota or select unrelated background merely for variety.',
    }[mode];
    return {mode,instruction,yes: mode === 'strict'
        ? 'Its established condition holds and the rule directly constrains or explains the current interaction.'
        : mode === 'rich'
            ? 'Its established condition holds and the rule directly matters or offers a concrete, natural contribution to the current interaction.'
            : 'Its established condition holds and the rule directly matters or concretely shapes current expectations, choices or reactions.'};
}
