import {createSTRuntime,createStorage,createEventSource} from './st-runtime.mjs';
import execution from '../execution.cjs';
import {buildTextPrompt} from '../vendor/sillytavern/text-prompt.js';
import {decodeDataURL} from './media.mjs';

export async function createApplication({input,rows,request,report,serverRoot,checkpoint=async()=>{}}) {
    const snapshot=input.snapshot;
    if(!snapshot || !Array.isArray(snapshot.characters) || !snapshot.eventTypes)
        throw Object.assign(new Error('Native configuration snapshot is missing'),{code:'TURN_CONFIG_REQUIRED'});
    const [header,...chat]=structuredClone(rows);
    const context={...snapshot.context,characters:snapshot.characters,groups:snapshot.groups||[],
        chat,chatMetadata:header.chat_metadata||{},extensionPrompts:structuredClone(snapshot.extensionPrompts||{}),
        extensionSettings:structuredClone(snapshot.extensionSettings),
        powerUserSettings:structuredClone(snapshot.powerUserSettings),
        chatCompletionSettings:structuredClone(snapshot.chatCompletionSettings),
        textCompletionSettings:structuredClone(snapshot.textCompletionSettings),
        accountStorage:createStorage(snapshot.accountStorage),eventTypes:snapshot.eventTypes,eventSource:createEventSource(),
        getRequestHeaders:()=>({'Content-Type':'application/json'}),
        saveMetadata:async()=>{},saveMetadataDebounced(){},saveChat:async()=>{},saveSettingsDebounced(){},
        updateMessageBlock(){},reloadCurrentChat:async()=>{},
    };
    if(snapshot.macroSeed&&!snapshot.rawInput) {
        context.chatMetadata.variables=structuredClone(snapshot.macroSeed.variables||{});
        context.extensionSettings.variables={...context.extensionSettings.variables,global:structuredClone(snapshot.macroSeed.global||{})};
        context.accountStorage=createStorage(snapshot.macroSeed.accountStorage||{});
    }
    globalThis.fetch=async(input,options={})=>{
        if(!options.method || options.method==='GET') {
            const cached=snapshot.mediaData?.[String(input)];
            if(cached){const {type,data}=decodeDataURL(cached);return new Response(data,{headers:{'Content-Type':type}});}
        }
        if(snapshot.pageOrigin) {
            const url=new URL(String(input),snapshot.pageOrigin);
            if(url.origin===snapshot.pageOrigin)input=url.pathname+url.search;
        }
        return request(input,options);
    };
    const dynamicRequest=(...args)=>globalThis.fetch(...args);
    const st=await createSTRuntime({snapshot,context,request:dynamicRequest,report,serverRoot});
    globalThis.SillyTavern=st.host.SillyTavern;
    globalThis.localStorage=st.host.localStorage;
    const {configureNativeEnvironment}=await import('../runtime/native/environment.js');
    configureNativeEnvironment({context,window:globalThis,document:st.host.document,
        SillyTavern:st.host.SillyTavern,fetch:dynamicRequest,localStorage:st.host.localStorage,jQuery:st.host.jQuery});
    const backlog=await import('../runtime/vendor/100log/index.js');
    const app=await import('../runtime/app/bootstrap.js');
    const backlogHost={context,admission:input.admission,
        waitForStore:input.following?()=>checkpoint(null,null,{kind:"backlog-ready"}):null,request:dynamicRequest,executeStage:execution.executeStage};
    const scene=await app.createServerRuntime({context,report,executeStage:execution.executeStage,openai:st.runtime.openai,worldInfo:st.runtime['world-info'],backlog,
        executionState:snapshot.executionState,deferRestore:input.action?.name==='scene.sourceMutation'||Boolean(input.sourceEvents?.length),
        prepareIntegrations:async()=>{if(snapshot.vaultEnabled){const vault=await import('../vendor/knowledge-vault/index.js');await vault.initializeNativeVault();}},
        backlogHost});
    const emit=(name,...args)=>context.eventSource.emit(context.eventTypes[name],...args);
    if(snapshot.preparedKind&&!['normal','regenerate','swipe','continue'].includes(snapshot.preparedKind))throw new Error('Invalid prepared generation type');
    let kind=snapshot.preparedKind||input.kind||'normal';
    let prepared,members=null,memberIndex=0,outputPrefix=input.kind==='normal'?rows.length-1:rows.length-2;
    let inputSent=false;
    context.saveChat=async()=>{
        if(snapshot.rawInput && !inputSent && context.chat.length>rows.length-1) {
            await checkpoint(capture(),userSettingsChanges());
            inputSent=true;outputPrefix=context.chat.length;
        }
    };
    function selectMembers() {
        const h=st.host,group=context.groups.find(group=>String(group.id)===String(context.groupId));
        if(!group?.members?.length)throw new Error('Group members are missing');
        if(typeof snapshot.generationOptions?.force_chid==='number')return [snapshot.generationOptions.force_chid];
        if(kind==='swipe'||kind==='continue')return h.activateSwipe(group.members,{allowSystem:false});
        const enabled=group.members.filter(avatar=>!group.disabled_members?.includes(avatar));
        const isUser=Boolean(snapshot.input?.length),last=context.chat.at(-1);
        const text=isUser?snapshot.input:last?.is_system?'':last?.mes||'';
        const strategy=Number(group.activation_strategy??h.group_activation_strategy.NATURAL);
        if(strategy===h.group_activation_strategy.LIST)return h.activateListOrder(enabled);
        if(strategy===h.group_activation_strategy.POOLED)return h.activatePooledOrder(enabled,last,isUser);
        if(strategy===h.group_activation_strategy.NATURAL)return h.activateNaturalOrder(enabled,text,last,group.allow_self_responses,isUser);
        return !isUser?h.activateListOrder(h.shuffle([...enabled]).slice(0,1)):[];
    }
    function setMember(index) {
        context.characterId=index;context.name2=context.characters[index]?.name;
        if(!context.name2)throw new Error('Group character is missing');
        st.syncContext();
    }
    async function prepare({quietPrompt='',quietImage=null,skipWIAN=false,quietName=null,quietToLoud=false,jsonSchema=null}={}) {
        st.host.generationStarted=new Date();st.syncContext();
        if(context.groupId && members===null && kind!=='quiet') {
            if(kind==='regenerate') {
                const generationId=context.chat.at(-1)?.extra?.gen_id;
                while(context.chat.length) {
                    const last=context.chat.at(-1),id=last.extra?.gen_id;
                    if(last.is_user||last.is_system||(generationId&&id&&generationId!==id))break;
                    context.chat.pop();await emit('MESSAGE_DELETED',context.chat.length);
                }
                outputPrefix=context.chat.length;
                kind='normal';
            }
            members=selectMembers();
            if(!members.length)throw Object.assign(new Error('No group member selected'),{code:'TURN_NO_GROUP_MEMBER'});
            setMember(members[0]);
            await emit('GROUP_WRAPPER_STARTED',{selected_group:context.groupId,type:kind});
        }
        if(context.groupId)await emit('GROUP_MEMBER_DRAFTED',context.characterId);
        const originalLast=context.chat.at(-1);
        if(kind==='swipe') {
            st.host.ensureSwipes(originalLast);
            originalLast.swipe_id=originalLast.swipes.length;
            await emit('MESSAGE_SWIPED',context.chat.length-1);
        }
        const raw=snapshot.rawInput && !inputSent && kind==='normal' && memberIndex===0;
        const pending=!raw && kind==='normal' && originalLast?.is_user?context.chat.pop():null;
        st.input.send_textarea=raw?snapshot.input||'':pending ? (snapshot.input||pending.mes) : '';
        await emit('GENERATION_STARTED',kind,snapshot.generationOptions||{},false);
        await emit('GENERATION_AFTER_COMMANDS',kind,snapshot.generationOptions||{},false);
        let passBias;
        if(raw) {
            const h=st.host,text=snapshot.input||'';
            passBias=h.getBiasStrings(text,kind);
            st.input.send_textarea='';
            if(text || Object.keys(snapshot.pendingAttachments||{}).length) {
                if(passBias.messageBias&&!h.removeMacros(text)) {
                    const template=snapshot.systemGeneric;
                    if(!template)throw new Error('System-message template is missing');
                    context.chat.push({...structuredClone(template),mes:' ',send_date:h.getMessageTimeStamp(),
                        extra:{...template.extra,bias:passBias.messageBias,type:h.system_message_types.GENERIC}});
                    await context.saveChat();
                } else await h.sendMessageAsUser(text,passBias.messageBias);
            } else if(context.mainApi==='openai' && h.oai_settings.send_if_empty?.trim())
                await h.sendMessageAsUser(h.oai_settings.send_if_empty.trim(),passBias.messageBias);
            inputSent=true;
        }
        if(pending){context.chat.push(pending);st.input.send_textarea='';await emit('MESSAGE_SENT',context.chat.length-1);}
        else if(kind==='regenerate' && originalLast && !originalLast.is_user) {
            context.chat.pop();await emit('MESSAGE_DELETED',context.chat.length);
        }
        context.chatMetadata.tainted=true;
        if(kind==='continue'&&!snapshot.preparedKind&&originalLast?.gen_finished&&originalLast?.gen_started) {
            st.host.generationStarted=new Date(Date.now()-(Number(new Date(originalLast.gen_finished))-Number(new Date(originalLast.gen_started))));
            originalLast.gen_started=st.host.generationStarted;
        }
        st.syncContext();
        const h=st.host;
        passBias??=h.getBiasStrings(kind==='normal'?(snapshot.input||''):'',kind);
        const fields=h.getCharacterCardFields();
        const {description,personality,scenario,system,jailbreak,mesExamples,charDepthPrompt,creatorNotes,persona}=fields;
        for(const key of Object.keys(context.extensionPrompts))
            if(key.startsWith(h.inject_ids.DEPTH_PROMPT))delete context.extensionPrompts[key];
        const groupPrompts=h.getGroupDepthPrompts(context.groupId,Number(context.characterId));
        if(context.groupId && groupPrompts?.length) groupPrompts.forEach((entry,index)=>h.setExtensionPrompt(h.inject_ids.DEPTH_PROMPT_INDEX(index),entry.text,
            h.extension_prompt_types.IN_CHAT,entry.depth,context.extensionSettings.note.allowWIScan,h.getExtensionPromptRoleByName(entry.role)));
        else {
            const depth=context.characters[context.characterId]?.data?.extensions?.depth_prompt||{};
            h.setExtensionPrompt(h.inject_ids.DEPTH_PROMPT,charDepthPrompt||'',h.extension_prompt_types.IN_CHAT,
                depth.depth??h.depth_prompt_depth_default,context.extensionSettings.note?.allowWIScan,
                h.getExtensionPromptRoleByName(depth.role??h.depth_prompt_role_default));
        }
        if(context.chat.length)context.chat[0].mes=h.substituteParams(context.chat[0].mes);
        let core=context.chat.filter(row=>!row.is_system);
        if(kind==='swipe')core=core.slice(0,-1);
        core=await Promise.all(core.map(async(row,index)=>{
            let mes=h.getRegexedString(row.mes,row.is_user?h.regex_placement.USER_INPUT:h.regex_placement.AI_OUTPUT,
                {isPrompt:true,depth:core.length-index-(kind==='continue'?2:1)});
            mes=await h.appendFileContent(row,mes);
            const titles=[];
            if(row.extra?.append_title && row.extra.title)titles.push(row.extra.title);
            for(const item of row.extra?.media||[])if(item.title && item.append_title)titles.push(item.title);
            if(titles.length)mes+='\n\n'+titles.join('\n\n');
            return {...row,mes,index};
        }));
        const reasoning=new h.PromptReasoning();
        for(let index=core.length-1;index>=0;index--) {
            const depth=core.length-index-(kind==='continue'?2:1);
            if(!context.groupId || core[index].name===context.name2)
                core[index].mes=reasoning.addToMessage(core[index].mes,h.getRegexedString(String(core[index].extra?.reasoning||''),
                    h.regex_placement.REASONING,{isPrompt:true,depth}),kind==='continue'&&index===core.length-1,core[index].extra?.reasoning_duration);
            if(reasoning.isLimitReached())break;
        }
        let aborted=false;
        const abort=()=>{aborted=true;};
        let maxContext=h.getMaxPromptTokens();
        await scene.beforeGenerate(core,maxContext,abort,kind);
        if(!aborted && snapshot.vaultEnabled)await globalThis.KnowledgeVaultBeforeGenerate(core,maxContext,abort,kind);
        if(aborted)throw Object.assign(new Error('Generation was stopped by extension'),{code:'TURN_EXTENSION_ABORTED'});
        const cfgGuidanceScale=h.getGuidanceScale(),useCfgPrompt=Boolean(cfgGuidanceScale&&cfgGuidanceScale.value!==1);
        if(useCfgPrompt) {
            const negative=h.getCfgPrompt(cfgGuidanceScale,true,true)?.value||'',positive=h.getCfgPrompt(cfgGuidanceScale,false,true)?.value||'';
            if(negative||positive)maxContext-=Math.max(...await Promise.all([h.getTokenCountAsync(negative),h.getTokenCountAsync(positive)]));
        }
        if(context.mainApi==='koboldhorde'&&(h.hordeSettings.auto_adjust_context_length||h.hordeSettings.auto_adjust_response_length)) {
            prepared=await h.adjustHordeGenerationParams(h.max_context,h.amount_gen);
            if(h.hordeSettings.auto_adjust_context_length)maxContext=prepared.maxContextLength-prepared.maxLength;
        }
        const isInstruct=context.powerUserSettings.instruct.enabled&&context.mainApi!=='openai';
        let examples=h.parseMesExamples(mesExamples,isInstruct);
        h.setFloatingPrompt();st.syncContext();
        quietPrompt=h.substituteParams(quietPrompt);
        h.setExtensionPrompt(h.inject_ids.QUIET_PROMPT,quietPrompt,h.extension_prompt_types.IN_PROMPT,0,true);
        const wi=await h.getWorldInfoPrompt(core.map(row=>snapshot.worldInfoSettings.world_info_include_names?row.name+': '+row.mes:row.mes).reverse(),
            maxContext,false,{personaDescription:persona,characterDescription:description,characterPersonality:personality,
                characterDepthPrompt:charDepthPrompt,scenario,creatorNotes,trigger:kind});
        h.setExtensionPrompt(h.inject_ids.QUIET_PROMPT,'',h.extension_prompt_types.IN_PROMPT,0,true);
        for(const example of wi.worldInfoExamples||[]) {
            if(!example.content)continue;
            const parsed=h.parseMesExamples(h.baseChatReplace(example.content),isInstruct);
            if(example.position===h.wi_anchor_position.before)examples.unshift(...parsed);else examples.push(...parsed);
        }
        if(skipWIAN!==true) {
            for(const key of Object.keys(context.extensionPrompts))
                if(key.startsWith(h.inject_ids.CUSTOM_WI_DEPTH)||key.startsWith('customWIOutlet_'))delete context.extensionPrompts[key];
            for(const entry of wi.worldInfoDepth||[])h.setExtensionPrompt(h.inject_ids.CUSTOM_WI_DEPTH_ROLE(entry.depth,entry.role),entry.entries.join('\n'),
                h.extension_prompt_types.IN_CHAT,entry.depth,false,entry.role);
            for(const [key,entries] of Object.entries(wi.outletEntries||{}))h.setExtensionPrompt(h.inject_ids.CUSTOM_WI_OUTLET(key),entries.join('\n'),h.extension_prompt_types.NONE,0);
        }
        h.addPersonaDescriptionExtensionPrompt();
        const power=context.powerUserSettings;
        let systemPrompt=system;
        if(context.mainApi!=='openai') {
            if(power.sysprompt.enabled) {
                systemPrompt=power.prefer_character_prompt&&systemPrompt?h.substituteParams(systemPrompt,{original:power.sysprompt.content??''}):h.baseChatReplace(power.sysprompt.content);
                if(isInstruct)systemPrompt=h.substituteParams(systemPrompt,{original:power.sysprompt.content??''});
            }else systemPrompt='';
        }
        const beforeScenarioAnchor=await h.getExtensionPrompt(h.extension_prompt_types.BEFORE_PROMPT);
        const afterScenarioAnchor=await h.getExtensionPrompt(h.extension_prompt_types.IN_PROMPT);
        const rawExamples=[...examples];
        if(isInstruct)examples=h.formatInstructModeExamples(examples,context.name1,context.name2);
        const storyString=h.renderStoryString({description,personality,persona:power.persona_description_position===h.persona_description_positions.IN_PROMPT?persona:'',
            scenario,system:systemPrompt,char:context.name2,user:context.name1,wiBefore:wi.worldInfoBefore,wiAfter:wi.worldInfoAfter,
            loreBefore:wi.worldInfoBefore,loreAfter:wi.worldInfoAfter,anchorBefore:beforeScenarioAnchor.trim(),anchorAfter:afterScenarioAnchor.trim(),
            mesExamples:examples.join(''),mesExamplesRaw:rawExamples.join('')});
        let combinedStoryString=isInstruct?h.formatInstructModeStoryString(storyString):storyString;
        if(context.mainApi!=='openai'&&power.context.story_string_position===h.extension_prompt_types.IN_CHAT) {
            h.setExtensionPrompt(h.inject_ids.STORY_STRING,combinedStoryString,h.extension_prompt_types.IN_CHAT,power.context.story_string_depth??1,false,power.context.story_string_role??h.extension_prompt_roles.SYSTEM);
            combinedStoryString='';
        }else h.setExtensionPrompt(h.inject_ids.STORY_STRING,'',h.extension_prompt_types.IN_CHAT,0);
        if(power.strip_examples)examples=[];
        const {promptBias,isUserPromptBias}=passBias;
        const forceName=Boolean(snapshot.generationOptions?.force_name2||(promptBias&&!isUserPromptBias)||power.always_force_name2||context.mainApi==='novel');
        if(context.mainApi!=='openai') {
            let injectedIndices=await h.doChatInject(core,kind==='continue');
            let postHistory=jailbreak;
            if(power.sysprompt.enabled) {
                postHistory=power.prefer_character_jailbreak&&postHistory?h.substituteParams(postHistory,{original:power.sysprompt.post_history??''}):h.baseChatReplace(power.sysprompt.post_history);
                if(postHistory){if(kind==='continue')core.splice(core.length-1,0,{mes:postHistory,is_user:true});
                    else{core.push({mes:postHistory,is_user:true});injectedIndices.forEach(h.shiftUpByOne);}}
            }
            const text=await buildTextPrompt(h,{coreChat:core,mesExamplesArray:examples,combinedStoryString,this_max_context:maxContext,injectedIndices,
                type:kind,isContinue:kind==='continue',isImpersonate:false,isInstruct,promptBias,force_name2:forceName,
                quiet_prompt:quietPrompt,quietToLoud,quietName,useCfgPrompt,cfgGuidanceScale,description,personality,persona,scenario,
                worldInfoBefore:wi.worldInfoBefore,worldInfoAfter:wi.worldInfoAfter,beforeScenarioAnchor,afterScenarioAnchor,storyString,system:systemPrompt,jailbreak:postHistory});
            const maxLength=Number(prepared?.maxLength??h.amount_gen);
            let data;
            if(context.mainApi==='textgenerationwebui')data=await h.getTextGenGenerationData(text.prompt,maxLength,false,kind==='continue',
                useCfgPrompt?{guidanceScale:cfgGuidanceScale,negativePrompt:text.negativePrompt}:null,kind);
            else if(context.mainApi==='novel') {
                const settings=h.getPresetManager('novel').getCompletionPresetByName(h.nai_settings.preset_settings_novel)||{};
                data=await h.getNovelGenerationData(text.prompt,settings,maxLength,false,kind==='continue',useCfgPrompt?{guidanceScale:cfgGuidanceScale}:null,kind);
            } else {
                if(h.kai_settings.preset_settings==='gui')data={prompt:text.prompt,gui_settings:true,max_length:maxLength,max_context_length:h.max_context,api_server:h.kai_settings.api_server};
                else {const settings=h.getPresetManager('kobold').getCompletionPresetByName(h.kai_settings.preset_settings)||{};
                    data=h.getKoboldGenerationData(text.prompt,settings,maxLength,h.max_context,context.mainApi==='koboldhorde',kind);}
            }
            prepared={data,textPrompt:text.prompt,continuePrefix:text.continuePrefix};
            await emit('GENERATE_AFTER_DATA',data,false);
            return {ready:true};
        }
        const messages=h.setOpenAIMessages(core);
        const messageExamples=h.setOpenAIMessageExamples(examples);
        let cyclePrompt=kind==='continue'?core.at(-1)?.mes||'':'';
        if(kind==='continue'&&!cyclePrompt.endsWith(' '))cyclePrompt+=h.oai_settings.continue_postfix||'';
        const [prompt]=await h.prepareOpenAIMessages({name2:context.name2,charDescription:description,charPersonality:personality,scenario,
            worldInfoBefore:wi.worldInfoBefore,worldInfoAfter:wi.worldInfoAfter,extensionPrompts:context.extensionPrompts,
            bias:promptBias,type:kind,quietPrompt,quietImage,cyclePrompt,
            systemPromptOverride:system,jailbreakPromptOverride:jailbreak,messages,messageExamples},false);
        prepared={prompt,continuePrefix:cyclePrompt,jsonSchema:jsonSchema||snapshot.generationOptions?.jsonSchema};
        await emit('GENERATE_AFTER_DATA',prepared,false);
        return {ready:true};
    }
    async function generate() {
        const h=st.host;
        const signal=new AbortController().signal;
        let data;
        if(context.mainApi==='openai')data=await h.sendOpenAIRequest(kind,prepared.prompt,signal,{jsonSchema:prepared.jsonSchema});
        else if(context.mainApi==='koboldhorde')data=await h.generateHorde(prepared.textPrompt,prepared.data,signal,false);
        else if(kind!=='quiet'&&context.mainApi==='textgenerationwebui'&&context.textCompletionSettings.streaming)data=await h.generateTextGenWithStreaming(prepared.data,signal);
        else if(kind!=='quiet'&&context.mainApi==='novel'&&h.nai_settings.streaming_novel)data=await h.generateNovelWithStreaming(prepared.data,signal);
        else if(kind!=='quiet'&&context.mainApi==='kobold'&&h.kai_settings.streaming_kobold)data=await h.generateKoboldWithStreaming(prepared.data,signal);
        else {
            const response=await dynamicRequest(h.getGenerateUrl(context.mainApi),{method:'POST',headers:context.getRequestHeaders(),body:JSON.stringify(prepared.data)});
            if(!response.ok)throw new Error('Main API HTTP '+response.status);
            data=await response.json();
            if(data.error)throw new Error('Main API generation failed');
        }
        if(typeof data==='function') {
            let last;
            let lastShown=0;
            for await(const update of data()){
                last=update;
                if(!backlog.reviewPending() && kind!=='quiet' && update.text && Date.now()-lastShown>=80){
                    lastShown=Date.now();
                    const index=['continue','swipe'].includes(kind)?context.chat.length-1:context.chat.length;
                    const text=(kind==='continue'?(prepared.continuePrefix??context.chat.at(-1)?.mes??''):'')+update.text;
                    report({kind:'stream',index,name:context.name2,text});
                }
            }
            if(!last)throw new Error('Empty model response');
            return {text:last.text,reasoning:last.state?.reasoning,imageUrls:last.state?.images,reasoningSignature:last.state?.signature,swipes:last.swipes};
        }
        return {text:h.extractMessageFromData(data),reasoning:h.extractReasoningFromData(data),title:h.extractTitleFromData(data),
            reasoningSignature:h.extractReasoningSignatureFromData(data),swipes:h.extractMultiSwipes(data,kind),imageUrls:h.extractImagesFromData(data)};
    }
    async function review(draft) {
        const h=st.host;
        const messageChunk=h.cleanUpMessage({getMessage:draft.text,isImpersonate:false,isContinue:kind==='continue'});
        let text=draft.text;
        if(kind==='continue')text=new h.PromptReasoning().removePrefix(prepared.continuePrefix??context.chat.at(-1).mes)+text;
        text=h.cleanUpMessage({getMessage:text,isImpersonate:false,isContinue:kind==='continue'});
        if(!text?.trim())throw new Error('Empty model response');
        let reasoning=h.getRegexedString(draft.reasoning||'',h.regex_placement.REASONING);
        if(context.powerUserSettings.trim_spaces)reasoning=reasoning.trim();
        await h.saveReply({type:kind==='continue'?'appendFinal':kind,getMessage:text,reasoning,title:draft.title,
            reasoningSignature:draft.reasoningSignature,swipes:draft.swipes,imageUrls:draft.imageUrls});
        const nextKind=context.powerUserSettings.auto_swipe&&h.generatedTextFiltered(text)?'swipe':
            await h.shouldAutoContinue(messageChunk,false)?'continue':null;
        if(nextKind) {
            context.chat.at(-1).extra={...context.chat.at(-1).extra,sceneLogTurnId:input.jobId};
            await checkpoint(capture(),userSettingsChanges(),{kind:'output',generationKind:kind,nextKind});
            await emit('GENERATION_ENDED',context.chat.length);
            await scene.settleScene();
            kind=nextKind;await prepare();return review(await generate());
        }
        if(members && ++memberIndex<members.length) {
            context.chat.at(-1).extra={...context.chat.at(-1).extra,sceneLogTurnId:input.jobId};
            await checkpoint(capture(),userSettingsChanges(),{kind:'output',generationKind:kind,nextKind:'normal'});
            await emit('GENERATION_ENDED',context.chat.length-1);
            await scene.settleScene();
            kind='normal';setMember(members[memberIndex]);
            await prepare();
            return review(await generate());
        }
        return capture();
    }
    function capture(){return [{...header,chat_metadata:context.chatMetadata},...context.chat];}
    async function collect(jobId) {
        const reply=context.chat.at(-1);
        if(kind!=='action') {
            for(let index=Math.max(0,outputPrefix);index<context.chat.length;index++)
                context.chat[index].extra={...context.chat[index].extra,sceneLogTurnId:jobId};
            await emit('GENERATION_ENDED',context.chat.length-1);
            if(members)await emit('GROUP_WRAPPER_FINISHED',{selected_group:context.groupId,type:input.kind});
        }
        await scene.settleScene();
        const owner=new AbortController();
        collecting=owner;
        await checkpoint(capture(),userSettingsChanges(),{kind:'scene-settled'});
        await backlog.settleServerTurn(owner.signal);
        if(owner.signal.aborted)return null;
        await st.settle();
        if(owner.signal.aborted)return null;
        collecting=null;
        report({kind:'diagnostics',...diagnostics()});
        return capture();
    }
    function diagnostics(){return {scene:scene.diagnostics,backlog:backlog.nativeDiagnostics(),vault:globalThis.KnowledgeVaultV1?.diagnostics?.()};}
    function userSettingsChanges() {
        return [
            ['variables',snapshot.extensionSettings.variables?.global||{},context.extensionSettings.variables?.global||{}],
            ['accountStorage',snapshot.accountStorage||{},context.accountStorage.getState()],
        ].map(([kind,before,after])=>({kind,entries:[...new Set([...Object.keys(before),...Object.keys(after)])]
            .filter(key=>JSON.stringify(before[key])!==JSON.stringify(after[key])||Object.hasOwn(before,key)!==Object.hasOwn(after,key))
            .map(key=>({key,beforeExists:Object.hasOwn(before,key),before:before[key],remove:!Object.hasOwn(after,key),value:after[key]}))}));
    }
    async function executeAction({name,args}) {
        let result;
        if(name==='scene.sourceMutation') {
            for(const event of args?.events||[]) {
                if(!['MESSAGE_SWIPED','MESSAGE_EDITED','MESSAGE_DELETED'].includes(event.name)||!Number.isInteger(event.index))throw new Error('Invalid source event');
                await emit(event.name,event.index);
            }
            await backlog.flushNativeSourceMutations();
            result={reconciled:true};
        }
        else if(name==='backlog.sync')result=await backlog.syncMemories(args);
        else if(name==='backlog.translate')result=await backlog.translateRecords(args);
        else result=await scene.executeAction(name,args);
        await scene.settle();
        return {captured:capture(),result};
    }
    context.generateQuietPrompt=async(options={})=>{
        const previous={kind,prepared,maxTokens:st.host.oai_settings.openai_max_tokens};
        try {
            kind='quiet';
            if(options.responseLength>0)st.host.oai_settings.openai_max_tokens=options.responseLength;
            await prepare(options);
            const result=await generate();
            let text=st.host.cleanUpMessage({getMessage:result.text,isImpersonate:false,isContinue:false,displayIncompleteSentences:true});
            if(options.trimToSentence)text=st.host.trimToEndSentence(text);
            if(options.removeReasoning!==false)text=st.host.removeReasoningFromString(text);
            return text;
        }finally{kind=previous.kind;prepared=previous.prepared;st.host.oai_settings.openai_max_tokens=previous.maxTokens;}
    };
    let collecting;
    async function resume(next){
        collecting?.abort();
        input=next.input;
        rows=next.rows;
        if(input.kind==='action'&&input.action?.name==='scene.sourceMutation'){
            // Reconcile the real new source against the retained rollback journals.
            // Keep the chat/metadata object identities used by ST modules.
            context.chat.splice(0,context.chat.length,...structuredClone(rows.slice(1)));
            for(const key of Object.keys(header))delete header[key];
            Object.assign(header,structuredClone(rows[0]));
            for(const key of Object.keys(context.chatMetadata))delete context.chatMetadata[key];
            Object.assign(context.chatMetadata,structuredClone(rows[0].chat_metadata||{}));
            st.syncContext();
        }
        for(const key of ['rawInput','input','pendingAttachments','generationOptions','extensionPrompts','executionState','firstDisplayedMessage'])snapshot[key]=input.snapshot[key];
        for(const key of Object.keys(context.extensionPrompts))delete context.extensionPrompts[key];
        Object.assign(context.extensionPrompts,structuredClone(snapshot.extensionPrompts||{}));
        const sceneSettingsChanged=JSON.stringify(snapshot.extensionSettings.sceneReader)!==JSON.stringify(input.snapshot.extensionSettings.sceneReader);
        if(sceneSettingsChanged){
            snapshot.extensionSettings.sceneReader=input.snapshot.extensionSettings.sceneReader;
            context.extensionSettings.sceneReader=structuredClone(snapshot.extensionSettings.sceneReader);
        }
        snapshot.accountStorage=input.snapshot.accountStorage||{};
        context.accountStorage.replace(snapshot.accountStorage);
        if(context.extensionSettings.variables)context.extensionSettings.variables=structuredClone(input.snapshot.extensionSettings.variables||{});
        for(const [index,card] of context.characters.entries()){
            for(const key of ['chat_size','date_last_chat']){
                if(Object.hasOwn(input.snapshot.characters[index],key))card[key]=input.snapshot.characters[index][key];
                else delete card[key];
            }
        }
        backlogHost.admission=input.admission;
        kind=input.kind;prepared=undefined;members=null;memberIndex=0;outputPrefix=kind==='swipe'?rows.length-2:rows.length-1;inputSent=false;
        st.host.groupGenerationId=Date.now();
        await scene.resume(snapshot.executionState,next.refreshRoom||sceneSettingsChanged);
    }
    return {resume,prepare,generate,review,collect,capture,diagnostics,userSettingsChanges,generationKind:()=>kind,executeAction,context,scene,backlog,st};
}
