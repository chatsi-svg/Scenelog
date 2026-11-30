/* Extract upstream computation with explicit host bindings for the native server. */
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const {createRequire} = require('node:module');

const sourceRoot = path.resolve(process.argv[2] || '');
if (!process.argv[2] || !fs.existsSync(path.join(sourceRoot,'public/script.js')))
    throw new Error('Pass the SillyTavern source directory.');
const upstreamRequire = createRequire(path.join(sourceRoot,'package.json'));
const acorn = upstreamRequire('acorn');
const eslintScope = upstreamRequire('eslint-scope');
const targetRoot = path.resolve(__dirname,'../server-plugin/vendor/sillytavern');
fs.mkdirSync(targetRoot,{recursive:true});
const provenance = {repository:'https://github.com/SillyTavern/SillyTavern',version:upstreamRequire('./package.json').version,inputs:{}};
const newline = String.fromCharCode(10);
const globalBindings = ['fetch','jQuery','$','localStorage','sessionStorage','document','window','navigator','SillyTavern','toastr'];
const factories=[];

// Browser synchronous XHR is replaced with the same asynchronous tokenizer API.
// Call sites are awaited; token algorithms and payloads stay upstream-owned.
function nativeSource(filename, source) {
    if (filename.endsWith('/tokenizers.js')) {
        const replace=(name,code)=>{
            const ast=acorn.parse(source,{ecmaVersion:'latest',sourceType:'module'});
            const declaration=ast.body.map(node=>node.declaration||node).find(node=>node.type==='FunctionDeclaration'&&node.id.name===name);
            if(!declaration)throw Error('Tokenizer transport changed: '+name);
            source=source.slice(0,declaration.start)+code+source.slice(declaration.end);
        };
        replace('callTokenizerAsync',`async function callTokenizerAsync(type,str) {
            if(type===tokenizers.NONE)return guesstimate(str);
            if(type===tokenizers.API_CURRENT)return callTokenizerAsync(currentRemoteTokenizerAPI(),str);
            if(type===tokenizers.API_KOBOLD)return countTokensFromKoboldAPI(str);
            if(type===tokenizers.API_TEXTGENERATIONWEBUI)return countTokensFromTextgenAPI(str);
            const endpoint=TOKENIZER_URLS[type]?.count;
            return endpoint?countTokensFromServer(endpoint,str):apiFailureTokenCount(str);
        }`);
        for(const [name,args,url,payload] of [
            ['countTokensFromServer','endpoint,str','endpoint','{text:str}'],
            ['countTokensFromKoboldAPI','str','TOKENIZER_URLS[tokenizers.API_KOBOLD].count','{text:str,url:kai_settings.api_server}'],
            ['countTokensFromTextgenAPI','str','TOKENIZER_URLS[tokenizers.API_TEXTGENERATIONWEBUI].count','getTextgenAPITokenizationParams(str)'],
            ['getTextTokensFromServer','endpoint,str','endpoint','{text:str}'],
            ['getTextTokensFromKoboldAPI','str','TOKENIZER_URLS[tokenizers.API_KOBOLD].encode','{text:str,url:kai_settings.api_server}'],
            ['getTextTokensFromTextgenAPI','str','TOKENIZER_URLS[tokenizers.API_TEXTGENERATIONWEBUI].encode','getTextgenAPITokenizationParams(str)'],
        ]) {
            const count=name.startsWith('countTokens');
            replace(name,`async function ${name}(${args}) {
                const response=await host.fetch(${url},{method:'POST',headers:host.getRequestHeaders(),body:JSON.stringify(${payload})});
                if(!response.ok)throw new Error('Tokenizer HTTP '+response.status);
                const data=await response.json();
                ${count?"return typeof data.count==='number'?data.count:apiFailureTokenCount(str);":
                    "const ids=data.ids||[];if(Array.isArray(data.chunks))Object.defineProperty(ids,'chunks',{value:data.chunks});return ids;"}
            }`);
        }
        source=source.replace('function apiFailureTokenCount(str)', 'async function apiFailureTokenCount(str)')
            .replace('return getTokenCount(str);','return getTokenCountAsync(str);')
            .replace('export function getTextTokens(tokenizerType, str)', 'export async function getTextTokens(tokenizerType, str)');
    }
    if (filename.endsWith('/textgen-settings.js')) {
        for (const name of ['getCustomTokenBans','calculateLogitBias','createTextGenGenerationData'])
            source=source.replace(new RegExp('(?<!async )function '+name+'\\('),'async function '+name+'(');
        source=source.replaceAll('= getTextTokens(', '= await getTextTokens(')
            .replaceAll('= getCustomTokenBans(', '= await getCustomTokenBans(')
            .replaceAll('= createTextGenGenerationData(', '= await createTextGenGenerationData(')
            .replace('|| calculateLogitBias(settings)', '|| await calculateLogitBias(settings)')
            .replace('    getLogitBiasListResult(settings.', '    await getLogitBiasListResult(settings.');
    }
    if (filename.endsWith('/logit-bias.js'))
        source=source.replace('function getLogitBiasListResult(', 'async function getLogitBiasListResult(')
            .replaceAll('= getTextTokens(', '= await getTextTokens(');
    if (filename.endsWith('/custom-request.js'))
        source=source.replace('static presetToGeneratePayload(', 'static async presetToGeneratePayload(')
            .replace('= this.presetToGeneratePayload(', '= await this.presetToGeneratePayload(')
            .replace('= createTextGenGenerationData(', '= await createTextGenGenerationData(');
    if(filename.endsWith('/nai-settings.js')) {
        for(const name of ['getBadWordIds','calculateLogitBias','getNovelGenerationData'])
            source=source.replace(new RegExp('(?<!async )function '+name+'\\('),'async function '+name+'(');
        source=source.replaceAll('= getTextTokens(', '= await getTextTokens(')
            .replaceAll('= getLogitBiasListResult(', '= await getLogitBiasListResult(')
            .replace('getBadWordPermutations(trimmed).map(t => getTextTokens(tokenizerType, t))','await Promise.all(getBadWordPermutations(trimmed).map(t => getTextTokens(tokenizerType, t)))')
            .replace('stoppingStrings.slice(0, MAX_STOP_SEQUENCES).map(t => getTextTokens(tokenizerType, t))','await Promise.all(stoppingStrings.slice(0, MAX_STOP_SEQUENCES).map(t => getTextTokens(tokenizerType, t)))')
            .replace('? getBadWordIds(', '? await getBadWordIds(').replace('|| calculateLogitBias()', '|| await calculateLogitBias()');
    }
    if(filename==='public/script.js')source=source.replace('= getNovelGenerationData(', '= await getNovelGenerationData(')
        .replace('function shouldAutoContinue(', 'async function shouldAutoContinue(')
        .replace('const messageLength = getTokenCount(lastMessage.mes);','const messageLength = await getTokenCountAsync(lastMessage.mes);');
    return source;
}

