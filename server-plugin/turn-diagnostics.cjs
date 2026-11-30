const {safeJob}=require('./chat-file.cjs');
const code=value=>typeof value==='string'&&/^[A-Z][A-Z0-9_]{0,79}$/.test(value)?value:undefined;
function failureInfo(error,{jobId,phase,check,saved=false,code:terminalCode}={}){
    const info={kind:'turn-failure',...(jobId?{jobId:safeJob(jobId)}:{}),failedPhase:phase||'request',saved:Boolean(saved),code:code(terminalCode)||code(error?.code)||'TURN_STAGE_FAILED',check:check||'worker.request'};
    const sourceCode=code(error?.code);if(sourceCode&&sourceCode!==info.code)info.sourceCode=sourceCode;
    const mismatch=error?.mismatch;
    if(typeof mismatch?.field==='string'&&/^(?:messageCount|header|chat_metadata\.(?:type|integrity)|chat\.(?:fileRead|fileFormat)|messageProjection|name|is_user|is_system|send_date|mes|swipes|swipe_id|swipe_info|is_hidden|gen_started|gen_finished|message\.other|extra\.[A-Za-z_]+)$/.test(mismatch.field))info.field=mismatch.field;
    if(Number.isSafeInteger(mismatch?.index)&&mismatch.index>=0)info.index=mismatch.index;
    for(const key of ['expectedHash','actualHash'])if(typeof mismatch?.[key]==='string'&&/^[a-f0-9]{16,64}$/.test(mismatch[key]))info[key]=mismatch[key];
    const status=error?.httpStatus??error?.status;if(Number.isInteger(status)&&status>=400&&status<=599)info.httpStatus=status;
    return info;
}
module.exports={failureInfo};
