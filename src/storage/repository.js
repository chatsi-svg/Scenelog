import {createEmotionStorage} from './emotions.js';
import {createCompanionStorage} from './companions.js';
import {createStorageHttp} from './http.js';
import {createProfileLoader} from '../adapters/profile-loader.js';
import {createSettingsRepository} from './settings.js';
import {createSessionRepository} from './session.js';
import {createHydration} from './hydrate.js';
import {createHistoryRepository} from './history.js';
import {selectCapabilities} from '../shared/capabilities.js';
import {createSharedRouter} from './shared-router.js';
import {createSharedService} from '../migration/shared-service.js';
import {createConflictRecovery} from './conflict-recovery.js';
// Runtime coordination; dependencies are explicit and supplied by the application.
export function createRepository(deps) {
const services=Object.create(deps);
Object.defineProperty(services,'storagePost',{configurable:true,get:()=>storagePost});
Object.defineProperty(services,'loadReasonerProfiles',{configurable:true,get:()=>loadReasonerProfiles});
Object.defineProperty(services,'settingsSnapshot',{configurable:true,get:()=>settingsSnapshot});
Object.defineProperty(services,'saveServerSettings',{configurable:true,get:()=>saveServerSettings});
Object.defineProperty(services,'saveServerChat',{configurable:true,get:()=>saveServerChat});
Object.defineProperty(services,'saveSession',{configurable:true,get:()=>saveSession});
Object.defineProperty(services,'saveCharacterStore',{configurable:true,get:()=>saveCharacterStore});
Object.defineProperty(services,'hydrateServerState',{configurable:true,get:()=>hydrateServerState});
Object.defineProperty(services,'openStateDb',{configurable:true,get:()=>openStateDb});
Object.defineProperty(services,'loadStateHistory',{configurable:true,get:()=>loadStateHistory});
Object.defineProperty(services,'saveStateHistory',{configurable:true,get:()=>saveStateHistory});
Object.defineProperty(services,'clearStateHistory',{configurable:true,get:()=>clearStateHistory});
const {storagePost:rawStoragePost} = createStorageHttp(selectCapabilities(services,["noteDiagnostic","STORAGE_API_URL","fetch","getRequestHeaders","pluginError","serverStoreAvailable"]));
const sharedDeps=selectCapabilities(services,['noteDiagnostic','stateChatKey','getContext','queueWrite','window','chatRecords','stableFingerprint']);
sharedDeps.post=rawStoragePost;
sharedDeps.connectBacklogStory=async choice=>{
    if (globalThis.hundredlogGenerationInterceptor) throw new Error('이야기 연결에는 씬로그 내장 100로그가 필요해요. 별도 100LOG를 끄고 다시 열어 주세요.');
    const {connectBacklogStory}=await import('../vendor/100log/index.js');
    await connectBacklogStory(choice);
};
const sharedRouter=createSharedRouter(sharedDeps);
const sharedService=createSharedService(selectCapabilities(services,['withBacklogRoomDeletion','noteDiagnostic','stateChatKey','getContext','chatReadyKey','record','characterStore','selectedWorld','loadCustomWorlds','stableFingerprint','clearInjection','invalidateReasonerJobs','isStorageActionBlocked']),sharedRouter);
const sharedStorage={...sharedService,subscribe:sharedRouter.subscribe,metadata:sharedRouter.metadata};
const companionDeps = selectCapabilities(services,['getContext','stateChatKey','chatRecords','queueWrite','storageVersion','noteDiagnostic','ready']);
Object.defineProperty(companionDeps,'post',{value:sharedRouter.post});
const companions = createCompanionStorage(companionDeps);
const emotionStorage=createEmotionStorage({post:companions.post,queueWrite:deps.queueWrite,stateChatKey:deps.stateChatKey,noteDiagnostic:deps.noteDiagnostic});
sharedDeps.emotionView=emotionStorage.view;
const storagePost=createConflictRecovery({post:emotionStorage.post,noteDiagnostic:deps.noteDiagnostic,
    capture:chatKey=>{
        const view=sharedRouter.views.get(chatKey);
        if(!view?.v2Active||chatKey!==deps.stateChatKey())return null;
        const record=deps.chatRecords.get(chatKey);
        return {record,session:()=>({chat:emotionStorage.strip(view.link?view.record:view.legacy.chat,chatKey),history:view.link?view.history:view.legacy.history||[]})};
    },
    isCurrent:(chatKey,baseline)=>chatKey===deps.stateChatKey()&&deps.chatRecords.get(chatKey)===baseline.record,
    applyFresh:(chatKey,data,baseline)=>{
        if(chatKey!==deps.stateChatKey()||deps.chatRecords.get(chatKey)!==baseline.record)return;
        deps.chatRecords.set(chatKey,data.chat);
        deps.stateHistoryCache.set(chatKey,structuredClone(data.history));
        deps.characterStore=deps.normalizeCharacterStore(data.characters);
    },
});
Object.defineProperty(services,'emotionStorage',{value:emotionStorage});
Object.defineProperty(services,'companionStorage',{get:()=>companions});
const {loadReasonerProfiles} = createProfileLoader(selectCapabilities(services,["connectionRequestService","listConnectionProfiles","reasonerProfileError","reasonerProfiles","renderReasonerProfiles"]));
const {settingsSnapshot,saveServerSettings} = createSettingsRepository(selectCapabilities(services,["loadCustomWorlds","ownerPrompt","ownerUnlocked","queueWrite","serverStoreAvailable","settings","storagePost"]));
const {saveServerChat,saveSession,saveCharacterStore} = createSessionRepository(selectCapabilities(services,["emotionStorage","chatReadyKey","STATE_HISTORY_LIMIT","characterStore","chatRecords","clearInjection","queueWrite","record","serverStoreAvailable","stateChatKey","stateHistoryCache","storagePost","storageVersion"]));
const {hydrateServerState} = createHydration(selectCapabilities(services,["emotionStorage","noteDiagnostic","companionStorage","DEFAULTS","JEV_KEY_STORAGE","MODULE","OWNER_PROMPT_STORAGE","OWNER_UNLOCK_STORAGE","STATE_HISTORY_LIMIT","backupList","characterStore","chatRecords","chat_metadata","clearInjection","extension_settings","getContext","getSavedKey","hydrateSequence","jobs","legacyStateChatKey","loadReasonerProfiles","loadStateHistory","localStorage","messageSnapshot","messageSnapshots","normalizeCharacterStore","privateOwnerPrompt","record","saveCustomWorlds","saveServerChat","saveServerSettings","saveStateHistory","serverKeyStatus","settings","stateChatKey","stateHistoryCache","storagePost","storageVersion"]));
const {openStateDb,loadStateHistory,saveStateHistory,clearStateHistory} = createHistoryRepository(selectCapabilities(services,["STATE_DB_NAME","STATE_DB_STORE","STATE_HISTORY_LIMIT","queueWrite","serverStoreAvailable","stateChatKey","stateDbPromise","stateHistoryCache","storagePost","window"]));


























return {emotionStorage, sharedStorage, companionStorage:companions.bridge, storagePost, loadReasonerProfiles, settingsSnapshot, saveServerSettings, saveServerChat, saveSession, saveCharacterStore, hydrateServerState, openStateDb, loadStateHistory, saveStateHistory, clearStateHistory};
}