function moduleData(filename) {
    let source = fs.readFileSync(path.join(sourceRoot,filename),'utf8');
    provenance.inputs[filename] = crypto.createHash('sha256').update(source).digest('hex');
    source=nativeSource(filename,source);
    if (filename === 'public/scripts/utils.js') {
        source = source.replace('value instanceof SlashCommandClosure || ', '');
    }
    const ast = acorn.parse(source,{ecmaVersion:'latest',sourceType:'module',ranges:true});
    const manager = eslintScope.analyze(ast,{ecmaVersion:2022,sourceType:'module',optimistic:true,ignoreEval:true});
    const moduleScope = manager.scopes.find(scope=>scope.type==='module');
    const definitions = new Map(moduleScope.variables.filter(variable=>variable.defs.length)
        .map(variable=>[variable.name,{variable,definition:variable.defs[0]}]));
    return {filename,source,ast,manager,moduleScope,definitions};
}
function collect(module, roots, fields = {}, memberSelection = {}) {
    const names = new Set(), imports = new Set();
    function visit(name) {
        if (names.has(name) || fields[name]) return;
        const entry = module.definitions.get(name);
        if (!entry) throw new Error(module.filename + ' is missing ' + name);
        if (entry.definition.type === 'ImportBinding') {imports.add(name);return;}
        names.add(name);
        const ranges = memberSelection[name] || [entry.definition.node];
        for (const node of ranges) {
            for (const variable of module.moduleScope.variables) {
                if (variable.references.some(reference=>reference.identifier.start>=node.start && reference.identifier.end<=node.end))
                    visit(variable.name);
            }
        }
    }
    for (const root of roots) visit(root);
    return {module,names,imports,fields,memberSelection};
}
function nativeClass(module, className, roots, replacements = {}) {
    const declaration = module.definitions.get(className).definition.node;
    const members = new Map(declaration.body.body.map(member=>[
        (member.key.type==='PrivateIdentifier'?'#':'') + member.key.name,member]));
    const selected = new Set();
    function visit(name) {
        if (selected.has(name) || !members.has(name)) return;
        selected.add(name);
        if (Object.hasOwn(replacements,name)) return;
        const member = members.get(name);
        const source = module.source.slice(member.start,member.end);
        const references = new RegExp('(?:this|' + className + ')\\.([#A-Za-z_$][\\w$]*)','g');
        for (const match of source.matchAll(references)) visit(match[1]);
    }
    for (const root of roots) visit(root);
    return {members,selected,replacements,ranges:[...selected].filter(name=>!Object.hasOwn(replacements,name)).map(name=>members.get(name))};
}
function emit(collection, {classes = {}, aliases = {}, internal = new Set(), declareBindings = true} = {}) {
    const {module,names,imports,fields} = collection;
    const bindings = [...imports].filter(name=>!internal.has(name));
    const lines = [];
    if (declareBindings && bindings.length) lines.push('let {'+bindings.join(', ')+'} = host;');
    const globals = new Set();
    for (const reference of module.manager.globalScope.through) {
        const name = reference.identifier.name;
        if (!globalBindings.includes(name)) continue;
        const used = [...names].some(key => {
            const ranges = collection.memberSelection[key] || [module.definitions.get(key).definition.node];
            return ranges.some(node=>reference.identifier.start>=node.start && reference.identifier.end<=node.end);
        });
        if (used) globals.add(name);
    }
    if (declareBindings) for (const name of globals) lines.push('let '+name+' = host.'+(name==='$'?'jQuery':name)+';');
    for (const [name,expression] of Object.entries(fields)) lines.push('let '+name+' = '+expression+';');
    const emitted=new Set();
    for (const {name,definition} of [...names].map(name=>({name,...module.definitions.get(name)}))
        .sort((a,b)=>a.definition.node.start-b.definition.node.start)) {
        const node = definition.node;
        if(emitted.has(node.start+':'+node.end))continue;
        emitted.add(node.start+':'+node.end);
        if (classes[name]) {
            const selection = classes[name];
            const body = [...selection.selected].map(key=>Object.hasOwn(selection.replacements,key)
                ? selection.replacements[key]
                : module.source.slice(selection.members.get(key).start,selection.members.get(key).end));
            lines.push('class '+(aliases[name] || name)+' {'+newline+body.join(newline)+newline+'}');
        } else if (definition.type==='Variable') {
            lines.push(definition.parent.kind+' '+module.source.slice(node.start,node.end)+';');
        } else {
            lines.push(module.source.slice(node.start,node.end));
        }
    }
    const sync = [
        ...bindings.map(name=>name+' = host.'+name+';'),
        ...[...globals].map(name=>name+' = host.'+(name==='$'?'jQuery':name)+';'),
        ...Object.entries(fields).map(([name,expression])=>name+' = '+expression+';'),
    ];
    return {code:lines.join(newline+newline),sync,bindings:[...bindings,...globals]};
}
function writeFactory(name, filename, roots, fields = {}, options = {}) {
    const module = moduleData(filename);
    const collection = collect(module,roots,fields,options.members || {});
    const generated = emit(collection,{classes:options.classes || {}});
    const exposed = options.expose || roots;
    const members = exposed.map(key=>'get '+key+'() { return '+(fields[key]?key:key)+'; }');
    const code = [
        '// Derived from SillyTavern '+provenance.version+' under AGPL-3.0. See LICENSE.',
        'export function '+name+'(host) {',generated.code,...(options.initialize || []),
        'return {',...members.map(value=>'    '+value+','),
        '    syncContext() {',...generated.sync.map(value=>'        '+value),'    },','};','}',
    ].join(newline);
    fs.writeFileSync(path.join(targetRoot,options.output || filename.split('/').at(-1)),code+newline);
    if(options.runtime!==false)factories.push({factory:name,file:options.output||filename.split('/').at(-1),roots:exposed});
    return {module,collection,generated};
}

