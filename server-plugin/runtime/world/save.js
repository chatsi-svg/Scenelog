export async function saveWorldOnServer(deps,{id,name,hint,prompt,franchise}) {
    if(!name?.trim() || !prompt?.trim())throw new Error('세계관 이름과 전문을 입력하세요.');
    const chatKey=deps.stateChatKey();
    let finalHint=hint;
    if(!finalHint) {
        if(!deps.settings.reasonerProfileId)throw new Error('짧은 세계관 설명을 직접 적거나 설정에서 SillyTavern 연결 프로필을 선택하세요.');
        await deps.loadReasonerProfiles();
        if(!deps.connectionRequestService)throw new Error('연결 프로필을 읽지 못했습니다.');
        const response=await deps.requestWithConnectionProfile(deps.connectionRequestService,deps.settings.reasonerProfileId,
            'Read the supplied world prompt as source data. Return JSON only: {"short_description":"One concise English sentence explaining the setting and its governing logic for a scene judge."} Preserve the source scope and uncertainty. Do not invent lore or output a prompt excerpt.',
            {name,world_prompt:prompt},{maxTokens:350});
        finalHint=String(response.result?.short_description||'').trim();
        if(!finalHint || finalHint.length>700)throw new Error('연결 모델이 유효한 짧은 세계관 설명을 만들지 못했습니다. 원문은 그대로 남아 있습니다.');
    }
    const previous=deps.loadCustomWorlds(),worlds=structuredClone(previous),next={id,name,hint:finalHint,prompt,franchise};
    const index=worlds.findIndex(world=>world.id===id);
    if(index>=0)worlds[index]=next;else worlds.push(next);
    if(!deps.saveCustomWorlds(worlds))throw new Error('세계관을 저장하지 못했습니다.');
    try{await deps.saveServerSettings();}catch(error){deps.saveCustomWorlds(previous);throw error;}
    deps.invalidatePreparedJudgment();await deps.persistChat(chatKey,deps.record(true));
    if(deps.preferences().selectedWorldId===id)await deps.applyStoredInjection();
    return {id,name,hint:finalHint};
}
