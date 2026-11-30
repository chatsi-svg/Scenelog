import {parseMemoryOperations, applyMemoryOperations} from './memory-engine.js';
import {resolveFactNames} from './continuity-tools.js';
import {sourceEvidence} from './evidence.js';
import {rememberChange} from './source-mutations.js';

// Work on a snapshot; the collector still checks the live source before commit.
export function applyCollectedMemory(input) {
    const {raw,rows,contextRows,sourceChatId,facts,nameAliases,rejectedMemories,autoEvict,memoryLimit,resolutionOnly,targetIds,recheckEntries=[]}=structuredClone(input);
    const parsed=rows.length?parseMemoryOperations(raw,rows,facts.map(f=>resolveFactNames(f,nameAliases)),sourceChatId,contextRows,{collectorOnly:true}):{operations:[],rejected:0};
    if(resolutionOnly)parsed.operations=parsed.operations.filter(op=>op.action!=='add'&&targetIds?.includes(op.id));
    const receipts=[];
    const completed=[];
    if(!resolutionOnly)for(const row of parsed.rechecks||[]){
        if(!row||typeof row!=='object')continue;
        const entry=recheckEntries.find(item=>item.entryId===row.entryId);
        if(!entry||completed.some(item=>item.id===entry.entryId))continue;
        if(row.verdict==='unsupported'){completed.push({id:entry.entryId,accepted:false});continue;}
        if(row.verdict!=='supported')continue;
        const retried=parseMemoryOperations(JSON.stringify({operations:[{action:'add',kind:entry.kind,text:entry.text,sourceId:entry.source.id,evidence:row.evidence,evidenceType:row.evidenceType,
            importance:row.importance,retention:row.retention,resolvable:row.resolvable,progress:row.progress,knowledge:row.knowledge,knowledgeEvidence:row.knowledgeEvidence}]}),[entry.source],facts,sourceChatId,[],{collectorOnly:true});
        if(retried.operations.length){parsed.operations.push(...retried.operations);completed.push({id:entry.entryId,accepted:true});}
        else completed.push({id:entry.entryId,accepted:false});
    }
    const metadataChanges=[];
    const reassessed=new Set();
    if(!resolutionOnly)for(const update of (parsed.reassessments||[]).slice(0,40)){
        if(!update||typeof update!=='object'||reassessed.has(update.id))continue;
        const fact=facts.find(f=>f.id===update.id),source=rows.find(row=>row.id===update.sourceId);
        if(!fact||!fact.active||fact.archived||fact.supersededBy||fact.pinned||fact.origin!=='auto'||!source||!sourceEvidence(source.text,update.evidence).evidence)continue;
        if(!['summary','recent'].includes(update.retention)||!Number.isInteger(update.importance)||update.importance<1||update.importance>5)continue;
        const before=structuredClone(fact);
        fact.retention=update.retention;fact.importance=update.importance;
        const receipt=rememberChange(before,fact,{sourceId:source.id,sourceChatId,sourceText:sourceEvidence(source.text,update.evidence).evidence,sourceSignature:source.signature});
        if(receipt){reassessed.add(update.id);receipts.push(receipt);metadataChanges.push({id:fact.id,before,after:structuredClone(fact)});}
    }
    const value={facts,nameAliases,rejectedMemories};
    const result=applyMemoryOperations(value,parsed.operations,sourceChatId,{autoEvict,memoryLimit,sourceChanges:receipts});
    for(const change of metadataChanges){
        const existing=result.changes.find(row=>row.id===change.id);
        if(existing)existing.before=change.before;else result.changes.push(change);
    }
    for(const row of completed)if(row.accepted){
        const entry=recheckEntries.find(item=>item.entryId===row.id);
        row.accepted=value.facts.some(f=>f.active&&!f.archived&&!f.supersededBy&&f.text===entry?.text);
    }
    const {operations,...report}=parsed;
    return {parsed:report,facts:value.facts,receipts,result,recheckCompleted:completed};
}
