// Roll back only this failed collection batch. Earlier verified batches stay saved.
export function memoryBatchCheckpoint(value,state){
    return {...structuredClone({facts:value.facts,aliasSuggestions:value.aliasSuggestions||[],pendingMemories:state.pendingMemories,pendingReviewReceipts:state.pendingReviewReceipts,collectionExclusions:state.collectionExclusions,auto:state.autoMemory}),sourceChanges:state.sourceChanges||[]};
}
export function restoreMemoryBatch(checkpoint,value,state,auto,cursor,reviewCursor){
    if(state.autoMemory!==auto||auto.cursor!==cursor||auto.maintenanceV1?.reviewCursor!==reviewCursor)return false;
    value.facts=checkpoint.facts;value.aliasSuggestions=checkpoint.aliasSuggestions;
    state.sourceChanges=checkpoint.sourceChanges;
    state.collectionExclusions=checkpoint.collectionExclusions;
    state.pendingMemories=checkpoint.pendingMemories;
    state.pendingReviewReceipts=checkpoint.pendingReviewReceipts;
    auto.cursor=checkpoint.auto.cursor;auto.offset=checkpoint.auto.offset;auto.journal=checkpoint.auto.journal;
    auto.maintenanceV1 ||= {};
    for(const key of ['reviewCursor','reviewOffset','scenePaused','scenePauseStart','recheck']){
        if(Object.hasOwn(checkpoint.auto.maintenanceV1||{},key))auto.maintenanceV1[key]=checkpoint.auto.maintenanceV1[key];
        else delete auto.maintenanceV1[key];
    }
    state.extractionCursor=auto.cursor;state.extractionOffset=auto.offset;
    return true;
}