const coreFields = {
    characters:'host.context.characters',chat:'host.context.chat',chat_metadata:'host.context.chatMetadata',
    extension_prompts:'host.context.extensionPrompts',main_api:'host.context.mainApi',
    name1:'host.context.name1',name2:'host.context.name2',this_chid:'host.context.characterId',
    online_status:'host.context.onlineStatus',kobold_horde_model:'host.kobold_horde_model',
    max_context:'host.max_context',amount_gen:'host.amount_gen',
    generation_started:'host.generationStarted',group_generation_id:'host.groupGenerationId',
    addOneMessage:'host.addOneMessage',
    saveChatConditional:'host.saveChatConditional',populateFileAttachment:'host.populateFileAttachment',user_avatar:'host.userAvatar',
    reloadCurrentChat:'host.context.reloadCurrentChat',
    is_send_press:'host.isSendPress',abortController:'host.abortController',
    koboldai_settings:'host.presets.kobold?.presets||[]',koboldai_setting_names:'host.presets.kobold?.preset_names||{}',
    novelai_settings:'host.presets.novel?.presets||[]',novelai_setting_names:'host.presets.novel?.preset_names||{}',
};
const coreRoots = ['getCharacterCardFieldsLazy','getCharacterCardFields','getGeneratingModel','parseMesExamples',
    'substituteParams','substituteParamsExtended','baseChatReplace','createLazyFields','cleanUpMessage',
    'extractMessageFromData','getExtensionPrompt','getExtensionPromptByName','setExtensionPrompt',
    'getExtensionPromptMaxDepth','getExtensionPromptRoleByName','getMediaDisplay','getMediaIndex','getGenerateUrl','getStoppingStrings','depth_prompt_depth_default','depth_prompt_role_default','extension_prompt_types','extension_prompt_roles','MAX_INJECTION_DEPTH','talkativeness_default',
    'getMaxContextTokens','getMaxResponseTokens','getMaxPromptTokens','extractJsonFromData','addPersonaDescriptionExtensionPrompt',
    'saveReply','ensureSwipes','getGeneratingApi','saveImageToMessage','extractTitleFromData','extractImagesFromData','extractMultiSwipes',
    'generateRaw','generateRawData','createRawPrompt','formatMessageHistoryItem','addChatsPreamble','addChatsSeparator','doChatInject','getBiasStrings','sendMessageAsUser','removeMacros','shouldAutoContinue'];
