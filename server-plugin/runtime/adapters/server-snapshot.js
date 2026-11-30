// Data needed to run the same prompt builders after the originating page closes.
// API credentials stay in SillyTavern's server secret store.
import {sha256Hex} from '../shared/security.js';
const mediaDurations=new Map();
export async function captureServerSnapshot(context,{input='',generationOptions={},rawInput=false,pendingAttachments={},macroSeed,preparedKind}={}) {
    const [native,openai,world,textgen,models,presets,i18n,kobold,novel,persona,system]=await Promise.all([
        import('/script.js'),import('/scripts/openai.js'),import('/scripts/world-info.js'),
        import('/scripts/textgen-settings.js'),import('/scripts/textgen-models.js'),
        import('/scripts/preset-manager.js'),import('/scripts/i18n.js'),
        import('/scripts/kai-settings.js'),import('/scripts/nai-settings.js'),
        import('/scripts/personas.js'),import('/scripts/system-messages.js'),
    ]);
    const manager=openai.promptManager||context.promptManager;
    const mediaData={},mediaMetadata={};
    const media=[...(context.chat||[]).flatMap(message=>message.extra?.media||[]),...(pendingAttachments.media||[])];
    if(media.length) {
        const utils=await import('/scripts/utils.js');
        const seen=new Set();
        for(const item of media) {
            const url=String(item.url||'');if(!url)continue;
            const remote=/^https?:/i.test(url)&&new URL(url).origin!==location.origin;
            const ephemeral=url.startsWith('blob:');
            const duration=item.type==='audio'||item.type==='video';
            const image=item.type==='image';
            const svg=image&&/(?:^data:image\/svg\+xml|\.svg(?:[?#]|$))/i.test(url);
            if(!remote&&!ephemeral&&!duration&&!svg)continue;
            const identity=item.type+'|'+url;
            if(seen.has(identity))continue;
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
                try{
                    const hash=await sha256Hex(data),key=item.type+hash;
                    let seconds=mediaDurations.get(key);
                    if(seconds===undefined){
                        seconds=await (item.type==='audio'?utils.getAudioDurationFromDataURL(data):utils.getVideoDurationFromDataURL(data));
                        if(Number.isFinite(seconds)){
                            mediaDurations.set(key,seconds);
                            if(mediaDurations.size>256)mediaDurations.delete(mediaDurations.keys().next().value);
                        }
                    }
                    mediaMetadata[hash]={duration:seconds};
                }catch{continue;}
            }
            seen.add(identity);
        }
    }
    const selectedPresets={};
    for(const api of ['openai','textgenerationwebui','kobold','novel','instruct','context','sysprompt','reasoning']) {
        const service=presets.getPresetManager(api);
        if(service)selectedPresets[api]=service.getSelectedPresetName();
    }
    const currentAvatar=context.groupId ? context.characters[context.characterId]?.avatar : undefined;
    const forcedAvatar=Number.isInteger(generationOptions.force_chid)
        ? context.characters[generationOptions.force_chid]?.avatar : undefined;
    const options={...generationOptions};
    delete options.force_chid;
    const activeCharacter=manager?.activeCharacter;
    const result={protocol:2,pageOrigin:location.origin,mediaData,mediaMetadata,rawInput,pendingAttachments,preparedKind,macroSeed:rawInput?undefined:macroSeed,
        userAvatar:persona.user_avatar,systemGeneric:system.system_messages[system.system_message_types.GENERIC],
        context:Object.fromEntries(['mainApi','name1','name2','onlineStatus'].map(key=>[key,context[key]])),
        currentAvatar,forcedAvatar,eventTypes:context.eventTypes,extensionPrompts:context.extensionPrompts,
        promptConfiguration:manager?.configuration,activeCharacter:activeCharacter && {
            id:activeCharacter.id,group:activeCharacter.group && {members:activeCharacter.group.members},
        },
        worldInfoSettings:{...world.getWorldInfoSettings(),selected_world_info:world.selected_world_info},
        modelList:openai.model_list,openRouterModels:models.openRouterModels,
        kaiFlags:kobold.kai_flags,novelData:novel.novel_data,
        maxContext:native.getMaxContextTokens(),amountGen:native.getMaxResponseTokens(),
        selectedPresets,locale:i18n.getCurrentLocale(),timezone:Intl.DateTimeFormat().resolvedOptions().timeZone,
        input,generationOptions:options,authorNote:document.getElementById('extension_floating_prompt')?.value||'',
        firstDisplayedMessage:Number(document.querySelector('#chat .mes')?.getAttribute('mesid')||0),
        dynamicTemperatureTypes:document.getElementById('dynatemp_block_ooba')?.dataset?.tgType||'',
        localStorage:{mancer_server:localStorage.getItem('mancer_server')},
        bannedInMacros:textgen.textgenerationwebui_banned_in_macros,
        vaultEnabled:Boolean(globalThis.KnowledgeVaultV1?.isEnabled?.()),
    };
    return JSON.parse(JSON.stringify(result));
}
