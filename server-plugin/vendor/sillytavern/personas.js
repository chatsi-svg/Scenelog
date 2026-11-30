// Derived from SillyTavern 1.19.1 under AGPL-3.0. See LICENSE.
export function createPersonaRuntime(host) {
const persona_description_positions = {
    IN_PROMPT: 0,
    /**
     * @deprecated Use persona_description_positions.IN_PROMPT instead.
     */
    AFTER_CHAR: 1,
    TOP_AN: 2,
    BOTTOM_AN: 3,
    AT_DEPTH: 4,
    NONE: 9,
};
return {
    get persona_description_positions() { return persona_description_positions; },
    syncContext() {
    },
};
}