writeFactory('createCoreRuntime','public/script.js',coreRoots,coreFields,{output:'core.js'});

const utilityRoots = ['getStringHash','isFalseBoolean','isTrueBoolean','timestampToMoment','convertValueType',
    'escapeRegex','isDigitsOnly','uuidv4','clamp','stringFormat','onlyUnique',
    'trimToEndSentence','trimSpaces','regexFromString','arraysEqual','isObject','delay','debounce','getCharaFilename','shuffle','extractAllWords','saveBase64AsFile','shiftUpByOne','shiftDownByOne','calculateThumbnailSize'];
writeFactory('createUtilityRuntime','public/scripts/utils.js',utilityRoots,{}, {output:'utils.js'});
writeFactory('createStoryRuntime','public/scripts/power-user.js',
    ['renderStoryString','getCustomStoppingStrings','collapseNewlines','fixMarkdown','flushEphemeralStoppingStrings','generatedTextFiltered'],
    {power_user:'host.context.powerUserSettings',EPHEMERAL_STOPPING_STRINGS:'host.ephemeralStoppingStrings'}, {output:'story-string.js'});
writeFactory('createPersonaRuntime','public/scripts/personas.js',['persona_description_positions'],{}, {output:'personas.js'});

const variableRoots = ['getVariableMacros','getLocalVariable','setLocalVariable','addLocalVariable',
    'incrementLocalVariable','decrementLocalVariable','existsLocalVariable','deleteLocalVariable',
    'getGlobalVariable','setGlobalVariable','addGlobalVariable','incrementGlobalVariable',
    'decrementGlobalVariable','existsGlobalVariable','deleteGlobalVariable'];
writeFactory('createVariableRuntime','public/scripts/variables.js',variableRoots,{}, {output:'variables.js'});
writeFactory('createInstructRuntime','public/scripts/instruct-mode.js',
    ['getInstructMacros','formatInstructModeExamples','formatInstructModeChat','formatInstructModePrompt',
        'formatInstructModeStoryString','getInstructStoppingSequences','force_output_sequence'],{}, {output:'instruct.js'});
