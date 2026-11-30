// Data needed to run the same prompt builders after the originating page closes.
// API credentials stay in SillyTavern's server secret store.
import {sha256Fallback} from '../shared/security.js';
export async function captureServerSnapshot(context,{input='',generationOptions={},rawInput=false,pendingAttachments={},macroSeed,preparedKind}={}) {
    const [native,openai,world,textgen,models,presets,i18n,kobold,novel,horde,persona,system]=await Promise.all([
        import('/script.js'),import('/scripts/openai.js'),import('/scripts/world-info.js'),
        import('/scripts/textgen-settings.js'),import('/scripts/textgen-models.js'),
        import('/scripts/preset-manager.js'),import('/scripts/i18n.js'),
        import('/scripts/kai-settings.js'),import('/scripts/nai-settings.js'),import('/scripts/horde.js'),
        import('/scripts/personas.js'),import('/scripts/system-messages.js'),
    ]);
    const members=context.groupId?context.groups.find(group=>String(group.id)===String(context.groupId))?.members:undefined;
    for(let index=0;index<context.characters.length;index++)if(context.characters[index]?.shallow&&
        (members?.includes(context.characters[index].avatar)||index===Number(context.characterId)))await native.unshallowCharacter(index);
    const manager=openai.promptManager||context.promptManager;
    const mediaData={},mediaMetadata={};
    const media=[...(context.chat||[]).flatMap(message=>message.extra?.media||[]),...(pendingAttachments.media||[])];
    if(media.length) {
        const utils=await import('/scripts/utils.js');
        for(const item of media) {
            const url=String(item.url||'');if(!url)continue;
            const remote=/^https?:/i.test(url)&&new URL(url).origin!==location.origin;
            const ephemeral=url.startsWith('blob:');
            const duration=item.type==='audio'||item.type==='video';
            const image=item.type==='image';
            const svg=image&&/(?:^data:image\/svg\+xml|\.svg(?:[?#]|$))/i.test(url);
            if(!remote&&!ephemeral&&!duration&&!svg)continue;
            let data,converted=false;
            try {
                if(url.startsWith('data:'))data=url;
                else {const response=await fetch(url,{signal:AbortSignal.timeout(30000)});if(!response.ok)continue;data=await utils.getBase64Async(await response.blob());}
                // The browser's native SVG decoder is needed only while accepting
                // this attachment. The detached worker receives the resulting pixels.
                if(image&&data.startsWith('data:image/svg+xml')){data=await utils.createThumbnail(data,null,null);converted=true;}
            }catch{continue;} // The upstream media builder skips unavailable attachments.
            if(remote||ephemeral||converted)mediaData[url]=data;
            if(duration) {
                // The upstream prompt builder uses its normal token estimate if metadata cannot be decoded.
                try{mediaMetadata[sha256Fallback(data)]={duration:await (item.type==='audio'?utils.getAudioDurationFromDataURL(data):utils.getVideoDurationFromDataURL(data))};}catch{}
            }
        }
    }
    const presetData={},presetNames={};
    for(const api of ['openai','textgenerationwebui','kobold','novel','instruct','context','sysprompt','reasoning']) {
        const service=presets.getPresetManager(api);
        if(!service)continue;
        presetData[api]=service.getPresetList();
        presetNames[api]=service.getSelectedPresetName();
    }
    const result={protocol:1,pageOrigin:location.origin,mediaData,mediaMetadata,rawInput,pendingAttachments,preparedKind,macroSeed:rawInput?undefined:macroSeed,
        userAvatar:persona.user_avatar,systemGeneric:system.system_messages[system.system_message_types.GENERIC],
        context:Object.fromEntries(['characterId','chatId','groupId','mainApi','name1','name2','onlineStatus'].map(key=>[key,context[key]])),
        characters:context.characters,groups:context.groups,eventTypes:context.eventTypes,
        powerUserSettings:context.powerUserSettings,chatCompletionSettings:context.chatCompletionSettings,
        textCompletionSettings:context.textCompletionSettings,extensionSettings:context.extensionSettings,
        extensionPrompts:context.extensionPrompts,accountStorage:context.accountStorage.getState(),
        promptConfiguration:manager?.configuration,activeCharacter:manager?.activeCharacter,
        worldInfoSettings:{...world.getWorldInfoSettings(),selected_world_info:world.selected_world_info},
        modelList:openai.model_list,proxies:openai.proxies,openRouterModels:models.openRouterModels,
        kaiSettings:kobold.kai_settings,kaiFlags:kobold.kai_flags,naiSettings:novel.nai_settings,novelData:novel.novel_data,
        hordeSettings:horde.horde_settings,
        maxContext:native.getMaxContextTokens(),amountGen:native.getMaxResponseTokens(),
        presets:presetData,presetNames,locale:i18n.getCurrentLocale(),timezone:Intl.DateTimeFormat().resolvedOptions().timeZone,
        input,generationOptions,authorNote:document.getElementById('extension_floating_prompt')?.value||'',
        firstDisplayedMessage:Number(document.querySelector('#chat .mes')?.getAttribute('mesid')||0),
        dynamicTemperatureTypes:document.getElementById('dynatemp_block_ooba')?.dataset?.tgType||'',
        localStorage:{mancer_server:localStorage.getItem('mancer_server')},
        bannedInMacros:textgen.textgenerationwebui_banned_in_macros,
        vaultEnabled:Boolean(globalThis.KnowledgeVaultV1?.isEnabled?.()),
    };
    return JSON.parse(JSON.stringify(result));
}
