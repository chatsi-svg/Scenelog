// Reuse the original activity/toast renderers for server events, once per event.
export function createServerProgress({status,activity,toast}) {
    let jobId,lastSequence=0;
    return state=>{
        if(jobId!==state.jobId){jobId=state.jobId;lastSequence=0;}
        const reports=state.report||[];
        const currentStatus=reports.findLast(item=>item.kind==='status');
        if(currentStatus?.text)status(currentStatus.text);
        if(!state.silent){
            const currentActivity=reports.findLast(item=>item.kind==='activity');
            if(currentActivity?.text)activity(currentActivity.text,{done:state.phase==='completed',error:['failed','stale'].includes(state.phase)});
            for(const report of reports)if(report.kind==='toast'&&Number.isInteger(report.sequence)&&report.sequence>lastSequence)
                toast(report.level,report.message,report.title,report.options||{});
        }
        lastSequence=Math.max(lastSequence,...reports.map(report=>Number(report.sequence)||0));
    };
}