writeFactory('createReasoningRuntime','public/scripts/reasoning.js',
    ['PromptReasoning','extractReasoningFromData','parseReasoningFromString','removeReasoningFromString','parseReasoningInSwipes','extractReasoningSignatureFromData'],{}, {output:'reasoning.js'});
writeFactory('createAttachmentRuntime','public/scripts/chats.js',['appendFileContent'],{}, {output:'attachments.js'});
writeFactory('createGroupRuntime','public/scripts/group-chats.js',
    ['getGroupNames','getGroupCharacterCardsLazy','getGroupDepthPrompts','activateListOrder',
        'activatePooledOrder','activateNaturalOrder','activateSwipe','group_activation_strategy','group_generation_mode'],
    {groups:'host.context.groups',selected_group:'host.context.groupId'}, {output:'groups.js'});
writeFactory('createRegexRuntime','public/scripts/extensions/regex/engine.js',
    ['getRegexedString','regex_placement'],{}, {output:'regex.js'});
writeFactory('createAuthorNoteRuntime','public/scripts/authors-note.js',
    ['setFloatingPrompt','shouldWIAddPrompt','metadata_keys','MODULE_NAME'],{}, {output:'authors-note.js'});
writeFactory('createAPIMapRuntime','public/scripts/slash-commands.js',
    ['CONNECT_API_MAP','setupConnectAPIMap'],{}, {output:'api-map.js',initialize:['setupConnectAPIMap();']});
writeFactory('createSystemMessageRuntime','public/scripts/system-messages.js',
    ['system_message_types'],{}, {output:'system-messages.js'});
writeFactory('createConstantsRuntime','public/scripts/constants.js',
    ['inject_ids','MEDIA_DISPLAY','MEDIA_TYPE','MEDIA_SOURCE','IGNORE_SYMBOL','debounce_timeout'],{}, {output:'constants.js'});
writeFactory('createTimestampRuntime','public/scripts/RossAscends-mods.js',['getMessageTimeStamp'],{}, {output:'timestamp.js'});
writeFactory('createStatsRuntime','public/scripts/stats.js',['statMesProcess'],{}, {output:'stats.js'});
writeFactory('createStreamRuntime','public/scripts/sse-stream.js',
    ['EventSourceStream','getEventSourceStream'],{}, {output:'sse-stream.js'});

const connectionModule = moduleData('public/scripts/extensions/shared.js');
const connectionClass = nativeClass(connectionModule,'ConnectionManagerRequestService',
    ['sendRequest','getSupportedProfiles','getProfile','validateProfile','isProfileSupported','constructPrompt']);
writeFactory('createConnectionRuntime','public/scripts/extensions/shared.js',['ConnectionManagerRequestService'],{}, {
    output:'connection-request.js',members:{ConnectionManagerRequestService:connectionClass.ranges},
    classes:{ConnectionManagerRequestService:connectionClass},
});
writeFactory('createCustomRequestRuntime','public/scripts/custom-request.js',
    ['ChatCompletionService','TextCompletionService'],{}, {output:'custom-request.js'});

const worldFields = Object.fromEntries([
    'world_info','selected_world_info','world_info_depth','world_info_min_activations','world_info_min_activations_depth_max',
    'world_info_budget','world_info_include_names','world_info_recursive','world_info_overflow_alert',
    'world_info_case_sensitive','world_info_match_whole_words','world_info_character_strategy','world_info_budget_cap',
    'world_info_use_group_scoring','world_info_max_recursion_steps',
].map(name=>[name,'host.worldInfoSettings.'+name]));
writeFactory('createWorldInfoRuntime','public/scripts/world-info.js',
    ['getWorldInfoPrompt','loadWorldInfo','world_info','wi_anchor_position'],worldFields,{output:'world-info.js'});

writeFactory('createTextgenRuntime','public/scripts/textgen-settings.js',
    ['createTextGenGenerationData','getTextGenGenerationData','generateTextGenWithStreaming','getTextGenServer','getTextGenModel','setting_names','textgen_types','textgenerationwebui_banned_in_macros'],
    {textgenerationwebui_settings:'host.context.textCompletionSettings',textgenerationwebui_banned_in_macros:'host.textgenerationwebui_banned_in_macros'},
    {output:'textgen-settings.js'});
