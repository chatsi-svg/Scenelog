// ST can add a first swipe and author's-note defaults when it displays a chat.
// Reconstruct only those additions. Both the disk and UI fingerprints must match.
const {createHash}=require('node:crypto');
const noteKeys=new Set(['note_prompt','note_interval','note_position','note_depth','note_role']);
const stamp=(target,rows)=>createHash('sha256').update(JSON.stringify([target,rows[0].chat_metadata||{},rows.slice(1)])).digest('hex');
function applyDefaults(target,rows,patch){
    const fail=code=>Object.assign(new Error(code),{code,status:409});
    if(stamp(target,rows)!==patch.base)throw fail('TURN_SOURCE_CHANGED');
    if(!Array.isArray(patch.swipes)||patch.swipes.length>4096||!patch.note||typeof patch.note!=='object')throw fail('TURN_CHAT_SAVE_REQUIRED');
    const metadata=rows[0].chat_metadata??={};
    for(const [key,value] of Object.entries(patch.note)){
        if(!noteKeys.has(key))throw fail('TURN_CHAT_SAVE_REQUIRED');
        if(!Object.hasOwn(metadata,key))metadata[key]=value;
    }
    for(const i of patch.swipes){
        if(!Number.isSafeInteger(i)||i<0||i>=rows.length-1)throw fail('TURN_CHAT_SAVE_REQUIRED');
        const row=rows[i+1];
        if(row.is_user||row.extra?.isSmallSys||['swipes','swipe_id','swipe_info'].some(key=>Object.hasOwn(row,key)))continue;
        row.swipes=[row.mes??''];row.swipe_id=0;
        row.swipe_info=[{send_date:row.send_date,gen_started:row.gen_started,gen_finished:row.gen_finished,extra:{}}];
    }
    if(stamp(target,rows)!==patch.target)throw fail('TURN_CHAT_SAVE_REQUIRED');
}
module.exports={stamp,applyDefaults};
