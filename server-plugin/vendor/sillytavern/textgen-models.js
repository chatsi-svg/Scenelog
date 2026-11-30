// Derived from SillyTavern 1.19.1 under AGPL-3.0. See LICENSE.
export function createTextgenModelRuntime(host) {
let {textgen_settings, tokenizers} = host;

let openRouterModels = host.openRouterModels;

let dreamGenModels = [];

function getCurrentOpenRouterModelTokenizer() {
    const modelId = textgen_settings.openrouter_model;
    const model = openRouterModels.find(x => x.id === modelId);
    if (modelId?.includes('jamba')) {
        return tokenizers.JAMBA;
    }
    switch (model?.architecture?.tokenizer) {
        case 'Llama2':
            return tokenizers.LLAMA;
        case 'Llama3':
            return tokenizers.LLAMA3;
        case 'Yi':
            return tokenizers.YI;
        case 'Mistral':
            return tokenizers.MISTRAL;
        case 'Gemini':
            return tokenizers.GEMMA;
        case 'Claude':
            return tokenizers.CLAUDE;
        case 'Cohere':
            return tokenizers.COMMAND_R;
        case 'Qwen':
            return tokenizers.QWEN2;
        default:
            return tokenizers.OPENAI;
    }
}

function getCurrentDreamGenModelTokenizer() {
    const modelId = textgen_settings.dreamgen_model;
    const model = dreamGenModels.find(x => x.id === modelId);
    if (model.id.startsWith('lucid-v1-medium') || model.id.startsWith('lucid-v1-base')) {
        return tokenizers.MISTRAL;
    } else if (model.id.startsWith('lucid-v1-extra-large') || model.id.startsWith('lucid-v1-max')) {
        return tokenizers.LLAMA3;
    } else {
        return tokenizers.MISTRAL;
    }
}
return {
    get getCurrentDreamGenModelTokenizer() { return getCurrentDreamGenModelTokenizer; },
    get getCurrentOpenRouterModelTokenizer() { return getCurrentOpenRouterModelTokenizer; },
    syncContext() {
        textgen_settings = host.textgen_settings;
        tokenizers = host.tokenizers;
        openRouterModels = host.openRouterModels;
    },
};
}