writeFactory('createTokenizerRuntime','public/scripts/tokenizers.js',
    ['getTokenCountAsync','countTokensOpenAIAsync','getTokenizerModel','getTokenizerBestMatch','getTextTokens',
    'tokenizers','TEXTGEN_TOKENIZERS','ENCODE_TOKENIZERS'],{}, {output:'tokenizers.js',
        initialize:[moduleData('public/scripts/tokenizers.js').source.match(/TEXTGEN_TOKENIZERS\.push\([\s\S]*?\);/)[0]]});
writeFactory('createLegacyMacroRuntime','public/scripts/macros.js',
    ['evaluateMacros','MacrosParser'],{}, {output:'legacy-macros.js'});
writeFactory('createTagRuntime','public/scripts/tags.js',
    ['getTagKeyForEntity'],{}, {output:'tags.js'});
writeFactory('createLogitBiasRuntime','public/scripts/logit-bias.js',
    ['getLogitBiasListResult'],{}, {output:'logit-bias.js'});
writeFactory('createTextgenModelRuntime','public/scripts/textgen-models.js',
    ['getCurrentDreamGenModelTokenizer','getCurrentOpenRouterModelTokenizer'],
    {openRouterModels:'host.openRouterModels'},{output:'textgen-models.js'});
writeFactory('createSecretMetadataRuntime','public/scripts/secrets.js',
    ['SECRET_KEYS'],{}, {output:'secret-types.js'});
writeFactory('createKoboldRuntime','public/scripts/kai-settings.js',['getKoboldGenerationData','generateKoboldWithStreaming'],{kai_settings:'host.kai_settings',kai_flags:'host.kai_flags'}, {output:'kobold.js'});
writeFactory('createNovelRuntime','public/scripts/nai-settings.js',['getNovelGenerationData','generateNovelWithStreaming','adjustNovelInstructionPrompt','getKayraMaxContextTokens'],
    {novel_data:'host.novelData',nai_settings:'host.nai_settings'}, {output:'novel.js'});
writeFactory('createCFGRuntime','public/scripts/cfg-scale.js',['getGuidanceScale','getCfgPrompt'],{}, {output:'cfg.js'});
writeFactory('createHordeRuntime','public/scripts/horde.js',['generateHorde','adjustHordeGenerationParams','getModels'],
    {horde_settings:'host.hordeSettings',models:'host.hordeModels'}, {output:'horde.js'});
writeFactory('createTextgenDefaults','public/scripts/textgen-settings.js',['textgenerationwebui_settings'],{}, {output:'textgen-defaults.js',runtime:false});
writeFactory('createKoboldDefaults','public/scripts/kai-settings.js',['kai_settings','kai_flags'],{}, {output:'kobold-defaults.js',runtime:false});
writeFactory('createNovelDefaults','public/scripts/nai-settings.js',['nai_settings'],{}, {output:'novel-defaults.js',runtime:false});
const powerModule=moduleData('public/scripts/power-user.js');
const powerDefaults=powerModule.definitions.get('power_user').definition.node.init.properties
    .filter(property=>['auto_continue','reasoning'].includes(property.key.name))
    .map(property=>powerModule.source.slice(property.start,property.end));
fs.writeFileSync(path.join(targetRoot,'configuration-defaults.js'),
    '// Derived from SillyTavern '+provenance.version+' under AGPL-3.0. See LICENSE.'+newline+
    'const DEFAULT_REASONING_TEMPLATE='+JSON.stringify(moduleData('public/scripts/reasoning.js').definitions.get('DEFAULT_REASONING_TEMPLATE').definition.node.init.value)+';'+newline+
    'export const powerDefaults={'+powerDefaults.join(',')+'};'+newline);

const openai = moduleData('public/scripts/openai.js');
const promptManager = moduleData('public/scripts/PromptManager.js');
const openaiRoots = ['prepareOpenAIMessages','createGenerationParameters','setOpenAIMessages','setOpenAIMessageExamples',
    'parseExampleIntoIndividual',
    'getChatCompletionModel','getStreamingReply','tryParseStreamingError','sendOpenAIRequest',
    'chat_completion_sources','character_names_behavior','settingsToUpdate','custom_prompt_post_processing_types'];
