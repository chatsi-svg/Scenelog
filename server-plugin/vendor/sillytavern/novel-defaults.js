// Derived from SillyTavern 1.19.1 under AGPL-3.0. See LICENSE.
export function createNovelDefaults(host) {
const default_preamble = '[ Style: chat, complex, sensory, visceral ]';

const default_order = [1, 5, 0, 2, 3, 4];

const nai_settings = {
    temperature: 1.5,
    repetition_penalty: 2.25,
    repetition_penalty_range: 2048,
    repetition_penalty_slope: 0.09,
    repetition_penalty_frequency: 0,
    repetition_penalty_presence: 0.005,
    tail_free_sampling: 0.975,
    top_k: 10,
    top_p: 0.75,
    top_a: 0.08,
    typical_p: 0.975,
    min_p: 0,
    math1_temp: 1,
    math1_quad: 0,
    math1_quad_entropy_scale: 0,
    min_length: 1,
    model_novel: 'clio-v1',
    preset_settings_novel: 'Talker-Chat-Clio',
    streaming_novel: false,
    preamble: default_preamble,
    prefix: '',
    banned_tokens: '',
    order: default_order,
    logit_bias: [],
    extensions: {},
};
return {
    get nai_settings() { return nai_settings; },
    syncContext() {
    },
};
}
