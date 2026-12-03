import {withRequestLifetime} from './request-lifetime.js';

const credentialTypes = {express:'api_key_vertexai',full:'vertexai_service_account_json'};

function authenticationMode(state, id) {
    const matches = Object.entries(credentialTypes).filter(([, key]) =>
        Array.isArray(state?.[key]) && state[key].some(secret => secret?.id === id));
    return matches.length === 1 ? matches[0][0] : null;
}

// Resolve the selected profile's credential type, never the main chat's active
// key or auth settings. Secret values stay on the server; only IDs are inspected.
export async function vertexProfileConnection(ctx, profile, signal, {
    loadSecrets = () => import('/scripts/secrets.js'),
    loadManager = () => import('/scripts/preset-manager.js'),
} = {}) {
    signal?.throwIfAborted();
    const id = profile['secret-id'];
    if (!id) throw new Error('씬로그에서 선택한 Vertex 연결 프로필에 키가 지정되지 않았어요. 해당 프로필에서 사용할 키를 선택하고 프로필을 갱신해 주세요.');
    const secrets = await loadSecrets().catch(() => ({}));
    let mode = authenticationMode(secrets.secret_state, id);
    if (!mode) {
        // Refresh metadata when the browser has not loaded this key yet.
        // /read returns masked key metadata, unlike /view or /find.
        const state = await withRequestLifetime(async requestSignal => {
            const response = await fetch('/api/secrets/read', {
                method:'POST',headers:ctx.getRequestHeaders(),signal:requestSignal,
            });
            if (!response.ok) throw new Error('선택한 Vertex 프로필의 키 정보를 읽지 못했어요. 실리태번 서버 연결을 확인해 주세요.');
            return response.json();
        }, {signal,timeoutMs:5000,timeoutMessage:'선택한 Vertex 프로필의 키 정보 확인 시간이 초과됐어요.'});
        mode = authenticationMode(state, id);
    }
    if (!mode) throw new Error('씬로그에서 선택한 Vertex 연결 프로필의 저장된 키를 찾지 못했어요. 해당 프로필의 Vertex 키를 다시 선택하고 프로필을 갱신해 주세요.');

    // A preset is optional connection metadata, not an authentication prerequisite.
    let preset;
    if (profile.preset) {
        const getManager = ctx.getPresetManager || (await loadManager().catch(() => ({}))).getPresetManager;
        preset = getManager?.('openai')?.getCompletionPresetByName?.(profile.preset);
    }
    signal?.throwIfAborted();
    return {
        vertexai_auth_mode:mode,
        vertexai_region:profile['api-url'] || preset?.vertexai_region || 'us-central1',
        vertexai_express_project_id:mode === 'express' ? preset?.vertexai_express_project_id ?? '' : '',
    };
}