const openaiCollection = collect(openai,openaiRoots,{model_list:'host.model_list'});
const managerMethods = new Set(['constructor','sanitizeServiceSettings']);
for (const name of openaiCollection.names) {
    const node = openai.definitions.get(name).definition.node;
    for (const match of openai.source.slice(node.start,node.end).matchAll(/promptManager\.([A-Za-z_$][\w$]*)/g))
        managerMethods.add(match[1]);
}
const managerClass = nativeClass(promptManager,'PromptManager',[...managerMethods],{render:'render() {}'});
const managerCollection = collect(promptManager,['PromptManager','Prompt','PromptCollection','chatCompletionDefaultPrompts',
    'promptManagerDefaultPromptOrders','INJECTION_POSITION'],{}, {PromptManager:managerClass.ranges});
const internal = new Set([...openaiCollection.names,...managerCollection.names]);
const managerCode = emit(managerCollection,{classes:{PromptManager:managerClass},aliases:{PromptManager:'NativePromptManager'},internal,declareBindings:false});
const engineCode = emit(openaiCollection,{internal,declareBindings:false});
const engineBindings=[...new Set([...managerCode.bindings,...engineCode.bindings])];
const initialize = [
    'Object.assign(oai_settings,host.context.chatCompletionSettings);',
    'promptManager = new NativePromptManager();',
    'Object.assign(promptManager.configuration,host.promptConfiguration);',
    'promptManager.serviceSettings = oai_settings;',
    'promptManager.tokenHandler = tokenHandler;',
    'promptManager.activeCharacter = host.activeCharacter || {id:promptManager.configuration.promptOrder.dummyId};',
    'promptManager.sanitizeServiceSettings();',
];
const output = [
    '// Derived from SillyTavern '+provenance.version+' under AGPL-3.0. See LICENSE.',
    'export function createPromptEngine(host) {','let {'+engineBindings.join(', ')+'} = host;',managerCode.code,engineCode.code,...initialize,
    'return {',...[...openaiRoots,'oai_settings','promptManager'].map(name=>'    get '+name+'() { return '+name+'; },'),
    '    syncContext() {',...[...managerCode.sync,...engineCode.sync].map(line=>'        '+line),'    },','};','}',
].join(newline);
fs.writeFileSync(path.join(targetRoot,'openai.js'),output+newline);
// Preserve the complete upstream text-completion context budgeting/combine pass.
const scriptModule=moduleData('public/script.js');
const textStart=scriptModule.source.indexOf('    let chat2 = [];',scriptModule.source.indexOf('export async function Generate('));
const textEnd=scriptModule.source.indexOf('    let maxLength = Number(amount_gen);',textStart);
if(textStart<0||textEnd<0)throw Error('Upstream text prompt boundary changed');
const textPass=scriptModule.source.slice(textStart,textEnd);
const inputFields=['coreChat','mesExamplesArray','combinedStoryString','this_max_context','injectedIndices','type','isContinue','isImpersonate','isInstruct',
    'promptBias','force_name2','quiet_prompt','quietToLoud','quietName','useCfgPrompt','cfgGuidanceScale','description','personality','persona','scenario',
    'worldInfoBefore','worldInfoAfter','beforeScenarioAnchor','afterScenarioAnchor','storyString','system','jailbreak'];
const wrapper='async function build(input){let {'+inputFields.join(',')+'}=input;let dryRun=false;'+textPass+'}';
const textAst=acorn.parse(wrapper,{ecmaVersion:'latest',sourceType:'module',ranges:true});
const textScope=eslintScope.analyze(textAst,{ecmaVersion:2022,sourceType:'module',optimistic:true,ignoreEval:true});
const builtins=new Set(['console','Array','Number','String','Boolean','JSON','Math','Date','structuredClone','undefined']);
const textBindings=[...new Set(textScope.globalScope.through.map(reference=>reference.identifier.name))].filter(name=>!builtins.has(name));
fs.writeFileSync(path.join(targetRoot,'text-prompt.js'),[
    '// Derived from SillyTavern '+provenance.version+' under AGPL-3.0. See LICENSE.',
    'export async function buildTextPrompt(host,input){','let {'+inputFields.join(',')+'}=input;',
    'let {'+textBindings.join(',')+'}=host;','const dryRun=false;',textPass,
    'return {prompt:finalPrompt,negativePrompt:useCfgPrompt?await getCombinedPrompt(true):undefined,continuePrefix:continue_mag};','}',
].join(newline)+newline);
factories.push({factory:'createPromptEngine',file:'openai.js',roots:[...openaiRoots,'oai_settings','promptManager']});
fs.writeFileSync(path.join(targetRoot,'factories.json'),JSON.stringify(factories,null,2)+newline);

