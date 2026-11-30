// Check only recorded sources. Source IDs may move when an earlier message is deleted.
export function reconcileSources(value, state, chat, room, signature, auto, mutation) {
    const hashes = new Map();
    const normalized = new Map();
    const at = id => {
        if (!hashes.has(id)) hashes.set(id,signature(chat[id]));
        return hashes.get(id);
    };
    let rewind = Infinity, dirty = false;
    const invalid = id => { rewind=Math.min(rewind,id); dirty=true; };
    const moved = new Map();
    function locate(id, sig) {
        if (at(id) === sig) return id;
        if (moved.has(sig)) return moved.get(sig);
        if(mutation?.deleted){
            let found=-1;
            for(let candidate=Math.max(0,id-mutation.deleted);candidate<=Math.min(id,chat.length-1);candidate++)if(at(candidate)===sig){if(found>=0)return -1;found=candidate;}
            return found;
        }
        return -1;
    }
    const oldIds = new Map();
    for (const entry of auto.journal) for (const row of entry.sources) oldIds.set(row.id,row.signature);
    // Identify shifted rows only by a unique exact message match, never by text similarity.
    if (mutation?.deleted && [...oldIds].some(([id,sig])=>at(id)!==sig)) {
        const ids=[...oldIds.keys()];
        const positions=new Set();
        for (const id of ids) for(let offset=0;offset<=Math.min(mutation.deleted,id);offset++){
            if(id-offset<chat.length)positions.add(id-offset);
        }
        for(const i of positions){
            const sig=at(i);
            moved.set(sig,moved.has(sig)?-1:i);
        }
    }
    const normalize = text => String(text||'').replace(/\s+/g,' ').trim();
    function verify(proof, quoteKey) {
        if (!proof || proof.sourceChatId!==room || !Number.isInteger(proof.sourceId) || !proof.sourceSignature) return true;
        const old=proof.sourceId;
        const id=locate(old,proof.sourceSignature);
        if(id>=0){if(id!==old){proof.sourceId=id;dirty=true;}return true;}
        // A deleted row's old position now belongs to another reply.
        const deletedHere = Boolean(mutation?.deleted);
        const msg=chat[old],quote=normalize(proof[quoteKey]);
        if(!normalized.has(old))normalized.set(old,normalize(msg?.mes));
        if(!deletedHere && msg && !msg.is_system && !msg.is_hidden && !msg.hidden && quote && normalized.get(old).includes(quote)){
            proof.sourceSignature=at(old);dirty=true;return true;
        }
        invalid(old);return false;
    }
    const changes=state.sourceChanges || [];
    state.invalidatedChanges ||= [];
    for(let i=changes.length-1;i>=0;i--){
        const change=changes[i];
        if(verify(change,'sourceText'))continue;
        const current=value.facts.find(f=>f.id===change.id);
        if(current && Object.hasOwn(change.after || {},'text') && current.supportingEvidence?.some(p=>p.sourceChecked && verify(p,'evidence'))){
            changes.splice(i,1);continue;
        }
        if(!current && change.closed && !value.facts.some(f=>f.id===change.replacement && (f.pinned || f.origin==='manual' || f.supportingEvidence?.some(p=>verify(p,'evidence'))))) {
            value.facts.push(structuredClone(change.before));
        } else if(current && !current.pinned && current.origin!=='manual'){
            if(change.replacement && value.facts.some(f=>f.id===change.replacement && (f.pinned || f.origin==='manual'||f.supportingEvidence?.some(p=>verify(p,'evidence'))))) { changes.splice(i,1);continue; }
            for(const field of Object.keys(change.after || {})){
                if(JSON.stringify(current[field] ?? null)!==JSON.stringify(change.after[field]))continue;
                if(Object.hasOwn(change.before,field))current[field]=structuredClone(change.before[field]);
                else delete current[field];
            }
            delete current.translatedKo;
        }
        state.invalidatedChanges.push(structuredClone(change));
        changes.splice(i,1);
    }
    function retain(fact){
        if(fact.summaryCarryover&&Number.isInteger(fact.originalSourceId)&&chat[fact.originalSourceId]&&!chat[fact.originalSourceId].hidden&&!chat[fact.originalSourceId].is_hidden&&!chat[fact.originalSourceId].is_system&&(signature(chat[fact.originalSourceId])===fact.originalSourceSignature||signature({...chat[fact.originalSourceId],is_hidden:false,hidden:false,is_system:false})===fact.originalSourceVisibleSignature)){fact.sourceId=fact.originalSourceId;fact.sourceSignature=signature(chat[fact.originalSourceId]);fact.summaryCarryover=false;dirty=true;}
        // A later rollback may reveal an older source that was already invalidated.
        // Walk its saved deltas, instead of reviving that stale intermediate state.
        if(!fact.pinned&&fact.origin!=='manual')for(const change of [...state.invalidatedChanges].reverse()){
            if(change.id!==fact.id||change.sourceChatId!==room)continue;
            if(fact.sourceId===change.sourceId&&fact.sourceSignature===change.sourceSignature){
                for(const field of Object.keys(change.after||{}))if(JSON.stringify(fact[field]??null)===JSON.stringify(change.after[field])){
                    if(Object.hasOwn(change.before,field))fact[field]=structuredClone(change.before[field]);else delete fact[field];
                }
            }
            for(const [name,proof] of Object.entries(change.after?.knowledgeEvidence||{})){
                const current=fact.knowledgeEvidence?.[name];
                if(current?.manual||JSON.stringify(current)!==JSON.stringify(proof))continue;
                for(const field of ['knowledge','knowledgeEvidence']){
                    if(Object.hasOwn(change.before?.[field]||{},name)){fact[field] ||= {};fact[field][name]=structuredClone(change.before[field][name]);}
                    else if(fact[field])delete fact[field][name];
                }
            }
        }
        if(fact.summaryCarryover && chat[fact.sourceId] && (chat[fact.sourceId].hidden || chat[fact.sourceId].is_hidden || chat[fact.sourceId].is_system))return true;
        if(fact.pinned || fact.origin==='manual')return true;
        for(const [name,proof] of Object.entries(fact.knowledgeEvidence || {})){
            if(!proof.manual && !verify(proof,'evidence')){delete fact.knowledgeEvidence[name];if(fact.knowledge)delete fact.knowledge[name];}
        }
        if(fact.supportingEvidence)fact.supportingEvidence=fact.supportingEvidence.filter(proof=>verify(proof,'evidence'));
        if(verify(fact,'sourceText'))return true;
        const proof=fact.supportingEvidence?.find(p=>p.sourceChecked && p.sourceSignature);
        if(!proof)return false;
        Object.assign(fact,{sourceId:proof.sourceId,sourceChatId:proof.sourceChatId,sourceText:proof.evidence,sourceSignature:proof.sourceSignature});
        return true;
    }
    value.facts=value.facts.filter(retain);
    if(value.candidates)value.candidates=value.candidates.filter(retain);
    if(state.pendingMemories)state.pendingMemories=state.pendingMemories.filter(entry=>{
        const proof={...entry,sourceText:''};
        if(!verify(proof,'sourceText'))return false;
        if(proof.sourceId!==entry.sourceId)entry.sourceId=proof.sourceId;
        return true;
    });
    for(const entry of auto.journal){
        let touched=false;
        entry.sources=entry.sources.filter(row=>{
            const id=locate(row.id,row.signature);
            if(id===row.id)return true;
            touched=true;
            if(id>=0){row.id=id;dirty=true;return true;}
            invalid(row.id);return false;
        });
        if(touched)entry.changes=[];
    }
    if(rewind!==Infinity){
        if(auto.maintenanceV1){auto.maintenanceV1.reviewCursor=Math.min(auto.maintenanceV1.reviewCursor??rewind,rewind);auto.maintenanceV1.reviewOffset=0;}
        auto.cadenceCursor=Math.min(chat.length,Math.max(auto.cadenceCursor || 0,auto.cursor));
        auto.cursor=Math.min(auto.cursor,rewind);auto.offset=0;
    }
    auto.cursor=Math.min(auto.cursor,chat.length);
    if(dirty){state.extractionCursor=auto.cursor;state.extractionOffset=auto.offset;}
    return dirty;
}

export function rememberChange(before, after, proof) {
    if (!before || !after || !proof.sourceSignature) return null;
    const closed=Boolean(after.archived || after.supersededBy);
    const previous={},next={};
    for(const field of new Set([...Object.keys(before),...Object.keys(after)])){
        if(JSON.stringify(before[field])===JSON.stringify(after[field]))continue;
        if(Object.hasOwn(before,field))previous[field]=before[field];
        next[field]=after[field] ?? null;
    }
    if(!Object.keys(next).length)return null;
    return {...proof,id:before.id,before:closed?before:previous,after:next,closed,replacement:after.supersededBy};
}
