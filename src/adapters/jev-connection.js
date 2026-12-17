export const NANO_JEV_MODELS = ['typesafe/jev-1.16', 'typesafe/jev-1.15', 'typesafe/jev-1.14', 'typesafe/jev-1.13'];
export const OFFICIAL_JEV_MODELS = ['jev-latest', 'jev-1.16.0', 'jev-1.15.0', 'jev-1.14.0', 'jev-1.13.0'];
export const isValidNanoJevModel = model => typeof model === 'string' && /^typesafe\/jev-[a-z0-9._-]{1,40}$/i.test(model);
export const isValidOfficialJevModel = model => typeof model === 'string' && /^jev-(?:latest|[a-z0-9._-]{1,40})$/i.test(model);
export function jevConnection(settings = {}, override = null) {
    const provider = (override ? override.provider : settings.jevConnection) === 'nanogpt' ? 'nanogpt' : 'typesafe';
    const model = override?.model || settings.jevNanoModel || 'typesafe/jev-1.14';
    if (provider === 'nanogpt' && !isValidNanoJevModel(model)) throw new Error('올바른 나노GPT Jev 모델을 선택하세요.');
    const official = override?.model || settings.jevOfficialModel || 'jev-latest';
    if(provider==='typesafe' && !isValidOfficialJevModel(official))throw new Error('올바른 공홈 Jev 모델을 선택하세요.');
    return {provider, model:provider === 'nanogpt' ? model : official};
}

export function jevRoute(provider) {
    return provider === 'nanogpt' ? '/nanogpt/systemone' : '/systemone';
}

export function sendStoredJev(connection, state, questions, headers, signal, request = fetch) {
    return request('/api/plugins/scene-reader-jev' + jevRoute(connection.provider), {
        method: 'POST',
        headers: {...headers, 'Content-Type':'application/json'},
        body: JSON.stringify({state, questions, model:connection.model}),
        signal,
    });
}