// Keep the complete upstream macro engine, with explicit data/service imports.
const macroRoot=path.join(sourceRoot,'public/scripts/macros');
const macroTarget=path.join(targetRoot,'macros');
const macroNames=new Set(), macroFiles=new Set();
function copyMacro(file) {
    if(macroFiles.has(file)) return;
    macroFiles.add(file);
    let source=fs.readFileSync(file,'utf8');
    provenance.inputs[path.relative(sourceRoot,file).replaceAll(path.sep,'/')]=crypto.createHash('sha256').update(source).digest('hex');
    const destination=path.join(macroTarget,path.relative(macroRoot,file));
    const ast=acorn.parse(source,{ecmaVersion:'latest',sourceType:'module'});
    const relativeHost=()=>{const result=path.relative(path.dirname(destination),path.join(macroTarget,'host.js')).replaceAll(path.sep,'/');return result.startsWith('.')?result:'./'+result;};
    const patches=[];
    for(const node of ast.body) {
        if(node.type!=='ImportDeclaration') continue;
        const imported=path.resolve(path.dirname(file),node.source.value);
        if(imported.startsWith(macroRoot+path.sep)) {copyMacro(imported);continue;}
        for(const spec of node.specifiers) {
            if(spec.type!=='ImportSpecifier') throw Error('Unexpected upstream macro import');
            macroNames.add(spec.imported.name);
        }
        patches.push({start:node.source.start,end:node.source.end,text:JSON.stringify(relativeHost())});
    }
    const globals=['SillyTavern','document'].filter(name=>new RegExp('\\b'+name+'\\.').test(source)
        && !ast.body.some(node=>node.type==='ImportDeclaration' && node.specifiers.some(spec=>spec.local.name===name)));
    if(globals.length) {
        globals.forEach(name=>macroNames.add(name));
        patches.push({start:0,end:0,text:'import {'+globals.join(',')+'} from '+JSON.stringify(relativeHost())+';'+newline});
    }
    for(const patch of patches.sort((a,b)=>b.start-a.start)) source=source.slice(0,patch.start)+patch.text+source.slice(patch.end);
    fs.mkdirSync(path.dirname(destination),{recursive:true});
    fs.writeFileSync(destination,source);
}
copyMacro(path.join(macroRoot,'macro-system.js'));
const macroHost=["import {getSTHost} from '../../../native/st-host.mjs';",'const host=getSTHost();',
    ...[...macroNames].sort().map(name=>'export let '+name+'=host.'+name+';'),
    'export function syncMacroHost(){',...[...macroNames].sort().map(name=>name+'=host.'+name+';'),'}'];
fs.writeFileSync(path.join(macroTarget,'host.js'),macroHost.join(newline)+newline);
for(const name of ['SimpleMutex','StructuredCloneMap']) {
    const source='public/scripts/util/'+name+'.js';
    fs.copyFileSync(path.join(sourceRoot,source),path.join(targetRoot,name+'.js'));
    provenance.inputs[source]=crypto.createHash('sha256').update(fs.readFileSync(path.join(sourceRoot,source))).digest('hex');
}
const chevrotain=path.join(sourceRoot,'node_modules/chevrotain');
fs.copyFileSync(path.join(chevrotain,'lib/chevrotain.mjs'),path.join(targetRoot,'chevrotain.mjs'));
fs.copyFileSync(path.join(chevrotain,'LICENSE.txt'),path.join(targetRoot,'chevrotain-LICENSE.txt'));
provenance.dependencies={chevrotain:JSON.parse(fs.readFileSync(path.join(chevrotain,'package.json'))).version};
fs.copyFileSync(path.join(sourceRoot,'LICENSE'),path.join(targetRoot,'LICENSE'));
fs.writeFileSync(path.join(targetRoot,'package.json'),'{"type":"module"}'+newline);
fs.writeFileSync(path.join(targetRoot,'source.json'),JSON.stringify(provenance,null,2)+newline);
console.log('Generated native SillyTavern computation from '+sourceRoot);
