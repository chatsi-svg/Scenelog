import {scopedRecordLine} from './record-selection.js';
export function allocateRecordIds(person, decisions, details = {}) {
    const approved = person.profileCandidates.map((item, ordinal) => ({ item, ordinal,
        score: details[`character_${person.index}_record_${ordinal}`]?.certainty || 0 }))
        .filter(({ ordinal }) => decisions[`character_${person.index}_record_${ordinal}`] === 'yes');
    const compare = (a, b) => b.score - a.score || a.ordinal - b.ordinal;
    const ranked=approved.sort(compare);
    if(!Number.isFinite(person.profileBudgetChars))return ranked.slice(0,person.profileSlotLimit||6).map(({item})=>item.id);
    const ids=[],seen=new Set();let chars=0;
    for(const {item} of ranked){
        const identity=JSON.stringify([item.type,item.target,item.when,item.rule,item.modality,item.knowledge_domain,item.knowledge_state]);
        if(seen.has(identity))continue;
        const size=scopedRecordLine(person.name,item).length+1;
        if(chars+size>person.profileBudgetChars)continue;
        seen.add(identity);chars+=size;ids.push(item.id);
    }
    return ids;
}

export function protectionTrace(person, trace) {
    const ids = person.protectedCandidateIds || [], yes = new Set(trace.jevSelectedRuleIds);
    return { candidates: ids.length, requestChars: person.prefilterStats?.protectedRequestChars || 0,
        omittedByCandidateLimit: person.prefilterStats?.protectedOmittedByLimit || 0,
        omittedByCandidateChars: person.prefilterStats?.protectedOmittedByChars || 0,
        omittedByRequest: person.prefilterStats?.protectedOmittedByRequest || 0,
        notApproved: ids.filter(id => !yes.has(id)).length,
        excludedByPresence: ids.filter(id => trace.excludedByPresenceRuleIds.includes(id)).length,
        omittedBySlots: ids.filter(id => trace.omittedBySlotRuleIds.includes(id)).length,
        omittedByInjectionChars: ids.filter(id => trace.omittedRuleIds.includes(id)).length,
        injected: ids.filter(id => trace.injectedRuleIds.includes(id)).length,
        fallback: person.prefilterStats?.protectionFallback || '' };
}
