// Derived from SillyTavern 1.19.1 under AGPL-3.0. See LICENSE.
const DEFAULT_REASONING_TEMPLATE="Think XML";
export const powerDefaults={auto_continue: {
        enabled: false,
        allow_chat_completions: false,
        target_length: 400,
    },reasoning: {
        name: DEFAULT_REASONING_TEMPLATE,
        auto_parse: false,
        add_to_prompts: false,
        auto_expand: false,
        show_hidden: false,
        prefix: '<think>',
        suffix: '</think>',
        separator: '\n',
        max_additions: 1,
    }};
