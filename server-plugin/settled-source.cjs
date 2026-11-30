const {setTimeout:wait}=require('node:timers/promises');
// Retry only an unreadable/partially written file. Actual message differences
// are rejected immediately and no write is allowed while source is uncertain.
function createSettledSource({current,mismatch,signal,delayMs=30,retries=3}){
    return async function settled(force=false,check='source.current'){
        for(let attempt=0;;attempt++){
            signal?.throwIfAborted();
            if(current(force,check))return true;
            if(!['chat.fileRead','chat.fileFormat'].includes(mismatch()?.field)||attempt>=retries)return false;
            await wait(delayMs,undefined,{signal});
            force=true;
        }
    };
}
module.exports={createSettledSource};
