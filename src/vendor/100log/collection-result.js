import {parseMemoryOperations, applyMemoryOperations} from './memory-engine.js';
import {resolveFactNames} from './continuity-tools.js';

// Work on a snapshot; the collector still checks the live source before commit.
export function applyCollectedMemory(input) {
    const {raw,rows,contextRows,sourceChatId,facts,nameAliases,rejectedMemories,autoEvict,memoryLimit}=structuredClone(input);
    const parsed=rows.length?parseMemoryOperations(raw,rows,facts.map(f=>resolveFactNames(f,nameAliases)),sourceChatId,contextRows,{collectorOnly:true}):{operations:[],rejected:0};
    const receipts=[];
    const result=applyMemoryOperations({facts,nameAliases,rejectedMemories},parsed.operations,sourceChatId,{autoEvict,memoryLimit,sourceChanges:receipts});
    const {operations,...report}=parsed;
    return {parsed:report,facts,receipts,result};
}
