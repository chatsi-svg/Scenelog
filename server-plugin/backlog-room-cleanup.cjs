// Remove only the deleted room's private store/progress. Character-wide facts
// and copied stores in other rooms are still owned by those other consumers.
function prune(document,chatKey){
    const separator=chatKey.indexOf('|chat:'),owner=chatKey.slice(0,separator),chatId=chatKey.slice(separator+6);
    if(!owner.startsWith('character-avatar:'))return false;
    const avatar=owner.slice('character-avatar:'.length),records=document.data.characterIdentityRegistry?.records||{};
    let changed=false;
    for(const [key,store]of Object.entries(document.data.characterStores||{})){
        const uuid=store.uuid||key.replace(/^uuid:/,'');
        if(key!=='avatar:'+avatar && records[uuid]?.avatar!==avatar)continue;
        const before=JSON.stringify(store);
        delete store.chatMemoryScopes?.[chatId];delete store.chats?.[chatId];
        for(const value of [store,...Object.values(store.chatMemoryScopes||{}).map(scope=>scope?.store).filter(Boolean)]){
            delete value.chats?.[chatId];
            if(Array.isArray(value.rejectedMemories))value.rejectedMemories=value.rejectedMemories.filter(row=>row.sourceChatId!==chatId);
        }
        if(JSON.stringify(store)!==before)changed=true;
        for(const receipt of Object.keys(document.data.storyLinkReceipts||{})){
            let identity;try{identity=JSON.parse(receipt);}catch{continue;}
            if(Array.isArray(identity)&&identity[0]===store.uuid&&identity[1]===chatId){delete document.data.storyLinkReceipts[receipt];changed=true;}
        }
    }
    return changed;
}
module.exports={prune};
