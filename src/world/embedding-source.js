import {ensureSharedWorld} from './shared-library.js';

export async function resolveEmbeddingWorld(selected,{signal,load=ensureSharedWorld}={}) {
    if(!selected)return {world:null,worldLoadStatus:'not_selected'};
    if(!selected.worldRef&&!selected.worldStub)return {worldLoadStatus:'local'};
    try {
        await load(selected.id,{signal});
        signal?.throwIfAborted();
    } catch(error) {
        if(signal?.aborted)throw signal.reason||error;
        throw Object.assign(new Error('선택한 세계관 원본을 불러오지 못했습니다. 저장된 원본과 기존 임베딩은 유지했습니다.'),{
            code:'EMBEDDING_WORLD_LOAD_FAILED',causeCode:error.code||'WORLD_LOAD_FAILED',cause:error});
    }
    // The shared loader updates the catalog; the caller reads its selected world again.
    return {worldLoadStatus:'loaded'};
}
